import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MysqlAdapter } from "../../src/adapters/mysql.js";
import type { QueryAst, Schema } from "../../src/core/types.js";
import { translate } from "../../src/nl/translate.js";
import { buildQuery } from "../../src/sql/builder.js";
import { mysqlDialect } from "../../src/sql/dialect-mysql.js";

const adapter = new MysqlAdapter({
  host: process.env.MIDQL_MYSQL_HOST ?? "localhost",
  port: Number(process.env.MIDQL_MYSQL_PORT ?? 33069),
  database: "midql_test",
  user: "midql",
  password: "midql",
  ssl: false,
});

let schema: Schema;

async function connectWithRetry(attempts: number): Promise<void> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await adapter.connect();
      return;
    } catch (error) {
      if (attempt === attempts) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

beforeAll(async () => {
  await connectWithRetry(10);
  schema = await adapter.introspect();
}, 30000);

afterAll(async () => {
  await adapter.close();
});

async function run(input: string) {
  const built = buildQuery(translate(input, schema) as QueryAst, mysqlDialect);
  return adapter.query(built.sql, built.params);
}

describe("introspection", () => {
  it("finds seeded tables with foreign keys", () => {
    const accounts = schema.tables.find((table) => table.name === "accounts");
    expect(accounts?.foreignKeys[0]).toMatchObject({
      columns: ["user_id"],
      referencedTable: "users",
    });
  });
});

describe("end to end natural language", () => {
  it("filters rows", async () => {
    const result = await run("show users which has rank 20");
    expect(result.rows.map((row) => row.name).sort()).toEqual(["bob", "john"]);
  });

  it("joins across the foreign key", async () => {
    const result = await run("select users which has money > 100");
    expect(result.rows.map((row) => row.name).sort()).toEqual(["carol", "john"]);
  });
});
