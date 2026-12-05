import { createHmac } from "node:crypto";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

export const CHAT_IP_LIMIT = 20;
export const CHAT_IP_WINDOW = "1 h";
export const CHAT_CONVERSATION_LIMIT = 20;
export const CHAT_CONVERSATION_WINDOW = "1 d";

type LimitResult = {
  success: boolean;
  reset: number;
  reason?: "timeout" | "cacheBlock" | "denyList";
};

type Limiter = {
  limit(identifier: string): Promise<LimitResult>;
};

export type ChatLimiters = {
  ip: Limiter;
  conversation: Limiter;
};

export type ChatLimitDecision =
  | { status: "allowed" }
  | { status: "limited"; scope: "ip" | "conversation"; retryAfterSeconds: number }
  | { status: "unavailable" };

let cachedLimiters: ChatLimiters | null | undefined;

function getLimiters(): ChatLimiters | null {
  if (cachedLimiters !== undefined) return cachedLimiters;

  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) {
    cachedLimiters = null;
    return cachedLimiters;
  }

  const redis = new Redis({ url, token });
  cachedLimiters = {
    ip: new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(CHAT_IP_LIMIT, CHAT_IP_WINDOW),
      prefix: "data-de-tracy:chat:ip",
      timeout: 1_000,
    }),
    conversation: new Ratelimit({
      redis,
      limiter: Ratelimit.fixedWindow(CHAT_CONVERSATION_LIMIT, CHAT_CONVERSATION_WINDOW),
      prefix: "data-de-tracy:chat:conversation",
      timeout: 1_000,
    }),
  };
  return cachedLimiters;
}

export function getClientIp(headers: Headers) {
  const forwarded = headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || null;
}

export function hashLimitIdentifier(identifier: string, secret: string) {
  return createHmac("sha256", secret).update(identifier).digest("hex");
}

function retryAfterSeconds(reset: number) {
  return Math.max(1, Math.ceil((reset - Date.now()) / 1000));
}

export async function checkChatRateLimits(
  headers: Headers,
  conversationId: string,
  limiters = getLimiters(),
  environment = process.env.NODE_ENV,
): Promise<ChatLimitDecision> {
  if (!limiters) {
    return environment === "development" ? { status: "allowed" } : { status: "unavailable" };
  }

  const ip = getClientIp(headers) ?? (environment === "development" ? "development" : null);
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!ip || !token) return { status: "unavailable" };

  try {
    const ipResult = await limiters.ip.limit(`ip:${hashLimitIdentifier(ip, token)}`);
    if (ipResult.reason === "timeout") return { status: "unavailable" };
    if (!ipResult.success) {
      return {
        status: "limited",
        scope: "ip",
        retryAfterSeconds: retryAfterSeconds(ipResult.reset),
      };
    }

    const conversationResult = await limiters.conversation.limit(
      `conversation:${hashLimitIdentifier(conversationId, token)}`,
    );
    if (conversationResult.reason === "timeout") return { status: "unavailable" };
    if (!conversationResult.success) {
      return {
        status: "limited",
        scope: "conversation",
        retryAfterSeconds: retryAfterSeconds(conversationResult.reset),
      };
    }
  } catch (error) {
    console.error(
      "No se pudo verificar el límite del chatbot:",
      error instanceof Error ? error.name : "",
    );
    return { status: "unavailable" };
  }

  return { status: "allowed" };
}
