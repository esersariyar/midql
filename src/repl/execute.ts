import type { ActiveConnection } from "../connections/manager.js";
import { ParseError } from "../core/errors.js";
import type { Ast, BuiltQuery, DeleteNode, QueryAst, UpdateNode } from "../core/types.js";
import { astIsWrite, classifyAst } from "../safety/guard.js";
import { countSelect, previewSelect } from "../safety/preview.js";
import { buildQuery } from "../sql/builder.js";
import { dialectFor } from "../sql/dialects.js";
import { type HandleResult, type OutputBlock, type ReplController, block } from "./controller.js";
import { describeTable, formatResultSet, formatTableList } from "./format.js";

const ddlKinds = new Set(["createTable", "dropTable"]);

export async function executeAst(
  controller: ReplController,
  connection: ActiveConnection,
  input: string,
  ast: Ast,
): Promise<HandleResult> {
  if (ast.kind === "showTables") {
    return { blocks: [block("table", formatTableList(connection.schema))] };
  }
  if (ast.kind === "describe") {
    const table = connection.schema.tables.find((entry) => entry.name === ast.table);
    if (!table) {
      throw new ParseError(`Table "${ast.table}" not found`);
    }
    return { blocks: [block("table", describeTable(table))] };
  }

  const dialect = dialectFor(connection.dialect);
  const built = buildQuery(ast, dialect);

  if (connection.readonly && astIsWrite(ast)) {
    return {
      blocks: [
        block("sql", `→ ${built.sql}`),
        block("error", "Connection is read-only; write statements are blocked."),
        block("info", "Use \\readonly off to allow writes on this connection."),
      ],
    };
  }

  const danger = classifyAst(ast);
  if (danger === "safe" || !controller.safetyEnforced(connection)) {
    return { blocks: await runBuilt(controller, connection, input, built) };
  }

  if (ast.kind === "dropTable") {
    return confirmDropTable(controller, connection, input, ast.table, built);
  }
  return confirmDestructive(
    controller,
    connection,
    input,
    ast as UpdateNode | DeleteNode,
    built,
    danger,
  );
}

async function runBuilt(
  controller: ReplController,
  connection: ActiveConnection,
  input: string,
  built: BuiltQuery,
): Promise<OutputBlock[]> {
  let result: Awaited<ReturnType<typeof connection.adapter.sessionQuery>>;
  try {
    result = await connection.adapter.sessionQuery(built.sql, built.params);
  } catch (error) {
    controller.record(connection.alias, input, built.sql, null, false);
    throw error;
  }
  controller.lastResult = result;
  controller.lastSql = built.sql;
  controller.lastParams = built.params;
  controller.record(connection.alias, input, built.sql, result.rowCount, true);
  if (ddlAffectsSchema(built.sql)) {
    await controller.manager.refreshSchema(connection.alias).catch(() => connection);
  }
  return [block("sql", `→ ${built.sql}`), block("table", formatResultSet(result))];
}

function ddlAffectsSchema(sql: string): boolean {
  return /^\s*(create|drop|alter|truncate)\b/i.test(sql);
}

function confirmDropTable(
  controller: ReplController,
  connection: ActiveConnection,
  input: string,
  table: string,
  built: BuiltQuery,
): HandleResult {
  const meta = connection.schema.tables.find((entry) => entry.name === table);
  const rowNote = meta ? ` (~${meta.approxRowCount} rows)` : "";
  const prodBanner = connection.env === "prod" ? " (PRODUCTION)" : "";
  controller.setPending({
    prompt: `type '${table}' to confirm`,
    expectedText: table,
    execute: () => runBuilt(controller, connection, input, built),
  });
  return {
    blocks: [
      block("sql", `→ ${built.sql}`),
      block("error", `⚠${prodBanner} This will permanently DROP the table "${table}"${rowNote}.`),
      block("warn", `Type '${table}' to confirm:`),
    ],
  };
}

async function confirmDestructive(
  controller: ReplController,
  connection: ActiveConnection,
  input: string,
  ast: UpdateNode | DeleteNode,
  built: BuiltQuery,
  danger: "destructive" | "catastrophic",
): Promise<HandleResult> {
  const dialect = dialectFor(connection.dialect);
  const countQuery = buildQuery(countSelect(ast), dialect);
  const sampleQuery = buildQuery(previewSelect(ast), dialect);
  const [countResult, sampleResult] = await Promise.all([
    connection.adapter.query(countQuery.sql, countQuery.params),
    connection.adapter.query(sampleQuery.sql, sampleQuery.params),
  ]);
  const total = Number(Object.values(countResult.rows[0] ?? {})[0] ?? 0);
  const verb = ast.kind === "delete" ? "DELETE" : "UPDATE";
  const prodBanner = connection.env === "prod" ? " (PRODUCTION)" : "";

  if (total === 0) {
    return {
      blocks: [
        block("sql", `→ ${built.sql}`),
        block("info", `No rows match — nothing to ${verb.toLowerCase()}.`),
      ],
    };
  }

  const blocks: OutputBlock[] = [
    block("sql", `→ ${built.sql}`),
    block(
      "warn",
      `⚠${prodBanner} This will ${verb} ${total.toLocaleString("en-US")} row${total === 1 ? "" : "s"} from "${ast.table}"${danger === "catastrophic" ? " (no WHERE clause — affects every row)" : ""}.`,
    ),
  ];
  if (sampleResult.rows.length > 0) {
    const label =
      total > sampleResult.rows.length
        ? `Sample of affected rows (${sampleResult.rows.length} of ${total}):`
        : "Affected rows:";
    blocks.push(block("info", label));
    blocks.push(
      block("table", formatResultSet({ ...sampleResult, rowCount: sampleResult.rows.length })),
    );
  }

  if (danger === "catastrophic") {
    blocks.push(block("warn", `Type '${ast.table}' to confirm:`));
    controller.setPending({
      prompt: `type '${ast.table}' to confirm`,
      expectedText: ast.table,
      execute: () => runBuilt(controller, connection, input, built),
    });
  } else {
    blocks.push(block("warn", "Proceed? [y/N]"));
    controller.setPending({
      prompt: "y/N",
      expectedText: null,
      execute: () => runBuilt(controller, connection, input, built),
    });
  }
  return { blocks };
}
