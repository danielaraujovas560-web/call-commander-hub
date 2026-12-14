import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";

// Configuração padrão do TanStack Start com SSR em Node.
// O preset "node-server" faz o build gerar um servidor HTTP Node.js
// executável com "node .output/server/index.mjs", em vez de um Worker Cloudflare.
export default defineConfig({
  plugins: [
    tanstackStart({
      importProtection: {
        behavior: "error",
        client: {
          files: ["**/server/**"],
          specifiers: ["server-only"],
        },
      },
    }),
    react(),
    tailwindcss(),
    nitro({
      preset: "node-server",
    }),
  ],
  build: {
    sourcemap: false,
  },
  css: {
    transformer: "lightningcss",
  },
  resolve: {
    alias: { "@": `${process.cwd()}/src` },
    tsconfigPaths: true,
    dedupe: ["react", "react-dom", "@tanstack/react-query", "@tanstack/query-core"],
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
    ignoreOutdatedRequests: true,
  },
  server: {
    host: "127.0.0.1",
    port: 8080,
    allowedHosts: ["pabxvirtualdev.duckdns.org", "pabxvirtual.duckdns.org"],
  },
});
