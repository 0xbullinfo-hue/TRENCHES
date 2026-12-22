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
        // Base canvas & surfaces
        canvas: "#0A0E13", // Main background
        surface: {
          DEFAULT: "#11161D", // Primary card surface
          card: "#161C24",    // Elevated surface
          elevated: "#161C24",
          2: "#161C24",
          3: "#1C232D",       // Secondary surface
          secondary: "#1C232D",
        },
        "surface-card": "#161C24",
        "surface-elevated": "#161C24",
        "surface-secondary": "#1C232D",

        // Primary brand emerald
        brand: {
          DEFAULT: "#34D399",
          primary: "#34D399",
          hover: "#6EE7B7",
          bright: "#6EE7B7",
          muted: "#10B981",
          border: "#252D38",
          bg: "#0D281E",
          pill: "#6EE7B7",
          dim: "#065F46",
          ink: "#0A0E13",
        },

        // Category colours: Alpha Calls (Permanently Purple)
        alpha: {
          DEFAULT: "#A78BFA",
          primary: "#A78BFA",
          strong: "#8B5CF6",
          bg: "#1E1533",
          background: "#1E1533",
          border: "#5B3A91",
          text: "#EDE9FE",
        },

        // Category colours: Social Raids (Permanently Orange)
        raid: {
          DEFAULT: "#FB923C",
          primary: "#FB923C",
          strong: "#F97316",
          bg: "#2B1B10",
          background: "#2B1B10",
          border: "#9A4D1C",
          text: "#FFEDD5",
        },

        // Borders & Semantics (existing tokens preserved during additive Phase 1)
        border: {
          DEFAULT: "#252D38",
          default: "#252D38",
          hover: "#34404F",
        },
        line: "#252D38",
        muted: "#9AA3B2",
        dim: "#64748B",
        amber: "#F59E0B",
        idle: "#7C8594",
        danger: {
          DEFAULT: "#F6465D",
          solid: "#B42338",
        },

        // Definitive Master Patch v1.0 (Part 3.2): Ink Navy surfaces (`bg-ink-950` .. `border-ink-500`)
        // `DEFAULT` stays `#F8FAFC` for legacy `text-ink` consumers until Phase 11 cleanup.
        ink: {
          DEFAULT: "#F8FAFC",
          950: "#060D17",
          900: "#0A1628",
          850: "#0D1B30",
          800: "#101F38",
          750: "#142640",
          700: "#1A2E4D",
          600: "#243B5C",
          500: "#3A5170",
        },

        // Definitive Master Patch v1.0 (Part 3.2): Mint Green palette
        mint: {
          50: "#E8FFF7",
          100: "#C4FFE9",
          200: "#9BFAD5",
          300: "#6FF0BE",
          400: "#4BE5A8",
          500: "#2BD696",
          600: "#1DB47C",
          700: "#169165",
          800: "#0F6E4D",
          900: "#094B34",
        },

        // Ink Navy x Mint Green semantic text & status tokens (Part 3.2)
        tl: {
          primary: "#E0F5EC",
          accent: "#4BE5A8",
          secondary: "#8DB8A8",
          tertiary: "#6A9686",
          disabled: "#3F5A50",
          inverse: "#0A1628",
        },
        status: {
          success: "#4BE5A8",
          warning: "#F5B850",
          error: "#F87171",
          info: "#5BA9E8",
        },

        // Graphite x Mint Color System v1.0 (§2.2)
        graphite: {
          950: "#09090C",
          900: "#0E0E10",
          850: "#121216",
          800: "#16161A",
          750: "#1C1C22",
          700: "#22222A",
          600: "#2E2E38",
          500: "#4A4A56",
        },
        text: {
          "text-primary": "#E0F5EC",
          "text-accent": "#4BE5A8",
          "text-secondary": "#8DB8A8",
          "text-tertiary": "#6A9686",
          "text-disabled": "#3F5A50",
          "text-inverse": "#0E0E10",
          primary: "#E0F5EC",
          accent: "#4BE5A8",
          secondary: "#8DB8A8",
          tertiary: "#6A9686",
          disabled: "#3F5A50",
          inverse: "#0E0E10",
        },
        "text-primary": "#E0F5EC",
        "text-accent": "#4BE5A8",
        "text-secondary": "#8DB8A8",
        "text-tertiary": "#6A9686",
        "text-disabled": "#3F5A50",
        "text-inverse": "#0E0E10",
        price: {
          up: "#4BE5A8",
          down: "#F87171",
          flat: "#8DB8A8",
        },
      },
      backgroundColor: {
        canvas: "#0E0E10",
        surface: "#16161A",
        elevated: "#1C1C22",
        input: "#09090C",
      },
      boxShadow: {
        none: "none",
        DEFAULT: "none",
        sm: "none",
        md: "0 4px 12px rgba(0, 0, 0, 0.35)",
        lg: "0 10px 25px rgba(0, 0, 0, 0.45)",
        xl: "0 18px 40px rgba(0, 0, 0, 0.55)",
        "2xl": "0 25px 50px rgba(0, 0, 0, 0.65)",
        "pump-glow": "none",
        "pump-pill": "none",
      },
      borderColor: {
        DEFAULT: "#252D38",
        default: "#22222A",
        strong: "#2E2E38",
        accent: "#169165",
        hairline: "#252D38",
        "hairline-hover": "#34D399",
      },
      ringColor: {
        focus: "rgba(75, 229, 168, 0.4)",
      },
      borderRadius: {
        none: "0px",
        sm: "4px",
        DEFAULT: "8px",
        md: "6px",
        lg: "8px",
        xl: "12px",
        "2xl": "16px",
        full: "9999px",
        card: "12px",
        input: "8px",
        badge: "4px",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "Inter", "system-ui", "-apple-system", "sans-serif"],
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
