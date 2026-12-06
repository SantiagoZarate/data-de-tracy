import { Button } from "@ui-sdk/react/button";
import { TransitionLink } from "glimm/next";
import { STORIES_PATH } from "@/src/ui/story-page-url.ts";

export default function Home() {
  return (
    <main className="page-shell">
      <header className="page-header">
        <h1 className="page-title">Anecdotas de Tracy</h1>
      </header>

      <div className="max-w-2xl space-y-6">
        <p className="text-lg leading-relaxed">
          El sitio para reencontrar las Historias del podcast a partir de lo que recordás.
        </p>
        <p className="metadata">
          Estamos preparando la portada. Mientras tanto, podés recorrer todas las Historias.
        </p>
        <Button data-variant="solid" render={<TransitionLink href={STORIES_PATH} />}>
          Ver las Historias
        </Button>
      </div>
    </main>
  );
}
