import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";

const base = process.env["ROADMATE_BASE_PATH"] || "/";
if (!/^\/(?:[\w-]+\/)*$/.test(base))
  throw new Error("ROADMATE_BASE_PATH must be an absolute directory path with a trailing slash.");

export default defineConfig(({ command }) => ({
  base,
  plugins: [
    tailwindcss(),
    tanstackStart({ server: { entry: "server" }, vite: { installDevServerMiddleware: true } }),
    react(),
    ...(command === "build"
      ? [
          nitro({
            defaultPreset: process.env.VERCEL ? "vercel" : "node-server",
            baseURL: base,
          }),
        ]
      : []),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
      "@tanstack/react-router",
    ],
  },
  // Preload lazy workspace dependencies so optimization cannot load a second
  // copy of React after the first render. Mapping stays browser-only.
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "leaflet",
      "@supabase/supabase-js",
      "@tanstack/react-query",
      "lucide-react",
      "@radix-ui/react-slot",
      "@radix-ui/react-dialog",
      "@radix-ui/react-slider",
      "sonner",
    ],
  },
}));
