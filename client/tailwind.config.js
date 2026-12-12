/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        surface: 'var(--surface, var(--panel-fill))',
        surface2: 'var(--panel-fill-soft)',
        ink: 'var(--text-primary)',
        ink2: 'var(--text-secondary)',
        ink3: 'var(--text-muted)',
        line: 'var(--border)',
        accent: 'var(--accent)',
        'accent-hover': 'var(--accent-hover)',
        'accent-soft': 'var(--accent-soft)',
        accentcontrast: 'var(--accent-contrast)',
        success: 'var(--success)',
        warning: 'var(--warning)',
        danger: 'var(--danger)',
        panel: 'var(--panel-fill)',
        'panel-soft': 'var(--panel-fill-soft)',
        'panel-solid': 'var(--panel-solid)',
        'panel-border': 'var(--panel-border)',
      },
      borderRadius: {
        card: '18px',
        panel: '18px',
        glass: '28px',
        capsule: '999px',
        bubble: '17px',
      },
      boxShadow: {
        card: 'var(--shadow-card, none)',
        pop: 'var(--shadow-pop)',
        glass: 'var(--glass-shadow)',
        primary: 'var(--primary-shadow)',
      },
      fontFamily: {
        sans: [
          'Outfit',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
        display: ['Outfit', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
      },
      transitionDuration: {
        150: '150ms',
        180: '180ms',
        220: '220ms',
      },
      maxWidth: {
        reader: '780px',
        app: '1180px',
      },
      spacing: {
        11: '2.75rem',
        18: '4.5rem',
      },
      keyframes: {
        'fade-in': {
          '0%': { opacity: '0', transform: 'translateY(4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'slide-up': {
          '0%': { opacity: '0', transform: 'translateY(14px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'sheet-up': {
          '0%': { opacity: '0', transform: 'translateY(100%)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 180ms ease-out',
        'slide-up': 'slide-up 220ms ease-out',
        'sheet-up': 'sheet-up 240ms cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};
