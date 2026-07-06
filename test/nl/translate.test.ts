import { describe, expect, it } from "vitest";
import { AmbiguityError, ParseError } from "../../src/core/errors.js";
import type { QueryAst, ScalarValue } from "../../src/core/types.js";
import { translate } from "../../src/nl/translate.js";
import { buildQuery } from "../../src/sql/builder.js";
import { postgresDialect } from "../../src/sql/dialect-postgres.js";
import { loadSchema } from "../helpers.js";

const shop = loadSchema("shop");
const blog = loadSchema("blog");

function sqlFor(input: string, schema = shop): { sql: string; params: ScalarValue[] } {
  const ast = translate(input, schema);
  if (ast.kind === "describe" || ast.kind === "showTables") {
    throw new Error(`Expected a query, got ${ast.kind}`);
  }
  return buildQuery(ast as QueryAst, postgresDialect);
}

describe("select", () => {
  it("translates show all users", () => {
    expect(sqlFor("show all users")).toEqual({
      sql: 'SELECT * FROM "users"',
      params: [],
    });
  });

  it("translates a simple filter with implicit equals", () => {
    expect(sqlFor("search users which has rank 20")).toEqual({
      sql: 'SELECT * FROM "users" WHERE "rank" = $1',
      params: [20],
    });
  });

  it("resolves singular table names", () => {
    expect(sqlFor("show user").sql).toBe('SELECT * FROM "users"');
  });

  it("tolerates typos in table names", () => {
    expect(sqlFor("show usres").sql).toBe('SELECT * FROM "users"');
  });

  it("selects specific columns", () => {
    expect(sqlFor("show name and email of users")).toEqual({
      sql: 'SELECT "name", "email" FROM "users"',
      params: [],
    });
  });

  it("supports comparison words", () => {
    expect(sqlFor("show orders where total greater than 100")).toEqual({
      sql: 'SELECT * FROM "orders" WHERE "total" > $1',
      params: [100],
    });
    expect(sqlFor("show orders where total at least 100").params).toEqual([100]);
    expect(sqlFor("show orders where total at least 100").sql).toContain(">=");
  });

  it("supports contains as case-insensitive like", () => {
    expect(sqlFor("show users which has email containing gmail")).toEqual({
      sql: 'SELECT * FROM "users" WHERE "email" ILIKE $1',
      params: ["%gmail%"],
    });
  });

  it("supports starts with and ends with", () => {
    expect(sqlFor("show users whose name starts with jo").params).toEqual(["jo%"]);
    expect(sqlFor("show users whose name ends with son").params).toEqual(["%son"]);
  });

  it("supports between", () => {
    expect(sqlFor("show users which has rank between 5 and 10")).toEqual({
      sql: 'SELECT * FROM "users" WHERE "rank" BETWEEN $1 AND $2',
      params: [5, 10],
    });
  });

  it("supports in lists", () => {
    expect(sqlFor("show orders where status in pending, paid or shipped")).toEqual({
      sql: 'SELECT * FROM "orders" WHERE "status" IN ($1, $2, $3)',
      params: ["pending", "paid", "shipped"],
    });
  });

  it("supports null checks", () => {
    expect(sqlFor("show users where email is null").sql).toBe(
      'SELECT * FROM "users" WHERE "email" IS NULL',
    );
    expect(sqlFor("show users where email is not null").sql).toBe(
      'SELECT * FROM "users" WHERE "email" IS NOT NULL',
    );
  });

  it("combines and/or with and binding tighter", () => {
    expect(sqlFor("show users where rank > 5 and active is true or rank is null").sql).toBe(
      'SELECT * FROM "users" WHERE ("rank" > $1 AND "active" = $2) OR "rank" IS NULL',
    );
  });

  it("supports sorting and limits", () => {
    expect(sqlFor("show users sorted by rank descending first 10").sql).toBe(
      'SELECT * FROM "users" ORDER BY "rank" DESC LIMIT 10',
    );
    expect(sqlFor("show top 5 users").sql).toBe('SELECT * FROM "users" LIMIT 5');
  });

  it("translates last N as reverse primary key order", () => {
    expect(sqlFor("show last 3 orders").sql).toBe(
      'SELECT * FROM "orders" ORDER BY "id" DESC LIMIT 3',
    );
  });

  it("treats a bare word after the table as a name lookup", () => {
    expect(sqlFor("show user john")).toEqual({
      sql: 'SELECT * FROM "users" WHERE "name" = $1',
      params: ["john"],
    });
  });

  it("treats a bare number after the table as a primary key lookup", () => {
    expect(sqlFor("show user 42")).toEqual({
      sql: 'SELECT * FROM "users" WHERE "id" = $1',
      params: [42],
    });
  });

  it("keeps quoted values with original casing", () => {
    expect(sqlFor("show users where name is 'John Doe'").params).toEqual(["John Doe"]);
  });

  it("puts injection attempts into parameters", () => {
    const result = sqlFor("show users which has name '; DROP TABLE users;--'");
    expect(result.sql).toBe('SELECT * FROM "users" WHERE "name" = $1');
    expect(result.params).toEqual(["; DROP TABLE users;--"]);
  });
});

