import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "rgb(var(--bg) / <alpha-value>)",
        side: "rgb(var(--side) / <alpha-value>)",
        raised: "rgb(var(--raised) / <alpha-value>)",
        hover: "rgb(var(--hover) / <alpha-value>)",
        faint: "rgb(var(--faint) / <alpha-value>)",
        info: "rgb(var(--info) / <alpha-value>)",
        lime: "rgb(var(--lime) / <alpha-value>)",
        onlime: "rgb(var(--on-lime) / <alpha-value>)",
        long: "rgb(var(--long) / <alpha-value>)",
        short: "rgb(var(--short) / <alpha-value>)",
        fill: "rgb(var(--fill) / <alpha-value>)",
        onaccent: "rgb(var(--on-accent) / <alpha-value>)",
        surface: "rgb(var(--surface) / <alpha-value>)",
        card: "rgb(var(--card) / <alpha-value>)",
        edge: "rgb(var(--edge) / <alpha-value>)",
        ink: "rgb(var(--ink) / <alpha-value>)",
        sub: "rgb(var(--sub) / <alpha-value>)",
        mute: "rgb(var(--mute) / <alpha-value>)",
        pos: "rgb(var(--pos) / <alpha-value>)",
        neg: "rgb(var(--neg) / <alpha-value>)",
        warn: "rgb(var(--warn) / <alpha-value>)",
        accent: "rgb(var(--accent) / <alpha-value>)",
      },
      fontFamily: {
        // Inter, served with the app. "mono" is the same face with even-width figures.
        sans: ["var(--font-inter)", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["var(--font-inter)", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
      },
      opacity: { 12: "0.12" },
      borderRadius: { xl2: "1.25rem" },
      boxShadow: { pop: "var(--shadow-pop)" },
    },
  },
  plugins: [],
};
export default config;
