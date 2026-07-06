import pc from "picocolors";
import type { DatabaseAdapter } from "../adapters/adapter.js";
import { PostgresAdapter } from "../adapters/postgres.js";
import { loadConfig } from "../config/config.js";
import { resolveTarget } from "../connections/manager.js";
import type { QueryAst, ResultSet } from "../core/types.js";
import { toCsv } from "../export/csv.js";
import { toJson } from "../export/json.js";
import { translate } from "../nl/translate.js";
import { hasSqlShape, startsWithSqlKeyword } from "../repl/controller.js";
import { describeTable, formatResultSet, formatTableList } from "../repl/format.js";
import { astIsWrite, classifyAst, classifyRawSql, rawSqlIsWrite } from "../safety/guard.js";
import { countSelect } from "../safety/preview.js";
import { buildQuery } from "../sql/builder.js";
import { dialectFor } from "../sql/dialects.js";

export interface QueryCommandOptions {
  db: string;
  yes: boolean;
  format: "table" | "json" | "csv";
}

async function createAdapter(target: ReturnType<typeof resolveTarget>): Promise<DatabaseAdapter> {
  if (target.dialect === "postgres") {
    return new PostgresAdapter(target.options);
  }
  const { MysqlAdapter } = await import("../adapters/mysql.js");
  return new MysqlAdapter(target.options);
}

function printResult(result: ResultSet, format: QueryCommandOptions["format"]): void {
  if (format === "json") {
    process.stdout.write(toJson(result));
  } else if (format === "csv") {
    process.stdout.write(toCsv(result));
  } else {
    console.log(formatResultSet(result));
  }
}

export async function runQueryCommand(
  input: string,
  options: QueryCommandOptions,
): Promise<number> {
  const config = loadConfig();
  const target = resolveTarget(options.db);
  const adapter = await createAdapter(target);
  await adapter.connect();
  try {
    const schema = await adapter.introspect();
    const rawSql = startsWithSqlKeyword(input) && hasSqlShape(input) ? input : null;

    if (rawSql) {
      if (target.readonly && rawSqlIsWrite(rawSql)) {
        console.error(pc.red("Connection is read-only; write statements are blocked."));
        return 1;
      }
      if (classifyRawSql(rawSql) !== "safe" && !options.yes) {
        console.error(pc.yellow("Refusing to run a destructive statement without --yes."));
        return 1;
      }
      printResult(await adapter.query(rawSql), options.format);
      return 0;
    }

    const ast = translate(input, schema, { maxJoinDepth: config.maxJoinDepth });
    if (ast.kind === "showTables") {
      console.log(formatTableList(schema));
      return 0;
    }
    if (ast.kind === "describe") {
      const table = schema.tables.find((entry) => entry.name === ast.table);
      if (!table) {
        console.error(pc.red(`Table "${ast.table}" not found.`));
        return 1;
      }
      console.log(describeTable(table));
      return 0;
    }

    const built = buildQuery(ast, dialectFor(target.dialect));
    if (target.readonly && astIsWrite(ast as QueryAst)) {
      console.error(pc.red("Connection is read-only; write statements are blocked."));
      return 1;
    }
    const danger = classifyAst(ast as QueryAst);
    if (danger !== "safe" && !options.yes) {
      if (ast.kind === "update" || ast.kind === "delete") {
        const countQuery = buildQuery(countSelect(ast), dialectFor(target.dialect));
        const countResult = await adapter.query(countQuery.sql, countQuery.params);
        const total = Number(Object.values(countResult.rows[0] ?? {})[0] ?? 0);
        console.error(
          pc.yellow(
            `This would ${ast.kind.toUpperCase()} ${total} row${total === 1 ? "" : "s"} from "${ast.table}". Re-run with --yes to proceed.`,
          ),
        );
      } else {
        console.error(pc.yellow("Refusing to run a destructive statement without --yes."));
      }
      console.error(pc.dim(`→ ${built.sql}`));
      return 1;
    }
    console.error(pc.dim(`→ ${built.sql}`));
    printResult(await adapter.query(built.sql, built.params), options.format);
    return 0;
  } finally {
    await adapter.close();
  }
}
