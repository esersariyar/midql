import pc from "picocolors";
import { backupDatabase, defaultBackupFile } from "../backup/dump.js";
import { restoreDatabase } from "../backup/restore.js";
import { loadConfig } from "../config/config.js";
import { resolveTarget } from "../connections/manager.js";

export interface BackupCommandOptions {
  db: string;
  sql: boolean;
}

export async function runBackupCommand(
  file: string | undefined,
  options: BackupCommandOptions,
): Promise<number> {
  const config = loadConfig();
  const target = resolveTarget(options.db);
  const format = options.sql || target.dialect === "mysql" ? "sql" : "custom";
  const output = file ?? defaultBackupFile(target.options.database, target.dialect, format);
  const result = await backupDatabase(target.dialect, target.options, output, format, config.tools);
  const size =
    result.sizeBytes > 1024 * 1024
      ? `${(result.sizeBytes / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(result.sizeBytes / 1024))} KB`;
  console.log(pc.green(`Backup written to ${result.file} (${size}).`));
  return 0;
}

export interface RestoreCommandOptions {
  db: string;
  yes: boolean;
}

export async function runRestoreCommand(
  file: string,
  options: RestoreCommandOptions,
): Promise<number> {
  const config = loadConfig();
  const target = resolveTarget(options.db);
  if (!options.yes) {
    console.error(
      pc.yellow(
        `Restoring will overwrite objects in "${target.options.database}". Re-run with --yes to proceed.`,
      ),
    );
    return 1;
  }
  await restoreDatabase(target.dialect, target.options, file, config.tools);
  console.log(pc.green(`Restored ${target.options.database} from ${file}.`));
  return 0;
}
