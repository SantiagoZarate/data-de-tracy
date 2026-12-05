import type { Ref } from "react";
import { StoryConversation } from "./story-conversation.tsx";

export function StoryChatPanel({ ref, onClose }: { ref: Ref<HTMLElement>; onClose: () => void }) {
  return (
    <aside
      ref={ref}
      id="story-chat-panel"
      aria-label="Chatbot para reencontrar una Historia"
      tabIndex={-1}
      className="story-chat-panel flex flex-col border-b bg-card outline-none lg:border-b-0 lg:border-l"
    >
      <StoryConversation onClose={onClose} />
    </aside>
  );
}
