import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { checkBotId } from "botid/server";
import { z } from "zod";
import { EMBEDDING_MODEL, getSearchGateway } from "@/src/chat/gateway.ts";
import { isGatewayBudgetExceeded } from "@/src/chat/gateway-errors.ts";
import { CHAT_ERROR_CODES } from "@/src/chat/http-errors.ts";
import { MAX_CHAT_MESSAGE_LENGTH, type ConversationMessage } from "@/src/chat/messages.ts";
import { checkChatRateLimits } from "@/src/chat/rate-limit.ts";
import { findCandidates } from "@/src/chat/search.ts";
import { db } from "@/src/db/server.ts";
import { STORY_TYPES, THEMES } from "@/src/story-metadata.ts";

const requestSchema = z.object({
  conversationId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  description: z.string().trim().min(1).max(MAX_CHAT_MESSAGE_LENGTH),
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

  const { conversationId, description, filters } = input.data;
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

  const hasFilters = filters?.country || filters?.type || filters?.themes?.length;
  let result;
  try {
    result = await findCandidates({
      db,
      description,
      filters,
      embeddingModel: gateway.embeddingModel(EMBEDDING_MODEL),
      chatModel: gateway("alibaba/qwen3.7-flash"),
      abortSignal: request.signal,
    });
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    if (isGatewayBudgetExceeded(error)) {
      return Response.json({ code: CHAT_ERROR_CODES.budgetExhausted }, { status: 503 });
    }
    console.error("Falló la búsqueda del chatbot:", error instanceof Error ? error.name : "");
    return Response.json({ code: CHAT_ERROR_CODES.temporarilyUnavailable }, { status: 503 });
  }

  const stream = createUIMessageStream<ConversationMessage>({
    execute({ writer }) {
      let text = "Encontré estas Historias que coinciden con tu descripción.";
      if (result.stories.length === 0) {
        text = "No encontré Historias que coincidan con tu descripción.";
      } else if (result.lessLikely) {
        text = "Encontré algunas Historias parecidas, pero ninguna encaja del todo.";
      } else if (result.stories.length === 1) {
        text = "Encontré una Historia que coincide con tu descripción.";
      }
      if (hasFilters) text += " Busqué con los filtros activos de la grilla.";

      writer.write({ type: "start" });
      writer.write({ type: "text-start", id: "reply" });
      writer.write({ type: "text-delta", id: "reply", delta: text });
      writer.write({ type: "text-end", id: "reply" });
      if (result.stories.length > 0) writer.write({ type: "data-candidates", data: result });
      writer.write({ type: "finish" });
    },
    onError(error) {
      if (!request.signal.aborted) {
        console.error("Falló la búsqueda del chatbot:", error instanceof Error ? error.name : "");
      }
      return "No pudimos responder tu mensaje.";
    },
  });
  return createUIMessageStreamResponse({ stream });
}
