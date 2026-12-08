import type { Config } from 'tailwindcss';

/**
 * FocusMint unified design system.
 * Tokens extracted verbatim from the Stitch prototype
 * (`_stitch_reference/focusmint_dashboard/code.html` → <script id="tailwind-config">).
 * Font families resolve to CSS variables injected by next/font in app/layout.tsx.
 */
const config: Config = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './hooks/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: '#090D16',
        'on-surface': '#EEF0FE',
        'on-surface-muted': '#8D909D',
        'surface-container': '#111827',
        'surface-container-high': '#181B25',
        'surface-tint': '#121E18',
        outline: '#434751',
        'outline-variant': '#1F2937',
        primary: '#10B981',
        'on-primary': '#002113',
        'primary-container': '#003824',
        'on-primary-container': '#6FFBBE',
        secondary: '#F59E0B',
        'on-secondary': '#2A1700',
        'secondary-container': '#472A00',
        'on-secondary-container': '#FFDDB8',
        error: '#FF5449',
        'on-error': '#2A2A2A',
        'error-container': '#690005',
        'on-error-container': '#FFDAD6',
      },
      borderRadius: {
        sm: '6px',
        DEFAULT: '8px',
        md: '12px',
        lg: '16px',
        xl: '24px',
        full: '9999px',
      },
      spacing: {
        'gutter-xs': '4px',
        'gutter-sm': '8px',
        'gutter-md': '16px',
        'gutter-lg': '24px',
        'gutter-xl': '32px',
        section: '48px',
        'page-margin': '24px',
      },
      fontFamily: {
        display: ['var(--font-red-hat-mono)', 'sans-serif'],
        headline: ['var(--font-red-hat-text)', 'sans-serif'],
        title: ['var(--font-red-hat-text)', 'sans-serif'],
        body: ['var(--font-instrument-sans)', 'sans-serif'],
        label: ['var(--font-instrument-sans)', 'sans-serif'],
        mono: ['var(--font-red-hat-mono)', 'monospace'],
      },
      fontSize: {
        'display-lg': ['48px', { lineHeight: '52px', letterSpacing: '-1px', fontWeight: '700' }],
        'display-lg-mobile': ['32px', { lineHeight: '36px', letterSpacing: '-0.5px', fontWeight: '700' }],
        'headline-lg': ['28px', { lineHeight: '34px', letterSpacing: '-0.4px', fontWeight: '700' }],
        'headline-md': ['20px', { lineHeight: '28px', letterSpacing: '-0.2px', fontWeight: '600' }],
        'title-md': ['16px', { lineHeight: '24px', letterSpacing: '0px', fontWeight: '600' }],
        'body-lg': ['16px', { lineHeight: '24px', letterSpacing: '0px', fontWeight: '400' }],
        'body-md': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '400' }],
        'label-lg': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '600' }],
        'label-sm': ['12px', { lineHeight: '16px', letterSpacing: '0.2px', fontWeight: '500' }],
        'mono-lg': ['24px', { lineHeight: '28px', letterSpacing: '-0.5px', fontWeight: '700' }],
        'mono-md': ['16px', { lineHeight: '22px', letterSpacing: '0px', fontWeight: '600' }],
        'mono-sm': ['12px', { lineHeight: '16px', letterSpacing: '0px', fontWeight: '600' }],
      },
      transitionDuration: {
        'state-change': '120ms',
        'surface-enter': '240ms',
        'surface-exit': '160ms',
      },
      transitionDelay: {
        'state-change': '0ms',
        'surface-enter': '0ms',
        'surface-exit': '0ms',
      },
      transitionTimingFunction: {
        'state-change': 'ease-out',
        'surface-enter': 'cubic-bezier(0.2, 0, 0, 1)',
        'surface-exit': 'cubic-bezier(0.3, 0, 1, 1)',
      },
      keyframes: {
        'surface-in': {
          from: { opacity: '0', transform: 'translateY(8px) scale(0.98)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'pulse-ring': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.55' },
        },
      },
      animation: {
        'surface-in': 'surface-in 240ms cubic-bezier(0.2, 0, 0, 1) both',
        'pulse-ring': 'pulse-ring 1.2s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
