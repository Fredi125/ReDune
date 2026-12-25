import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { serveEmulators } from "./vite.config";

// The player package's page (player.html, src/player/): the game without the
// studio, for tools/package.ts to put into the launcher.
export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [react(), serveEmulators()],
  build: { outDir: "release/site", emptyOutDir: true, sourcemap: false, rollupOptions: { input: "player.html" } },
});
