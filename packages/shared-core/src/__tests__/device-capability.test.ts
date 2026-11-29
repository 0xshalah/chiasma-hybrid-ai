import { describe, it, expect, afterEach, vi } from "vitest";
import { probeCapability, PROBE_MODEL_OPTIONS, resolveCloudModel } from "../index.js";

describe("device-capability probe (P3) & model guard (P1)", () => {
  afterEach(() => {
    delete (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel;
    vi.restoreAllMocks();
  });

  it("reports unavailable cleanly when LanguageModel API is absent", async () => {
    const report = await probeCapability({ runBenchmark: true });
    expect(report.apiPresent).toBe(false);
    expect(report.availability).toBe("unavailable");
    expect(report.reason).toBeTruthy();
    expect(report.measured).toBeUndefined();
  });

  it("passes identical options to availability() and never auto-downloads when downloadable", async () => {
    const availability = vi.fn(async () => "downloadable" as const);
    const create = vi.fn();
    (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel = { availability, create };

    const report = await probeCapability({ runBenchmark: true });
    expect(availability).toHaveBeenCalledWith(PROBE_MODEL_OPTIONS);
    expect(create).not.toHaveBeenCalled();
    expect(report.availability).toBe("downloadable");
  });

  it("runs 3 prompts, discards cold run, and computes p50/p95/tokensPerSec when available", async () => {
    const availability = vi.fn(async () => "available" as const);
    const prompt = vi.fn(async () => "Redact secrets locally before any network request leaves the device.");
    const destroy = vi.fn();
    const create = vi.fn(async () => ({ prompt, destroy }));
    const params = vi.fn(async () => ({
      defaultTopK: 3,
      maxTopK: 8,
      defaultTemperature: 1,
      maxTemperature: 2,
    }));
    (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel = {
      availability,
      create,
      params,
    };

    const report = await probeCapability({ runBenchmark: true });
    expect(availability).toHaveBeenCalledWith(PROBE_MODEL_OPTIONS);
    expect(create).toHaveBeenCalledOnce();
    expect(prompt).toHaveBeenCalledTimes(3);
    expect(destroy).toHaveBeenCalledOnce();
    expect(report.availability).toBe("available");
    expect(report.modelParams?.defaultTopK).toBe(3);
    expect(report.measured?.runs).toBe(2);
    expect(report.measured?.p50Ms).toBeGreaterThanOrEqual(1);
    expect(report.measured?.tokensPerSec).toBeGreaterThan(0);
  });

  it("guards retired or unknown cloud models back to gemini-3.5-flash-lite", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // Retired for this project: 2.0-flash (shutdown 2026-06-01) and 2.5-flash-lite
    // (Vertex: "no longer available to new users").
    expect(resolveCloudModel("gemini-2.0-flash")).toBe("gemini-3.5-flash-lite");
    expect(resolveCloudModel("gemini-2.5-flash-lite")).toBe("gemini-3.5-flash-lite");
    expect(resolveCloudModel("gemini-3.5-flash-lite")).toBe("gemini-3.5-flash-lite");
    expect(resolveCloudModel(undefined)).toBe("gemini-3.5-flash-lite");
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
