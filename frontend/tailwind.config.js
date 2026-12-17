const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ground: token('ground'),
        surface: token('surface'),
        raised: token('raised'),
        line: token('line'),
        ink: token('ink'),
        mute: token('mute'),
        faint: token('faint'),
        lamp: token('lamp'),
        'lamp-ink': token('lamp-ink'),
        'lamp-text': token('lamp-text'),
        tide: token('tide'),
        'tide-ink': token('tide-ink'),
        'tide-text': token('tide-text'),
        ember: token('ember'),
        'ember-ink': token('ember-ink'),
        'ember-text': token('ember-text'),
      },
      fontFamily: {
        sans: ['"Instrument Sans"', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
        display: ['"Archivo"', '"Arial Narrow"', 'Impact', 'sans-serif'],
      },
      borderRadius: {
        control: '14px',
        sheet: '26px',
      },
      keyframes: {
        'sheet-in': { from: { transform: 'translateY(24px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        'toast-in': { from: { transform: 'translateY(12px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        'live-pulse': { '0%, 100%': { opacity: '1' }, '50%': { opacity: '.35' } },
        breathe: {
          '0%': { transform: 'scale(.78)' },
          '37.5%': { transform: 'scale(1.06)' },
          '62.5%': { transform: 'scale(1.06)' },
          '100%': { transform: 'scale(.78)' },
        },
        'wave-drift': { from: { backgroundPositionX: '0' }, to: { backgroundPositionX: '-240px' } },
      },
      animation: {
        'sheet-in': 'sheet-in .28s cubic-bezier(.2,.8,.2,1)',
        'toast-in': 'toast-in .22s ease-out',
        'live-pulse': 'live-pulse 2.4s ease-in-out infinite',
        breathe: 'breathe 8s ease-in-out infinite',
        'wave-drift': 'wave-drift 9s linear infinite',
      },
    },
  },
  plugins: [],
};
