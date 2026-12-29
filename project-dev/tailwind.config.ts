import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  safelist: [
    "text-text-primary",
    "text-text-accent",
    "text-text-secondary",
    "text-text-tertiary",
    "text-text-disabled",
    "text-text-inverse",
  ],
  theme: {
    extend: {
      screens: {
        xs: "480px",
      },
      colors: {
        // Brand Core Cream x Trench Green x Orange Palette
        cream: "#F7F0D9",
        card: "#FFFDF2",
        surfaceMuted: "#EEE8D4",
        trench: {
          DEFAULT: "#142015",
          green: "#142015",
          secondary: "#263B2A",
          border: "#263B2A",
          ink: "#142015",
        },
        orange: {
          DEFAULT: "#E67E22",
          hover: "#D16D16",
          soft: "#FCECD8",
        },

        // Base canvas & surfaces (mapped to cream / ivory / stone)
        canvas: "#F7F0D9",
        surface: {
          DEFAULT: "#FFFDF2",
          card: "#FFFDF2",
          elevated: "#EEE8D4",
          muted: "#EEE8D4",
          2: "#EEE8D4",
          3: "#E4DDC7",
          secondary: "#EEE8D4",
        },
        "surface-card": "#FFFDF2",
        "surface-elevated": "#EEE8D4",
        "surface-secondary": "#EEE8D4",

        // Primary brand emerald/green
        brand: {
          DEFAULT: "#142015",
          primary: "#142015",
          hover: "#263B2A",
          bright: "#263B2A",
          muted: "#263B2A",
          border: "#263B2A",
          bg: "#E4EDE2",
          pill: "#E4EDE2",
          dim: "#142015",
          ink: "#FFFDF2",
        },

        // Category colours: Alpha Calls (Trench Green — no purple UI accent)
        alpha: {
          DEFAULT: "#142015",
          primary: "#142015",
          strong: "#263B2A",
          bg: "#E4EDE2",
          background: "#E4EDE2",
          border: "#263B2A",
          text: "#142015",
        },

        // Category colours: Social Raids (Orange)
        raid: {
          DEFAULT: "#E67E22",
          primary: "#E67E22",
          strong: "#D16D16",
          bg: "#FCECD8",
          background: "#FCECD8",
          border: "#C96A16",
          text: "#7C3B08",
        },

        // Borders & Semantics
        border: {
          DEFAULT: "#263B2A",
          default: "#C8C2AD",
          hover: "#263B2A",
        },
        line: "#C8C2AD",
        muted: "#667365",
        dim: "#667365",
        amber: "#E67E22",
        idle: "#667365",
        danger: {
          DEFAULT: "#B64032",
          solid: "#B64032",
        },

        ink: {
          DEFAULT: "#142015",
          950: "#142015",
          900: "#1E2D1F",
          850: "#263B2A",
          800: "#2F4532",
          750: "#3E5641",
          700: "#4F6752",
          600: "#667365",
          500: "#8B9388",
        },

        // Trench Green semantic ramp overriding old neon mint for crisp cream legibility
        mint: {
          50: "#F2F7F1",
          100: "#E4EDE2",
          200: "#C6DBC1",
          300: "#142015",
          400: "#142015",
          500: "#263B2A",
          600: "#0C140D",
          700: "#263B2A",
          800: "#142015",
          900: "#DCE7D8",
        },

        tl: {
          primary: "#142015",
          accent: "#142015",
          secondary: "#465547",
          tertiary: "#667365",
          disabled: "#8B9388",
          inverse: "#FFFDF2",
        },
        status: {
          success: "#142015",
          warning: "#E67E22",
          error: "#B64032",
          info: "#263B2A",
        },

        graphite: {
          950: "#EAE3CC",
          900: "#F7F0D9",
          850: "#F4EED9",
          800: "#FFFDF2",
          750: "#EEE8D4",
          700: "#C8C2AD",
          600: "#8D9688",
          500: "#667365",
        },
        text: {
          "text-primary": "#142015",
          "text-accent": "#142015",
          "text-secondary": "#465547",
          "text-tertiary": "#667365",
          "text-disabled": "#8B9388",
          "text-inverse": "#FFFDF2",
          primary: "#142015",
          accent: "#142015",
          secondary: "#465547",
          tertiary: "#667365",
          disabled: "#8B9388",
          inverse: "#FFFDF2",
        },
        "text-primary": "#142015",
        "text-accent": "#142015",
        "text-secondary": "#465547",
        "text-tertiary": "#667365",
        "text-disabled": "#8B9388",
        "text-inverse": "#FFFDF2",
        price: {
          up: "#142015",
          down: "#B64032",
          flat: "#667365",
        },
      },
      backgroundColor: {
        canvas: "#F7F0D9",
        surface: "#FFFDF2",
        elevated: "#EEE8D4",
        input: "#FFFDF2",
      },
      boxShadow: {
        none: "none",
        DEFAULT: "none",
        sm: "none",
        sticker: "3px 3px 0 rgba(20, 32, 21, 0.15)",
        md: "0 4px 12px rgba(20, 32, 21, 0.08)",
        lg: "0 10px 25px rgba(20, 32, 21, 0.12)",
        xl: "0 18px 40px rgba(20, 32, 21, 0.14)",
        "2xl": "0 25px 50px rgba(20, 32, 21, 0.18)",
        "pump-glow": "none",
        "pump-pill": "none",
      },
      borderColor: {
        DEFAULT: "#C8C2AD",
        default: "#C8C2AD",
        strong: "#263B2A",
        accent: "#142015",
        hairline: "#C8C2AD",
        "hairline-hover": "#142015",
      },
      ringColor: {
        focus: "rgba(20, 32, 21, 0.35)",
      },
      borderRadius: {
        none: "0px",
        sm: "4px",
        DEFAULT: "10px",
        md: "10px",
        lg: "12px",
        xl: "16px",
        "2xl": "20px",
        full: "9999px",
        card: "16px",
        control: "10px",
        pill: "999px",
        input: "10px",
        badge: "999px",
      },
      fontFamily: {
        display: ["var(--font-display)", "cursive"],
        heading: ["var(--font-heading)", "cursive"],
        marker: ["var(--font-marker)", "cursive"],
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-mono)", "JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      fontSize: {
        "2xs": ["11px", { lineHeight: "14px" }],
        xs: ["12px", { lineHeight: "16px" }],
        sm: ["13px", { lineHeight: "20px" }],
        "workspace-title": ["24px", { lineHeight: "32px", letterSpacing: "-0.02em", fontWeight: "700" }],
        "section-title": ["16px", { lineHeight: "24px", letterSpacing: "-0.01em", fontWeight: "600" }],
        "research-body": ["14px", { lineHeight: "22px", fontWeight: "400" }],
        "research-meta": ["12px", { lineHeight: "16px", fontWeight: "500" }],
      },
      maxWidth: {
        terminal: "1360px",
      },
    },
  },
  plugins: [],
};

export default config;
