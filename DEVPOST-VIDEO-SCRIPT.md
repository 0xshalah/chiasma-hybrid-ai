# Chiasma: Devpost Demo Video Script (ElevenLabs TTS Ready)

Target duration: ~2 minutes 35 seconds (under the 3-minute Devpost limit).
Live URL: https://chiasma-23f64.web.app
Firebase Project: chiasma-23f64

## Recommended ElevenLabs Settings
- Model: Eleven Multilingual v2 (or Eleven Flash v2.5)
- Stability: 45% to 55% (natural cadence, avoids robotic flat tone)
- Similarity Boost: 75%
- Style: 15% to 25%
- Speed: 1.0x to 1.05x
- Note: Keep `Chiasma` in Title Case so ElevenLabs pronounces it as a word instead of spelling letters. Copy only the text inside each `TTS Block` (or use the Full Copy-Paste Block at the bottom).

## Pre-Recording Checklist
1. Enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` in Chrome.
2. Load `packages/chrome-extension/dist` unpacked in `chrome://extensions` and pin the Chiasma icon.
3. Prepare 3 browser tabs:
   - Tab 1: `https://chiasma-23f64.web.app`
   - Tab 2: Any code editor, GitHub, or textarea page with the Chiasma Side Panel open
   - Tab 3: Firebase Console (`chiasma-23f64` -> Firestore `users/chiasma-default-user/contextNodes` and Remote Config)
4. Keep a terminal ready showing `pnpm -r test` passing all 19 tests.

## Scene-by-Scene Guide & ElevenLabs TTS Blocks

### Scene 1 (0:00 to 0:25) - The Problem and Hook
**Screen action:** Open `https://chiasma-23f64.web.app` as the preloader curtain lifts into the particle field. Scroll slowly past the headline.

**TTS Block 1:**
```text
Every time you paste code into a cloud A.I. assistant, you risk leaking A.P.I. keys, tokens, or private business logic to a remote server. <break time="0.5s" /> Chiasma solves this by architecture. Inspired by the brain's optic chiasm, it splits A.I. into two hemispheres. System One runs locally on your device at zero cost. System Two in the cloud only wakes up when you are genuinely stuck.
```

### Scene 2 (0:25 to 1:12) - Live Chrome Extension
**Screen action:** Switch to Tab 2 with the Chiasma Side Panel open. Type a fake Stripe key and email into the editor. Show `[REDACTED_PII]` appearing instantly, the ContextPacket under 300 tokens, and the friction gauge rising. Press `Alt+Shift+C` (or click Escalate to Cloud) and show the System 2 synthesis card.

**TTS Block 2:**
```text
Here is the Chiasma Chrome Extension running live. As I type a Stripe key and an email address into an editor, System One intercepts the text locally. Our nine-pattern privacy scrubber redacts every secret in memory, before a single byte ever touches the network. <break time="0.4s" /> Next, it distills the active context into a compact packet under three hundred tokens, using Chrome's built-in Prompt A.P.I. when available, with a fast local fallback. As long as friction stays below zero point seven five, everything stays on your device. When friction crosses that threshold, or when I press Alt, Shift, C, the router escalates only the scrubbed packet to System Two through Firebase A.I. Logic.
```

### Scene 3 (1:12 to 1:45) - Firebase Console Proof
**Screen action:** Switch to Tab 3 (Firebase Console for `chiasma-23f64`). Click a document in `users/chiasma-default-user/contextNodes` showing redacted text with zero raw secrets. Switch briefly to Remote Config showing `friction_escalation_threshold = 0.75` and `cloud_model = gemini-2.5-flash-lite`.

**TTS Block 3:**
```text
Let's verify this directly inside the Firebase Console. In Cloud Firestore, the synced context node only stores the redacted summary. Never the raw secret. <break time="0.4s" /> That same collection bridges cross-device context, so System Two can merge up to five recent nodes from Chrome and our Android companion app. Meanwhile, Firebase Remote Config lets us tune the friction threshold without shipping an update, and App Check protects every cloud request.
```

### Scene 4 (1:45 to 2:18) - Live Web Sandbox and Android Companion
**Screen action:** Return to Tab 1 (`https://chiasma-23f64.web.app`), scroll to the Live Ecosystem Sandbox. Click `Inject Secret Key`, click `Simulate Coding Block`, then click `Toggle Offline`, `Capture Voice`, and `Sync Queue` in Column 4. Briefly flash the Kotlin Android files in VS Code.

**TTS Block 4:**
```text
Judges can test the entire pipeline with zero setup on our live Firebase Hosting sandbox. You can inject secret keys, simulate a coding block that pushes friction past zero point seven five, and test the Android companion's offline Room queue syncing back to Firestore. <break time="0.4s" /> Under the hood, our Kotlin Android app runs the exact same nine-pattern scrubber, uses M.L. Kit for whiteboard text recognition, and integrates Firebase A.I. Logic on-device mode, backed by a strict security guard before every Firestore write.
```

### Scene 5 (2:18 to 2:38) - Tests and Closing
**Screen action:** Show terminal running `pnpm -r test` (19/19 passed). End on the Chiasma footer on `https://chiasma-23f64.web.app`.

**TTS Block 5:**
```text
All nineteen unit and integration tests pass, TypeScript compiles cleanly across every package, and the live sandbox is deployed on Firebase Hosting today. <break time="0.5s" /> With Chiasma, your secrets stay on your device, and cloud intelligence wakes only when it matters. Try the live demo now.
```

## Full Single-Paste ElevenLabs Script
```text
Every time you paste code into a cloud A.I. assistant, you risk leaking A.P.I. keys, tokens, or private business logic to a remote server. <break time="0.6s" /> Chiasma solves this by architecture. Inspired by the brain's optic chiasm, it splits A.I. into two hemispheres. System One runs locally on your device at zero cost. System Two in the cloud only wakes up when you are genuinely stuck. <break time="0.8s" />

Here is the Chiasma Chrome Extension running live. As I type a Stripe key and an email address into an editor, System One intercepts the text locally. Our nine-pattern privacy scrubber redacts every secret in memory, before a single byte ever touches the network. <break time="0.5s" /> Next, it distills the active context into a compact packet under three hundred tokens, using Chrome's built-in Prompt A.P.I. when available, with a fast local fallback. As long as friction stays below zero point seven five, everything stays on your device. When friction crosses that threshold, or when I press Alt, Shift, C, the router escalates only the scrubbed packet to System Two through Firebase A.I. Logic. <break time="0.8s" />

Let's verify this directly inside the Firebase Console. In Cloud Firestore, the synced context node only stores the redacted summary. Never the raw secret. <break time="0.5s" /> That same collection bridges cross-device context, so System Two can merge up to five recent nodes from Chrome and our Android companion app. Meanwhile, Firebase Remote Config lets us tune the friction threshold without shipping an update, and App Check protects every cloud request. <break time="0.8s" />

Judges can test the entire pipeline with zero setup on our live Firebase Hosting sandbox. You can inject secret keys, simulate a coding block that pushes friction past zero point seven five, and test the Android companion's offline Room queue syncing back to Firestore. <break time="0.5s" /> Under the hood, our Kotlin Android app runs the exact same nine-pattern scrubber, uses M.L. Kit for whiteboard text recognition, and integrates Firebase A.I. Logic on-device mode, backed by a strict security guard before every Firestore write. <break time="0.8s" />

All nineteen unit and integration tests pass, TypeScript compiles cleanly across every package, and the live sandbox is deployed on Firebase Hosting today. <break time="0.5s" /> With Chiasma, your secrets stay on your device, and cloud intelligence wakes only when it matters. Try the live demo now.
```
