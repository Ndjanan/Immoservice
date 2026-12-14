/** @type {import('tailwindcss').Config} */
// Couleurs : variables de packages/shared/src/theme.css (les mêmes que le site).
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: { 50: "rgb(var(--brand-50) / <alpha-value>)", 100: "rgb(var(--brand-100) / <alpha-value>)", 200: "rgb(var(--brand-200) / <alpha-value>)", 500: "rgb(var(--brand-500) / <alpha-value>)", 600: "rgb(var(--brand-600) / <alpha-value>)", 700: "rgb(var(--brand-700) / <alpha-value>)", 800: "rgb(var(--brand-800) / <alpha-value>)", 900: "rgb(var(--brand-900) / <alpha-value>)" },
        navy: "rgb(var(--navy-rgb) / <alpha-value>)",
        sun: { DEFAULT: "rgb(var(--sun-rgb) / <alpha-value>)", soft: "rgb(var(--sun-soft-rgb) / <alpha-value>)" },
        slate: { 50: "rgb(var(--grey-50) / <alpha-value>)", 100: "rgb(var(--grey-100) / <alpha-value>)", 200: "rgb(var(--grey-200) / <alpha-value>)", 300: "rgb(var(--grey-300) / <alpha-value>)", 400: "rgb(var(--grey-400) / <alpha-value>)", 500: "rgb(var(--grey-500) / <alpha-value>)", 600: "rgb(var(--grey-600) / <alpha-value>)", 700: "rgb(var(--grey-700) / <alpha-value>)", 800: "rgb(var(--grey-800) / <alpha-value>)", 900: "rgb(var(--grey-900) / <alpha-value>)" }
      },
      fontFamily: { sans: ["Plus Jakarta Sans Variable", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica Neue", "Arial", "sans-serif"] },
      boxShadow: { soft: "var(--sh)", card: "0 4px 16px rgb(var(--brand-700) / .05)" }
    }
  },
  plugins: []
};
