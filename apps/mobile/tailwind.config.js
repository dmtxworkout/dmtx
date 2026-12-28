/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        // Set by the brand (src/lib/brand.tsx), in the phone's light or dark mode.
        'bg': 'rgb(var(--bg) / <alpha-value>)',
        'surface': 'rgb(var(--surface) / <alpha-value>)',
        'surface-2': 'rgb(var(--surface-2) / <alpha-value>)',
        'surface-3': 'rgb(var(--surface-3) / <alpha-value>)',
        'line': 'rgb(var(--line) / <alpha-value>)',
        'line-2': 'rgb(var(--line-2) / <alpha-value>)',
        'ink': 'rgb(var(--ink) / <alpha-value>)',
        'ink-2': 'rgb(var(--ink-2) / <alpha-value>)',
        'ink-3': 'rgb(var(--ink-3) / <alpha-value>)',
        'ink-4': 'rgb(var(--ink-4) / <alpha-value>)',
        'accent': 'rgb(var(--accent) / <alpha-value>)',
        'accent-hover': 'rgb(var(--accent-hover) / <alpha-value>)',
        // What reads on the accent.
        'on-accent': 'rgb(var(--on-accent) / <alpha-value>)',
        'success': 'rgb(var(--success) / <alpha-value>)',
        'placeholder': 'rgb(var(--placeholder) / <alpha-value>)',
      },
      // The brand's typefaces (src/lib/brand.tsx says which face each one is).
      fontFamily: Object.fromEntries(['sans', 'medium', 'semibold', 'bold', 'heading', 'subheading', 'mono', 'mono-medium', 'mono-semibold', 'button'].map((k) => [k, [`var(--font-${k})`]])),
    },
  },
  plugins: [],
};
