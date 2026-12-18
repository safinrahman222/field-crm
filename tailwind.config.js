/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Design tokens shared with src/styles/global.css (WCAG 2.1 AA contrast target).
        brand: {
          50: '#eef4ff',
          100: '#dbe7ff',
          500: '#2563eb',
          600: '#1d4ed8',
          700: '#1e40af',
        },
        ink: '#0f172a',
        muted: '#475569',
        success: '#15803d',
        warning: '#b45309',
        danger: '#b91c1c',
      },
      minHeight: { tap: '44px' },
      minWidth: { tap: '44px' },
    },
  },
  plugins: [],
};
