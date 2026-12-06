import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  EmptyFilter,
  eq,
  exists,
  inArray,
  isNotNull,
  sql,
} from "drizzle-orm";
import { MAX_STORY_QUERY_LENGTH, type StoryFilters, type StorySort } from "../story-metadata.ts";
import type { Db } from "./index.ts";
import { episodes, stories, storyEmbeddings, storyThemes } from "./schema.ts";
import { vectorSql } from "./story-embeddings.ts";

const publicStoryFields = {
  columns: {
    id: true,
    type: true,
    startSeconds: true,
    title: true,
    summary: true,
    storyCountry: true,
    senderCountry: true,
  },
  with: {
    episode: { columns: { number: true, videoId: true } },
    themes: { columns: { theme: true } },
  },
} as const;

function storySearchWhere(story: typeof stories, query: string | undefined) {
  const text = query?.trim().slice(0, MAX_STORY_QUERY_LENGTH);
  if (!text) return;

  const words = text.normalize("NFC").match(/[\p{L}\p{N}]+/gu);
  if (!words) return sql`0`;

  const match = words.map((word) => `"${word}"*`).join(" AND ");
  return inArray(story.id, sql`(select rowid from stories_fts where stories_fts match ${match})`);
}

function storyFilterWhere(
  db: Db,
  story: typeof stories,
  { query, country, themes, type }: StoryFilters,
) {
  return and(
    storySearchWhere(story, query),
    country ? eq(story.storyCountry, country) : undefined,
    type ? eq(story.type, type) : undefined,
    themes?.length
      ? exists(
          db
            .select({ storyId: storyThemes.storyId })
            .from(storyThemes)
            .where(and(eq(storyThemes.storyId, story.id), inArray(storyThemes.theme, themes))),
        )
      : undefined,
  );
}

export async function getCatalogCounts(db: Db, filters: StoryFilters = {}) {
  const where = storyFilterWhere(db, stories, filters);
  if (where) {
    const [counts] = await db
      .select({ storyCount: count(), episodeCount: countDistinct(stories.episodeVideoId) })
      .from(stories)
      .where(where);
    return counts;
  }

  const [storyCount, episodeCount] = await Promise.all([db.$count(stories), db.$count(episodes)]);
  return { storyCount, episodeCount };
}

export async function listStoryCountries(db: Db) {
  const rows = await db
    .selectDistinct({ country: stories.storyCountry })
    .from(stories)
    .where(isNotNull(stories.storyCountry));
  return rows
    .map(({ country }) => country)
    .filter((country): country is string => country !== null && /^[A-Z]{2}$/.test(country));
}

export async function listStoryCountsByCountry(db: Db) {
  const rows = await db
    .select({ country: stories.storyCountry, count: count() })
    .from(stories)
    .where(isNotNull(stories.storyCountry))
    .groupBy(stories.storyCountry)
    .orderBy(desc(count()), asc(stories.storyCountry));
  return rows.flatMap(({ country, count }) =>
    country !== null && /^[A-Z]{2}$/.test(country) ? [{ country, count }] : [],
  );
}

