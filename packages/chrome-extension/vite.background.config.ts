/**
 * Vite config - background service worker only (IIFE).
 */
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const sharedCorePath = fileURLToPath(
  new URL("../shared-core/src/index.ts", import.meta.url),
);

export default defineConfig({
  resolve: {
    alias: { "@chiasma/shared-core": sharedCorePath },
  },
  build: {
    outDir: "dist",
    emptyOutDir: false,
    rollupOptions: {
      input: { background: resolve(__dirname, "src/background/service-worker.ts") },
      output: {
        entryFileNames: "[name].js",
        format: "iife",
      },
    },
    sourcemap: false,
  },
  define: {
    __FIREBASE_API_KEY__: JSON.stringify(process.env.VITE_FIREBASE_API_KEY ?? ""),
    __FIREBASE_PROJECT_ID__: JSON.stringify(process.env.VITE_FIREBASE_PROJECT_ID ?? ""),
    __FIREBASE_AUTH_DOMAIN__: JSON.stringify(process.env.VITE_FIREBASE_AUTH_DOMAIN ?? ""),
    __FIREBASE_STORAGE_BUCKET__: JSON.stringify(process.env.VITE_FIREBASE_STORAGE_BUCKET ?? ""),
    __FIREBASE_MESSAGING_SENDER_ID__: JSON.stringify(process.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? ""),
    __FIREBASE_APP_ID__: JSON.stringify(process.env.VITE_FIREBASE_APP_ID ?? ""),
    __APP_CHECK_DEBUG_TOKEN__: JSON.stringify(process.env.VITE_APP_CHECK_DEBUG_TOKEN ?? ""),
    __RECAPTCHA_SITE_KEY__: JSON.stringify(process.env.VITE_RECAPTCHA_SITE_KEY ?? ""),
    __GEMINI_CLOUD_MODEL__: JSON.stringify(process.env.VITE_GEMINI_CLOUD_MODEL ?? "gemini-2.5-flash-lite"),
    __FRICTION_THRESHOLD__: JSON.stringify(process.env.VITE_FRICTION_THRESHOLD ?? "0.75"),
  },
});
