import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

// The route tests boot an in-memory PGlite (Postgres compiled to WASM), migrate it and seed the
// fixture world for every `signInAs`. Alone that takes well under a second; with every test file
// booting databases in parallel on a busy machine, a hook or test can pass vitest's 5 s / 10 s
// defaults while it waits for CPU. So: a ceiling that only catches a real hang, and at most half
// the cores as workers (each PGlite is CPU-bound, and more of them only queue for the same cores).
export default defineConfig({
  test: {
    testTimeout: 30_000,
    hookTimeout: 60_000,
    maxWorkers: Math.max(2, Math.floor(availableParallelism() / 2)),
  },
});
