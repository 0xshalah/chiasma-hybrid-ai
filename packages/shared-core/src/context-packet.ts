/**
 * Context Packet builder - distills active context into a <=300 token
 * structured JSON packet on System 1.
 */

import type { ContextPacket, Surface } from "./types.js";

export const MAX_PACKET_TOKENS = 300;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function truncateToTokens(text: string, maxTokens: number): string {
  const safeMaxTokens = Math.max(1, Math.floor(maxTokens));
  const maxChars = safeMaxTokens * 4;
  if (text.length <= maxChars) return text;

  let truncated = text.slice(0, Math.max(1, maxChars - 3));
  const lastSentence = truncated.lastIndexOf(". ");
  if (lastSentence > maxChars * 0.5) {
    truncated = truncated.slice(0, lastSentence + 1);
  } else {
    const lastSpace = truncated.lastIndexOf(" ");
    if (lastSpace > maxChars * 0.5) {
      truncated = truncated.slice(0, lastSpace);
    }
  }
  return truncated + "...";
}

export function extractEntities(text: string, maxEntities = 10): string[] {
  const entities = new Set<string>();
  const camelCase = text.match(/\b[A-Z][a-z]+(?:[A-Z][a-z]+)+\b/g);
  if (camelCase) camelCase.forEach((e) => entities.add(e));
  const constCase = text.match(/\b[A-Z][A-Z_]{2,}\b/g);
  if (constCase) constCase.forEach((e) => entities.add(e));
  const snakeCase = text.match(/\b[a-z]+_[a-z_]+\b/g);
  if (snakeCase) snakeCase.forEach((e) => entities.add(e));
  return Array.from(entities).slice(0, maxEntities);
}

export function buildContextPacket(
  rawText: string,
  source: string,
  surface: Surface,
): ContextPacket {
  let entities = extractEntities(rawText);
  const summaryText = rawText.trim().split(/\n\n+/)[0] || rawText.trim();
  const overhead = estimateTokens(entities.join(" ") + " " + source) + 2;
  const summaryBudget = Math.max(16, MAX_PACKET_TOKENS - overhead);
  let finalSummary = truncateToTokens(summaryText, summaryBudget);

  let tokenCount = estimateTokens(finalSummary + " " + entities.join(" ") + " " + source);
  while (tokenCount > MAX_PACKET_TOKENS && entities.length > 0) {
    entities = entities.slice(0, -1);
    tokenCount = estimateTokens(finalSummary + " " + entities.join(" ") + " " + source);
  }
  if (tokenCount > MAX_PACKET_TOKENS) {
    const allowed = Math.max(1, MAX_PACKET_TOKENS - estimateTokens(source) - 2);
    finalSummary = truncateToTokens(finalSummary, allowed);
    tokenCount = Math.min(MAX_PACKET_TOKENS, estimateTokens(finalSummary + " " + source));
  }

  return {
    summary: finalSummary,
    entities,
    source,
    surface,
    tokenCount,
    timestamp: new Date().toISOString(),
  };
}

export function serializePacket(packet: ContextPacket): string {
  return JSON.stringify(packet);
}

export function deserializePacket(json: string): ContextPacket {
  return JSON.parse(json) as ContextPacket;
}
