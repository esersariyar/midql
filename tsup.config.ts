import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: { cli: "src/cli.ts" },
    format: "esm",
    target: "node18",
    platform: "node",
    banner: { js: "#!/usr/bin/env node" },
    clean: true,
    external: ["pg", "mysql2"],
  },
  {
    entry: { index: "src/index.ts" },
    format: "esm",
    target: "node18",
    platform: "node",
    dts: true,
    external: ["pg", "mysql2"],
  },
]);
