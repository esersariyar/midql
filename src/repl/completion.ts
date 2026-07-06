import type { Schema, Table } from "../core/types.js";
import { extractClauses } from "../nl/clauses.js";
import { findTable } from "../nl/entities.js";
import { buildFkGraph } from "../nl/joins.js";
import { dropFillers, tokenize } from "../nl/tokenizer.js";
import { hasSqlShape, startsWithSqlKeyword } from "./controller.js";

export interface Suggestion {
  text: string;
  detail: string;
}

export interface CompletionResult {
  suggestions: Suggestion[];
  apply(suggestion: Suggestion): string;
}

const intentVerbs: Suggestion[] = [
  { text: "show", detail: "select rows" },
  { text: "find", detail: "select with a filter" },
  { text: "count", detail: "count rows" },
  { text: "average", detail: "aggregate a column" },
  { text: "sum", detail: "aggregate a column" },
  { text: "add", detail: "insert a row" },
  { text: "update", detail: "modify rows" },
  { text: "delete", detail: "remove rows" },
  { text: "describe", detail: "table structure" },
  { text: "create table", detail: "new table" },
  { text: "drop table", detail: "remove a table" },
  { text: "show tables", detail: "list tables" },
];

const connectorSuggestions: Suggestion[] = [
  { text: "which has", detail: "add a filter" },
  { text: "where", detail: "add a filter" },
  { text: "sorted by", detail: "order results" },
  { text: "first 10", detail: "limit results" },
];

const operatorsByKind: Record<string, Suggestion[]> = {
  number: [
    { text: ">", detail: "greater than" },
    { text: "<", detail: "less than" },
    { text: "between", detail: "range" },
    { text: "is", detail: "equals" },
  ],
  text: [
    { text: "is", detail: "equals" },
    { text: "contains", detail: "substring match" },
    { text: "starts with", detail: "prefix match" },
    { text: "is null", detail: "missing value" },
  ],
  boolean: [
    { text: "is true", detail: "" },
    { text: "is false", detail: "" },
  ],
  date: [
    { text: ">", detail: "after" },
    { text: "<", detail: "before" },
    { text: "between", detail: "range" },
  ],
};

const sqlKeywords = [
  "SELECT",
  "FROM",
  "WHERE",
  "JOIN",
  "LEFT JOIN",
  "GROUP BY",
  "ORDER BY",
  "LIMIT",
  "INSERT INTO",
  "VALUES",
  "UPDATE",
  "SET",
  "DELETE FROM",
  "AND",
  "OR",
  "BEGIN",
  "COMMIT",
  "ROLLBACK",
];

function prefixFilter(suggestions: Suggestion[], prefix: string): Suggestion[] {
  if (!prefix) {
    return suggestions;
  }
  const lower = prefix.toLowerCase();
  return suggestions.filter((suggestion) => suggestion.text.toLowerCase().startsWith(lower));
}

function tableSuggestions(schema: Schema): Suggestion[] {
  return [...schema.tables]
    .sort((a, b) => b.approxRowCount - a.approxRowCount)
    .map((table) => ({ text: table.name, detail: `~${table.approxRowCount} rows` }));
}

function columnSuggestions(base: Table, schema: Schema): Suggestion[] {
  const own = base.columns.map((column) => ({
    text: column.name,
    detail: column.dataType,
  }));
  const graph = buildFkGraph(schema);
  const reachable = new Set((graph.get(base.name) ?? []).map((edge) => edge.to));
  const foreign: Suggestion[] = [];
  for (const table of schema.tables) {
    if (table.name === base.name || !reachable.has(table.name)) {
      continue;
    }
    for (const column of table.columns) {
      if (column.isPrimaryKey || column.name.endsWith("_id")) {
        continue;
      }
      foreign.push({ text: column.name, detail: `${table.name}, joined` });
    }
  }
  return [...own, ...foreign];
}

interface BufferParts {
  head: string;
  partial: string;
}

function splitBuffer(buffer: string): BufferParts {
  const match = /^(.*?)([\w.]*)$/s.exec(buffer);
  return { head: match?.[1] ?? buffer, partial: match?.[2] ?? "" };
}

export function complete(
  buffer: string,
  schema: Schema | null,
  sqlLock: boolean,
): CompletionResult {
  const { head, partial } = splitBuffer(buffer);
  const apply = (suggestion: Suggestion) => `${head}${suggestion.text} `;
  if (buffer.startsWith("\\") || !schema) {
    return { suggestions: [], apply };
  }
  const rawSql = sqlLock || (startsWithSqlKeyword(buffer) && hasSqlShape(buffer));
  const suggestions = rawSql
    ? completeSql(buffer, partial, schema)
    : completeNl(buffer, partial, schema);
  return { suggestions: suggestions.slice(0, 6), apply };
}

function completeNl(buffer: string, partial: string, schema: Schema): Suggestion[] {
  const tokens = dropFillers(tokenize(buffer));
  const complete = partial.length === 0;
  const settled = complete ? tokens : tokens.slice(0, -1);

  if (settled.length === 0) {
    return prefixFilter(intentVerbs, partial);
  }

  const clauses = extractClauses(settled.slice(1));
  const subjectWords = clauses.subject.filter((token) => token.type === "word");
  const lastSubject = subjectWords[subjectWords.length - 1];
  const baseTable = lastSubject ? findTable(lastSubject.value, schema) : null;

  if (!baseTable) {
    return prefixFilter(tableSuggestions(schema), partial);
  }

  const inConditions =
    clauses.conditionTokens.length > 0 ||
    /\b(which|where|whose|that|has|have|with|having)\s*$/i.test(
      buffer.slice(0, buffer.length - partial.length),
    );
  const inSort = /\b(sorted|ordered|sort|order)\s+by\s*[\w.]*$/i.test(buffer);

  if (inSort) {
    return prefixFilter(columnSuggestions(baseTable, schema), partial);
  }

  if (inConditions) {
    const conditionWords = clauses.conditionTokens.filter((token) => token.type === "word");
    const last = conditionWords[conditionWords.length - 1];
    const lastIsColumn =
      last !== undefined &&
      (baseTable.columns.some((column) => column.name === last.value) ||
        schema.tables.some((table) => table.columns.some((column) => column.name === last.value)));
    if (lastIsColumn) {
      const column =
        baseTable.columns.find((entry) => entry.name === last!.value) ??
        schema.tables.flatMap((table) => table.columns).find((entry) => entry.name === last!.value);
      const kind = column?.kind ?? "text";
      return prefixFilter(operatorsByKind[kind] ?? operatorsByKind.text!, partial);
    }
    return prefixFilter(columnSuggestions(baseTable, schema), partial);
  }

  return prefixFilter(connectorSuggestions, partial);
}

function completeSql(buffer: string, partial: string, schema: Schema): Suggestion[] {
  const before = buffer.slice(0, buffer.length - partial.length);
  const context = /\b(from|join|into|update|table)\s+$/i.test(before)
    ? "table"
    : /\b(select|where|set|by|and|or|on)\s+$/i.test(before)
      ? "column"
      : "keyword";
  if (context === "table") {
    return prefixFilter(tableSuggestions(schema), partial);
  }
  if (context === "column") {
    const columns: Suggestion[] = schema.tables.flatMap((table) =>
      table.columns.map((column) => ({ text: column.name, detail: table.name })),
    );
    return prefixFilter(columns, partial);
  }
  const keywords = sqlKeywords.map((keyword) => ({ text: keyword, detail: "" }));
  return prefixFilter([...keywords, ...tableSuggestions(schema)], partial);
}
