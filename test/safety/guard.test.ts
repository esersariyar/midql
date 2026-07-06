import { describe, expect, it } from "vitest";
import type { QueryAst } from "../../src/core/types.js";
import { translate } from "../../src/nl/translate.js";
import {
  astIsWrite,
  classifyAst,
  classifyRawSql,
  extractRawTargetTable,
  rawSqlIsWrite,
} from "../../src/safety/guard.js";
import { loadSchema } from "../helpers.js";

const shop = loadSchema("shop");

function astFor(input: string): QueryAst {
  return translate(input, shop) as QueryAst;
}

describe("classifyAst", () => {
  it("marks selects and inserts safe", () => {
    expect(classifyAst(astFor("show all users"))).toBe("safe");
    expect(classifyAst(astFor("add user with name john"))).toBe("safe");
  });

  it("marks filtered deletes and updates destructive", () => {
    expect(classifyAst(astFor("delete users which has rank 0"))).toBe("destructive");
    expect(classifyAst(astFor("update users set rank to 1 where rank is 0"))).toBe("destructive");
  });

  it("marks unfiltered deletes, updates and drops catastrophic", () => {
    expect(classifyAst(astFor("delete users"))).toBe("catastrophic");
    expect(classifyAst(astFor("drop table products"))).toBe("catastrophic");
  });
});

describe("astIsWrite", () => {
  it("treats only selects as reads", () => {
    expect(astIsWrite(astFor("show all users"))).toBe(false);
    expect(astIsWrite(astFor("delete users"))).toBe(true);
  });
});

describe("classifyRawSql", () => {
  it("classifies raw statements", () => {
    expect(classifyRawSql("SELECT * FROM users")).toBe("safe");
    expect(classifyRawSql("DELETE FROM users WHERE id = 1")).toBe("destructive");
    expect(classifyRawSql("DELETE FROM users")).toBe("catastrophic");
    expect(classifyRawSql("DROP TABLE users")).toBe("catastrophic");
    expect(classifyRawSql("TRUNCATE users")).toBe("catastrophic");
  });

  it("ignores keywords inside string literals", () => {
    expect(classifyRawSql("SELECT * FROM logs WHERE msg = 'DROP TABLE users'")).toBe("safe");
  });
});

describe("rawSqlIsWrite", () => {
  it("detects read-only statements", () => {
    expect(rawSqlIsWrite("SELECT 1")).toBe(false);
    expect(rawSqlIsWrite("EXPLAIN SELECT 1")).toBe(false);
    expect(rawSqlIsWrite("BEGIN")).toBe(false);
    expect(rawSqlIsWrite("INSERT INTO users VALUES (1)")).toBe(true);
    expect(rawSqlIsWrite("WITH x AS (SELECT 1) SELECT * FROM x")).toBe(false);
    expect(rawSqlIsWrite("WITH x AS (DELETE FROM users RETURNING *) SELECT 1")).toBe(true);
  });
});

describe("extractRawTargetTable", () => {
  it("extracts target tables from destructive statements", () => {
    expect(extractRawTargetTable("DELETE FROM users WHERE id = 1")).toBe("users");
    expect(extractRawTargetTable('UPDATE "users" SET rank = 1')).toBe("users");
    expect(extractRawTargetTable("DROP TABLE IF EXISTS users")).toBe("users");
    expect(extractRawTargetTable("TRUNCATE users")).toBe("users");
    expect(extractRawTargetTable("SELECT 1")).toBeNull();
  });
});
