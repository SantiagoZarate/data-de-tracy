import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { z } from "zod";
import { EMBEDDING_MODEL, getSearchGateway } from "@/src/chat/gateway.ts";
import { MAX_CHAT_MESSAGE_LENGTH, type ConversationMessage } from "@/src/chat/messages.ts";
import { findCandidates } from "@/src/chat/search.ts";
import { db } from "@/src/db/server.ts";
import { STORY_TYPES, THEMES } from "@/src/story-metadata.ts";

const requestSchema = z.object({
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
  const input = requestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return new Response("La búsqueda no es válida.", { status: 400 });
  }

  const gateway = getSearchGateway();
  if (!gateway) {
    return new Response("La búsqueda por chatbot no está disponible.", { status: 503 });
  }

  const { description, filters } = input.data;
  const hasFilters = filters?.country || filters?.type || filters?.themes?.length;
  const stream = createUIMessageStream<ConversationMessage>({
    async execute({ writer }) {
      const result = await findCandidates({
        db,
        description,
        filters,
        embeddingModel: gateway.embeddingModel(EMBEDDING_MODEL),
        chatModel: gateway("alibaba/qwen3.7-flash"),
        abortSignal: request.signal,
      });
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
