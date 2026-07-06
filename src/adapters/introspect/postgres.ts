import type { Column, ColumnKind, ForeignKey, Schema, Table } from "../../core/types.js";

export const columnsQuery = `
SELECT c.table_name, c.column_name, c.data_type, c.is_nullable, c.column_default
FROM information_schema.columns c
JOIN information_schema.tables t
  ON t.table_schema = c.table_schema AND t.table_name = c.table_name
WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
ORDER BY c.table_name, c.ordinal_position`;

export const primaryKeysQuery = `
SELECT rel.relname AS table_name, att.attname AS column_name
FROM pg_constraint con
JOIN pg_class rel ON rel.oid = con.conrelid
JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
JOIN unnest(con.conkey) WITH ORDINALITY AS cols(attnum, ord) ON true
JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = cols.attnum
WHERE con.contype = 'p' AND nsp.nspname = 'public'
ORDER BY rel.relname, cols.ord`;

export const foreignKeysQuery = `
SELECT
  con.conname AS constraint_name,
  rel.relname AS table_name,
  att.attname AS column_name,
  frel.relname AS referenced_table,
  fatt.attname AS referenced_column,
  cols.ord
FROM pg_constraint con
JOIN pg_class rel ON rel.oid = con.conrelid
JOIN pg_class frel ON frel.oid = con.confrelid
JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
JOIN unnest(con.conkey) WITH ORDINALITY AS cols(attnum, ord) ON true
JOIN unnest(con.confkey) WITH ORDINALITY AS fcols(attnum, ord) ON fcols.ord = cols.ord
JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = cols.attnum
JOIN pg_attribute fatt ON fatt.attrelid = frel.oid AND fatt.attnum = fcols.attnum
WHERE con.contype = 'f' AND nsp.nspname = 'public'
ORDER BY rel.relname, con.conname, cols.ord`;

export const rowCountsQuery = `
SELECT relname AS table_name, GREATEST(reltuples, 0)::bigint AS approx_rows
FROM pg_class rel
JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
WHERE nsp.nspname = 'public' AND rel.relkind = 'r'`;

export function classifyPostgresType(dataType: string): ColumnKind {
  const type = dataType.toLowerCase();
  if (type.includes("int") || type.includes("numeric") || type.includes("decimal")) {
    return "number";
  }
  if (
    type.includes("double") ||
    type.includes("real") ||
    type.includes("money") ||
    type.includes("serial")
  ) {
    return "number";
  }
  if (type.includes("bool")) {
    return "boolean";
  }
  if (type.includes("timestamp") || type.includes("date") || type.includes("time")) {
    return "date";
  }
  if (type.includes("json")) {
    return "json";
  }
  if (type.includes("uuid")) {
    return "uuid";
  }
  if (type.includes("char") || type.includes("text") || type.includes("citext")) {
    return "text";
  }
  return "other";
}

interface ColumnRow {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
}

interface PrimaryKeyRow {
  table_name: string;
  column_name: string;
}

interface ForeignKeyRow {
  constraint_name: string;
  table_name: string;
  column_name: string;
  referenced_table: string;
  referenced_column: string;
}

interface RowCountRow {
  table_name: string;
  approx_rows: string | number;
}

export function assembleSchema(
  columnRows: ColumnRow[],
  primaryKeyRows: PrimaryKeyRow[],
  foreignKeyRows: ForeignKeyRow[],
  rowCountRows: RowCountRow[],
): Schema {
  const primaryKeys = new Map<string, string[]>();
  for (const row of primaryKeyRows) {
    const existing = primaryKeys.get(row.table_name) ?? [];
    existing.push(row.column_name);
    primaryKeys.set(row.table_name, existing);
  }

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
    const pk = primaryKeys.get(row.table_name) ?? [];
    const table = tables.get(row.table_name) ?? {
      name: row.table_name,
      columns: [],
      primaryKey: pk,
      foreignKeys: [...(foreignKeys.get(row.table_name)?.values() ?? [])],
      approxRowCount: rowCounts.get(row.table_name) ?? 0,
    };
    const column: Column = {
      name: row.column_name,
      dataType: row.data_type,
      kind: classifyPostgresType(row.data_type),
      nullable: row.is_nullable === "YES",
      isPrimaryKey: pk.includes(row.column_name),
      hasDefault: row.column_default !== null,
    };
    table.columns.push(column);
    tables.set(row.table_name, table);
  }

  return { tables: [...tables.values()] };
}
