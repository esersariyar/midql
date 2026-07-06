import { existsSync } from "node:fs";
import type { ConnectionOptions } from "../adapters/adapter.js";
import type { ToolPaths } from "../config/config.js";
import { ExecutionError } from "../core/errors.js";
import type { DialectName } from "../core/types.js";
import { findTool, runTool } from "./tools.js";

export async function restoreDatabase(
  dialect: DialectName,
  options: ConnectionOptions,
  file: string,
  tools: ToolPaths,
): Promise<void> {
  if (!existsSync(file)) {
    throw new ExecutionError(`Backup file not found: ${file}`);
  }
  if (dialect === "postgres") {
    await restorePostgres(options, file, tools);
  } else {
    await restoreMysql(options, file, tools);
  }
}

async function restorePostgres(
  options: ConnectionOptions,
  file: string,
  tools: ToolPaths,
): Promise<void> {
  const env = { PGPASSWORD: options.password ?? undefined };
  const connectionArgs = [
    "--no-password",
    "-h",
    options.host,
    "-p",
    String(options.port),
    "-U",
    options.user,
    "-d",
    options.database,
  ];
  if (file.endsWith(".sql")) {
    const binary = await findTool("psql", tools.psqlPath);
    const run = await runTool(binary, [...connectionArgs, "-f", file], env, {});
    if (run.code !== 0) {
      throw new ExecutionError(
        `psql restore failed: ${run.stderr.trim() || `exit code ${run.code}`}`,
      );
    }
    return;
  }
  const binary = await findTool("pg_restore", tools.pgRestorePath);
  const run = await runTool(binary, [...connectionArgs, "--clean", "--if-exists", file], env, {});
  if (run.code !== 0) {
    throw new ExecutionError(`pg_restore failed: ${run.stderr.trim() || `exit code ${run.code}`}`);
  }
}

async function restoreMysql(
  options: ConnectionOptions,
  file: string,
  tools: ToolPaths,
): Promise<void> {
  const binary = await findTool("mysql", tools.mysqlPath);
  const args = [
    "-h",
    options.host,
    "-P",
    String(options.port),
    "-u",
    options.user,
    options.database,
  ];
  const run = await runTool(
    binary,
    args,
    { MYSQL_PWD: options.password ?? undefined },
    { fromFile: file },
  );
  if (run.code !== 0) {
    throw new ExecutionError(
      `mysql restore failed: ${run.stderr.trim() || `exit code ${run.code}`}`,
    );
  }
}
