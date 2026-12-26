import { defineConfig } from "vitest/config";

/** The crew's questions, put to the real model: see src/lou/crew-questions.live.ts. */
export default defineConfig({
  test: { include: ["src/lou/crew-questions.live.ts"], testTimeout: 15 * 60_000 },
});
