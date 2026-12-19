/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        cyber: {
          950: '#040914',
          900: '#070F20',
          850: '#0B152A',
          800: '#0F1C36',
          700: '#162749',
          600: '#1F3561',
        },
        navy: {
          950: '#050B18',
          900: '#091326',
          850: '#0C1A33',
          800: '#102242',
          700: '#172E57',
          600: '#213E70',
        },
        surface: {
          canvas: '#050B18',
          inset: '#040914',
          card: '#0B152A',
          raised: '#0F1C36',
        },
        risk: {
          safe: '#34D399',
          suspicious: '#FB923C',
          high: '#F87171',
          pending: '#FACC15',
        },
        brand: {
          50: '#EFF6FF',
          100: '#DBEAFE',
          200: '#BFDBFE',
          300: '#93C5FD',
          400: '#60A5FA',
          500: '#3B82F6',
          600: '#2563EB',
          700: '#1D4ED8',
          800: '#1E40AF',
        },
        accent: {
          300: '#C4B5FD',
          400: '#A78BFA',
          500: '#8B5CF6',
          600: '#7C3AED',
          700: '#6D28D9',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        card: '0 10px 28px rgba(2, 6, 23, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.045)',
        panel: '0 18px 48px rgba(2, 6, 23, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.055)',
        subtle: '0 2px 8px rgba(2, 6, 23, 0.25)',
        glow: '0 0 24px rgba(59, 130, 246, 0.22)',
        'glow-purple': '0 0 24px rgba(139, 92, 246, 0.18)',
      },
      keyframes: {
        fadeInUp: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        'fade-in-up': 'fadeInUp 0.35s ease-out both',
        shimmer: 'shimmer 2.2s linear infinite',
      },
    },
  },
  plugins: [],
};
