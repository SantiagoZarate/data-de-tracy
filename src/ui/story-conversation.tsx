"use client";

import { useChat } from "@ai-sdk/react";
import { Markdown } from "@pierre/words/react";
import { Button } from "@ui-sdk/react/button";
import { DefaultChatTransport } from "ai";
import { TransitionLink } from "glimm/next";
import { ArrowDownIcon, ArrowUpIcon, MessageCircleIcon } from "lucide-react";
import { useRef, useState, type SubmitEvent } from "react";
import { getChatFeedback } from "@/src/chat/http-errors.ts";
import {
  EXAMPLE_MESSAGE,
  MAX_CHAT_MESSAGE_LENGTH,
  getConversationContext,
  getMessageText,
  getStorySearchResult,
  type Candidate,
  type ClarifyingQuestion,
  type ConversationMessage,
} from "@/src/chat/messages.ts";
import type { StoryFilters } from "@/src/story-metadata.ts";
import { countryNames } from "./country-flag.tsx";
import { Bubble, BubbleContent } from "./shadcn/bubble.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "./shadcn/input-group.tsx";
import { Message, MessageContent, MessageHeader } from "./shadcn/message.tsx";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "./shadcn/message-scroller.tsx";
import { STORIES_PATH, parseStoryFilters } from "./story-page-url.ts";
import { storyYoutubeUrl } from "./story-youtube-url.ts";

const transport = new DefaultChatTransport<ConversationMessage>({
  api: "/api/conversacion",
  prepareSendMessagesRequest({ id, messages, body }) {
    return { body: { ...body, conversationId: id, messages: getConversationContext(messages) } };
  },
});

export function StoryConversation({ onClose }: { onClose: () => void }) {
  const [conversationKey, setConversationKey] = useState(0);
  return (
    <Conversation
      key={conversationKey}
      onClose={onClose}
      onNewConversation={() => setConversationKey((key) => key + 1)}
    />
  );
}

