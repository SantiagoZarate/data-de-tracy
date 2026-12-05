import assert from "node:assert/strict";
import test from "node:test";
import { CHAT_ERROR_CODES, getChatFeedback } from "./http-errors.ts";

test("muestra una salida a la grilla cuando se agota el presupuesto", () => {
  const feedback = getChatFeedback(
    new Error(JSON.stringify({ code: CHAT_ERROR_CODES.budgetExhausted })),
  );

  assert.deepEqual(feedback, {
    message: "El chatbot alcanzó el límite de uso del mes. Podés seguir explorando las Historias.",
    action: "grid",
    retryable: false,
  });
});

test("permite iniciar otra Conversación al llegar al límite", () => {
  const feedback = getChatFeedback(
    new Error(JSON.stringify({ code: CHAT_ERROR_CODES.conversationRateLimited })),
  );

  assert.equal(feedback?.action, "new-conversation");
});

test("no muestra detalles internos de errores desconocidos", () => {
  const feedback = getChatFeedback(new Error("internal error with secret"));

  assert.equal(feedback?.message, "No pudimos responder tu mensaje.");
});
