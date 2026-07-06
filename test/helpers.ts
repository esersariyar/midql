import { readFileSync } from "node:fs";
import type { Schema } from "../src/core/types.js";

export function loadSchema(name: string): Schema {
  const url = new URL(`fixtures/${name}-schema.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Schema;
}
