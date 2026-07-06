import { AmbiguityError, ParseError } from "../core/errors.js";
import type { Column, Schema, Table } from "../core/types.js";
import { ACCEPT_THRESHOLD, AMBIGUITY_GAP, rankCandidates } from "./fuzzy.js";
import type { Token } from "./tokenizer.js";

export interface ResolvedColumn {
  tableName: string;
  column: Column;
  requiresJoin: boolean;
}

export function findTable(name: string, schema: Schema): Table | null {
  const ranked = rankCandidates(name, schema.tables, (table) => table.name);
  const best = ranked[0];
  if (!best || best.score < ACCEPT_THRESHOLD) {
    return null;
  }
  return best.item;
}

export function resolveTable(name: string, schema: Schema): Table {
  const ranked = rankCandidates(name, schema.tables, (table) => table.name);
  const best = ranked[0];
  if (!best || best.score < ACCEPT_THRESHOLD) {
    const nearest = ranked.slice(0, 3).filter((match) => match.score > 0.4);
    throw new ParseError(`No table matching "${name}"`, {
      suggestions: nearest.map((match) => match.item.name),
    });
  }
  const second = ranked[1];
  if (second && second.score >= ACCEPT_THRESHOLD && best.score - second.score < AMBIGUITY_GAP) {
    throw new AmbiguityError(
      name,
      ranked
        .filter((match) => best.score - match.score < AMBIGUITY_GAP)
        .map((match) => ({
          value: match.item.name,
          label: match.item.name,
          detail: `table with ${match.item.columns.length} columns`,
        })),
    );
  }
  return best.item;
}

export function resolveTableFromTokens(
  tokens: Token[],
  startIndex: number,
  schema: Schema,
): { table: Table; consumed: number } {
  const first = tokens[startIndex];
  if (!first || first.type !== "word") {
    throw new ParseError("Expected a table name", {
      suggestions: schema.tables.slice(0, 3).map((table) => table.name),
    });
  }
  const second = tokens[startIndex + 1];
  if (second && second.type === "word") {
    const combined = `${first.value}_${second.value}`;
    const table = findTable(combined, schema);
    if (table) {
      return { table, consumed: 2 };
    }
  }
  return { table: resolveTable(first.value, schema), consumed: 1 };
}

interface ColumnCandidate {
  tableName: string;
  column: Column;
  base: boolean;
}

export function resolveColumn(name: string, baseTable: Table, schema: Schema): ResolvedColumn {
  if (name.includes(".")) {
    const [tablePart, columnPart] = name.split(".", 2);
    const table = resolveTable(tablePart!, schema);
    const ranked = rankCandidates(columnPart!, table.columns, (column) => column.name);
    const best = ranked[0];
    if (!best || best.score < ACCEPT_THRESHOLD) {
      throw new ParseError(`No column matching "${columnPart}" in ${table.name}`, {
        suggestions: ranked.slice(0, 3).map((match) => match.item.name),
      });
    }
    return {
      tableName: table.name,
      column: best.item,
      requiresJoin: table.name !== baseTable.name,
    };
  }

  const candidates: ColumnCandidate[] = [];
  for (const table of schema.tables) {
    for (const column of table.columns) {
      candidates.push({ tableName: table.name, column, base: table.name === baseTable.name });
    }
  }
  const ranked = rankCandidates(name, candidates, (candidate) => candidate.column.name).map(
    (match) => ({
      ...match,
      score: match.score + (match.item.base ? 0.05 : 0),
    }),
  );
  ranked.sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (!best || best.score < ACCEPT_THRESHOLD) {
    const nearest = ranked.slice(0, 3).filter((match) => match.score > 0.4);
    throw new ParseError(`No column matching "${name}"`, {
      suggestions: nearest.map((match) => `${match.item.tableName}.${match.item.column.name}`),
    });
  }
  if (!best.item.base) {
    const contenders = ranked.filter(
      (match) =>
        match !== best &&
        best.score - match.score < AMBIGUITY_GAP &&
        match.score >= ACCEPT_THRESHOLD &&
        match.item.tableName !== best.item.tableName,
    );
    if (contenders.length > 0) {
      throw new AmbiguityError(name, [
        {
          value: `${best.item.tableName}.${best.item.column.name}`,
          label: `${best.item.tableName}.${best.item.column.name}`,
          detail: best.item.column.dataType,
        },
        ...contenders.map((match) => ({
          value: `${match.item.tableName}.${match.item.column.name}`,
          label: `${match.item.tableName}.${match.item.column.name}`,
          detail: match.item.column.dataType,
        })),
      ]);
    }
  }
  return {
    tableName: best.item.tableName,
    column: best.item.column,
    requiresJoin: best.item.tableName !== baseTable.name,
  };
}

export function resolveColumnInTable(name: string, table: Table): Column {
  const ranked = rankCandidates(name, table.columns, (column) => column.name);
  const best = ranked[0];
  if (!best || best.score < ACCEPT_THRESHOLD) {
    throw new ParseError(`No column matching "${name}" in ${table.name}`, {
      suggestions: ranked.slice(0, 3).map((match) => match.item.name),
    });
  }
  return best.item;
}
