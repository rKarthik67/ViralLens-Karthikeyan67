import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#16202B",
        "ink-soft": "#2A3A49",
        paper: "#F1F0EA",
        panel: "#FFFFFF",
        line: "#DEDCD2",
        amber: "#C8912B",
        "amber-soft": "#F3E3C2",
        teal: "#2F6F62",
        "teal-soft": "#DCEAE6",
        rust: "#B84C3E",
        "rust-soft": "#F3DAD6",
      },
      fontFamily: {
        serif: ["var(--font-source-serif)", "Georgia", "serif"],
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
