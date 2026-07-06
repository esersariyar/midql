import { ParseError } from "../core/errors.js";
import type {
  Aggregate,
  Ast,
  ColumnRef,
  DescribeNode,
  OrderBy,
  Schema,
  SelectNode,
  Table,
} from "../core/types.js";
import { type ExtractedClauses, extractClauses } from "./clauses.js";
import { parseConditions } from "./conditions.js";
import { resolveColumn, resolveTableFromTokens } from "./entities.js";
import { classifyIntent } from "./intent.js";
import { resolveJoins } from "./joins.js";
import {
  parseCreateTable,
  parseDelete,
  parseDropTable,
  parseInsert,
  parseUpdate,
} from "./mutations.js";
import { mergeWhere, nameLikeCondition, parseColumnList, splitSubject } from "./subject.js";
import { type Token, dropFillers, tokenize } from "./tokenizer.js";

export interface TranslateOptions {
  maxJoinDepth: number;
}

const defaultOptions: TranslateOptions = { maxJoinDepth: 3 };

export function translate(input: string, schema: Schema, options?: Partial<TranslateOptions>): Ast {
  const { maxJoinDepth } = { ...defaultOptions, ...options };
  const tokens = dropFillers(tokenize(input));
  if (tokens.length === 0) {
    throw new ParseError("Empty input");
  }
  const classified = classifyIntent(tokens);
  switch (classified.intent) {
    case "showTables":
      return { kind: "showTables" };
    case "describe":
      return parseDescribe(classified.tokens, schema);
    case "select":
      return parseSelect(classified.tokens, schema, maxJoinDepth, null);
    case "count":
      return parseSelect(classified.tokens, schema, maxJoinDepth, {
        fn: "count",
        column: null,
      });
    case "aggregate":
      return parseAggregate(classified.tokens, classified.aggregate!, schema, maxJoinDepth);
    case "insert":
      return parseInsert(classified.tokens, schema);
    case "update":
      return parseUpdate(classified.tokens, schema, maxJoinDepth);
    case "delete":
      return parseDelete(classified.tokens, schema, maxJoinDepth);
    case "createTable":
      return parseCreateTable(classified.tokens, schema);
    case "dropTable":
      return parseDropTable(classified.tokens, schema);
  }
}

function parseDescribe(tokens: Token[], schema: Schema): DescribeNode {
  const meaningful = tokens.filter(
    (token) => !(token.type === "word" && (token.value === "is" || token.value === "in")),
  );
  const { table } = resolveTableFromTokens(meaningful, 0, schema);
  return { kind: "describe", table: table.name };
}

function parseSelect(
  tokens: Token[],
  schema: Schema,
  maxJoinDepth: number,
  aggregate: Aggregate | null,
): SelectNode {
  const clauses = extractClauses(tokens);
  const { columnTokens, tableTokens } = splitSubject(clauses.subject);
  const { table, consumed } = resolveTableFromTokens(tableTokens, 0, schema);
  const leftover = tableTokens[consumed];

  const columns: ColumnRef[] | "*" =
    columnTokens.length > 0 && !aggregate ? parseColumnList(columnTokens, table) : "*";

  const parsed = parseConditions(clauses.conditionTokens, table, schema);
  const foreignTables = new Set(parsed.foreignTables);
  let where = parsed.where;
  if (leftover && (leftover.type !== "word" || !isConnectorWord(leftover.value))) {
    where = mergeWhere(nameLikeCondition(table, leftover), where);
  }

  const orderBy = parseSort(clauses, table, schema, foreignTables);
  const joins = resolveJoins(table.name, [...foreignTables], schema, maxJoinDepth);

  return {
    kind: "select",
    table: table.name,
    columns,
    aggregate,
    joins,
    where,
    orderBy,
    limit: clauses.limit,
    offset: null,
  };
}

function isConnectorWord(value: string): boolean {
  return value === "and" || value === "or";
}

const descendingWords = new Set(["descending", "desc", "reverse", "reversed", "highest"]);
const ascendingWords = new Set(["ascending", "asc", "lowest"]);

function parseSort(
  clauses: ExtractedClauses,
  table: Table,
  schema: Schema,
  foreignTables: Set<string>,
): OrderBy[] {
  const orderBy: OrderBy[] = [];
  let current: OrderBy | null = null;
  for (const token of clauses.sortTokens) {
    if (token.type === "comma" || (token.type === "word" && token.value === "and")) {
      continue;
    }
    if (token.type === "word" && descendingWords.has(token.value)) {
      if (current) {
        current.direction = "desc";
      }
      continue;
    }
    if (token.type === "word" && ascendingWords.has(token.value)) {
      continue;
    }
    if (token.type !== "word") {
      throw new ParseError(`Expected a column to sort by, got "${token.raw}"`, {
        position: token.position,
      });
    }
    const resolved = resolveColumn(token.value, table, schema);
    if (resolved.requiresJoin) {
      foreignTables.add(resolved.tableName);
    }
    current = {
      column: { table: resolved.tableName, column: resolved.column.name },
      direction: "asc",
    };
    orderBy.push(current);
  }
  if (orderBy.length === 0 && clauses.reverse) {
    const pk = table.primaryKey[0];
    if (pk) {
      orderBy.push({ column: { table: table.name, column: pk }, direction: "desc" });
    }
  }
  return orderBy;
}

function parseAggregate(
  tokens: Token[],
  fn: Aggregate["fn"],
  schema: Schema,
  maxJoinDepth: number,
): SelectNode {
  const clauses = extractClauses(tokens);
  let { columnTokens, tableTokens } = splitSubject(clauses.subject);
  if (columnTokens.length === 0) {
    const inIndex = clauses.subject.findIndex(
      (token) => token.type === "word" && token.value === "in",
    );
    if (inIndex > 0) {
      columnTokens = clauses.subject.slice(0, inIndex);
      tableTokens = clauses.subject.slice(inIndex + 1);
    } else if (clauses.subject.length >= 2) {
      columnTokens = clauses.subject.slice(0, -1);
      tableTokens = clauses.subject.slice(-1);
    }
  }
  const columnToken = columnTokens[0];
  if (!columnToken || columnToken.type !== "word") {
    throw new ParseError(`Expected "<${fn}> <column> of <table>"`, {
      position: tokens[0]?.position,
    });
  }
  const { table } = resolveTableFromTokens(tableTokens, 0, schema);
  const resolved = resolveColumn(columnToken.value, table, schema);
  const foreignTables = new Set<string>();
  if (resolved.requiresJoin) {
    foreignTables.add(resolved.tableName);
  }
  const parsed = parseConditions(clauses.conditionTokens, table, schema);
  for (const foreign of parsed.foreignTables) {
    foreignTables.add(foreign);
  }
  return {
    kind: "select",
    table: table.name,
    columns: "*",
    aggregate: { fn, column: { table: resolved.tableName, column: resolved.column.name } },
    joins: resolveJoins(table.name, [...foreignTables], schema, maxJoinDepth),
    where: parsed.where,
    orderBy: [],
    limit: clauses.limit,
    offset: null,
  };
}
