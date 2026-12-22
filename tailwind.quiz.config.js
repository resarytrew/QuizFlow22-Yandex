/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './services/templates/*.ts',
    './services/quizGenerator/*.ts',
    './src/engine/**/*.{js,ts}',
    '!**/__tests__/**',
  ],
};
