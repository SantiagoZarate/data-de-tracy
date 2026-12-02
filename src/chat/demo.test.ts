import assert from "node:assert/strict";
import { test } from "node:test";
import { readUIMessageStream } from "ai";
import { demoTransport, EXAMPLE_MESSAGE } from "./demo.ts";
import type { ConversationMessage } from "./messages.ts";

async function reply(...texts: string[]) {
  const stream = await demoTransport.sendMessages({
    messages: texts.map((text, index) => ({
      id: String(index),
      role: "user",
      parts: [{ type: "text", text }],
    })),
    trigger: "submit-message",
    chatId: "demo",
    messageId: undefined,
    abortSignal: undefined,
  });
  const updates = await Array.fromAsync(readUIMessageStream<ConversationMessage>({ stream }));
  const parts = updates.at(-1)?.parts ?? [];
  return {
    text: parts.find((part) => part.type === "text")?.text,
    candidates: parts.find((part) => part.type === "data-candidates")?.data,
  };
}

test("la demo sugiere Candidatas débiles y usa la pista siguiente en contexto", async () => {
  const [initial, refined, unrelated] = await Promise.all([
    reply(EXAMPLE_MESSAGE),
    reply(EXAMPLE_MESSAGE, "Brasil"),
    reply("Brasil"),
  ]);

  assert.match(initial.text ?? "", /¿Te acordás/);
  assert.equal(initial.candidates?.lessLikely, true);
  assert.deepEqual(
    initial.candidates.stories.map(({ episodeNumber }) => episodeNumber),
    [109, 127],
  );
  assert.equal(refined.candidates?.lessLikely, false);
  assert.deepEqual(
    refined.candidates.stories.map(({ episodeNumber }) => episodeNumber),
    [127],
  );
  assert.equal(unrelated.candidates, undefined);
});
