import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Repointed to the author's NCC/HPM project's design system (navy sidebar,
        // blue/purple/green accents, Inter everywhere) at the user's explicit request —
        // same token names as before so no component className strings needed to
        // change just to pick up new colors, only the hex values moved. See
        // CLAUDE.md for why this isn't the original warm editorial palette anymore.
        ink: "#0F172A", // was #16202B — now matches reference's --text-dark / --bg-dark
        "ink-soft": "#475569", // was #2A3A49 — now matches reference's --text-mid
        paper: "#F8FAFC", // was #F1F0EA (warm) — now reference's cool --bg-main
        panel: "#FFFFFF", // unchanged — already matched reference's --bg-white
        line: "#E2E8F0", // was #DEDCD2 — now matches reference's --border
        "line-dark": "#334155", // new — reference's --border-dark, for borders on dark bg
        amber: "#3B82F6", // was #C8912B (brown-gold) — now reference's --accent (blue)
        "amber-hover": "#2563EB", // new — reference's --accent-hover
        "amber-soft": "#DBEAFE", // was #F3E3C2 — now reference's --accent-light
        teal: "#059669", // was #2F6F62 — now reference's --green
        "teal-soft": "#D1FAE5", // was #DCEAE6 — now reference's --green-light
        rust: "#EF4444", // was #B84C3E — now reference's error/stop-button red
        "rust-soft": "#FEE2E2", // was #F3DAD6 — lighter red background to match
        purple: "#8B5CF6", // new — reference's --purple, used sparingly for gradient accents
        "purple-soft": "#EDE9FE", // new — reference's --purple-light
        gold: "#F59E0B", // new — reference's --gold, used sparingly (e.g. mid-relevance bar)
      },
      fontFamily: {
        // Single-typeface system now, matching the reference exactly — hierarchy
        // comes from weight/letter-spacing, not a second serif face. The
        // Source_Serif_4 font and "serif" key are gone; see layout.tsx.
        sans: ["var(--font-inter)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: {
        sm: "4px",
        DEFAULT: "6px",
      },
    },
  },
  plugins: [],
};
export default config;
