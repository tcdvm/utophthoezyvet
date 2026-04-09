import daisyui from 'daisyui'

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './src/**/*.{vue,js,html}',
  ],
  plugins: [daisyui],
  daisyui: {
    // Use a single clean theme for this internal tool
    themes: [
      {
        ophtho: {
          'primary':         '#0369a1', // medical blue
          'primary-content': '#ffffff',
          'secondary':       '#0891b2',
          'accent':          '#0ea5e9',
          'neutral':         '#374151',
          'base-100':        '#ffffff',
          'base-200':        '#f3f4f6',
          'base-300':        '#e5e7eb',
          'base-content':    '#111827',
          'info':            '#0284c7',
          'success':         '#16a34a',
          'warning':         '#d97706',
          'error':           '#dc2626',
        },
      },
    ],
    darkTheme: false,
    logs: false,
  },
}
