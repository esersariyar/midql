import { ParseError } from "../core/errors.js";
import type {
  BuiltQuery,
  ColumnRef,
  ConditionNode,
  CreateTableNode,
  DeleteNode,
  DropTableNode,
  InsertNode,
  Join,
  QueryAst,
  ScalarValue,
  SelectNode,
  UpdateNode,
} from "../core/types.js";
import type { SqlDialect } from "./dialect.js";

class ParamCollector {
  readonly params: ScalarValue[] = [];

  constructor(private readonly dialect: SqlDialect) {}

  add(value: ScalarValue): string {
    this.params.push(value);
    return this.dialect.placeholder(this.params.length);
  }
}

function ref(column: ColumnRef, dialect: SqlDialect, qualify: boolean): string {
  if (!qualify) {
    return dialect.quoteIdent(column.column);
  }
  return `${dialect.quoteIdent(column.table)}.${dialect.quoteIdent(column.column)}`;
}

function buildJoins(joins: Join[], dialect: SqlDialect): string {
  return joins
    .map(
      (join) =>
        ` JOIN ${dialect.quoteIdent(join.table)} ON ${ref(join.leftColumn, dialect, true)} = ${ref(join.rightColumn, dialect, true)}`,
    )
    .join("");
}

function buildCondition(
  node: ConditionNode,
  dialect: SqlDialect,
  params: ParamCollector,
  qualify: boolean,
): string {
  if (node.type === "group") {
    const parts = node.items.map((item) => buildCondition(item, dialect, params, qualify));
    return `(${parts.join(` ${node.combinator.toUpperCase()} `)})`;
  }
  const column = ref(node.column, dialect, qualify);
  switch (node.operator) {
    case "isNull":
      return `${column} IS NULL`;
    case "isNotNull":
      return `${column} IS NOT NULL`;
    case "between":
      return `${column} BETWEEN ${params.add(node.values[0]!)} AND ${params.add(node.values[1]!)}`;
    case "in":
      return `${column} IN (${node.values.map((value) => params.add(value)).join(", ")})`;
    case "ilike": {
      const keyword = dialect.supportsIlike ? "ILIKE" : "LIKE";
      return `${column} ${keyword} ${params.add(node.values[0]!)}`;
    }
    case "like":
      return `${column} LIKE ${params.add(node.values[0]!)}`;
    default:
      return `${column} ${node.operator} ${params.add(node.values[0]!)}`;
  }
}

function buildWhere(
  where: ConditionNode | null,
  dialect: SqlDialect,
  params: ParamCollector,
  qualify: boolean,
): string {
  if (!where) {
    return "";
  }
  const clause = buildCondition(where, dialect, params, qualify);
  const trimmed = clause.startsWith("(") && clause.endsWith(")") ? clause.slice(1, -1) : clause;
  return ` WHERE ${trimmed}`;
}

function buildSelect(ast: SelectNode, dialect: SqlDialect): BuiltQuery {
  const params = new ParamCollector(dialect);
  const qualify = ast.joins.length > 0;
  let projection: string;
  if (ast.aggregate) {
    const fn = ast.aggregate.fn.toUpperCase();
    projection = ast.aggregate.column
      ? `${fn}(${ref(ast.aggregate.column, dialect, qualify)})`
      : "COUNT(*)";
  } else if (ast.columns === "*") {
    projection = qualify ? `${dialect.quoteIdent(ast.table)}.*` : "*";
  } else {
    projection = ast.columns.map((column) => ref(column, dialect, qualify)).join(", ");
  }
  let sql = `SELECT ${projection} FROM ${dialect.quoteIdent(ast.table)}`;
  sql += buildJoins(ast.joins, dialect);
  sql += buildWhere(ast.where, dialect, params, qualify);
  if (ast.orderBy.length > 0) {
    const orderParts = ast.orderBy.map(
      (order) => `${ref(order.column, dialect, qualify)} ${order.direction.toUpperCase()}`,
    );
    sql += ` ORDER BY ${orderParts.join(", ")}`;
  }
  if (ast.limit !== null) {
    sql += ` LIMIT ${Math.max(0, Math.floor(ast.limit))}`;
  }
  if (ast.offset !== null) {
    sql += ` OFFSET ${Math.max(0, Math.floor(ast.offset))}`;
  }
  return { sql, params: params.params };
}

