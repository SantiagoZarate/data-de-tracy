import { createUIMessageStreamResponse } from "ai";
import { checkBotId } from "botid/server";
import { z } from "zod";
import { streamConversation } from "@/src/chat/conversation.ts";
import { EMBEDDING_MODEL, getSearchGateway } from "@/src/chat/gateway.ts";
import { isGatewayBudgetExceeded } from "@/src/chat/gateway-errors.ts";
import { CHAT_ERROR_CODES } from "@/src/chat/http-errors.ts";
import { MAX_CHAT_CONTEXT_MESSAGES, MAX_CHAT_MESSAGE_LENGTH } from "@/src/chat/messages.ts";
import { checkChatRateLimits } from "@/src/chat/rate-limit.ts";
import { findCandidates } from "@/src/chat/search.ts";
import { db } from "@/src/db/server.ts";
import { STORY_TYPES, THEMES } from "@/src/story-metadata.ts";

const requestSchema = z.object({
  conversationId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().trim().min(1).max(MAX_CHAT_MESSAGE_LENGTH),
      }),
    )
    .min(1)
    .max(MAX_CHAT_CONTEXT_MESSAGES)
    .refine((messages) => messages.at(-1)?.role === "user"),
  filters: z
    .object({
      country: z
        .string()
        .regex(/^[A-Z]{2}$/)
        .optional(),
      type: z.enum(STORY_TYPES).optional(),
      themes: z.array(z.enum(THEMES)).max(THEMES.length).optional(),
    })
    .optional(),
});

export async function POST(request: Request) {
  try {
    const verification = await checkBotId();
    if (verification.isBot) {
      return Response.json({ code: CHAT_ERROR_CODES.botDetected }, { status: 403 });
    }
  } catch (error) {
    console.error(
      "No se pudo verificar el acceso al chatbot:",
      error instanceof Error ? error.name : "",
    );
    return Response.json({ code: CHAT_ERROR_CODES.protectionUnavailable }, { status: 503 });
  }

  const input = requestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return new Response("La búsqueda no es válida.", { status: 400 });
  }

  const gateway = getSearchGateway();
  if (!gateway) {
    return new Response("La búsqueda por chatbot no está disponible.", { status: 503 });
  }

  const { conversationId, messages, filters } = input.data;
  const limit = await checkChatRateLimits(request.headers, conversationId);
  if (limit.status === "unavailable") {
    return Response.json({ code: CHAT_ERROR_CODES.protectionUnavailable }, { status: 503 });
  }
  if (limit.status === "limited") {
    const code =
      limit.scope === "ip"
        ? CHAT_ERROR_CODES.ipRateLimited
        : CHAT_ERROR_CODES.conversationRateLimited;
    return Response.json(
      { code },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSeconds) },
      },
    );
  }

  const chatModel = gateway("alibaba/qwen3.7-flash");
  const stream = streamConversation({
    messages,
    model: chatModel,
    filtered: Boolean(filters?.country || filters?.type || filters?.themes?.length),
    abortSignal: request.signal,
    search: (description) =>
      findCandidates({
        db,
        description,
        history: messages.slice(0, -1),
        filters,
        embeddingModel: gateway.embeddingModel(EMBEDDING_MODEL),
        chatModel,
        abortSignal: request.signal,
      }),
    onError(error) {
      if (isGatewayBudgetExceeded(error)) {
        return JSON.stringify({ code: CHAT_ERROR_CODES.budgetExhausted });
      }
      if (!request.signal.aborted) {
        console.error("Falló la respuesta del chatbot:", error instanceof Error ? error.name : "");
      }
      return JSON.stringify({ code: CHAT_ERROR_CODES.temporarilyUnavailable });
    },
  });
  return createUIMessageStreamResponse({ stream, headers: { "Cache-Control": "no-store" } });
}
