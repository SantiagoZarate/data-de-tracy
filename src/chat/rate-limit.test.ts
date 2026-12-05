import assert from "node:assert/strict";
import test from "node:test";
import {
  CHAT_CONVERSATION_LIMIT,
  CHAT_CONVERSATION_WINDOW,
  CHAT_IP_LIMIT,
  CHAT_IP_WINDOW,
  checkChatRateLimits,
  getClientIp,
  hashLimitIdentifier,
  type ChatLimiters,
} from "./rate-limit.ts";

test("configura los límites por IP y por Conversación", () => {
  assert.equal(CHAT_IP_LIMIT, 20);
  assert.equal(CHAT_IP_WINDOW, "1 h");
  assert.equal(CHAT_CONVERSATION_LIMIT, 20);
  assert.equal(CHAT_CONVERSATION_WINDOW, "1 d");
});

test("prefiere el encabezado de Vercel y toma la primera IP", () => {
  const headers = new Headers({
    "x-vercel-forwarded-for": "203.0.113.7, 10.0.0.1",
    "x-forwarded-for": "198.51.100.8",
  });

  assert.equal(getClientIp(headers), "203.0.113.7");
});

test("no devuelve identificadores en claro para Redis", () => {
  const ip = "203.0.113.7";
  const digest = hashLimitIdentifier(ip, "redis-secret");

  assert.notEqual(digest, ip);
  assert.match(digest, /^[a-f0-9]{64}$/);
});

test("aplica los límites por IP y por Conversación", async () => {
  const identifiers: string[] = [];
  const limiter = {
    async limit(identifier: string) {
      identifiers.push(identifier);
      return { success: true, reset: Date.now() + 60_000 };
    },
  };
  const limiters: ChatLimiters = { ip: limiter, conversation: limiter };
  const headers = new Headers({ "x-forwarded-for": "203.0.113.7" });
  const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.UPSTASH_REDIS_REST_TOKEN = "redis-secret";

  try {
    const decision = await checkChatRateLimits(headers, "chat-id", limiters, "production");

    assert.deepEqual(decision, { status: "allowed" });
    assert.equal(identifiers.length, 2);
    assert.match(identifiers[0], /^ip:[a-f0-9]{64}$/);
    assert.match(identifiers[1], /^conversation:[a-f0-9]{64}$/);
  } finally {
    if (previousToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = previousToken;
  }
});

test("bloquea por IP antes de consultar el límite de Conversación", async () => {
  let conversationChecks = 0;
  const limiters: ChatLimiters = {
    ip: {
      async limit() {
        return { success: false, reset: Date.now() + 5_000 };
      },
    },
    conversation: {
      async limit() {
        conversationChecks += 1;
        return { success: true, reset: Date.now() + 60_000 };
      },
    },
  };
  const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.UPSTASH_REDIS_REST_TOKEN = "redis-secret";

  try {
    const decision = await checkChatRateLimits(
      new Headers({ "x-forwarded-for": "203.0.113.7" }),
      "chat-id",
      limiters,
      "production",
    );

    assert.equal(decision.status, "limited");
    if (decision.status === "limited") {
      assert.equal(decision.scope, "ip");
      assert.ok(decision.retryAfterSeconds > 0 && decision.retryAfterSeconds <= 5);
    }
    assert.equal(conversationChecks, 0);
  } finally {
    if (previousToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = previousToken;
  }
});

test("aplica el límite por Conversación si la IP sigue habilitada", async () => {
  const limiters: ChatLimiters = {
    ip: {
      async limit() {
        return { success: true, reset: Date.now() + 60_000 };
      },
    },
    conversation: {
      async limit() {
        return { success: false, reset: Date.now() + 60_000 };
      },
    },
  };
  const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.UPSTASH_REDIS_REST_TOKEN = "redis-secret";

  try {
    const decision = await checkChatRateLimits(
      new Headers({ "x-forwarded-for": "203.0.113.7" }),
      "chat-id",
      limiters,
      "production",
    );

    assert.deepEqual(decision, {
      status: "limited",
      scope: "conversation",
      retryAfterSeconds: 60,
    });
  } finally {
    if (previousToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = previousToken;
  }
});

test("rechaza peticiones si Upstash no responde", async () => {
  const limiter = {
    async limit() {
      return { success: true, reset: Date.now() + 60_000, reason: "timeout" as const };
    },
  };
  const decision = await checkChatRateLimits(
    new Headers({ "x-forwarded-for": "203.0.113.7" }),
    "chat-id",
    { ip: limiter, conversation: limiter },
    "production",
  );

  assert.deepEqual(decision, { status: "unavailable" });
});

test("rechaza peticiones de producción sin una IP verificable", async () => {
  const limiter = {
    async limit() {
      return { success: true, reset: Date.now() + 60_000 };
    },
  };
  const decision = await checkChatRateLimits(
    new Headers(),
    "chat-id",
    { ip: limiter, conversation: limiter },
    "production",
  );

  assert.deepEqual(decision, { status: "unavailable" });
});

test("deja probar el chatbot en local si Upstash no está configurado", async () => {
  const decision = await checkChatRateLimits(new Headers(), "chat-id", null, "development");

  assert.deepEqual(decision, { status: "allowed" });
});
