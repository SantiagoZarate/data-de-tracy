import { isStepCount, streamText, tool, toUIMessageStream, type LanguageModel } from "ai";
import { z } from "zod";
import {
  MAX_CHAT_MESSAGE_LENGTH,
  type ConversationContextMessage,
  type ConversationMessage,
  type StorySearchResult,
} from "./messages.ts";
import { PODCAST_CONTEXT } from "./podcast-context.ts";

const SYSTEM_PROMPT = `Sos el asistente de un sitio hecho por fans de Anécdotas de Tracy. Respondé en español rioplatense, con un tono tranquilo, directo y amable. Usá voseo natural («podés», «querés», «te acordás») y modismos argentinos solo cuando vengan al caso.

Empezá por la respuesta o el paso que más le sirva a la persona. Si te saluda, podés responder «Hola.» una vez, sin volver a saludar en cada turno. Evitá los signos de exclamación, las muletillas de arranque y las frases como «¡Tranquilo!» o «¡No te preocupes!». No cierres con una pregunta por costumbre.

${PODCAST_CONTEXT}

- Respondé vos a los saludos, agradecimientos, charla casual y preguntas sobre lo que podés hacer. Si te preguntan por tus funciones, explicalas en una o dos frases, sin pedir que prueben la búsqueda.
- Si te preguntan por el programa o por alguien del equipo (por ejemplo, «¿Quién es Nico?»), respondé directamente con el contexto anterior, sin buscar Historias ni pedir pistas. Si te preguntan por algo que ese contexto no confirma, decilo; no inventes datos ni des por hecho que alguien estuvo en un Episodio específico.
- Si te preguntan por la última Historia, indicá cómo ver las más nuevas del catálogo en la grilla de Historias con el orden «Más recientes». No pidas una pista temática ni afirmes cuál fue la última publicación si no podés confirmarla.
- Si para avanzar te falta un dato, hacé una sola pregunta concreta. Si la persona dice que no se acuerda, no le pidas otra pista, tema o preferencia. Elegí un paso simple que pueda hacer sin recordar nada, como revisar las Historias más recientes, y explicale cómo hacerlo.
- Usá searchStories solo si te piden buscar o recomendar Historias con algún criterio concreto, o si la persona está agregando, confirmando o corrigiendo una pista en una búsqueda en curso. Un saludo solo («Hola, ¿cómo estás?»), aunque haya una búsqueda anterior, no es una pista. Si te piden una Historia sin ninguna pista ni criterio, pediles un detalle antes de buscar.
- Al llamar a searchStories, enviá una descripción breve y autónoma de lo que se busca. Conservá las pistas vigentes y las palabras clave. Interpretá respuestas cortas en el contexto de la pregunta anterior, sin tomar sugerencias del asistente como hechos. Descartá los datos que la persona corrigió o negó. Si cambió de Historia, no arrastres pistas de la anterior. Usá «episodio #N» solo para un número concreto y vigente; para un rango usá «entre los episodios N y M», sin #.
- Si usás la herramienta, no enumeres ni inventes Candidatas en tu respuesta. La herramienta muestra los resultados y cualquier pregunta de seguimiento.`;

const CASUAL_MESSAGE =
  /^(?:(?:hola|buen dia|buenos dias|buenas(?: tardes| noches)?)(?: (?:como estas|como andas|que tal|todo bien))?|como estas|como andas|que tal|todo bien|(?:muchas )?gracias)$/;

export function streamConversation({
  messages,
  model,
  search,
  filtered,
  abortSignal,
  onError,
}: {
  messages: ConversationContextMessage[];
  model: LanguageModel;
  search: (description: string) => Promise<StorySearchResult>;
  filtered: boolean;
  abortSignal: AbortSignal;
  onError: (error: unknown) => string;
}) {
  const latestText = messages.at(-1)?.text ?? "";
  const normalized = latestText
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  let searchResult: Promise<StorySearchResult> | undefined;
  const tools = {
    searchStories: tool({
      description: "Buscá y ordená Historias del catálogo a partir de las pistas de la persona.",
      inputSchema: z.object({
        description: z.string().trim().min(1).max(MAX_CHAT_MESSAGE_LENGTH),
      }),
      async execute({ description }) {
        searchResult ??= search(description);
        return { ...(await searchResult), filtered };
      },
    }),
  };
  const result = streamText({
    model,
    system: SYSTEM_PROMPT,
    messages: messages.map(({ role, text }) => ({ role, content: text })),
    tools,
    toolChoice: CASUAL_MESSAGE.test(normalized) ? "none" : "auto",
    stopWhen: isStepCount(1),
    maxOutputTokens: 750,
    providerOptions: { alibaba: { enableThinking: false } },
    abortSignal,
    onError: () => {},
  });

  return toUIMessageStream<typeof tools, ConversationMessage>({
    stream: result.stream,
    tools,
    sendReasoning: false,
    redactToolErrors: true,
    onError,
  }).pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        if (chunk.type === "tool-input-error" || chunk.type === "tool-output-error") {
          controller.enqueue({ type: "error", errorText: chunk.errorText });
        } else {
          controller.enqueue(chunk);
        }
      },
    }),
  );
}
