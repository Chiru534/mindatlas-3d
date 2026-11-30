/** @type {import('tailwindcss').Config} */

// Coroner's-lab palette. The stock Tailwind scale names are kept so every component
// re-themes from one place:
//   slate   -> cold steel slab greys, with bone at the light end
//   violet  -> "ether": the cold lightning blue used for focus and selection
//   emerald -> "galvanic": the reanimation lime, reserved for anything alive / passing
//   rose    -> "arterial": rot, curses, compiler errors
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        slate: {
          50: '#f4f1e6',
          100: '#ece8da',
          200: '#d6d8cf',
          300: '#b4bfbe',
          400: '#879a9d',
          500: '#5f7479',
          600: '#41555b',
          700: '#2a3a40',
          800: '#1b282d',
          850: '#141e23',
          900: '#10181c',
          950: '#0a1013',
        },
        violet: {
          50: '#effbff',
          100: '#d9f4fc',
          200: '#b6e8f8',
          300: '#8fdaf2',
          400: '#62c6e6',
          500: '#3aaed3',
          600: '#2590b3',
          700: '#1e7390',
          800: '#1b5a70',
          900: '#17475a',
          950: '#0c2c39',
        },
        emerald: {
          50: '#f8fde8',
          100: '#effbc9',
          200: '#e2f79b',
          300: '#d3f26c',
          400: '#c2ea45',
          500: '#a6d426',
          600: '#82ab18',
          700: '#628217',
          800: '#4d6618',
          900: '#415519',
          950: '#212f08',
        },
        rose: {
          50: '#fff1f0',
          100: '#ffdfdd',
          200: '#ffc4c1',
          300: '#ff9c97',
          400: '#f96f69',
          500: '#ee4a44',
          600: '#d72f2a',
          700: '#b32320',
          800: '#93211f',
          900: '#7a2220',
          950: '#420d0c',
        },
      },
      fontFamily: {
        sans: ['"Bricolage Grotesque"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