function buildInsert(ast: InsertNode, dialect: SqlDialect): BuiltQuery {
  const params = new ParamCollector(dialect);
  const columns = Object.keys(ast.values);
  const columnList = columns.map((column) => dialect.quoteIdent(column)).join(", ");
  const valueList = columns.map((column) => params.add(ast.values[column]!)).join(", ");
  let sql = `INSERT INTO ${dialect.quoteIdent(ast.table)} (${columnList}) VALUES (${valueList})`;
  if (dialect.supportsReturning) {
    sql += " RETURNING *";
  }
  return { sql, params: params.params };
}

function subqueryFilter(
  table: string,
  keyColumn: string | null,
  joins: Join[],
  where: ConditionNode | null,
  dialect: SqlDialect,
  params: ParamCollector,
): string {
  if (!keyColumn) {
    throw new ParseError(
      `"${table}" needs a primary key for cross-table updates or deletes; write the statement in raw SQL`,
    );
  }
  const key = dialect.quoteIdent(keyColumn);
  const qualifiedKey = `${dialect.quoteIdent(table)}.${key}`;
  let subquery = `SELECT ${qualifiedKey} FROM ${dialect.quoteIdent(table)}`;
  subquery += buildJoins(joins, dialect);
  subquery += buildWhere(where, dialect, params, true);
  if (dialect.name === "mysql") {
    return ` WHERE ${key} IN (SELECT ${key} FROM (${subquery}) AS midql_filter)`;
  }
  return ` WHERE ${key} IN (${subquery})`;
}

function buildUpdate(ast: UpdateNode, dialect: SqlDialect): BuiltQuery {
  const params = new ParamCollector(dialect);
  const assignments = Object.entries(ast.set)
    .map(([column, value]) => `${dialect.quoteIdent(column)} = ${params.add(value)}`)
    .join(", ");
  let sql = `UPDATE ${dialect.quoteIdent(ast.table)} SET ${assignments}`;
  if (ast.joins.length > 0) {
    sql += subqueryFilter(ast.table, ast.keyColumn, ast.joins, ast.where, dialect, params);
  } else {
    sql += buildWhere(ast.where, dialect, params, false);
  }
  return { sql, params: params.params };
}

function buildDelete(ast: DeleteNode, dialect: SqlDialect): BuiltQuery {
  const params = new ParamCollector(dialect);
  let sql = `DELETE FROM ${dialect.quoteIdent(ast.table)}`;
  if (ast.joins.length > 0) {
    sql += subqueryFilter(ast.table, ast.keyColumn, ast.joins, ast.where, dialect, params);
  } else {
    sql += buildWhere(ast.where, dialect, params, false);
  }
  return { sql, params: params.params };
}

function buildCreateTable(ast: CreateTableNode, dialect: SqlDialect): BuiltQuery {
  const definitions = ast.columns.map((column) => {
    let definition = `${dialect.quoteIdent(column.name)} ${dialect.typeName(column.type)}`;
    if (!column.nullable && column.type !== "serial") {
      definition += " NOT NULL";
    }
    if (column.references) {
      definition += ` REFERENCES ${dialect.quoteIdent(column.references.table)}(${dialect.quoteIdent(column.references.column)})`;
    }
    return definition;
  });
  return {
    sql: `CREATE TABLE ${dialect.quoteIdent(ast.table)} (${definitions.join(", ")})`,
    params: [],
  };
}

function buildDropTable(ast: DropTableNode, dialect: SqlDialect): BuiltQuery {
  return { sql: `DROP TABLE ${dialect.quoteIdent(ast.table)}`, params: [] };
}

export function buildQuery(ast: QueryAst, dialect: SqlDialect): BuiltQuery {
  switch (ast.kind) {
    case "select":
      return buildSelect(ast, dialect);
    case "insert":
      return buildInsert(ast, dialect);
    case "update":
      return buildUpdate(ast, dialect);
    case "delete":
      return buildDelete(ast, dialect);
    case "createTable":
      return buildCreateTable(ast, dialect);
    case "dropTable":
      return buildDropTable(ast, dialect);
  }
}
