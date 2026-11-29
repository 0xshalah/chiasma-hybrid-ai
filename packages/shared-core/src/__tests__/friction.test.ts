import { describe, it, expect, afterEach } from "vitest";
import { scoreFriction, type FrictionSignals } from "../index.js";

const sampleSignals: FrictionSignals = {
  revisions: 7,
  idleMs: 45_000,
  contextSwitches: 3,
  tail: "// TODO: stuck on friction formula",
};

describe("friction scorer (P4)", () => {
  afterEach(() => {
    delete (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel;
  });

  it("(a) parses valid JSON from on-device LanguageModel", async () => {
    (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel = {
      availability: async () => "available",
      create: async () => ({
        prompt: async () => JSON.stringify({ value: 0.84, reason: "Repeated edits on same formula" }),
        destroy: () => {},
      }),
    };

    const res = await scoreFriction(sampleSignals, { device: { hasNano: true } });
    expect(res.source).toBe("on-device");
    expect(res.value).toBe(0.84);
    expect(res.reason).toBe("Repeated edits on same formula");
  });

  it("(b) falls back to heuristic when model returns prose without JSON", async () => {
    (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel = {
      availability: async () => "available",
      create: async () => ({
        prompt: async () => "The developer appears quite stuck right now.",
        destroy: () => {},
      }),
    };

    const res = await scoreFriction(sampleSignals, { device: { hasNano: true } });
    expect(res.source).toBe("heuristic");
    expect(res.value).toBeGreaterThan(0);
    expect(res.value).toBeLessThanOrEqual(1);
  });

  it("(c) falls back to heuristic when LanguageModel throws", async () => {
    (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel = {
      availability: async () => "available",
      create: async () => {
        throw new Error("Model session failed");
      },
    };

    const res = await scoreFriction(sampleSignals, { device: { hasNano: true } });
    expect(res.source).toBe("heuristic");
    expect(res.reason.length).toBeGreaterThan(0);
  });

  it("(d) clamps out-of-range values into [0, 1]", async () => {
    (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel = {
      availability: async () => "available",
      create: async () => ({
        prompt: async () => JSON.stringify({ value: 2.75, reason: "Extreme friction spike" }),
        destroy: () => {},
      }),
    };

    const high = await scoreFriction(sampleSignals, { device: { hasNano: true } });
    expect(high.source).toBe("on-device");
    expect(high.value).toBe(1);

    (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel = {
      availability: async () => "available",
      create: async () => ({
        prompt: async () => JSON.stringify({ value: -0.5, reason: "Smooth flow" }),
        destroy: () => {},
      }),
    };

    const low = await scoreFriction(sampleSignals, { device: { hasNano: true } });
    expect(low.source).toBe("on-device");
    expect(low.value).toBe(0);
  });
});