function Conversation({
  onClose,
  onNewConversation,
}: {
  onClose: () => void;
  onNewConversation: () => void;
}) {
  const { messages, sendMessage, regenerate, status, error } = useChat({ transport });
  const [draft, setDraft] = useState("");
  const [gridHref, setGridHref] = useState(STORIES_PATH);
  const filtersRef = useRef<StoryFilters | undefined>(undefined);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";
  const canSend = !busy && draft.trim().length > 0;
  const hasMessages = messages.length > 0;
  const chatFeedback = getChatFeedback(error);
  const lastMessage = messages.at(-1);
  const latestSearch = messages.findLast((message) => getStorySearchResult(message));

  function sendClue(text: string) {
    if (busy) return;
    const url = new URL(window.location.href);
    setGridHref(url.pathname === STORIES_PATH ? `${url.pathname}${url.search}` : STORIES_PATH);
    filtersRef.current =
      url.pathname === STORIES_PATH
        ? parseStoryFilters({
            pais: url.searchParams.get("pais") ?? undefined,
            tematica: url.searchParams.getAll("tematica"),
            tipo: url.searchParams.get("tipo") ?? undefined,
          })
        : undefined;
    void sendMessage({ text }, { body: { filters: filtersRef.current } });
    inputRef.current?.focus();
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    sendClue(draft.trim());
    setDraft("");
  }

  return (
    <section aria-label="Conversación" className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1">
        {hasMessages ? (
          <MessageScrollerProvider autoScroll scrollPreviousItemPeek={24}>
            <MessageScroller>
              <MessageScrollerViewport
                aria-label="Mensajes de la Conversación"
                ref={viewportRef}
                className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <MessageScrollerContent
                  aria-label="Intercambio de mensajes"
                  aria-busy={busy}
                  className="gap-5 px-4 py-4 sm:px-6"
                >
                  {messages.map((message) => (
                    <ConversationTurn
                      key={message.id}
                      message={message}
                      current={message.id === latestSearch?.id}
                      onAnswer={!busy && message.id === lastMessage?.id ? sendClue : undefined}
                    />
                  ))}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton
                aria-label="Ir al último mensaje"
                behavior="auto"
                variant="outline"
                className="size-11 motion-reduce:transition-none"
                onClick={() => viewportRef.current?.focus({ preventScroll: true })}
              >
                <ArrowDownIcon aria-hidden="true" className="size-4" />
              </MessageScrollerButton>
            </MessageScroller>
          </MessageScrollerProvider>
        ) : (
          <div className="grid h-full place-items-center overflow-y-auto px-4 py-5 text-center">
            <div className="flex max-w-md flex-col items-center gap-3">
              <div className="grid size-11 place-items-center rounded-full bg-muted">
                <MessageCircleIcon aria-hidden="true" className="size-5" />
              </div>
              <p className="section-title">¿Qué Historia estás buscando?</p>
              <p className="metadata">
                Un lugar, una persona o un detalle raro pueden servir de pista.
              </p>
              <Button
                onClick={() => {
                  setDraft(EXAMPLE_MESSAGE);
                  inputRef.current?.focus();
                }}
              >
                Usar un ejemplo
              </Button>
            </div>
          </div>
        )}
      </div>

      <form
        method="post"
        onSubmit={submit}
        className="shrink-0 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6"
      >
        {chatFeedback && (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-destructive">
              {chatFeedback.message}
            </p>
            {chatFeedback.retryable && (
              <Button
                type="button"
                onClick={() => {
                  void regenerate({ body: { filters: filtersRef.current } });
                  inputRef.current?.focus();
                }}
              >
                Reintentar
              </Button>
            )}
            {chatFeedback.action === "new-conversation" && (
              <Button type="button" onClick={onNewConversation}>
                Iniciar otra Conversación
              </Button>
            )}
            {chatFeedback.action === "grid" && (
              <TransitionLink href={gridHref} className="text-link" onClick={onClose}>
                Volver a Historias
              </TransitionLink>
            )}
          </div>
        )}
        {process.env.NODE_ENV === "development" && hasMessages && (
          <CopyConversationButton key={lastMessage?.id} messages={messages} disabled={busy} />
        )}
        <InputGroup
          aria-label="Escribir un mensaje"
          className="border-input bg-background motion-reduce:transition-none"
        >
          <InputGroupTextarea
            ref={inputRef}
            aria-label="Mensaje"
            value={draft}
            maxLength={MAX_CHAT_MESSAGE_LENGTH}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={hasMessages ? "Agregá otra pista…" : "Escribí lo que recordás…"}
            className="max-h-28 min-h-12 px-3 text-base motion-reduce:transition-none"
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (!event.repeat && canSend) event.currentTarget.form?.requestSubmit();
            }}
          />
          <InputGroupAddon align="block-end" className="justify-between px-3 pb-2">
            <output className="text-xs">{busy ? "Preparando la respuesta…" : ""}</output>
            <InputGroupButton
              type="submit"
              variant="default"
              data-variant="solid"
              size="sm"
              disabled={!canSend}
              className="motion-reduce:transition-none motion-reduce:active:translate-y-0"
            >
              Enviar
              <ArrowUpIcon aria-hidden="true" className="size-4" />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </section>
  );
}

function CopyConversationButton({
  messages,
  disabled,
}: {
  messages: ConversationMessage[];
  disabled: boolean;
}) {
  const [feedback, setFeedback] = useState("");

  async function copyConversation() {
    setFeedback("");
    try {
      await navigator.clipboard.writeText(JSON.stringify(messages, null, 2));
      setFeedback("Conversación copiada.");
    } catch {
      setFeedback("No se pudo copiar la Conversación.");
    }
  }

  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button
        type="button"
        disabled={disabled}
        pendingAnnouncement="Copiando la Conversación"
        onClick={copyConversation}
      >
        Copiar Conversación
      </Button>
      <output className="metadata">{feedback}</output>
    </div>
  );
}

