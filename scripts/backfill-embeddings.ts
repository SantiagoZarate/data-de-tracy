import { EMBEDDING_MODEL, getSearchGateway } from "../src/chat/gateway.ts";
import { createDb } from "../src/db/index.ts";
import { indexStoryEmbeddings } from "../src/db/story-embeddings.ts";

const args = process.argv.slice(2);
const force = args.length === 1 && args[0] === "--force";
if (args.length > 0 && !force) {
  console.error("Uso: pnpm backfill-embeddings [--force]");
  process.exit(1);
}

const model = getSearchGateway()?.embeddingModel(EMBEDDING_MODEL);
if (!model) {
  console.error("Falta AI_GATEWAY_API_KEY (o GATEWAY_API_KEY) en .env.local");
  process.exit(1);
}

const db = createDb(
  process.env.TURSO_DATABASE_URL ?? "file:.datos/local.db",
  process.env.TURSO_AUTH_TOKEN,
);

try {
  const stories = await db.query.stories.findMany({
    columns: { id: true },
    orderBy: { id: "asc" },
  });
  let checked = 0;
  for (const { id } of stories) {
    try {
      await indexStoryEmbeddings(db, id, model, force);
      checked++;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Historia #${id}: ${message}`);
      process.exitCode = 1;
      break;
    }
  }
  console.log(`Embeddings revisados: ${checked} de ${stories.length} Historias.`);
} finally {
  db.$client.close();
}
