import assert from "node:assert/strict";
import { test } from "node:test";
import { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";
import { eq } from "drizzle-orm";
import { searchStories } from "../db/queries.ts";
import { saveEpisode, type ProcessedEpisode } from "../db/save-episode.ts";
import { stories, storyEmbeddings } from "../db/schema.ts";
import { indexStoryEmbeddings } from "../db/story-embeddings.ts";
import { createTestDb } from "../db/test-db.ts";
import { findCandidates } from "./search.ts";

const matchingVector = [1, ...Array<number>(1535).fill(0)];
const otherVector = [0, ...matchingVector.slice(0, -1)];

function mockEmbeddings() {
  return new MockEmbeddingModelV4({
    doEmbed: async ({ values }) => ({
      embeddings: values.map((text) =>
        /\b(?:pasillo|encierro)\b/i.test(text) ? matchingVector : otherVector,
      ),
      warnings: [],
    }),
  });
}

function mockChat(...outputs: object[]) {
  return new MockLanguageModelV4({
    doGenerate: outputs.map((output) => ({
      content: [{ type: "text", text: JSON.stringify(output) }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 20, text: 20, reasoning: undefined },
      },
      warnings: [],
    })),
  });
}

const episode: ProcessedEpisode = {
  status: "processed",
  videoId: "muestra0123",
  number: 100,
  title: "Un Episodio",
  needsTitleReview: false,
  stories: [
    {
      type: "principal",
      title: "Oscuridad en el pasillo",
      summary: "Los vecinos se quedaron sin luz.",
      startSeconds: 42,
      endSeconds: 150,
      storyCountry: "AR",
      senderCountry: "UY",
      themes: ["Terror"],
      transcript: `El pasillo estaba a oscuras. ${"Se fueron de la casa. ".repeat(90)} Texto privado del final.`,
    },
    {
      type: "bonus",
      title: "Las llaves",
      summary: "Hubo un encierro.",
      startSeconds: 170,
      endSeconds: 220,
      storyCountry: "MX",
      senderCountry: "AR",
      themes: ["Bizarro"],
      transcript: " Un  encierro muy breve. ",
    },
  ],
};

test("fusiona FTS y vectores, aplica filtros y devuelve solo Candidatas del catálogo", async (t) => {
  const { db, close } = await createTestDb();
  t.after(close);
  const embeddingModel = mockEmbeddings();
  await saveEpisode(db, episode, embeddingModel);
  await saveEpisode(db, {
    ...episode,
    videoId: "muestra0456",
    number: 101,
    stories: [{ ...episode.stories[0], title: "Otro pasillo", transcript: undefined }],
  });

  const combined = await searchStories(db, "Pasillo", matchingVector);
  assert.deepEqual(
    combined.map(({ title }) => title),
    ["Oscuridad en el pasillo", "Otro pasillo", "Las llaves"],
  );
  assert.equal(combined[2].excerpt, null);
  assert.deepEqual(
    (await searchStories(db, "Pasillo del #100", matchingVector)).map(
      ({ episode }) => episode.number,
    ),
    [100, 100],
  );

  const chatModel = mockChat({
    candidates: [
      { id: combined[2].id, match: "strong", reason: "No cumple los filtros." },
      { id: combined[0].id, match: "strong", reason: "El pasillo estaba a oscuras." },
      { id: combined[0].id, match: "strong", reason: "Duplicada." },
    ],
    question: null,
  });
  const result = await findCandidates({
    db,
    description: "Pasillo del episodio #100",
    filters: { country: "AR", type: "principal", themes: ["Terror"] },
    embeddingModel,
    chatModel,
    abortSignal: new AbortController().signal,
  });
  assert.deepEqual(result, {
    question: null,
    stories: [
      {
        episodeNumber: 100,
        title: episode.stories[0].title,
        type: "principal",
        storyCountry: "AR",
        senderCountry: "UY",
        themes: ["Terror"],
        summary: episode.stories[0].summary,
        startSeconds: 42,
        videoId: episode.videoId,
        match: "strong",
        reason: "El pasillo estaba a oscuras.",
      },
    ],
  });
  const modelInput = JSON.stringify(chatModel.doGenerateCalls[0].prompt);
  assert.match(modelInput, /El pasillo estaba a oscuras/);
  assert.doesNotMatch(modelInput, /Texto privado del final|encierro|Otro pasillo/);
});

