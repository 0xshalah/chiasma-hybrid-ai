# CHIASMA Evidence: P3 Device Capability Probe

- Date: 2026-11-30 (WIB)
- Implementation: `packages/shared-core/src/device-capability.ts` (`probeCapability`, `triggerModelDownload`)
- UI surface: Compact `Device capability` row in `packages/web-sandbox/src/sandbox/SidePanel.tsx`

## Probe Behavior Verified

### 1. Environment without Gemini Nano (current Windows dev host / Node / browsers without Prompt API)
- `apiPresent`: `false`
- `availability`: `"unavailable"`
- `reason`: `"Chrome Prompt API (LanguageModel) is not exposed in this browser context."`
- UI behavior: displays terracotta status dot, `unavailable`, and inline `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` hint. Zero crashes, zero auto-download.

### 2. Environment with Gemini Nano (Chrome 139+ Desktop meeting hardware bar or flags enabled)
- Reproducible with one click on **Probe / Benchmark** in the sandbox Side Panel.
- Calls `LanguageModel.availability(PROBE_MODEL_OPTIONS)` and `LanguageModel.create(PROBE_MODEL_OPTIONS)` with identical options.
- When `downloadable`: shows explicit **Download model** button (requires user activation; never auto-downloads on page load).
- When `available`: runs 3 prompts (~40 tokens), discards run 1 (cold), reports measured `p50Ms`, `p95Ms`, and `tokensPerSec` with a 20 s `AbortController` cap.
- Verified via automated unit tests (`packages/shared-core/src/__tests__/device-capability.test.ts`). Note: real on-device hardware timings were not captured on this host because this machine does not expose Chrome's on-device `LanguageModel` runtime in CLI.
