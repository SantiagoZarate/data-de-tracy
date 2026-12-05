import { embedMany, type EmbeddingModel } from "ai";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./index.ts";
import { storyEmbeddings } from "./schema.ts";

const CHUNK_LENGTH = 800;
const CHUNK_OVERLAP = 120;
const WRITE_BATCH_SIZE = 20;

function splitTranscript(transcript: string) {
  const text = transcript.trim().replace(/\s+/gu, " ");
  const chunks: string[] = [];
  let start = 0;

  while (start + CHUNK_LENGTH < text.length) {
    const boundary = text.lastIndexOf(" ", start + CHUNK_LENGTH);
    const end = boundary > start + CHUNK_OVERLAP ? boundary : start + CHUNK_LENGTH;
    chunks.push(text.slice(start, end).trim());
    const nextWord = text.indexOf(" ", end - CHUNK_OVERLAP);
    start = nextWord < 0 ? end : Math.min(end, nextWord + 1);
  }

  if (start < text.length) chunks.push(text.slice(start).trim());
  return chunks;
}

export function vectorSql(values: number[]) {
  if (values.length !== 1536 || values.some((value) => !Number.isFinite(value))) {
    throw new Error("El modelo devolvió un vector inválido.");
  }
  return sql`vector32(${JSON.stringify(values)})`;
}

export async function indexStoryEmbeddings(
  db: Db,
  storyId: number,
  model: EmbeddingModel,
  force = false,
) {
  const storyQuery = {
    columns: { summary: true, transcript: true },
    where: { id: storyId },
  } as const;
  const story = await db.query.stories.findFirst(storyQuery);
  if (!story) return;

  const fragments = splitTranscript(story.transcript ?? "");
  const passages = [story.summary.trim(), ...fragments]
    .map((sourceText, position) => ({ position, sourceText }))
    .filter(({ sourceText }) => sourceText.length > 0);
  const existing = await db
    .select({ position: storyEmbeddings.position, sourceText: storyEmbeddings.sourceText })
    .from(storyEmbeddings)
    .where(eq(storyEmbeddings.storyId, storyId));
  const textByPosition = new Map(
    existing.map(({ position, sourceText }) => [position, sourceText]),
  );
  const positions = new Set(passages.map(({ position }) => position));
  const obsolete = existing.filter(({ position }) => !positions.has(position));
  const pending = force
    ? passages
    : passages.filter(({ position, sourceText }) => textByPosition.get(position) !== sourceText);
  if (pending.length === 0 && obsolete.length === 0) return;

  const { embeddings } = pending.length
    ? await embedMany({ model, values: pending.map(({ sourceText }) => sourceText) })
    : { embeddings: [] };
  if (embeddings.length !== pending.length) {
    throw new Error("El modelo no devolvió un vector por cada fragmento.");
  }
  const rows = pending.map((passage, index) => ({
    ...passage,
    storyId,
    embedding: vectorSql(embeddings[index]),
  }));

  await db.transaction(async (tx) => {
    // Si la ingesta o una Corrección manual cambió la Historia, no se guardan vectores viejos.
    const current = await tx.query.stories.findFirst(storyQuery);
    if (!current || current.summary !== story.summary || current.transcript !== story.transcript) {
      return;
    }
    if (obsolete.length) {
      await tx.delete(storyEmbeddings).where(
        and(
          eq(storyEmbeddings.storyId, storyId),
          inArray(
            storyEmbeddings.position,
            obsolete.map(({ position }) => position),
          ),
        ),
      );
    }
    for (let start = 0; start < rows.length; start += WRITE_BATCH_SIZE) {
      await tx
        .insert(storyEmbeddings)
        .values(rows.slice(start, start + WRITE_BATCH_SIZE))
        .onConflictDoUpdate({
          target: [storyEmbeddings.storyId, storyEmbeddings.position],
          set: { sourceText: sql`excluded.source_text`, embedding: sql`excluded.embedding` },
        });
    }
  });
}
