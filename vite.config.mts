import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
const packageVersion = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
).version;
const devNonce = "tk-canvas-local-dev";
export default defineConfig(({ command }) => ({
  define: { __APP_VERSION__: JSON.stringify(packageVersion) },
  plugins: [
    react(),
    {
      name: "local-dev-csp",
      apply: "serve",
      transformIndexHtml: (html) =>
        html.replace(
          "script-src 'self';",
          `script-src 'self' 'nonce-${devNonce}';`,
        ),
    },
  ],
  html: { cspNonce: command === "serve" ? devNonce : undefined },
  base: "./",
  server: { host: "127.0.0.1", port: 5178, strictPort: true },
  test: { include: ["tests/**/*.test.ts"] },
}));
