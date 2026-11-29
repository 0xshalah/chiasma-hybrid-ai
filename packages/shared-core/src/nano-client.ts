/**
 * On-Device System 1 client wrapping Chrome Built-in AI Prompt API (LanguageModel).
 * Falls back cleanly to deterministic heuristic distillation when Nano is unavailable.
 */

import { buildContextPacket, estimateTokens, MAX_PACKET_TOKENS, truncateToTokens } from "./context-packet.js";
import { scrubPII } from "./pii-scrubber.js";
import type { ContextPacket, DeviceCapability, Surface } from "./types.js";

type NanoAvailabilityStatus = "available" | "downloadable" | "downloading" | "unavailable";

interface ChromeLanguageModelSession {
  prompt(input: string): Promise<string>;
  destroy?: () => void;
}

interface ChromeLanguageModelAPI {
  availability(): Promise<NanoAvailabilityStatus>;
  create(options?: {
    initialPrompts?: Array<{ role: "system" | "user" | "assistant"; content: string }>;
    monitor?: (m: EventTarget) => void;
  }): Promise<ChromeLanguageModelSession>;
}

function getLanguageModelAPI(): ChromeLanguageModelAPI | null {
  const g = globalThis as unknown as { LanguageModel?: ChromeLanguageModelAPI };
  if (g.LanguageModel && typeof g.LanguageModel.availability === "function") {
    return g.LanguageModel;
  }
  return null;
}

/**
 * Detect real on-device Gemini Nano availability via Chrome's LanguageModel API.
 */
export async function detectNanoCapability(): Promise<DeviceCapability> {
  const api = getLanguageModelAPI();
  if (!api) {
    return { hasNano: false, reason: "not-supported" };
  }
  try {
    const status = await api.availability();
    if (status === "available") {
      return { hasNano: true };
    }
    if (status === "downloadable" || status === "downloading") {
      return { hasNano: false, reason: "not-downloaded" };
    }
    return { hasNano: false, reason: "not-supported" };
  } catch {
    return { hasNano: false, reason: "unknown" };
  }
}

/**
 * Distill already-scrubbed text into a <=300 token ContextPacket.
 * Uses Chrome's on-device LanguageModel when available; otherwise falls back to
 * deterministic buildContextPacket(). Always scrubs defensively first.
 */
export async function distillContextOnDevice(
  text: string,
  source: string,
  surface: Surface,
): Promise<{ packet: ContextPacket; usedNano: boolean }> {
  const safe = scrubPII(text).redacted;
  const fallbackPacket = buildContextPacket(safe, source, surface);
  const api = getLanguageModelAPI();
  if (!api) {
    return { packet: fallbackPacket, usedNano: false };
  }

  let session: ChromeLanguageModelSession | null = null;
  try {
    const status = await api.availability();
    if (status !== "available") {
      return { packet: fallbackPacket, usedNano: false };
    }
    session = await api.create({
      initialPrompts: [
        {
          role: "system",
          content:
            "Summarize developer context in <=2 short sentences and list up to 6 code identifiers. Return JSON: {\"summary\": string, \"entities\": string[]}.",
        },
      ],
    });
    const raw = await session.prompt(safe.slice(0, 2000));
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { packet: fallbackPacket, usedNano: false };
    }
    const parsed = JSON.parse(jsonMatch[0]) as { summary?: unknown; entities?: unknown };
    const summaryRaw = typeof parsed.summary === "string" && parsed.summary.trim()
      ? scrubPII(parsed.summary.trim()).redacted
      : fallbackPacket.summary;
    const entities = Array.isArray(parsed.entities)
      ? parsed.entities
          .filter((e): e is string => typeof e === "string" && e.trim().length > 0)
          .map((e) => scrubPII(e.trim()).redacted)
          .slice(0, 10)
      : fallbackPacket.entities;

    const budget = Math.max(16, MAX_PACKET_TOKENS - estimateTokens(entities.join(" ") + " " + source) - 2);
    const summary = truncateToTokens(summaryRaw, budget);
    const tokenCount = Math.min(
      MAX_PACKET_TOKENS,
      estimateTokens(summary + " " + entities.join(" ") + " " + source),
    );

    return {
      packet: {
        summary,
        entities,
        source,
        surface,
        tokenCount,
        timestamp: new Date().toISOString(),
      },
      usedNano: true,
    };
  } catch {
    return { packet: fallbackPacket, usedNano: false };
  } finally {
    try {
      session?.destroy?.();
    } catch {
      // ignore cleanup error
    }
  }
}
