import type { UIMessage } from "ai";
import type { STORY_TYPES, THEMES } from "../story-metadata.ts";

export const MAX_CHAT_MESSAGE_LENGTH = 1000;
export const EXAMPLE_MESSAGE =
  "De vacaciones desapareció un amigo y apareció dormido donde no correspondía.";

export interface Candidate {
  title: string;
  episodeNumber: number;
  type: (typeof STORY_TYPES)[number];
  storyCountry: string | null;
  senderCountry: string | null;
  themes: readonly (typeof THEMES)[number][];
  summary: string;
  reason: string;
  videoId: string;
  startSeconds: number;
}

export type ConversationMessage = UIMessage<
  never,
  { candidates: { stories: Candidate[]; lessLikely: boolean } }
>;
