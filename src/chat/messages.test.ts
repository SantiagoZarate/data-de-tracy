import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getConversationContext,
  MAX_CHAT_CONTEXT_MESSAGES,
  type ConversationMessage,
} from "./messages.ts";

test("envía las pistas y la pregunta que da contexto a la respuesta breve", () => {
  const messages: ConversationMessage[] = [
    { role: "user", id: "1", parts: [{ type: "text", text: "Un pasillo oscuro." }] },
    {
      role: "assistant",
      id: "2",
      parts: [
        {
          type: "tool-searchStories",
          toolCallId: "busqueda-1",
          state: "output-available",
          input: { description: "Un pasillo oscuro." },
          output: {
            stories: [],
            question: { text: "¿En qué país ocurrió?", choices: ["México"] },
            filtered: false,
          },
        },
      ],
    },
    { role: "user", id: "3", parts: [{ type: "text", text: "México" }] },
  ];
  assert.deepEqual(getConversationContext(messages), [
    { role: "user", text: "Un pasillo oscuro." },
    { role: "assistant", text: "¿En qué país ocurrió?" },
    { role: "user", text: "México" },
  ]);
});

test("conserva las respuestas conversacionales del asistente", () => {
  assert.deepEqual(
    getConversationContext([
      { role: "user", id: "1", parts: [{ type: "text", text: "Hola" }] },
      { role: "assistant", id: "2", parts: [{ type: "text", text: "¡Hola! ¿Cómo andás?" }] },
    ]),
    [
      { role: "user", text: "Hola" },
      { role: "assistant", text: "¡Hola! ¿Cómo andás?" },
    ],
  );
});

test("limita el contexto enviado y conserva la pista más reciente", () => {
  const messages = Array.from(
    { length: MAX_CHAT_CONTEXT_MESSAGES + 1 },
    (_, index): ConversationMessage => ({
      role: "user",
      id: String(index),
      parts: [{ type: "text", text: `Pista ${index}` }],
    }),
  );
  const context = getConversationContext(messages);
  assert.equal(context.length, MAX_CHAT_CONTEXT_MESSAGES);
  assert.equal(context[0].text, "Pista 1");
  assert.equal(context.at(-1)?.text, `Pista ${MAX_CHAT_CONTEXT_MESSAGES}`);
});
