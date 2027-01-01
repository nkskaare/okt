import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

/** Builds web/sw.js with the list of files the app needs to open without the server. */
const serviceWorker = () => ({
  name: "service-worker",
  apply: "build" as const,
  generateBundle(this: { emitFile(file: { type: "asset"; fileName: string; source: string }): unknown }, _: unknown, bundle: Record<string, unknown>) {
    const files = ["/", "/favicon.svg", "/icon.svg", "/manifest.webmanifest", ...Object.keys(bundle).filter((f) => /\.(js|css|woff2)$/.test(f)).map((f) => `/${f}`)].sort();
    const source = readFileSync(new URL("web/sw.js", import.meta.url), "utf8");
    const page = ["web/index.html", "web/public/favicon.svg", "web/public/icon.svg", "web/public/manifest.webmanifest"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join();
    const version = createHash("sha256").update(source + files.join() + page).digest("hex").slice(0, 12);
    this.emitFile({ type: "asset", fileName: "sw.js", source: source.replace("__FILES__", JSON.stringify(files)).replace("__VERSION__", version) });
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  root: "web",
  build: { outDir: "../dist", emptyOutDir: true },
  server: { proxy: { "/api": "http://localhost:3000" } },
  test: { root: ".", include: ["test/*.test.ts"] },
});
