import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `base: "./"` keeps every asset path relative, so the same build works at a domain root and under
// a GitHub Pages repository sub-path. VITE_BASE overrides it when an absolute base is needed.
export default defineConfig({
  base: process.env.VITE_BASE || "./",
  plugins: [react()],
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 4000,
  },
});
