import assert from "node:assert/strict";
import { test } from "node:test";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { streamConversation } from "./conversation.ts";

type ModelChunk =
  Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"] extends ReadableStream<infer Chunk>
    ? Chunk
    : never;

function mockReply(finishReason: "stop" | "tool-calls", ...chunks: ModelChunk[]) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: null,
        chunkDelayInMs: null,
        chunks: [
          { type: "stream-start", warnings: [] },
          ...chunks,
          {
            type: "finish",
            finishReason: { unified: finishReason, raw: undefined },
            usage: {
              inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: 10, text: 10, reasoning: undefined },
            },
          },
        ],
      }),
    }),
  });
}

test("saluda sin buscar Historias y transmite el texto en fragmentos", async () => {
  const model = mockReply(
    "stop",
    { type: "text-start", id: "texto" },
    { type: "text-delta", id: "texto", delta: "¡Hola!" },
    { type: "text-delta", id: "texto", delta: " ¿Cómo andás?" },
    { type: "text-end", id: "texto" },
  );
  const chunks = await Array.fromAsync(
    streamConversation({
      messages: [{ role: "user", text: "Hola como estas" }],
      model,
      search: async () => assert.fail("Un saludo no debería ejecutar la búsqueda."),
      filtered: false,
      abortSignal: new AbortController().signal,
      onError: () => "error",
    }),
  );

  assert.equal(model.doStreamCalls[0].toolChoice?.type, "none");
  assert.deepEqual(
    chunks.flatMap((chunk) => (chunk.type === "text-delta" ? [chunk.delta] : [])),
    ["¡Hola!", " ¿Cómo andás?"],
  );
  assert.ok(chunks.every(({ type }) => !type.startsWith("tool-") && type !== "error"));
});

test("entrega el resultado de la herramienta para una pista que refina la búsqueda", async () => {
  const description = "Pista: pasillo oscuro en México, episodio #101";
  const model = mockReply("tool-calls", {
    type: "tool-call",
    toolCallId: "busqueda-1",
    toolName: "searchStories",
    input: JSON.stringify({ description }),
  });
  const question = { text: "¿Te acordás de qué pasó al comienzo?", choices: [] };
  const chunks = await Array.fromAsync(
    streamConversation({
      messages: [
        { role: "user", text: "Pasillo oscuro, creo que era el episodio #100" },
        { role: "assistant", text: "¿En qué país ocurrió?" },
        { role: "user", text: "México. En realidad era el episodio #101." },
      ],
      model,
      search: async (query) => {
        assert.equal(query, description);
        return { stories: [], question };
      },
      filtered: true,
      abortSignal: new AbortController().signal,
      onError: () => "error",
    }),
  );

  assert.equal(model.doStreamCalls.length, 1);
  assert.match(JSON.stringify(model.doStreamCalls[0].prompt), /¿En qué país ocurrió\?/);
  assert.deepEqual(chunks.find((chunk) => chunk.type === "tool-output-available")?.output, {
    stories: [],
    question,
    filtered: true,
  });
});

test("un fallo de la herramienta se transmite como error del chat", async () => {
  const model = mockReply("tool-calls", {
    type: "tool-call",
    toolCallId: "busqueda-1",
    toolName: "searchStories",
    input: JSON.stringify({ description: "El pasillo a oscuras" }),
  });
  const chunks = await Array.fromAsync(
    streamConversation({
      messages: [{ role: "user", text: "El pasillo a oscuras" }],
      model,
      search: async () => {
        throw new Error("Detalle privado del proveedor");
      },
      filtered: false,
      abortSignal: new AbortController().signal,
      onError: () => "No pudimos responder.",
    }),
  );

  assert.deepEqual(
    chunks.find((chunk) => chunk.type === "error"),
    {
      type: "error",
      errorText: "No pudimos responder.",
    },
  );
  assert.doesNotMatch(JSON.stringify(chunks), /Detalle privado/);
});
