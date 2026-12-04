import type { Config } from "tailwindcss";

/**
 * Tailwind CSS v4 — this file is used for IDE type-checking and editor
 * completions. The authoritative theme tokens live in globals.css via @theme.
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        void:     "#0A0A0C",
        phosphor: "#39FF14",
        amber:    "#FFB000",
        crimson:  "#FF2A2A",
        dim:      "#1A1A1E",
        paper:    "#ECECEA",
        surface:  "#F5F5F2",
        ink:      "#111111",
        muted:    "#666660",
        rule:     "#D2D2CC",
        accent:   "#B83A12",
      },
      fontFamily: {
        sans:  ['"Helvetica Neue"', "Helvetica", "Arial", "sans-serif"],
        mono:  ['"JetBrains Mono"', "monospace"],
        serif: ["Georgia", '"Times New Roman"', "serif"],
      },
    },
  },
};

export default config;
