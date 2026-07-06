import { ParseError } from "../core/errors.js";
import type { ColumnRef, Condition, ConditionNode, ScalarValue, Table } from "../core/types.js";
import { resolveColumnInTable } from "./entities.js";
import type { Token } from "./tokenizer.js";

export interface SplitSubject {
  columnTokens: Token[];
  tableTokens: Token[];
}

export function splitSubject(subject: Token[]): SplitSubject {
  const connectorIndex = subject.findIndex(
    (token) => token.type === "word" && (token.value === "of" || token.value === "from"),
  );
  if (connectorIndex < 0) {
    return { columnTokens: [], tableTokens: subject };
  }
  return {
    columnTokens: subject.slice(0, connectorIndex),
    tableTokens: subject.slice(connectorIndex + 1),
  };
}

export function parseColumnList(tokens: Token[], table: Table): ColumnRef[] {
  const refs: ColumnRef[] = [];
  for (const token of tokens) {
    if (token.type === "comma" || (token.type === "word" && token.value === "and")) {
      continue;
    }
    if (token.type !== "word") {
      throw new ParseError(`Expected a column name, got "${token.raw}"`, {
        position: token.position,
      });
    }
    const column = resolveColumnInTable(token.value, table);
    refs.push({ table: table.name, column: column.name });
  }
  return refs;
}

const nameLikeColumns = ["name", "title", "username", "email", "label", "slug"];

export function nameLikeCondition(table: Table, token: Token): Condition {
  if (token.type === "number") {
    const pk = table.primaryKey[0];
    if (!pk) {
      throw new ParseError(
        `"${table.name}" has no primary key; use an explicit condition like "where id ${token.value}"`,
      );
    }
    return {
      type: "condition",
      column: { table: table.name, column: pk },
      operator: "=",
      values: [Number(token.value)],
    };
  }
  const column =
    table.columns.find((candidate) => nameLikeColumns.includes(candidate.name)) ??
    table.columns.find((candidate) => candidate.kind === "text" && !candidate.isPrimaryKey);
  if (!column) {
    throw new ParseError(
      `Can't guess which column "${token.raw}" refers to in ${table.name}; use "where <column> is ${token.raw}"`,
    );
  }
  const value: ScalarValue = token.type === "string" ? token.value : token.raw;
  return {
    type: "condition",
    column: { table: table.name, column: column.name },
    operator: "=",
    values: [value],
  };
}

export function mergeWhere(
  existing: ConditionNode | null,
  extra: ConditionNode | null,
): ConditionNode | null {
  if (!existing) {
    return extra;
  }
  if (!extra) {
    return existing;
  }
  return { type: "group", combinator: "and", items: [existing, extra] };
}
