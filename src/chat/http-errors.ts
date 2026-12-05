export const CHAT_ERROR_CODES = {
  botDetected: "bot_detected",
  ipRateLimited: "ip_rate_limited",
  conversationRateLimited: "conversation_rate_limited",
  protectionUnavailable: "protection_unavailable",
  budgetExhausted: "budget_exhausted",
  temporarilyUnavailable: "temporarily_unavailable",
} as const;

type ChatErrorCode = (typeof CHAT_ERROR_CODES)[keyof typeof CHAT_ERROR_CODES];

type ChatFeedback = {
  message: string;
  action: "grid" | "new-conversation" | null;
  retryable: boolean;
};

const feedbackByCode: Record<ChatErrorCode, ChatFeedback> = {
  bot_detected: {
    message: "No pudimos verificar esta solicitud.",
    action: null,
    retryable: false,
  },
  ip_rate_limited: {
    message: "Alcanzaste el límite de mensajes desde esta conexión. Probá de nuevo más tarde.",
    action: "grid",
    retryable: false,
  },
  conversation_rate_limited: {
    message: "Esta Conversación llegó al límite de mensajes.",
    action: "new-conversation",
    retryable: false,
  },
  protection_unavailable: {
    message: "El chatbot está temporalmente fuera de servicio.",
    action: "grid",
    retryable: true,
  },
  budget_exhausted: {
    message: "El chatbot alcanzó el límite de uso del mes. Podés seguir explorando las Historias.",
    action: "grid",
    retryable: false,
  },
  temporarily_unavailable: {
    message: "No pudimos responder tu mensaje.",
    action: null,
    retryable: true,
  },
};

export function getChatFeedback(error: Error | undefined): ChatFeedback | null {
  if (!error) return null;

  try {
    const payload: unknown = JSON.parse(error.message);
    if (
      typeof payload === "object" &&
      payload !== null &&
      "code" in payload &&
      typeof payload.code === "string" &&
      payload.code in feedbackByCode
    ) {
      return feedbackByCode[payload.code as ChatErrorCode];
    }
  } catch {
    // Stream errors use a plain message rather than the JSON API error format.
  }

  return feedbackByCode.temporarily_unavailable;
}
