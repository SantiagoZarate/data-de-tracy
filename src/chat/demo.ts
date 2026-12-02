import { createUIMessageStream, type ChatTransport } from "ai";
import type { Candidate, ConversationMessage } from "./messages.ts";

export const EXAMPLE_MESSAGE = "Me acuerdo de algo raro que pasó de noche, medio paranormal.";

const SHADOW = {
  title: "Una sombra de tres metros en la casa",
  episodeNumber: 109,
  type: "principal",
  storyCountry: "AR",
  senderCountry: "AR",
  themes: ["Terror", "Paranormal"],
  summary:
    "A los 16 años, un chico de Resistencia vio la silueta de una persona de unos tres metros en la escalera de su casa. A partir de entonces empezó a notar otros fenómenos extraños.",
  reason: "La Historia transcurre en Chaco y la aparición ocurre en una escalera.",
  videoId: "1GbLdiTOqpA",
  startSeconds: 182,
} satisfies Candidate;

const SLEEPWALKER = {
  title: "El sonámbulo de Ilha Grande",
  episodeNumber: 127,
  type: "principal",
  storyCountry: "BR",
  senderCountry: "AR",
  themes: ["Viajes", "Paranormal", "Amistad"],
  summary:
    "Un grupo de amigos pasa horas buscando a Leo en una isla de Brasil. Al final lo encuentran dormido en una cama ajena, sin recordar cómo llegó ahí.",
  reason: "La desaparición ocurre de noche durante un viaje a Brasil.",
  videoId: "XhlPg9jDcxY",
  startSeconds: 58,
} satisfies Candidate;

function demoReply(messages: ConversationMessage[]) {
  const userMessages = messages.filter(({ role }) => role === "user");
  const details = userMessages.map(({ parts }) =>
    parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join(" ")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase(),
  );
  const latest = details.at(-1) ?? "";
  const vague = /\b(paranormal|algo raro)\b/;
  const hasContext = details.slice(0, -1).some((text) => vague.test(text));

  if (/\b(chaco|escalera|sombra)\b/.test(latest) || (hasContext && /\bargentina\b/.test(latest))) {
    return {
      text: "Con ese detalle, la Historia del episodio #109 es la que mejor encaja.",
      stories: [SHADOW],
      lessLikely: false,
    };
  }

  if (
    /\b(ilha grande|sonambulo|posada)\b/.test(latest) ||
    (hasContext && /\bbrasil\b/.test(latest))
  ) {
    return {
      text: "Con ese detalle, la Historia del episodio #127 es la que mejor encaja.",
      stories: [SLEEPWALKER],
      lessLikely: false,
    };
  }

  if (vague.test(latest)) {
    return {
      text: "Hay dos Candidatas, pero ninguna coincide del todo. ¿Te acordás si pasaba en una casa en Argentina o durante un viaje a Brasil?",
      stories: [
        { ...SHADOW, reason: "Hay una aparición inexplicable dentro de una casa." },
        { ...SLEEPWALKER, reason: "Un amigo desaparece de noche en circunstancias extrañas." },
      ],
      lessLikely: true,
    };
  }

  return {
    text: "Esta demo solo tiene dos Historias de ejemplo. Para probar cómo se afina la búsqueda, contame que recordás algo paranormal y después agregá un detalle del lugar.",
    stories: [],
    lessLikely: false,
  };
}

export const demoTransport: ChatTransport<ConversationMessage> = {
  async sendMessages({ messages, abortSignal }) {
    const { text, stories, lessLikely } = demoReply(messages);
    return createUIMessageStream<ConversationMessage>({
      async execute({ writer }) {
        writer.write({ type: "start" });
        writer.write({ type: "text-start", id: "reply" });
        for (const delta of text.match(/\S+\s*/g) ?? []) {
          await new Promise((resolve) => setTimeout(resolve, 18));
          if (abortSignal?.aborted) {
            writer.write({ type: "abort" });
            return;
          }
          writer.write({ type: "text-delta", id: "reply", delta });
        }
        writer.write({ type: "text-end", id: "reply" });
        if (stories.length > 0) {
          writer.write({ type: "data-candidates", data: { stories, lessLikely } });
        }
        writer.write({ type: "finish" });
      },
    });
  },
  async reconnectToStream() {
    return null;
  },
};
