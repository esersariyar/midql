import { ParseError } from "../core/errors.js";
import type {
  ColumnDefinition,
  ColumnKind,
  CreateTableNode,
  DeleteNode,
  DropTableNode,
  InsertNode,
  NlColumnType,
  ScalarValue,
  Schema,
  Table,
  UpdateNode,
} from "../core/types.js";
import { extractClauses } from "./clauses.js";
import { coerceValue, parseConditions } from "./conditions.js";
import { resolveColumnInTable, resolveTable, resolveTableFromTokens } from "./entities.js";
import { resolveJoins } from "./joins.js";
import { mergeWhere, nameLikeCondition } from "./subject.js";
import type { Token } from "./tokenizer.js";

const assignmentConnectors = new Set(["is", "as", "to", "of"]);
const conditionIntros = new Set(["where", "which", "that", "whose", "having"]);

function isValueToken(token: Token | undefined): token is Token {
  return (
    token !== undefined &&
    (token.type === "number" || token.type === "string" || token.type === "word")
  );
}

function parseAssignments(
  tokens: Token[],
  table: Table,
): { values: Record<string, ScalarValue>; consumed: number } {
  const values: Record<string, ScalarValue> = {};
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index]!;
    if (token.type === "comma" || (token.type === "word" && token.value === "and")) {
      index += 1;
      continue;
    }
    if (token.type === "word" && conditionIntros.has(token.value)) {
      break;
    }
    if (token.type !== "word") {
      throw new ParseError(`Expected a column name, got "${token.raw}"`, {
        position: token.position,
      });
    }
    const columnName = token.value === "named" ? "name" : token.value;
    const column = resolveColumnInTable(columnName, table);
    index += 1;
    const connector = tokens[index];
    if (
      connector &&
      ((connector.type === "operator" && connector.value === "=") ||
        (connector.type === "word" && assignmentConnectors.has(connector.value)))
    ) {
      index += 1;
    }
    const valueToken = tokens[index];
    if (!isValueToken(valueToken)) {
      throw new ParseError(`Expected a value for "${column.name}"`, {
        position: token.position,
      });
    }
    values[column.name] = coerceValue(valueToken, column.kind);
    index += 1;
  }
  if (Object.keys(values).length === 0) {
    throw new ParseError(`Expected column/value pairs, e.g. "name john and rank 5"`);
  }
  return { values, consumed: index };
}

export function parseInsert(tokens: Token[], schema: Schema): InsertNode {
  let index = 0;
  if (tokens[index]?.type === "word" && tokens[index]!.value === "into") {
    index += 1;
  }
  const { table, consumed } = resolveTableFromTokens(tokens, index, schema);
  index += consumed;
  const introducer = tokens[index];
  if (
    introducer?.type === "word" &&
    (introducer.value === "with" || introducer.value === "values" || introducer.value === "set")
  ) {
    index += 1;
  }
  const { values } = parseAssignments(tokens.slice(index), table);
  return { kind: "insert", table: table.name, values };
}

export function parseUpdate(tokens: Token[], schema: Schema, maxJoinDepth: number): UpdateNode {
  const ofIndex = tokens.findIndex((token) => token.type === "word" && token.value === "of");
  const setIndex = tokens.findIndex((token) => token.type === "word" && token.value === "set");
  if (ofIndex > 0 && (setIndex < 0 || ofIndex < setIndex)) {
    return parseColumnFirstUpdate(tokens, ofIndex, schema, maxJoinDepth);
  }
  const { table, consumed } = resolveTableFromTokens(tokens, 0, schema);
  let index = consumed;
  if (tokens[index]?.type === "word" && tokens[index]!.value === "set") {
    index += 1;
  }
  const rest = tokens.slice(index);
  const { values, consumed: assignmentConsumed } = parseAssignments(rest, table);
  const conditionTokens = stripConditionIntro(rest.slice(assignmentConsumed));
  const parsed = parseConditions(conditionTokens, table, schema);
  return {
    kind: "update",
    table: table.name,
    set: values,
    joins: resolveJoins(table.name, parsed.foreignTables, schema, maxJoinDepth),
    where: parsed.where,
    keyColumn: table.primaryKey[0] ?? null,
  };
}

function parseColumnFirstUpdate(
  tokens: Token[],
  ofIndex: number,
  schema: Schema,
  maxJoinDepth: number,
): UpdateNode {
  const columnToken = tokens[ofIndex - 1];
  if (!columnToken || columnToken.type !== "word") {
    throw new ParseError(`Expected a column before "of"`, { position: tokens[ofIndex]?.position });
  }
  const { table, consumed } = resolveTableFromTokens(tokens, ofIndex + 1, schema);
  const column = resolveColumnInTable(columnToken.value, table);
  let index = ofIndex + 1 + consumed;

  let bareCondition = null;
  const maybeBare = tokens[index];
  if (isValueToken(maybeBare) && !(maybeBare.type === "word" && maybeBare.value === "to")) {
    bareCondition = nameLikeCondition(table, maybeBare);
    index += 1;
  }

  const toToken = tokens[index];
  if (
    !(toToken?.type === "word" && toToken.value === "to") &&
    !(toToken?.type === "operator" && toToken.value === "=")
  ) {
    throw new ParseError(`Expected "to <value>" after the column`, {
      position: toToken?.position ?? columnToken.position,
    });
  }
  index += 1;
  const valueToken = tokens[index];
  if (!isValueToken(valueToken)) {
    throw new ParseError(`Expected a value after "to"`, { position: toToken.position });
  }
  index += 1;

  const conditionTokens = stripConditionIntro(tokens.slice(index));
  const parsed = parseConditions(conditionTokens, table, schema);
  return {
    kind: "update",
    table: table.name,
    set: { [column.name]: coerceValue(valueToken, column.kind) },
    joins: resolveJoins(table.name, parsed.foreignTables, schema, maxJoinDepth),
    where: mergeWhere(bareCondition, parsed.where),
    keyColumn: table.primaryKey[0] ?? null,
  };
}

