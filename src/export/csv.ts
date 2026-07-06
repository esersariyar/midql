import type { ResultSet } from "../core/types.js";

function escapeField(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  const text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(result: ResultSet): string {
  const lines = [result.columns.map(escapeField).join(",")];
  for (const row of result.rows) {
    lines.push(result.columns.map((column) => escapeField(row[column])).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}
