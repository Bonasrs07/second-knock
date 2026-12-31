import { defineConfig } from 'vitest/config';

/** `vite build` makes the style sheet and the small script. `vite build --mode server` makes the server. */
export default defineConfig(({ mode }) =>
  mode === 'server'
    ? {
        publicDir: false,
        build: {
          emptyOutDir: false,
          lib: { entry: 'server/index.tsx', formats: ['es'], fileName: () => '_worker.js' },
        },
      }
    : {
        build: {
          assetsInlineLimit: 0,
          rolldownOptions: {
            input: 'web/page.ts',
            output: { entryFileNames: 'assets/page.js', assetFileNames: 'assets/[name][extname]' },
          },
        },
        test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 20_000 },
      },
);
