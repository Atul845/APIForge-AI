/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx}'
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        panel: '#161b22',
        surface: '#0d1117',
        border: '#30363d',
        accent: '#3fb950',
        accentBlue: '#58a6ff'
      }
    }
  },
  plugins: []
};
