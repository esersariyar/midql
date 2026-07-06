import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: process.env.MIDQL_INT ? [] : ["test/integration/**"],
    environment: "node",
  },
});
