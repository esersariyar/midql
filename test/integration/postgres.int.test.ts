import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresAdapter } from "../../src/adapters/postgres.js";
import type { QueryAst, Schema } from "../../src/core/types.js";
import { translate } from "../../src/nl/translate.js";
import { buildQuery } from "../../src/sql/builder.js";
import { postgresDialect } from "../../src/sql/dialect-postgres.js";

const adapter = new PostgresAdapter({
  host: process.env.MIDQL_PG_HOST ?? "localhost",
  port: Number(process.env.MIDQL_PG_PORT ?? 54329),
  database: "midql_test",
  user: "midql",
  password: "midql",
  ssl: false,
});

let schema: Schema;

beforeAll(async () => {
  await adapter.connect();
  schema = await adapter.introspect();
});

afterAll(async () => {
  await adapter.close();
});

async function run(input: string) {
  const built = buildQuery(translate(input, schema) as QueryAst, postgresDialect);
  return adapter.query(built.sql, built.params);
}

describe("introspection", () => {
  it("finds seeded tables with columns and foreign keys", () => {
    const users = schema.tables.find((table) => table.name === "users");
    const accounts = schema.tables.find((table) => table.name === "accounts");
    expect(users?.primaryKey).toEqual(["id"]);
    expect(users?.columns.map((column) => column.name)).toContain("rank");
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

  it("joins across the foreign key for cross-table filters", async () => {
    const result = await run("select users which has money > 100");
    expect(result.rows.map((row) => row.name).sort()).toEqual(["carol", "john"]);
  });

  it("aggregates with joins", async () => {
    const result = await run("average money of users");
    expect(Number(Object.values(result.rows[0]!)[0])).toBeCloseTo(340.63, 1);
  });

  it("inserts, updates and deletes roundtrip", async () => {
    const inserted = await run("add user with name testuser and rank 99");
    expect(inserted.rows[0]).toMatchObject({ name: "testuser", rank: 99 });
    await run("update users set rank to 98 where name is testuser");
    const after = await run("show users where name is testuser");
    expect(after.rows[0]).toMatchObject({ rank: 98 });
    await run("delete users which has name testuser");
    const gone = await run("show users where name is testuser");
    expect(gone.rows).toHaveLength(0);
  });
});
