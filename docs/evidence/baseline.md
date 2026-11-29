# CHIASMA Evidence: P0 Baseline

- Date: 2026-11-30 (WIB)
- Branch: `evidence` (branched from `main` tagged `submission-safe` at commit `83cbd61`)
- Node: `v26.13.1`, pnpm: `v9.15.9`, Firebase JS SDK: `^12.19.0`

## Test Baseline
- Command: `pnpm -r test`
- Result: **19 passed** (`packages/shared-core`: 6/6, `packages/chrome-extension`: 13/13), exit code 0, zero lockfile warnings.

## TypeScript Baseline
- `packages/shared-core`: `tsc -p tsconfig.json` -> 0 errors
- `packages/chrome-extension`: `tsc --noEmit` -> 0 errors
- `packages/web-sandbox`: `tsc --noEmit` -> 0 errors

## Bundle Baseline
- `packages/chrome-extension/dist`: `background.js` 703.85 kB (176.49 kB gzip), `content.js` 1.19 kB (0.66 kB gzip), `sidepanel.js` 589.86 kB (163.61 kB gzip)
- `packages/web-sandbox/dist`: `index.js` 820.52 kB (214.90 kB gzip), `vendor-three` 518.56 kB, `vendor-react` 140.79 kB, `vendor-gsap` 70.93 kB, `vendor-lenis` 11.76 kB
