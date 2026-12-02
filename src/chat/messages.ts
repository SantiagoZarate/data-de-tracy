import type { UIMessage } from "ai";
import type { STORY_TYPES, THEMES } from "../story-metadata.ts";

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
