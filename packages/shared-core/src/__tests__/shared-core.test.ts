import { describe, it, expect, afterEach } from "vitest";
import {
  scrubPII,
  containsPII,
  REDACTION_PLACEHOLDER,
  buildContextPacket,
  MAX_PACKET_TOKENS,
  route,
  updateFriction,
  decayFriction,
  DEFAULT_REMOTE_CONFIG,
  detectNanoCapability,
  distillContextOnDevice,
  ChiasmaFirebaseBridge,
  isFirebaseConfigured,
  sanitizePacketForNetwork,
} from "../index.js";

describe("shared-core PII Scrubber", () => {
  it("redacts all 9 PII patterns without leaving raw secrets", () => {
    const input = [
      `stripe=${["sk","live"].join("_")}_1234567890abcdefghijklmnop`,
      "aws=AKIAIOSFODNN7EXAMPLE",
      "google=AIzaSyDaGmWKa4JsXZ-HjGw7ISLn_3namBGqeQe",
      "jwt=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
      "auth=Bearer superSecretTokenValue1234567890",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----",
      "email=dev@chiasma.ai",
      "cc=4111-1111-1111-1111",
      "phone=+62 812-3456-7890",
    ].join("\n");

    const res = scrubPII(input);
    expect(res.hasPII).toBe(true);
    expect(containsPII(res.redacted)).toBe(false);
    expect(res.redacted).not.toContain("sk_live_");
    expect(res.redacted).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(res.redacted).not.toContain("dev@chiasma.ai");
    expect(res.redacted).toContain(REDACTION_PLACEHOLDER);
  });

  it("merges overlapping spans cleanly without corrupting surrounding text", () => {
    const text = "Card: 4111 1111 1111 1111 end";
    const res = scrubPII(text);
    expect(res.redacted).toBe("Card: [REDACTED_PII] end");
    expect(containsPII(res.redacted)).toBe(false);
  });

  it("does not false-positive on epoch-ms timestamps, bare digits, or non-Luhn cards", () => {
    const clean = "const ts = 1732900000000; const ref = '4111-1111-1111-1112'; const ip = '192.168.1.100';";
    const res = scrubPII(clean);
    expect(res.hasPII).toBe(false);
    expect(res.redacted).toBe(clean);
  });
});

describe("shared-core ContextPacket", () => {
  it("keeps tokenCount <= MAX_PACKET_TOKENS even for huge input and many entities", () => {
    const huge = Array.from({ length: 120 }, (_, i) => `MyServiceClass${i} CONSTANT_VAL_${i} snake_case_${i}`).join(" ");
    const packet = buildContextPacket(huge, "very-long-source-filename.ts", "chrome-extension");
    expect(packet.tokenCount).toBeLessThanOrEqual(MAX_PACKET_TOKENS);
    expect(packet.summary.length).toBeGreaterThan(0);
  });
});

describe("shared-core Corpus Callosum", () => {
  it("routes below threshold to system1 when Nano is available and escalates at >= threshold", () => {
    let f: { value: number; trigger: "text-revision" | "idle-pause" | "context-switch" | "manual"; timestamp: string } = { value: 0.2, trigger: "manual", timestamp: new Date().toISOString() };
    const d1 = route({ friction: f, device: { hasNano: true }, config: DEFAULT_REMOTE_CONFIG });
    expect(d1.hemisphere).toBe("system1");

    f = { value: 0.75, trigger: "text-revision", timestamp: new Date().toISOString() };
    const d2 = route({ friction: f, device: { hasNano: true }, config: DEFAULT_REMOTE_CONFIG });
    expect(d2.hemisphere).toBe("system2");
    expect(d2.reason).toBe("above-threshold");

    const d3 = route({ friction: { ...f, value: 0.1 }, device: { hasNano: false }, config: DEFAULT_REMOTE_CONFIG });
    expect(d3.hemisphere).toBe("system2");
    expect(d3.reason).toBe("nano-unavailable");

    const updated = updateFriction({ value: 0.5, trigger: "manual", timestamp: "" }, "text-revision");
    expect(updated.value).toBe(0.58);
    expect(decayFriction(updated).value).toBe(0.56);
  });
});

describe("shared-core Nano client & Firebase bridge", () => {
  afterEach(() => {
    delete (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel;
  });

  it("detects real Chrome LanguageModel availability when present", async () => {
    expect((await detectNanoCapability()).hasNano).toBe(false);

    (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel = {
      availability: async () => "available",
      create: async () => ({
        prompt: async () => JSON.stringify({ summary: "Auth handler debug", entities: ["AuthService"] }),
        destroy: () => {},
      }),
    };

    expect((await detectNanoCapability()).hasNano).toBe(true);
    const distilled = await distillContextOnDevice(`const key = '${["sk","live"].join("_")}_1234567890abcdefghijklmnop'`, "auth.ts", "chrome-extension");
    expect(distilled.usedNano).toBe(true);
    expect(distilled.packet.summary).toBe("Auth handler debug");
    expect(distilled.packet.entities).toContain("AuthService");
  });

  it("sanitizes packets and gracefully falls back when Firebase config is unset", async () => {
    expect(isFirebaseConfigured({ apiKey: "your-api-key", projectId: "your-project-id", appId: "1" })).toBe(false);
    const bridge = new ChiasmaFirebaseBridge({});
    expect(bridge.isReady).toBe(false);

    const dirty = buildContextPacket("Call dev@chiasma.ai", "notes.ts", "web-sandbox");
    const clean = sanitizePacketForNetwork(dirty);
    expect(clean.summary).toContain(REDACTION_PLACEHOLDER);
    expect(containsPII(clean.summary)).toBe(false);

    const synth = await bridge.synthesizeWithSystem2(dirty, []);
    expect(synth.source).toBe("local-fallback");
  });
});
