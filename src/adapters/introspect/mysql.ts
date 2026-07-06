import type { Column, ColumnKind, ForeignKey, Schema, Table } from "../../core/types.js";

export const mysqlColumnsQuery = `
SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type,
       IS_NULLABLE AS is_nullable, COLUMN_DEFAULT AS column_default, COLUMN_KEY AS column_key,
       EXTRA AS extra
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
ORDER BY TABLE_NAME, ORDINAL_POSITION`;

export const mysqlForeignKeysQuery = `
SELECT CONSTRAINT_NAME AS constraint_name, TABLE_NAME AS table_name, COLUMN_NAME AS column_name,
       REFERENCED_TABLE_NAME AS referenced_table, REFERENCED_COLUMN_NAME AS referenced_column
FROM information_schema.KEY_COLUMN_USAGE
WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL
ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION`;

export const mysqlRowCountsQuery = `
SELECT TABLE_NAME AS table_name, COALESCE(TABLE_ROWS, 0) AS approx_rows
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`;

export function classifyMysqlType(dataType: string): ColumnKind {
  const type = dataType.toLowerCase();
  if (
    type.includes("int") ||
    type.includes("decimal") ||
    type.includes("float") ||
    type.includes("double") ||
    type.includes("numeric")
  ) {
    return "number";
  }
  if (type === "bit" || type === "boolean" || type === "bool" || type === "tinyint") {
    return "boolean";
  }
  if (type.includes("date") || type.includes("time") || type === "year") {
    return "date";
  }
  if (type.includes("json")) {
    return "json";
  }
  if (type.includes("char") || type.includes("text") || type.includes("enum")) {
    return "text";
  }
  return "other";
}

interface MysqlColumnRow {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
  column_key: string;
  extra: string;
}

interface MysqlForeignKeyRow {
  constraint_name: string;
  table_name: string;
  column_name: string;
  referenced_table: string;
  referenced_column: string;
}

interface MysqlRowCountRow {
  table_name: string;
  approx_rows: string | number;
}

export function assembleMysqlSchema(
  columnRows: MysqlColumnRow[],
  foreignKeyRows: MysqlForeignKeyRow[],
  rowCountRows: MysqlRowCountRow[],
): Schema {
  const foreignKeys = new Map<string, Map<string, ForeignKey>>();
  for (const row of foreignKeyRows) {
    const tableFks = foreignKeys.get(row.table_name) ?? new Map<string, ForeignKey>();
    const fk = tableFks.get(row.constraint_name) ?? {
      columns: [],
      referencedTable: row.referenced_table,
      referencedColumns: [],
    };
    fk.columns.push(row.column_name);
    fk.referencedColumns.push(row.referenced_column);
    tableFks.set(row.constraint_name, fk);
    foreignKeys.set(row.table_name, tableFks);
  }

  const rowCounts = new Map<string, number>();
  for (const row of rowCountRows) {
    rowCounts.set(row.table_name, Number(row.approx_rows));
  }

  const tables = new Map<string, Table>();
  for (const row of columnRows) {
    const table = tables.get(row.table_name) ?? {
      name: row.table_name,
      columns: [],
      primaryKey: [],
      foreignKeys: [...(foreignKeys.get(row.table_name)?.values() ?? [])],
      approxRowCount: rowCounts.get(row.table_name) ?? 0,
    };
    const isPrimaryKey = row.column_key === "PRI";
    if (isPrimaryKey) {
      table.primaryKey.push(row.column_name);
    }
    const column: Column = {
      name: row.column_name,
      dataType: row.data_type,
      kind: classifyMysqlType(row.data_type),
      nullable: row.is_nullable === "YES",
      isPrimaryKey,
      hasDefault: row.column_default !== null || row.extra.includes("auto_increment"),
    };
    table.columns.push(column);
    tables.set(row.table_name, table);
  }

  return { tables: [...tables.values()] };
}
