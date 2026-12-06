import { TransitionLink } from "glimm/next";
import { cacheLife } from "next/cache";
import type { Metadata } from "next";
import { getCatalogCounts, listStoryCountsByCountry } from "@/src/db/queries.ts";
import { db } from "@/src/db/server.ts";
import { STORIES_PATH } from "@/src/ui/story-page-url.ts";
import { WorldMap } from "@/src/ui/world-map.tsx";

export const metadata: Metadata = {
  title: "Mapa — Historias del podcast",
  description: "Explorá en el mapa dónde ocurren las Historias del podcast.",
};

async function getCountryCounts() {
  "use cache";
  cacheLife("hours");
  return listStoryCountsByCountry(db);
}

async function getTotalCounts() {
  "use cache";
  cacheLife("hours");
  return getCatalogCounts(db);
}

export default async function MapaPage() {
  const [countries, { storyCount }] = await Promise.all([getCountryCounts(), getTotalCounts()]);
  const locatedCount = countries.reduce((total, { count }) => total + count, 0);
  const withoutCountry = storyCount - locatedCount;

  const locatedSummary = `${locatedCount} ${locatedCount === 1 ? "Historia" : "Historias"} en ${countries.length} ${countries.length === 1 ? "país" : "países"}.`;
  const withoutCountrySummary =
    withoutCountry > 0
      ? ` ${withoutCountry} ${withoutCountry === 1 ? "Historia no tiene país." : "Historias no tienen país."}`
      : "";

  return (
    <main className="page-shell">
      <header className="page-header">
        <h1 className="page-title">Mapa</h1>
      </header>

      {countries.length === 0 ? (
        <p className="metadata">
          Todavía no hay Historias con país.{" "}
          <TransitionLink href={STORIES_PATH} className="text-link">
            Mirá todas las Historias
          </TransitionLink>
          .
        </p>
      ) : (
        <>
          <p className="metadata mb-5">
            {locatedSummary}
            {withoutCountrySummary}
          </p>
          <WorldMap countries={countries} />
        </>
      )}
    </main>
  );
}
