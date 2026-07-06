import { describe, expect, it } from "vitest";
import { humanizeMysqlExplain, humanizePostgresPlan } from "../../src/explain/humanize.js";

describe("humanizePostgresPlan", () => {
  it("describes a seq scan with a full-scan warning", () => {
    const plan = [
      {
        Plan: {
          "Node Type": "Seq Scan",
          "Relation Name": "users",
          "Plan Rows": 1200,
          Filter: "(rank = 20)",
        },
      },
    ];
    const lines = humanizePostgresPlan(plan);
    expect(lines[0]).toContain('reads the whole "users" table');
    expect(lines[0]).toContain("rank = 20");
    expect(lines.at(-1)).toContain("full table scan");
  });

  it("describes joins with nested children", () => {
    const plan = [
      {
        Plan: {
          "Node Type": "Hash Join",
          "Hash Cond": "(accounts.user_id = users.id)",
          Plans: [
            { "Node Type": "Index Scan", "Index Name": "users_pkey", "Relation Name": "users" },
            { "Node Type": "Seq Scan", "Relation Name": "accounts" },
          ],
        },
      },
    ];
    const lines = humanizePostgresPlan(plan);
    expect(lines[0]).toContain("hash table");
    expect(lines[1]).toContain('index "users_pkey"');
  });

  it("handles unparseable plans", () => {
    expect(humanizePostgresPlan(null)).toEqual(["Could not parse the plan."]);
  });
});

describe("humanizeMysqlExplain", () => {
  it("warns about full scans and reports index usage", () => {
    const lines = humanizeMysqlExplain([
      { table: "users", type: "ALL", key: null, rows: 1200 },
      { table: "accounts", type: "ref", key: "idx_user", rows: 3 },
    ]);
    expect(lines[0]).toContain("no index used");
    expect(lines[1]).toContain('index "idx_user"');
  });
});
