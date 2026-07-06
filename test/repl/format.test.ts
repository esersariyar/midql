import { describe, expect, it } from "vitest";
import type { ResultSet } from "../../src/core/types.js";
import { formatResultSet } from "../../src/repl/format.js";

function resultWith(columns: string[], rows: Record<string, unknown>[]): ResultSet {
  return { columns, rows, rowCount: rows.length, durationMs: 5, command: "SELECT" };
}

const narrow = resultWith(
  ["id", "name"],
  [
    { id: 1, name: "john" },
    { id: 2, name: "alice" },
  ],
);

const wide = resultWith(
  [
    "id",
    "habbo_username",
    "created_at",
    "updated_at",
    "last_login_at",
    "motto_verified_at",
    "password_hash",
    "motto_verified",
    "rank",
    "habbo_unique_id",
    "version",
    "hotel",
  ],
  [
    {
      id: 1,
      habbo_username: "eser58",
      created_at: "2025-12-21T19:53:28.925Z",
      updated_at: "2026-06-13T17:22:00.608Z",
      last_login_at: "2026-06-13T17:22:00.607Z",
      motto_verified_at: "2026-01-03T13:00:47.959Z",
      password_hash: "$2a$10$qqosyUK9eL9DdQ0j25ef3OOR.lCiRwijabcdefghijklmnop",
      motto_verified: 1,
      rank: 10,
      habbo_unique_id: "hhtr-5d4653f8cd45eab8f2adc3866772e746",
      version: "v3",
      hotel: "tr",
    },
  ],
);

const ansiPattern = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

function stripAnsi(text: string): string {
  return text.replace(ansiPattern, "");
}

describe("formatResultSet responsiveness", () => {
  it("renders a bordered table when it fits", () => {
    const output = stripAnsi(formatResultSet(narrow, 100));
    expect(output).toContain("┌");
    expect(output).toContain("john");
    expect(output).toContain("2 rows · 5ms");
  });

  it("keeps every table line within the terminal width", () => {
    const output = stripAnsi(formatResultSet(wide, 120));
    for (const line of output.split("\n")) {
      expect(line.length).toBeLessThanOrEqual(120);
    }
  });

  it("switches to vertical records when columns cannot fit", () => {
    const output = stripAnsi(formatResultSet(wide, 60));
    expect(output).toContain("─[ row 1 ]");
    expect(output).toContain("habbo_username");
    expect(output).toContain("eser58");
    for (const line of output.split("\n")) {
      expect(line.length).toBeLessThanOrEqual(60);
    }
  });

  it("truncates long values instead of wrapping", () => {
    const output = stripAnsi(formatResultSet(wide, 120));
    expect(output).toContain("…");
  });

  it("still renders affected-row summaries without columns", () => {
    const output = stripAnsi(
      formatResultSet({ columns: [], rows: [], rowCount: 3, durationMs: 2, command: "UPDATE" }, 80),
    );
    expect(output).toContain("UPDATE · 3 rows affected");
  });
});