test("busca con las pistas corregidas y mantiene la pregunta anterior para el ranking", async (t) => {
  const { db, close } = await createTestDb();
  t.after(close);
  const embeddingModel = mockEmbeddings();
  await saveEpisode(db, episode, embeddingModel);
  await saveEpisode(
    db,
    {
      ...episode,
      videoId: "muestra0456",
      number: 101,
      stories: [{ ...episode.stories[0], title: "Pasillo en México", storyCountry: "MX" }],
    },
    embeddingModel,
  );
  const [corrected] = await searchStories(db, "Pasillo del episodio #101", matchingVector);
  const description = "Pasillo a oscuras en México, episodio #101";
  const question = "¿En qué país ocurría la Historia?";
  const chatModel = mockChat({
    candidates: [{ id: corrected.id, match: "strong", reason: "El pasillo estaba a oscuras." }],
    question: null,
  });
  const result = await findCandidates({
    db,
    description,
    history: [
      { role: "user", text: "Un pasillo a oscuras en el episodio #100" },
      { role: "assistant", text: question },
    ],
    embeddingModel,
    chatModel,
    abortSignal: new AbortController().signal,
  });

  assert.deepEqual(embeddingModel.doEmbedCalls.at(-1)?.values, [description]);
  assert.deepEqual(
    result.stories.map(({ episodeNumber }) => episodeNumber),
    [101],
  );
  assert.equal(result.question, null);
  const [ranking] = chatModel.doGenerateCalls.map(({ prompt }) => JSON.stringify(prompt));
  assert.ok(ranking.includes(question));
  assert.match(ranking, /Pasillo en México/);
  assert.doesNotMatch(ranking, /#100|Oscuridad en el pasillo/);
});

test("ordena hasta cinco Candidatas con las fuertes primero y permite repreguntar", async (t) => {
  const { db, close } = await createTestDb();
  t.after(close);
  await saveEpisode(db, {
    ...episode,
    stories: Array.from({ length: 5 }, (_, index) => ({
      ...episode.stories[0],
      title: `Pasillo ${index + 1}`,
      startSeconds: index * 100,
      endSeconds: index * 100 + 50,
    })),
  });
  const retrieved = await searchStories(db, "pasillo", undefined);
  const ranked = retrieved.map(({ id }, index) => ({
    id,
    match: index % 2 === 0 ? "weak" : "strong",
    reason: "Hay un pasillo.",
  }));
  const question = { text: "¿Qué pasó en el pasillo?", choices: [] };
  const result = await findCandidates({
    db,
    description: "Un pasillo",
    embeddingModel: mockEmbeddings(),
    chatModel: mockChat({ candidates: ranked, question }),
    abortSignal: new AbortController().signal,
  });

  assert.deepEqual(
    result.stories.map(({ title }) => title),
    [1, 3, 0, 2, 4].map((index) => retrieved[index].title),
  );
  assert.deepEqual(result.question, question);
});

test("repregunta cuando solo hay coincidencias débiles o no hay Candidatas", async (t) => {
  const { db, close } = await createTestDb();
  t.after(close);
  await saveEpisode(db, episode);
  const retrieved = await searchStories(db, "pasillo encierro", undefined);
  const question = { text: "¿Era una Historia de terror?", choices: ["Sí", "No"] };
  const weak = await findCandidates({
    db,
    description: "Pasillo y encierro",
    embeddingModel: mockEmbeddings(),
    chatModel: mockChat({
      candidates: retrieved.map(({ id }) => ({
        id,
        match: "weak",
        reason: "Coincidencia parcial.",
      })),
      question,
    }),
    abortSignal: new AbortController().signal,
  });
  assert.deepEqual(
    weak.stories.map(({ match }) => match),
    ["weak", "weak"],
  );
  assert.deepEqual(weak.question, question);

  const emptyChatModel = mockChat();
  const empty = await findCandidates({
    db,
    description: "Pasillo en el episodio #444",
    embeddingModel: mockEmbeddings(),
    chatModel: emptyChatModel,
    abortSignal: new AbortController().signal,
  });
  assert.deepEqual(empty.stories, []);
  assert.ok(empty.question?.text);
  assert.equal(emptyChatModel.doGenerateCalls.length, 0);
});

test("una corrección manual invalida el vector del resumen y el backfill lo repone", async (t) => {
  const { db, close } = await createTestDb();
  t.after(close);
  const model = mockEmbeddings();
  await saveEpisode(db, episode, model);
  const [story] = await db.select({ id: stories.id }).from(stories).orderBy(stories.id);
  const readPassages = () =>
    db
      .select({ position: storyEmbeddings.position, text: storyEmbeddings.sourceText })
      .from(storyEmbeddings)
      .where(eq(storyEmbeddings.storyId, story.id))
      .orderBy(storyEmbeddings.position);
  const [summary, ...fragments] = await readPassages();
  assert.equal(summary.position, 0);
  assert.ok(fragments.length > 1);
  await db.update(stories).set({ summary: "Resumen corregido" }).where(eq(stories.id, story.id));
  assert.deepEqual(await readPassages(), fragments);

  await indexStoryEmbeddings(db, story.id, model);
  assert.deepEqual(await readPassages(), [
    { position: 0, text: "Resumen corregido" },
    ...fragments,
  ]);
  assert.deepEqual(model.doEmbedCalls.at(-1)?.values, ["Resumen corregido"]);
});
