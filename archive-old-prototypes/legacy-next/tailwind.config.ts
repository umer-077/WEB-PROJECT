import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#fbf6ea', ink: '#33201a', butter: '#f7c95c', sky: '#bfdbe8', berry: '#b83a26', cream: '#fffdf8',
      },
      fontFamily: { display: ['var(--font-display)', 'Arial', 'sans-serif'], hand: ['var(--font-hand)', 'cursive'] },
      boxShadow: { sketch: '4px 4px 0 #33201a' },
    },
  },
  plugins: [],
};

export default config;