export function listStoriesPage(
  db: Db,
  page: number,
  pageSize: number,
  filters: StoryFilters = {},
  sort: StorySort = "recientes",
) {
  return db.query.stories.findMany({
    ...publicStoryFields,
    where: { RAW: (story) => storyFilterWhere(db, story, filters) ?? EmptyFilter },
    orderBy: {
      episode: { number: sort === "antiguas" ? "asc" : "desc" },
      episodeVideoId: "asc",
      position: "asc",
    },
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
}

export function getStoryById(db: Db, id: number) {
  return db.query.stories.findFirst({
    ...publicStoryFields,
    where: { id },
  });
}

export type CatalogStory = Awaited<ReturnType<typeof listStoriesPage>>[number];

export function listStoriesWithSharedThemes(db: Db, story: CatalogStory) {
  const themes = story.themes.map(({ theme }) => theme);
  if (themes.length === 0) return [];

  return db.query.stories.findMany({
    columns: { id: true, title: true, type: true },
    with: { episode: { columns: { number: true, videoId: true } } },
    where: { id: { ne: story.id }, themes: { theme: { in: themes } } },
    orderBy: { episode: { number: "desc" }, episodeVideoId: "asc", position: "asc" },
    limit: 6,
  });
}

const SEARCH_LIMIT = 20;
const RRF_OFFSET = 60;
const COMMON_WORDS = new Set(
  "algo al con como cuando del donde el era esa ese eso estaba fue habia hace hacia la las lo los mas me muy para pero por porque que recuerdo se sin sobre son sus tambien tiene una uno unos".split(
    " ",
  ),
);

function chatSearchMatch(description: string) {
  const text = description.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const words = text.match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  return [...new Set(words)]
    .filter((word) => !COMMON_WORDS.has(word))
    .map((word) => `"${word}"*`)
    .join(" OR ");
}

export type ChatStoryFilters = Omit<StoryFilters, "query">;

export async function hasStoryEmbeddings(db: Db) {
  const rows = await db.select({ id: storyEmbeddings.storyId }).from(storyEmbeddings).limit(1);
  return rows.length > 0;
}

export async function searchStories(
  db: Db,
  description: string,
  embedding: number[] | undefined,
  filters: ChatStoryFilters = {},
) {
  const episodeNumbers = new Set(
    Array.from(description.matchAll(/(?:\bepisodio\s+#?\s*|#\s*)(\d{1,6})\b/gi), ([, number]) =>
      Number(number),
    ),
  );
  const [episodeNumber] = episodeNumbers;
  const searchWhere = (story: typeof stories) =>
    and(
      storyFilterWhere(db, story, filters),
      episodeNumbers.size === 1
        ? inArray(
            story.episodeVideoId,
            db
              .select({ videoId: episodes.videoId })
              .from(episodes)
              .where(eq(episodes.number, episodeNumber)),
          )
        : undefined,
    ) ?? sql`1`;
  const where = searchWhere(stories);
  const match = chatSearchMatch(description);
  const [lexical, semantic] = await Promise.all([
    match
      ? db.all<{ storyId: number; excerpt: string | null }>(sql`
          select ${stories.id} as storyId,
            case when length(${stories.transcript}) > 600
              then substr(snippet(stories_fts, 2, '', '', '…', 40), 1, 600)
            end as excerpt
          from stories_fts join ${stories} on stories_fts.rowid = ${stories.id}
          where stories_fts match ${match} and ${where}
          order by bm25(stories_fts, 5, 2, 1), ${stories.id}
          limit ${SEARCH_LIMIT}
        `)
      : [],
    embedding
      ? db.all<{ storyId: number; excerpt: string | null }>(sql`
          with distances as (
            select ${stories.id} as storyId,
              ${storyEmbeddings.position} as position,
              vector_distance_cos(${storyEmbeddings.embedding}, ${vectorSql(embedding)}) as distance,
              case when ${storyEmbeddings.position} > 0 and exists (
                select 1 from story_embeddings as fragments
                where fragments.story_id = ${stories.id} and fragments.position > 1
              )
                then ${storyEmbeddings.sourceText} end as excerpt
            from ${storyEmbeddings} join ${stories} on ${stories.id} = ${storyEmbeddings.storyId}
            where ${where}
          ), ranked as (
            select *, row_number() over (partition by storyId order by distance, position) as rank
            from distances
          )
          select storyId, excerpt from ranked where rank = 1
          order by distance, storyId
          limit ${SEARCH_LIMIT}
        `)
      : [],
  ]);

  const scores = new Map<number, number>();
  for (const ranking of [lexical, semantic]) {
    ranking.forEach(({ storyId }, index) => {
      scores.set(storyId, (scores.get(storyId) ?? 0) + 1 / (RRF_OFFSET + index + 1));
    });
  }
  const ids = [...scores.entries()]
    .sort(
      ([leftId, leftScore], [rightId, rightScore]) => rightScore - leftScore || leftId - rightId,
    )
    .slice(0, SEARCH_LIMIT)
    .map(([id]) => id);
  if (!ids.length) return [];

  const results = await db.query.stories.findMany({
    ...publicStoryFields,
    where: { id: { in: ids }, RAW: searchWhere },
  });
  const storiesById = new Map(results.map((story) => [story.id, story]));
  const excerpts = new Map<number, string>();
  for (const { storyId, excerpt } of [...lexical, ...semantic]) {
    if (excerpt) excerpts.set(storyId, excerpt);
  }
  return ids.flatMap((id) => {
    const story = storiesById.get(id);
    return story ? [{ ...story, excerpt: excerpts.get(id) ?? null }] : [];
  });
}
