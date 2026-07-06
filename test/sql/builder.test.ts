import { describe, expect, it } from "vitest";
import type { QueryAst } from "../../src/core/types.js";
import { translate } from "../../src/nl/translate.js";
import { buildQuery } from "../../src/sql/builder.js";
import { mysqlDialect } from "../../src/sql/dialect-mysql.js";
import { postgresDialect } from "../../src/sql/dialect-postgres.js";
import { loadSchema } from "../helpers.js";

const shop = loadSchema("shop");

function astFor(input: string): QueryAst {
  return translate(input, shop) as QueryAst;
}

describe("mysql dialect", () => {
  it("uses backticks and question-mark placeholders", () => {
    expect(buildQuery(astFor("search users which has rank 20"), mysqlDialect)).toEqual({
      sql: "SELECT * FROM `users` WHERE `rank` = ?",
      params: [20],
    });
  });

  it("falls back to LIKE when ILIKE is unsupported", () => {
    expect(
      buildQuery(astFor("show users which has email containing gmail"), mysqlDialect).sql,
    ).toBe("SELECT * FROM `users` WHERE `email` LIKE ?");
  });

  it("omits RETURNING on insert", () => {
    expect(buildQuery(astFor("add user with name john"), mysqlDialect).sql).toBe(
      "INSERT INTO `users` (`name`) VALUES (?)",
    );
  });

  it("wraps cross-table delete subqueries for mysql", () => {
    const { sql } = buildQuery(astFor("delete users which has money > 1000"), mysqlDialect);
    expect(sql).toContain("AS midql_filter");
  });

  it("maps create table types", () => {
    const { sql } = buildQuery(
      astFor("create table pets with name text, owner references users"),
      mysqlDialect,
    );
    expect(sql).toBe(
      "CREATE TABLE `pets` (`id` INT AUTO_INCREMENT PRIMARY KEY, `name` TEXT, `owner` INT REFERENCES `users`(`id`))",
    );
  });
});

describe("postgres dialect", () => {
  it("escapes quotes inside identifiers", () => {
    expect(postgresDialect.quoteIdent('we"ird')).toBe('"we""ird"');
  });

  it("numbers placeholders sequentially", () => {
    const { sql, params } = buildQuery(
      astFor("show users where rank between 1 and 5 and name is john"),
      postgresDialect,
    );
    expect(sql).toContain("$1");
    expect(sql).toContain("$2");
    expect(sql).toContain("$3");
    expect(params).toEqual([1, 5, "john"]);
  });
});
