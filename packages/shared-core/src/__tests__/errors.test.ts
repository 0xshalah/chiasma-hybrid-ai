import { describe, expect, it } from "vitest";
import { explainAiError, humanizeAiError } from "../errors.js";

describe("explainAiError", () => {
  it("classifies an App Check rejection without leaking the endpoint", () => {
    const info = explainAiError(
      new Error(
        "AI: Error fetching from https://firebasevertexai.googleapis.com/v1beta/projects/x/models/y:generateContent: [401 ] Firebase App Check token is invalid.",
      ),
    );
    expect(info.kind).toBe("app-check");
    expect(info.message).not.toContain("http");
    expect(info.message.length).toBeLessThan(200);
  });

  it("detects offline and timeout failures", () => {
    expect(explainAiError(new Error("TypeError: Failed to fetch")).kind).toBe("offline");
    expect(humanizeAiError(new Error("request timed out")).toLowerCase()).toContain("reach the cloud");
  });

  it("detects quota and 403 responses", () => {
    expect(explainAiError(new Error("429 RESOURCE_EXHAUSTED")).kind).toBe("quota");
    expect(explainAiError(new Error("403 permission_denied")).kind).toBe("forbidden");
  });

  it("falls back to a single truncated line for unknown errors", () => {
    const info = explainAiError(new Error("something odd happened\nstack line 2"));
    expect(info.kind).toBe("unknown");
    expect(info.message).toBe("something odd happened");
  });

  it("never throws on non-Error values", () => {
    expect(humanizeAiError(undefined)).toBeTruthy();
    expect(humanizeAiError({ toString: () => "weird" })).toBeTruthy();
  });
});
