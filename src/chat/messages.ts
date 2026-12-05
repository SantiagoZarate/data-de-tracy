import type { UIMessage } from "ai";
import type { STORY_TYPES, THEMES } from "../story-metadata.ts";

export const MAX_CHAT_MESSAGE_LENGTH = 1000;
// Alcanza para 20 pistas aunque haya una pregunta entre cada par.
export const MAX_CHAT_CONTEXT_MESSAGES = 39;
export const MAX_CHAT_QUESTION_LENGTH = 180;
export const EXAMPLE_MESSAGE =
  "De vacaciones desapareció un amigo y apareció dormido donde no correspondía.";

export interface ConversationContextMessage {
  role: "user" | "assistant";
  text: string;
}

export interface ClarifyingQuestion {
  text: string;
  choices: string[];
}

export interface Candidate {
  title: string;
  episodeNumber: number;
  type: (typeof STORY_TYPES)[number];
  storyCountry: string | null;
  senderCountry: string | null;
  themes: readonly (typeof THEMES)[number][];
  summary: string;
  reason: string;
  match: "strong" | "weak";
  videoId: string;
  startSeconds: number;
}

export interface StorySearchResult {
  stories: Candidate[];
  question: ClarifyingQuestion | null;
}

export type ConversationMessage = UIMessage<
  never,
  never,
  {
    searchStories: {
      input: { description: string };
      output: StorySearchResult & { filtered: boolean };
    };
  }
>;

export function getMessageText(message: ConversationMessage) {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n\n")
    .trim();
}

export function getStorySearchResult(message: ConversationMessage) {
  const part = message.parts.find(
    (part) => part.type === "tool-searchStories" && part.state === "output-available",
  );
  return part?.output;
}

export function getConversationContext(
  messages: readonly ConversationMessage[],
): ConversationContextMessage[] {
  return messages
    .flatMap<ConversationContextMessage>((message) => {
      const { role } = message;
      if (role === "system") return [];
      let text = getMessageText(message);
      if (role === "assistant") {
        const result = getStorySearchResult(message);
        const titles = result?.stories.map(
          ({ title, episodeNumber }) => `${title} (#${episodeNumber})`,
        );
        const shown = titles?.length ? `Candidatas mostradas: ${titles.join("; ")}.` : "";
        text = [result?.question?.text, text, shown]
          .filter(Boolean)
          .join("\n\n")
          .slice(0, MAX_CHAT_MESSAGE_LENGTH)
          .trim();
      }
      return text ? [{ role, text }] : [];
    })
    .slice(-MAX_CHAT_CONTEXT_MESSAGES);
}
