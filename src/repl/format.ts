import Table from "cli-table3";
import pc from "picocolors";
import type { ResultSet, Schema, Table as SchemaTable } from "../core/types.js";

const MAX_ROWS_SHOWN = 50;
const ROW_LIMIT_BEFORE_TRUNCATION = 200;
const MAX_CELL_WIDTH = 40;

function formatCell(value: unknown): string {
  if (value === null || value === undefined) {
    return pc.dim("∅");
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  const text = String(value);
  if (text.length > MAX_CELL_WIDTH) {
    return `${text.slice(0, MAX_CELL_WIDTH - 1)}…`;
  }
  return text;
}

export function plainTable(head: string[], rows: string[][]): string {
  const table = new Table({
    head: head.map((column) => pc.cyan(column)),
    style: { head: [], border: [] },
  });
  for (const row of rows) {
    table.push(row);
  }
  return table.toString();
}

export function describeTable(table: SchemaTable): string {
  const rows = table.columns.map((column) => {
    const flags: string[] = [];
    if (column.isPrimaryKey) {
      flags.push("PK");
    }
    for (const fk of table.foreignKeys) {
      const index = fk.columns.indexOf(column.name);
      if (index >= 0) {
        flags.push(`FK → ${fk.referencedTable}.${fk.referencedColumns[index]}`);
      }
    }
    return [
      column.name,
      column.dataType,
      column.nullable ? "yes" : "no",
      column.hasDefault ? "yes" : "no",
      flags.join(", "),
    ];
  });
  return plainTable(["column", "type", "nullable", "default", "keys"], rows);
}

export function formatTableList(schema: Schema): string {
  const rows = schema.tables.map((table) => [
    table.name,
    String(table.columns.length),
    `~${table.approxRowCount}`,
  ]);
  return plainTable(["table", "columns", "rows"], rows);
}

export function formatResultSet(result: ResultSet): string {
  if (result.columns.length === 0) {
    const verb = result.command || "OK";
    return pc.green(
      `${verb} · ${result.rowCount} row${result.rowCount === 1 ? "" : "s"} affected · ${result.durationMs}ms`,
    );
  }
  if (result.rows.length === 0) {
    return pc.dim(`(no rows) · ${result.durationMs}ms`);
  }
  const truncate = result.rows.length > ROW_LIMIT_BEFORE_TRUNCATION;
  const shown = truncate ? result.rows.slice(0, MAX_ROWS_SHOWN) : result.rows;
  const table = new Table({
    head: result.columns.map((column) => pc.cyan(column)),
    style: { head: [], border: [] },
    wordWrap: true,
  });
  for (const row of shown) {
    table.push(result.columns.map((column) => formatCell(row[column])));
  }
  const lines = [table.toString()];
  if (truncate) {
    lines.push(
      pc.yellow(
        `… showing first ${MAX_ROWS_SHOWN} of ${result.rows.length} rows (add 'first N' or use \\export)`,
      ),
    );
  }
  lines.push(
    pc.dim(
      `${result.rows.length} row${result.rows.length === 1 ? "" : "s"} · ${result.durationMs}ms`,
    ),
  );
  return lines.join("\n");
}
