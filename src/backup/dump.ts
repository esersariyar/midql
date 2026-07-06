import { statSync } from "node:fs";
import type { ConnectionOptions } from "../adapters/adapter.js";
import type { ToolPaths } from "../config/config.js";
import { ExecutionError } from "../core/errors.js";
import type { DialectName } from "../core/types.js";
import { findTool, runTool } from "./tools.js";

export type BackupFormat = "custom" | "sql";

export interface BackupResult {
  file: string;
  sizeBytes: number;
}

export function defaultBackupFile(
  database: string,
  dialect: DialectName,
  format: BackupFormat,
): string {
  const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
  const extension = dialect === "postgres" && format === "custom" ? "dump" : "sql";
  return `midql-${database}-${stamp}.${extension}`;
}

export async function backupDatabase(
  dialect: DialectName,
  options: ConnectionOptions,
  file: string,
  format: BackupFormat,
  tools: ToolPaths,
): Promise<BackupResult> {
  if (dialect === "postgres") {
    await backupPostgres(options, file, format, tools);
  } else {
    await backupMysql(options, file, tools);
  }
  return { file, sizeBytes: statSync(file).size };
}

async function backupPostgres(
  options: ConnectionOptions,
  file: string,
  format: BackupFormat,
  tools: ToolPaths,
): Promise<void> {
  const binary = await findTool("pg_dump", tools.pgDumpPath);
  const args = [
    format === "custom" ? "-Fc" : "-Fp",
    "--no-password",
    "-h",
    options.host,
    "-p",
    String(options.port),
    "-U",
    options.user,
    "-d",
    options.database,
    "-f",
    file,
  ];
  const run = await runTool(binary, args, { PGPASSWORD: options.password ?? undefined }, {});
  if (run.code !== 0) {
    throw new ExecutionError(`pg_dump failed: ${run.stderr.trim() || `exit code ${run.code}`}`);
  }
}

async function backupMysql(
  options: ConnectionOptions,
  file: string,
  tools: ToolPaths,
): Promise<void> {
  const binary = await findTool("mysqldump", tools.mysqldumpPath);
  const args = [
    "--single-transaction",
    "--routines",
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
    { toFile: file },
  );
  if (run.code !== 0) {
    throw new ExecutionError(`mysqldump failed: ${run.stderr.trim() || `exit code ${run.code}`}`);
  }
}
