import type { DangerLevel, QueryAst } from "../core/types.js";

export function classifyAst(ast: QueryAst): DangerLevel {
  switch (ast.kind) {
    case "select":
    case "insert":
    case "createTable":
      return "safe";
    case "update":
    case "delete":
      return ast.where ? "destructive" : "catastrophic";
    case "dropTable":
      return "catastrophic";
  }
}

export function astIsWrite(ast: QueryAst): boolean {
  return ast.kind !== "select";
}

const readOnlyStarters = new Set([
  "select",
  "show",
  "explain",
  "describe",
  "desc",
  "table",
  "values",
  "begin",
  "start",
  "commit",
  "rollback",
  "end",
  "set",
]);

const writeKeywords = /\b(insert|update|delete|drop|truncate|alter|create|grant|revoke|vacuum)\b/i;

export function rawSqlIsWrite(sql: string): boolean {
  const first = sql.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  if (first === "with") {
    return writeKeywords.test(sql.replace(/'[^']*'/g, ""));
  }
  return !readOnlyStarters.has(first);
}

export function classifyRawSql(sql: string): DangerLevel {
  const stripped = sql.replace(/'[^']*'/g, "").toLowerCase();
  const first = stripped.trim().split(/\s+/)[0] ?? "";
  if (first === "drop" || first === "truncate") {
    return "catastrophic";
  }
  if (first === "delete" || first === "update") {
    return /\bwhere\b/.test(stripped) ? "destructive" : "catastrophic";
  }
  return "safe";
}

export function extractRawTargetTable(sql: string): string | null {
  const stripped = sql.trim();
  const deleteMatch = /^delete\s+from\s+([\w".`]+)/i.exec(stripped);
  if (deleteMatch?.[1]) {
    return deleteMatch[1].replace(/["`]/g, "");
  }
  const updateMatch = /^update\s+([\w".`]+)/i.exec(stripped);
  if (updateMatch?.[1]) {
    return updateMatch[1].replace(/["`]/g, "");
  }
  const dropMatch = /^(?:drop|truncate)\s+table\s+(?:if\s+exists\s+)?([\w".`]+)/i.exec(stripped);
  if (dropMatch?.[1]) {
    return dropMatch[1].replace(/["`]/g, "");
  }
  const truncateMatch = /^truncate\s+([\w".`]+)/i.exec(stripped);
  if (truncateMatch?.[1]) {
    return truncateMatch[1].replace(/["`]/g, "");
  }
  return null;
}
