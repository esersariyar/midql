import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { historyFilePath } from "../config/paths.js";

export interface HistoryEntry {
  ts: string;
  connection: string;
  input: string;
  sql: string | null;
  rowCount: number | null;
  ok: boolean;
}

const MAX_LOADED_ENTRIES = 1000;

export function loadHistory(): HistoryEntry[] {
  const path = historyFilePath();
  if (!existsSync(path)) {
    return [];
  }
  const lines = readFileSync(path, "utf8").split("\n").filter(Boolean);
  const entries: HistoryEntry[] = [];
  for (const line of lines.slice(-MAX_LOADED_ENTRIES)) {
    try {
      entries.push(JSON.parse(line) as HistoryEntry);
    } catch {}
  }
  return entries;
}

export function appendHistory(entry: HistoryEntry): void {
  try {
    appendFileSync(historyFilePath(), `${JSON.stringify(entry)}\n`, "utf8");
  } catch {}
}

export function searchHistory(entries: HistoryEntry[], term: string): HistoryEntry[] {
  const needle = term.toLowerCase();
  return entries.filter((entry) => entry.input.toLowerCase().includes(needle));
}
