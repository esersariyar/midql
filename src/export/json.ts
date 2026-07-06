import type { ResultSet } from "../core/types.js";

export function toJson(result: ResultSet): string {
  return `${JSON.stringify(result.rows, null, 2)}\n`;
}
