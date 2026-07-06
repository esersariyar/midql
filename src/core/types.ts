export type DialectName = "postgres" | "mysql";

export type ColumnKind = "text" | "number" | "boolean" | "date" | "json" | "uuid" | "other";

export interface Column {
  name: string;
  dataType: string;
  kind: ColumnKind;
  nullable: boolean;
  isPrimaryKey: boolean;
  hasDefault: boolean;
}

export interface ForeignKey {
  columns: string[];
  referencedTable: string;
  referencedColumns: string[];
}

export interface Table {
  name: string;
  columns: Column[];
  primaryKey: string[];
  foreignKeys: ForeignKey[];
  approxRowCount: number;
}

export interface Schema {
  tables: Table[];
}

export interface ColumnRef {
  table: string;
  column: string;
}

export type ScalarValue = string | number | boolean | null;

export type ComparisonOperator =
  | "="
  | "!="
  | ">"
  | "<"
  | ">="
  | "<="
  | "like"
  | "ilike"
  | "in"
  | "between"
  | "isNull"
  | "isNotNull";

export interface Condition {
  type: "condition";
  column: ColumnRef;
  operator: ComparisonOperator;
  values: ScalarValue[];
}

export interface ConditionGroup {
  type: "group";
  combinator: "and" | "or";
  items: ConditionNode[];
}

export type ConditionNode = Condition | ConditionGroup;

export interface Join {
  table: string;
  leftColumn: ColumnRef;
  rightColumn: ColumnRef;
}

export type AggregateFunction = "count" | "sum" | "avg" | "min" | "max";

export interface Aggregate {
  fn: AggregateFunction;
  column: ColumnRef | null;
}

export interface OrderBy {
  column: ColumnRef;
  direction: "asc" | "desc";
}

export interface SelectNode {
  kind: "select";
  table: string;
  columns: ColumnRef[] | "*";
  aggregate: Aggregate | null;
  joins: Join[];
  where: ConditionNode | null;
  orderBy: OrderBy[];
  limit: number | null;
  offset: number | null;
}

export interface InsertNode {
  kind: "insert";
  table: string;
  values: Record<string, ScalarValue>;
}

export interface UpdateNode {
  kind: "update";
  table: string;
  set: Record<string, ScalarValue>;
  joins: Join[];
  where: ConditionNode | null;
  keyColumn: string | null;
}

export interface DeleteNode {
  kind: "delete";
  table: string;
  joins: Join[];
  where: ConditionNode | null;
  keyColumn: string | null;
}

export type NlColumnType =
  | "text"
  | "number"
  | "decimal"
  | "boolean"
  | "date"
  | "timestamp"
  | "json"
  | "uuid"
  | "serial";

export interface ColumnDefinition {
  name: string;
  type: NlColumnType;
  nullable: boolean;
  references: { table: string; column: string } | null;
}

export interface CreateTableNode {
  kind: "createTable";
  table: string;
  columns: ColumnDefinition[];
}

export interface DropTableNode {
  kind: "dropTable";
  table: string;
}

export interface DescribeNode {
  kind: "describe";
  table: string;
}

export interface ShowTablesNode {
  kind: "showTables";
}

export type QueryAst =
  | SelectNode
  | InsertNode
  | UpdateNode
  | DeleteNode
  | CreateTableNode
  | DropTableNode;

export type MetaAst = DescribeNode | ShowTablesNode;

export type Ast = QueryAst | MetaAst;

export interface BuiltQuery {
  sql: string;
  params: ScalarValue[];
}

export interface ResultSet {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  durationMs: number;
  command: string;
}

export interface AmbiguityCandidate {
  value: string;
  label: string;
  detail: string;
}

export interface Ambiguity {
  token: string;
  candidates: AmbiguityCandidate[];
}

export type DangerLevel = "safe" | "destructive" | "catastrophic";

export type EnvironmentTag = "dev" | "staging" | "prod";

export interface ConnectionProfile {
  name: string;
  dialect: DialectName;
  host: string;
  port: number;
  database: string;
  user: string;
  encryptedPassword: string | null;
  passwordEnv: string | null;
  env: EnvironmentTag;
  readonly: boolean;
  ssl: boolean;
}
