import type { Config } from 'tailwindcss';

/** Tailwind supplies the reset and the odd utility. The look itself lives in src/globals.css. */
export default { content: { relative: true, files: ['./index.html', './src/**/*.{ts,tsx}'] }, theme: { extend: {} }, plugins: [] } satisfies Config;