describe("joins", () => {
  it("infers a join when the column lives in another table", () => {
    expect(sqlFor("select users which has money > 20")).toEqual({
      sql: 'SELECT "users".* FROM "users" JOIN "accounts" ON "users"."id" = "accounts"."user_id" WHERE "accounts"."money" > $1',
      params: [20],
    });
  });

  it("crosses junction tables for many-to-many", () => {
    const result = sqlFor("show posts which has tags.label containing sql", blog);
    expect(result.sql).toBe(
      'SELECT "posts".* FROM "posts" JOIN "post_tags" ON "posts"."id" = "post_tags"."post_id" JOIN "tags" ON "post_tags"."tag_id" = "tags"."id" WHERE "tags"."label" ILIKE $1',
    );
    expect(result.params).toEqual(["%sql%"]);
  });

  it("raises ambiguity when a column exists in multiple foreign tables", () => {
    expect(() => sqlFor("show authors which has body containing hello", blog)).toThrow(
      AmbiguityError,
    );
  });

  it("prefers the base table column over same-named foreign columns", () => {
    expect(sqlFor("show comments which has body containing hi", blog).sql).toBe(
      'SELECT * FROM "comments" WHERE "body" ILIKE $1',
    );
  });
});

describe("aggregates", () => {
  it("counts rows", () => {
    expect(sqlFor("count users").sql).toBe('SELECT COUNT(*) FROM "users"');
  });

  it("counts with conditions", () => {
    expect(sqlFor("how many users have rank 20")).toEqual({
      sql: 'SELECT COUNT(*) FROM "users" WHERE "rank" = $1',
      params: [20],
    });
  });

  it("aggregates a column in another table with a join", () => {
    expect(sqlFor("average money of users").sql).toBe(
      'SELECT AVG("accounts"."money") FROM "users" JOIN "accounts" ON "users"."id" = "accounts"."user_id"',
    );
  });

  it("aggregates a local column", () => {
    expect(sqlFor("sum total of orders").sql).toBe('SELECT SUM("total") FROM "orders"');
    expect(sqlFor("max price of products").sql).toBe('SELECT MAX("price") FROM "products"');
  });
});

describe("mutations", () => {
  it("translates insert with column value pairs", () => {
    expect(sqlFor("add user with name john and rank 5")).toEqual({
      sql: 'INSERT INTO "users" ("name", "rank") VALUES ($1, $2) RETURNING *',
      params: ["john", 5],
    });
  });

  it("translates insert with named", () => {
    expect(sqlFor("create user named alice")).toEqual({
      sql: 'INSERT INTO "users" ("name") VALUES ($1) RETURNING *',
      params: ["alice"],
    });
  });

  it("translates table-first update", () => {
    expect(sqlFor("update users set rank to 10 where name is john")).toEqual({
      sql: 'UPDATE "users" SET "rank" = $1 WHERE "name" = $2',
      params: [10, "john"],
    });
  });

  it("translates column-first update", () => {
    expect(sqlFor("change rank of user john to 10")).toEqual({
      sql: 'UPDATE "users" SET "rank" = $1 WHERE "name" = $2',
      params: [10, "john"],
    });
  });

  it("translates delete with conditions", () => {
    expect(sqlFor("delete users which has rank 0")).toEqual({
      sql: 'DELETE FROM "users" WHERE "rank" = $1',
      params: [0],
    });
  });

  it("translates delete with a name shortcut", () => {
    expect(sqlFor("remove user john")).toEqual({
      sql: 'DELETE FROM "users" WHERE "name" = $1',
      params: ["john"],
    });
  });

  it("translates cross-table delete through a subquery filter", () => {
    expect(sqlFor("delete users which has money > 1000").sql).toBe(
      'DELETE FROM "users" WHERE "id" IN (SELECT "users"."id" FROM "users" JOIN "accounts" ON "users"."id" = "accounts"."user_id" WHERE "accounts"."money" > $1)',
    );
  });

  it("translates create table with references and an implicit id", () => {
    expect(sqlFor("create table pets with name text, age number, owner references users").sql).toBe(
      'CREATE TABLE "pets" ("id" SERIAL PRIMARY KEY, "name" TEXT, "age" INTEGER, "owner" INTEGER REFERENCES "users"("id"))',
    );
  });

  it("translates drop table", () => {
    expect(sqlFor("drop table products").sql).toBe('DROP TABLE "products"');
  });
});

describe("meta intents", () => {
  it("recognizes show tables", () => {
    expect(translate("show tables", shop)).toEqual({ kind: "showTables" });
    expect(translate("list tables", shop)).toEqual({ kind: "showTables" });
  });

  it("recognizes describe", () => {
    expect(translate("describe users", shop)).toEqual({ kind: "describe", table: "users" });
    expect(translate("what is in orders", shop)).toEqual({ kind: "describe", table: "orders" });
    expect(translate("show columns of products", shop)).toEqual({
      kind: "describe",
      table: "products",
    });
  });
});

describe("errors", () => {
  it("rejects unknown verbs with suggestions", () => {
    expect(() => translate("frobnicate users", shop)).toThrow(ParseError);
  });

  it("rejects unknown tables with suggestions", () => {
    try {
      translate("show all customers", shop);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ParseError);
      expect((error as ParseError).message).toContain("customers");
    }
  });

  it("rejects unrelated tables beyond join depth", () => {
    expect(() => sqlFor("show tags which has iban 'x'", blog)).toThrow(ParseError);
  });
});
