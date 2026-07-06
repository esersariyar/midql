import { describe, expect, it } from "vitest";
import type { ResultSet } from "../../src/core/types.js";
import { toCsv } from "../../src/export/csv.js";
import { toJson } from "../../src/export/json.js";

const result: ResultSet = {
  columns: ["id", "name", "note"],
  rows: [
    { id: 1, name: "John", note: 'says "hi", ok' },
    { id: 2, name: null, note: "line1\nline2" },
  ],
  rowCount: 2,
  durationMs: 3,
  command: "SELECT",
};

describe("toCsv", () => {
  it("writes a header and escapes quotes, commas and newlines", () => {
    const csv = toCsv(result);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("id,name,note");
    expect(lines[1]).toBe('1,John,"says ""hi"", ok"');
    expect(lines[2]).toBe('2,,"line1\nline2"');
  });
});

describe("toJson", () => {
  it("serializes rows as a JSON array", () => {
    const parsed = JSON.parse(toJson(result));
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({ id: 1, name: "John", note: 'says "hi", ok' });
  });
});