function ConversationTurn({
  message,
  current,
  onAnswer,
}: {
  message: ConversationMessage;
  current: boolean;
  onAnswer?: (answer: string) => void;
}) {
  const isUser = message.role === "user";
  const text = getMessageText(message);
  const isStreaming = message.parts.some(
    (part) => part.type === "text" && part.state === "streaming",
  );
  const search = getStorySearchResult(message);
  const strong = search?.stories.filter(({ match }) => match === "strong") ?? [];
  const weak = search?.stories.filter(({ match }) => match === "weak") ?? [];

  return (
    <MessageScrollerItem messageId={message.id} scrollAnchor={isUser}>
      <Message align={isUser ? "end" : "start"}>
        <MessageContent className="gap-2">
          <MessageHeader className="px-0">{isUser ? "Vos" : "Asistente"}</MessageHeader>
          {text && (
            <Bubble align={isUser ? "end" : "start"} variant={isUser ? "muted" : "ghost"}>
              <BubbleContent>
                {isUser ? (
                  <span className="whitespace-pre-wrap">{text}</span>
                ) : (
                  <Markdown
                    isAnimating={isStreaming}
                    animated={{ animation: "fadeIn", duration: 140 }}
                    caret="block"
                    controls={false}
                    disallowedElements={["a", "img"]}
                    unwrapDisallowed
                  >
                    {text}
                  </Markdown>
                )}
              </BubbleContent>
            </Bubble>
          )}
          {search && (
            <p className="text-sm leading-relaxed">
              {search.stories.length === 0
                ? "No encontré Historias que coincidan con tus pistas."
                : strong.length === 0
                  ? "Encontré algunas Historias parecidas, pero ninguna encaja del todo."
                  : "Estas son las Historias que mejor coinciden con tus pistas."}
              {search.filtered && " Busqué con los filtros activos de la grilla."}
            </p>
          )}
          {search?.question && <QuestionCard question={search.question} onAnswer={onAnswer} />}
          {search && search.stories.length > 0 && (
            <div className="space-y-3">
              <p className="metadata">
                {current ? "Resultados actuales" : "Resultados anteriores"}
              </p>
              {strong.length > 0 && <CandidateList title="Candidatas" stories={strong} />}
              {weak.length > 0 && (
                <CandidateList title="Candidatas menos probables" stories={weak} />
              )}
            </div>
          )}
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  );
}

function QuestionCard({
  question,
  onAnswer,
}: {
  question: ClarifyingQuestion;
  onAnswer?: (answer: string) => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border bg-card p-3 sm:p-4">
      <p className="font-medium">{question.text}</p>
      {onAnswer && question.choices.length > 0 && (
        <ul aria-label="Respuestas sugeridas" className="flex flex-wrap gap-2">
          {[...new Set(question.choices)].map((choice) => (
            <li key={choice}>
              <Button
                type="button"
                className="h-auto min-h-11 max-w-full text-wrap motion-reduce:transition-none"
                onClick={() => onAnswer(choice)}
              >
                {choice}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CandidateList({ title, stories }: { title: string; stories: Candidate[] }) {
  return (
    <div className="space-y-2">
      <h3 className="font-medium">{title}</h3>
      <ol className="grid gap-3">
        {stories.map((story) => (
          <li
            key={`${story.videoId}-${story.startSeconds}`}
            className="min-w-0 rounded-lg border bg-background p-3 sm:p-4"
          >
            <h4 className="font-semibold">{story.title}</h4>
            <p className="metadata mt-1">
              Episodio #{story.episodeNumber} ·{" "}
              {story.type === "bonus" ? "Bonus Track" : "Principal"}
            </p>
            {story.storyCountry && (
              <p className="metadata">Ocurre en {countryNames.of(story.storyCountry)}</p>
            )}
            {story.senderCountry && story.senderCountry !== story.storyCountry && (
              <p className="metadata">Enviada desde {countryNames.of(story.senderCountry)}</p>
            )}
            <ul aria-label="Temáticas" className="mt-2 flex flex-wrap gap-1.5">
              {story.themes.map((theme) => (
                <li key={theme} className="badge">
                  {theme}
                </li>
              ))}
            </ul>
            <p className="mt-3 leading-relaxed">{story.summary}</p>
            <p className="mt-2 leading-relaxed">
              <strong>Por qué coincide:</strong> {story.reason}
            </p>
            <a
              className="text-link mt-3 inline-block"
              href={storyYoutubeUrl(story.videoId, story.startSeconds)}
              aria-label={`Ver ${story.title} en YouTube desde el inicio de la Historia`}
            >
              Ver en YouTube
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}
