import { createGateway } from "ai";

export function getSearchGateway() {
  const apiKey = process.env.AI_GATEWAY_API_KEY?.trim() || process.env.GATEWAY_API_KEY?.trim();
  return apiKey ? createGateway({ apiKey }) : undefined;
}

export const EMBEDDING_MODEL = "openai/text-embedding-3-small";
