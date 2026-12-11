import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import dts from "vite-plugin-dts";
import preserveDirectives from "rollup-plugin-preserve-directives";

// Pure ESM library build, mirroring @kanzo-tech/ui. Every package it leans on stays external: the
// charts are clients of the page's one coordinator and draw with the consumer's one copy of each.
export default defineConfig({
  plugins: [
    react(),
    dts({
      entryRoot: "src",
      include: ["src"],
      exclude: ["src/**/*.test.ts", "src/**/*.test.tsx"],
      tsconfigPath: "./tsconfig.json",
    }),
  ],
  build: {
    lib: {
      entry: { index: resolve(__dirname, "src/index.ts") },
      formats: ["es"],
    },
    rollupOptions: {
      external: (id) =>
        id === "react" ||
        id === "react-dom" ||
        id === "react/jsx-runtime" ||
        // Every sibling, by scope rather than by name, subpaths included (`@kanzo-tech/ui`'s
        // vite.config.ts has the history of the two times a list by name inlined one).
        /^@kanzo-tech\//.test(id) ||
        /^@ark-ui\//.test(id) ||
        /^@tanstack\//.test(id) ||
        /^@uwdata\//.test(id) ||
        /^@duckdb\//.test(id) ||
        /^lucide-react(\/|$)/.test(id) ||
        id === "tailwind-variants" ||
        id === "valibot",
      // Rollup drops `"use client"` when it merges modules; every part here is a client component.
      plugins: [preserveDirectives()],
      output: {
        preserveModules: true,
        preserveModulesRoot: "src",
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name]-[hash].js",
      },
    },
    sourcemap: true,
    emptyOutDir: true,
  },
});