function stripConditionIntro(tokens: Token[]): Token[] {
  const first = tokens[0];
  if (first?.type === "word" && (conditionIntros.has(first.value) || first.value === "with")) {
    return tokens.slice(1);
  }
  return tokens;
}

export function parseDelete(tokens: Token[], schema: Schema, maxJoinDepth: number): DeleteNode {
  const clauses = extractClauses(tokens);
  const { table, consumed } = resolveTableFromTokens(clauses.subject, 0, schema);
  const leftover = clauses.subject[consumed];
  const bareCondition = isValueToken(leftover) ? nameLikeCondition(table, leftover) : null;
  const parsed = parseConditions(clauses.conditionTokens, table, schema);
  return {
    kind: "delete",
    table: table.name,
    joins: resolveJoins(table.name, parsed.foreignTables, schema, maxJoinDepth),
    where: mergeWhere(bareCondition, parsed.where),
    keyColumn: table.primaryKey[0] ?? null,
  };
}

const typeWords = new Map<string, NlColumnType>([
  ["text", "text"],
  ["string", "text"],
  ["varchar", "text"],
  ["number", "number"],
  ["int", "number"],
  ["integer", "number"],
  ["decimal", "decimal"],
  ["float", "decimal"],
  ["double", "decimal"],
  ["money", "decimal"],
  ["numeric", "decimal"],
  ["bool", "boolean"],
  ["boolean", "boolean"],
  ["date", "date"],
  ["timestamp", "timestamp"],
  ["datetime", "timestamp"],
  ["time", "timestamp"],
  ["json", "json"],
  ["uuid", "uuid"],
  ["serial", "serial"],
]);

function referencedType(kind: ColumnKind): NlColumnType {
  if (kind === "uuid") {
    return "uuid";
  }
  if (kind === "text") {
    return "text";
  }
  return "number";
}

export function parseCreateTable(tokens: Token[], schema: Schema): CreateTableNode {
  const nameToken = tokens[0];
  if (!nameToken || nameToken.type !== "word" || !/^[a-z_][\w]*$/i.test(nameToken.raw)) {
    throw new ParseError('Expected a valid table name after "create table"');
  }
  let index = 1;
  if (tokens[index]?.type === "word" && tokens[index]!.value === "with") {
    index += 1;
  }
  const columns: ColumnDefinition[] = [];
  while (index < tokens.length) {
    const token = tokens[index]!;
    if (token.type === "comma" || (token.type === "word" && token.value === "and")) {
      index += 1;
      continue;
    }
    if (token.type !== "word") {
      throw new ParseError(`Expected a column name, got "${token.raw}"`, {
        position: token.position,
      });
    }
    const columnName = token.value;
    index += 1;
    const specifier = tokens[index];
    if (specifier?.type === "word" && specifier.value === "references") {
      const targetToken = tokens[index + 1];
      if (!targetToken || targetToken.type !== "word") {
        throw new ParseError(`Expected a table after "references"`, {
          position: specifier.position,
        });
      }
      const target = resolveTable(targetToken.value, schema);
      const referencedColumn = target.primaryKey[0] ?? "id";
      const referenced = target.columns.find((column) => column.name === referencedColumn);
      columns.push({
        name: columnName,
        type: referenced ? referencedType(referenced.kind) : "number",
        nullable: true,
        references: { table: target.name, column: referencedColumn },
      });
      index += 2;
      continue;
    }
    if (specifier?.type === "word" && typeWords.has(specifier.value)) {
      columns.push({
        name: columnName,
        type: typeWords.get(specifier.value)!,
        nullable: true,
        references: null,
      });
      index += 1;
      continue;
    }
    throw new ParseError(
      `Expected a type for "${columnName}" (text, number, decimal, boolean, date, timestamp, json, uuid) or "references <table>"`,
      { position: specifier?.position ?? token.position },
    );
  }
  if (columns.length === 0) {
    throw new ParseError(
      `Expected column definitions, e.g. "create table pets with name text, age number, owner references users"`,
    );
  }
  if (!columns.some((column) => column.name === "id")) {
    columns.unshift({ name: "id", type: "serial", nullable: false, references: null });
  }
  return { kind: "createTable", table: nameToken.raw, columns };
}

export function parseDropTable(tokens: Token[], schema: Schema): DropTableNode {
  const nameToken = tokens[0];
  if (!nameToken || nameToken.type !== "word") {
    throw new ParseError(`Expected a table name after "drop table"`);
  }
  const table = resolveTable(nameToken.value, schema);
  return { kind: "dropTable", table: table.name };
}
