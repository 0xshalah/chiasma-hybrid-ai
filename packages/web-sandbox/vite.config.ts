import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const sharedCorePath = fileURLToPath(
  new URL("../shared-core/src/index.ts", import.meta.url),
);

export default defineConfig({
  plugins: [react()],
  // .env lives at the repo root, one level above this package
  envDir: resolve(fileURLToPath(new URL(".", import.meta.url)), "../.."),
  base: process.env.VITE_BASE || "/chiasma-hybrid-ai/",
  resolve: {
    alias: {
      "@chiasma/shared-core": sharedCorePath,
    },
  },
  server: {
    port: 5173,
    host: "127.0.0.1",
  },
  build: {
    outDir: "dist",
    sourcemap: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-three": ["three"],
          "vendor-gsap": ["gsap"],
          "vendor-lenis": ["@studio-freight/lenis"],
          "vendor-react": ["react", "react-dom"],
        },
      },
    },
  },
});
