import Table from "cli-table3";
import pc from "picocolors";
import type { ResultSet, Schema, Table as SchemaTable } from "../core/types.js";

const MAX_ROWS_SHOWN = 50;
const ROW_LIMIT_BEFORE_TRUNCATION = 200;
const MAX_CELL_WIDTH = 40;
const MIN_CELL_WIDTH = 5;
const CHROME_PER_COLUMN = 3;

function cellText(value: unknown): string {
  if (value === null || value === undefined) {
    return "∅";
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value).replace(/\r?\n/g, " ");
}

function clip(text: string, width: number): string {
  if (text.length <= width) {
    return text;
  }
  return `${text.slice(0, Math.max(1, width - 1))}…`;
}

function terminalWidth(): number {
  const columns = process.stdout.columns;
  return typeof columns === "number" && columns > 20 ? columns : 100;
}

function fitColumnWidths(naturals: number[], available: number): number[] | null {
  const widths = naturals.map((natural) => Math.min(natural, MAX_CELL_WIDTH));
  const chrome = widths.length * CHROME_PER_COLUMN + 1;
  let total = widths.reduce((sum, width) => sum + width, 0) + chrome;
  if (total <= available) {
    return widths;
  }
  while (total > available) {
    let widestIndex = -1;
    for (let index = 0; index < widths.length; index++) {
      if (
        widths[index]! > MIN_CELL_WIDTH &&
        (widestIndex < 0 || widths[index]! > widths[widestIndex]!)
      ) {
        widestIndex = index;
      }
    }
    if (widestIndex < 0) {
      return null;
    }
    widths[widestIndex] = widths[widestIndex]! - 1;
    total -= 1;
  }
  return widths;
}

function verticalRecords(
  result: ResultSet,
  shown: Record<string, unknown>[],
  width: number,
): string {
  const labelWidth = Math.min(
    Math.max(...result.columns.map((column) => column.length)),
    Math.floor(width / 3),
  );
  const valueWidth = Math.max(10, width - labelWidth - 3);
  const lines: string[] = [];
  shown.forEach((row, index) => {
    const header = `─[ row ${index + 1} ]`;
    lines.push(pc.cyan(header.padEnd(Math.min(width, labelWidth + valueWidth + 3), "─")));
    for (const column of result.columns) {
      const label = clip(column, labelWidth).padEnd(labelWidth);
      const raw = cellText(row[column]);
      const value = raw === "∅" ? pc.dim("∅") : clip(raw, valueWidth);
      lines.push(`${pc.cyan(label)}  ${value}`);
    }
  });
  return lines.join("\n");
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

export function formatResultSet(result: ResultSet, width = terminalWidth()): string {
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

  const naturals = result.columns.map((column) => {
    let widest = column.length;
    for (const row of shown) {
      const length = cellText(row[column]).length;
      if (length > widest) {
        widest = length;
      }
    }
    return Math.max(widest, MIN_CELL_WIDTH);
  });
  const widths = fitColumnWidths(naturals, width);

  const lines: string[] = [];
  if (widths === null) {
    lines.push(verticalRecords(result, shown, width));
  } else {
    const table = new Table({
      head: result.columns.map((column, index) => pc.cyan(clip(column, widths[index]!))),
      colWidths: widths.map((cellWidth) => cellWidth + 2),
      style: { head: [], border: [] },
    });
    for (const row of shown) {
      table.push(
        result.columns.map((column, index) => {
          const raw = cellText(row[column]);
          return raw === "∅" ? pc.dim("∅") : clip(raw, widths[index]!);
        }),
      );
    }
    lines.push(table.toString());
  }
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
