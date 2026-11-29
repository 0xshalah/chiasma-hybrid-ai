# CHIASMA Evidence: P1 Cloud Model Verification

- Date: 2026-11-30 (WIB)
- Firebase Project: `chiasma-23f64`
- Retired model removed: `gemini-2.0-flash` (shut down 2026-06-01)
- Active default model: `gemini-2.5-flash-lite` (fallback: `gemini-3.5-flash-lite`)
- Runtime guard: `SUPPORTED_CLOUD_MODELS` + `resolveCloudModel()` in `packages/shared-core/src/corpus-callosum.ts`

## Live SDK Verification (Node CLI via `firebase/ai` v12.19.0)

Tested with `getAI(app, { backend: new GoogleAIBackend() })` and `getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model } })`:

| Model ID | Endpoint | Observed Result | Latency | Notes |
|---|---|---|---|---|
| `gemini-2.5-flash-lite` | `firebasevertexai.googleapis.com/v1beta/projects/chiasma-23f64/models/gemini-2.5-flash-lite:generateContent` | HTTP 401 (`Firebase App Check token is invalid`) | 987 ms | Proves Firebase AI Logic endpoint is live and App Check enforcement is active; `.env` has no `VITE_APP_CHECK_DEBUG_TOKEN` set yet. |
| `gemini-3.5-flash-lite` | `firebasevertexai.googleapis.com/v1beta/projects/chiasma-23f64/models/gemini-3.5-flash-lite:generateContent` | HTTP 401 (`Firebase App Check token is invalid`) | 238 ms | Same App Check enforcement response; model route reachable once valid App Check token is registered. |

## Action Required for Live Cloud 200 OK
1. In Firebase Console (`chiasma-23f64` -> App Check -> Apps -> `chiasma` Web App), register a debug token for localhost or configure reCAPTCHA v3 site key for `chiasma-23f64.web.app`.
2. Set `VITE_APP_CHECK_DEBUG_TOKEN` (dev) or `VITE_RECAPTCHA_SITE_KEY` (prod) in `.env` and rebuild.
3. In Firebase Remote Config (`chiasma-23f64`), update `cloud_model` from `gemini-2.0-flash` to `gemini-2.5-flash-lite` and publish.
