import { describe, expect, it } from "vitest";
import { AmbiguityError, ParseError } from "../../src/core/errors.js";
import type { Schema } from "../../src/core/types.js";
import { findJoinPath } from "../../src/nl/joins.js";
import { loadSchema } from "../helpers.js";

const shop = loadSchema("shop");
const blog = loadSchema("blog");

describe("findJoinPath", () => {
  it("returns an empty path for the same table", () => {
    expect(findJoinPath("users", "users", shop, 3)).toEqual([]);
  });

  it("finds a direct foreign key path", () => {
    expect(findJoinPath("users", "accounts", shop, 3)).toEqual([
      {
        table: "accounts",
        leftColumn: { table: "users", column: "id" },
        rightColumn: { table: "accounts", column: "user_id" },
      },
    ]);
  });

  it("finds multi-hop paths through junction tables", () => {
    const path = findJoinPath("posts", "tags", blog, 3);
    expect(path.map((join) => join.table)).toEqual(["post_tags", "tags"]);
  });

  it("respects the max depth", () => {
    expect(() => findJoinPath("products", "users", shop, 1)).toThrow(ParseError);
  });

  it("finds long chains within depth", () => {
    const path = findJoinPath("products", "users", shop, 3);
    expect(path.map((join) => join.table)).toEqual(["order_items", "orders", "users"]);
  });

  it("raises ambiguity for multiple equally short paths", () => {
    const ambiguous: Schema = {
      tables: [
        {
          name: "a",
          primaryKey: ["id"],
          approxRowCount: 0,
          foreignKeys: [
            { columns: ["b1_id"], referencedTable: "b1", referencedColumns: ["id"] },
            { columns: ["b2_id"], referencedTable: "b2", referencedColumns: ["id"] },
          ],
          columns: [],
        },
        {
          name: "b1",
          primaryKey: ["id"],
          approxRowCount: 0,
          foreignKeys: [{ columns: ["c_id"], referencedTable: "c", referencedColumns: ["id"] }],
          columns: [],
        },
        {
          name: "b2",
          primaryKey: ["id"],
          approxRowCount: 0,
          foreignKeys: [{ columns: ["c_id"], referencedTable: "c", referencedColumns: ["id"] }],
          columns: [],
        },
        { name: "c", primaryKey: ["id"], approxRowCount: 0, foreignKeys: [], columns: [] },
      ],
    };
    expect(() => findJoinPath("a", "c", ambiguous, 3)).toThrow(AmbiguityError);
  });
});
