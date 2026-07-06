import { type HandleResult, type ReplController, block, confirmationPrompt } from "./controller.js";
import { describeTable, formatTableList, plainTable } from "./format.js";
import { loadHistory, searchHistory } from "./history.js";

interface MetaCommand {
  usage: string;
  description: string;
  run(controller: ReplController, args: string[]): Promise<HandleResult> | HandleResult;
}

const commands: Record<string, MetaCommand> = {
  help: {
    usage: "\\help",
    description: "Show available commands",
    run() {
      const rows = Object.entries(commands).map(([, command]) => [
        command.usage,
        command.description,
      ]);
      return { blocks: [block("table", plainTable(["command", "description"], rows))] };
    },
  },
  c: {
    usage: "\\c <profile|url> [alias]",
    description: "Connect to a database (saved profile name or postgres://... / mysql://... URL)",
    async run(controller, args) {
      const target = args[0];
      if (!target) {
        return { blocks: [block("error", "Usage: \\c <profile|url> [alias]")] };
      }
      const connection = await controller.manager.connect(target, args[1]);
      const envNote = connection.env === "prod" ? " [PRODUCTION]" : "";
      return {
        blocks: [
          block(
            "success",
            `Connected to ${connection.dialect}://${connection.database} as "${connection.alias}"${envNote} · ${connection.schema.tables.length} tables`,
          ),
        ],
      };
    },
  },
  use: {
    usage: "\\use <alias>",
    description: "Switch the active connection",
    run(controller, args) {
      const alias = args[0];
      if (!alias) {
        return { blocks: [block("error", "Usage: \\use <alias>")] };
      }
      const connection = controller.manager.use(alias);
      return {
        blocks: [block("success", `Switched to "${connection.alias}" (${connection.database})`)],
      };
    },
  },
  connections: {
    usage: "\\connections",
    description: "List open connections",
    run(controller) {
      const list = controller.manager.list();
      if (list.length === 0) {
        return { blocks: [block("info", "No open connections.")] };
      }
      const activeAlias = controller.manager.active()?.alias;
      const rows = list.map((connection) => [
        connection.alias === activeAlias ? `* ${connection.alias}` : `  ${connection.alias}`,
        connection.dialect,
        connection.database,
        connection.env,
        connection.readonly ? "read-only" : "read-write",
        connection.adapter.inTransaction() ? "open tx" : "",
      ]);
      return {
        blocks: [
          block("table", plainTable(["alias", "dialect", "database", "env", "mode", "tx"], rows)),
        ],
      };
    },
  },
  disconnect: {
    usage: "\\disconnect <alias>",
    description: "Close a connection",
    async run(controller, args) {
      const alias = args[0];
      if (!alias) {
        return { blocks: [block("error", "Usage: \\disconnect <alias>")] };
      }
      await controller.manager.disconnect(alias);
      return { blocks: [block("success", `Disconnected "${alias}"`)] };
    },
  },
  tables: {
    usage: "\\tables",
    description: "List tables in the active database",
    run(controller) {
      const connection = controller.manager.active();
      if (!connection) {
        return { blocks: [block("error", "Not connected.")] };
      }
      if (connection.schema.tables.length === 0) {
        return { blocks: [block("info", "No tables found in the public schema.")] };
      }
      return { blocks: [block("table", formatTableList(connection.schema))] };
    },
  },
  d: {
    usage: "\\d <table>",
    description: "Describe a table",
    run(controller, args) {
      const connection = controller.manager.active();
      if (!connection) {
        return { blocks: [block("error", "Not connected.")] };
      }
      const name = args[0];
      if (!name) {
        return { blocks: [block("error", "Usage: \\d <table>")] };
      }
      const table = connection.schema.tables.find((entry) => entry.name === name);
      if (!table) {
        return { blocks: [block("error", `Table "${name}" not found.`)] };
      }
      return { blocks: [block("table", describeTable(table))] };
    },
  },
  refresh: {
    usage: "\\refresh",
    description: "Reload the schema cache for the active connection",
    async run(controller) {
      const connection = await controller.manager.refreshSchema();
      return {
        blocks: [block("success", `Schema refreshed · ${connection.schema.tables.length} tables`)],
      };
    },
  },
  sql: {
    usage: "\\sql",
    description: "Toggle raw SQL mode (skip natural language parsing)",
    run(controller) {
      controller.sqlLock = !controller.sqlLock;
      return {
        blocks: [
          block(
            "info",
            controller.sqlLock
              ? "Raw SQL mode ON — input runs directly against the database."
              : "Raw SQL mode OFF — natural language parsing enabled.",
          ),
        ],
      };
    },
  },
  safe: {
    usage: "\\safe on|off",
    description: "Toggle destructive-operation previews and confirmations",
    run(controller, args) {
      const mode = args[0]?.toLowerCase();
      if (mode !== "on" && mode !== "off") {
        return { blocks: [block("error", "Usage: \\safe on|off")] };
      }
      controller.safety = mode;
      const blocks = [block("info", `Safety checks ${mode.toUpperCase()}.`)];
      if (mode === "off" && controller.manager.active()?.env === "prod") {
        blocks.push(
          block("warn", "Active connection is tagged prod — safety stays enforced there."),
        );
      }
      return { blocks };
    },
  },
  readonly: {
    usage: "\\readonly on|off",
    description: "Toggle read-only mode for the active connection",
    run(controller, args) {
      const mode = args[0]?.toLowerCase();
      if (mode !== "on" && mode !== "off") {
        return { blocks: [block("error", "Usage: \\readonly on|off")] };
      }
      const connection = controller.manager.setReadonly(mode === "on");
      return {
        blocks: [
          block(
            "info",
            `"${connection.alias}" is now ${connection.readonly ? "read-only" : "read-write"}.`,
          ),
        ],
      };
    },
  },
  history: {
    usage: "\\history [search]",
    description: "Show recent inputs, optionally filtered",
    run(_controller, args) {
      const entries = loadHistory();
      const filtered = args.length > 0 ? searchHistory(entries, args.join(" ")) : entries;
      const recent = filtered.slice(-20);
      if (recent.length === 0) {
        return { blocks: [block("info", "No history yet.")] };
      }
      const rows = recent.map((entry) => [
        entry.ts.replace("T", " ").slice(0, 19),
        entry.connection,
        entry.input.length > 60 ? `${entry.input.slice(0, 59)}…` : entry.input,
        entry.ok ? "ok" : "error",
      ]);
      return {
        blocks: [block("table", plainTable(["time", "connection", "input", "status"], rows))],
      };
    },
  },
  profiles: {
    usage: "\\profiles",
    description: "List saved connection profiles",
    async run() {
      const { listProfiles } = await import("../connections/profiles.js");
      const profiles = listProfiles();
      if (profiles.length === 0) {
        return {
          blocks: [
            block("info", "No saved profiles yet."),
            block("plain", "Create one with \\profile add — it walks you through every field."),
          ],
        };
      }
      const rows = profiles.map((profile) => [
        profile.name,
        profile.dialect,
        `${profile.user}@${profile.host}:${profile.port}/${profile.database}`,
        profile.env,
        profile.readonly ? "read-only" : "read-write",
        profile.encryptedPassword
          ? "stored"
          : profile.passwordEnv
            ? `env:${profile.passwordEnv}`
            : "none",
      ]);
      return {
        blocks: [
          block(
            "table",
            plainTable(["name", "dialect", "target", "env", "mode", "password"], rows),
          ),
          block(
            "plain",
            "Connect: \\c <name> · Add: \\profile add · Remove: \\profile remove <name>",
          ),
        ],
      };
    },
  },
  profile: {
    usage: "\\profile add [name] | remove <name>",
    description: "Create a profile step by step, or delete one",
    async run(controller, args) {
      const action = args[0]?.toLowerCase();
      if (action === "add" || action === "new" || action === "create") {
        const { startProfileWizard } = await import("./profileWizard.js");
        return startProfileWizard(controller, args[1]);
      }
      if (action === "remove" || action === "delete" || action === "rm") {
        const name = args[1];
        if (!name) {
          return { blocks: [block("error", "Usage: \\profile remove <name>")] };
        }
        const { getProfile } = await import("../connections/profiles.js");
        if (!getProfile(name)) {
          return { blocks: [block("error", `Profile "${name}" not found. See \\profiles.`)] };
        }
        controller.setPending(
          confirmationPrompt("y/N", null, async () => {
            const { deleteProfile } = await import("../connections/profiles.js");
            deleteProfile(name);
            return [block("success", `Profile "${name}" removed.`)];
          }),
        );
        return { blocks: [block("warn", `Remove profile "${name}"? [y/N]`)] };
      }
      return { blocks: [block("error", "Usage: \\profile add [name] | remove <name>")] };
    },
  },
  export: {
    usage: "\\export csv|json <file>",
    description: "Export the last result set to a file",
    async run(controller, args) {
      const format = args[0]?.toLowerCase();
      const file = args[1];
      if ((format !== "csv" && format !== "json") || !file) {
        return { blocks: [block("error", "Usage: \\export csv|json <file>")] };
      }
      if (!controller.lastResult || controller.lastResult.columns.length === 0) {
        return { blocks: [block("error", "No result set to export yet — run a query first.")] };
      }
      const { writeFileSync } = await import("node:fs");
      const { toCsv } = await import("../export/csv.js");
      const { toJson } = await import("../export/json.js");
      const content =
        format === "csv" ? toCsv(controller.lastResult) : toJson(controller.lastResult);
      writeFileSync(file, content, "utf8");
      return {
        blocks: [
          block(
            "success",
            `Exported ${controller.lastResult.rows.length} rows to ${file} (${format}).`,
          ),
        ],
      };
    },
  },
  backup: {
    usage: "\\backup [file] [sql]",
    description: "Back up the active database via pg_dump / mysqldump",
    async run(controller, args) {
      const connection = controller.manager.active();
      if (!connection) {
        return { blocks: [block("error", "Not connected.")] };
      }
      const { backupDatabase, defaultBackupFile } = await import("../backup/dump.js");
      const format = args.includes("sql") || connection.dialect === "mysql" ? "sql" : "custom";
      const file =
        args.find((arg) => arg !== "sql") ??
        defaultBackupFile(connection.database, connection.dialect, format);
      const result = await backupDatabase(
        connection.dialect,
        connection.options,
        file,
        format,
        controller.config.tools,
      );
      const size =
        result.sizeBytes > 1024 * 1024
          ? `${(result.sizeBytes / 1024 / 1024).toFixed(1)} MB`
          : `${Math.max(1, Math.round(result.sizeBytes / 1024))} KB`;
      return {
        blocks: [block("success", `Backup written to ${result.file} (${size}).`)],
      };
    },
  },
  restore: {
    usage: "\\restore <file>",
    description: "Restore the active database from a backup file",
    async run(controller, args) {
      const connection = controller.manager.active();
      if (!connection) {
        return { blocks: [block("error", "Not connected.")] };
      }
      const file = args[0];
      if (!file) {
        return { blocks: [block("error", "Usage: \\restore <file>")] };
      }
      const prodBanner = connection.env === "prod" ? " (PRODUCTION)" : "";
      controller.setPending(
        confirmationPrompt(
          `type '${connection.database}' to confirm`,
          connection.database,
          async () => {
            const { restoreDatabase } = await import("../backup/restore.js");
            await restoreDatabase(
              connection!.dialect,
              connection!.options,
              file!,
              controller.config.tools,
            );
            await controller.manager.refreshSchema(connection!.alias).catch(() => connection);
            return [block("success", `Restored ${connection!.database} from ${file}.`)];
          },
        ),
      );
      return {
        blocks: [
          block(
            "error",
            `⚠${prodBanner} Restoring will overwrite objects in "${connection.database}".`,
          ),
          block("warn", `Type '${connection.database}' to confirm:`),
        ],
      };
    },
  },
  explain: {
    usage: "\\explain",
    description: "Re-run the last query with EXPLAIN and summarize the plan in plain English",
    async run(controller) {
      const connection = controller.manager.active();
      if (!connection) {
        return { blocks: [block("error", "Not connected.")] };
      }
      if (!controller.lastSql || !/^\s*select\b/i.test(controller.lastSql)) {
        return { blocks: [block("error", "No SELECT to explain yet — run a query first.")] };
      }
      const { humanizePostgresPlan, humanizeMysqlExplain } = await import("../explain/humanize.js");
      if (connection.dialect === "postgres") {
        const result = await connection.adapter.query(
          `EXPLAIN (FORMAT JSON) ${controller.lastSql}`,
          controller.lastParams,
        );
        const planCell = Object.values(result.rows[0] ?? {})[0];
        const plan = typeof planCell === "string" ? JSON.parse(planCell) : planCell;
        return { blocks: [block("info", humanizePostgresPlan(plan).join("\n"))] };
      }
      const result = await connection.adapter.query(
        `EXPLAIN ${controller.lastSql}`,
        controller.lastParams,
      );
      return { blocks: [block("info", humanizeMysqlExplain(result.rows).join("\n"))] };
    },
  },
  q: {
    usage: "\\q",
    description: "Quit midql",
    async run(controller) {
      const blocks = await controller.shutdown();
      return { blocks, exit: true };
    },
  },
};

const aliases: Record<string, string> = {
  connect: "c",
  quit: "q",
  exit: "q",
  describe: "d",
  ls: "tables",
  h: "help",
};

export async function dispatchMeta(
  controller: ReplController,
  input: string,
): Promise<HandleResult> {
  const parts = input.slice(1).trim().split(/\s+/);
  const name = (parts[0] ?? "").toLowerCase();
  const args = parts.slice(1);
  const command = commands[name] ?? commands[aliases[name] ?? ""];
  if (!command) {
    return {
      blocks: [block("error", `Unknown command \\${name}. Type \\help for the list.`)],
    };
  }
  return command.run(controller, args);
}

export function registerMetaCommand(name: string, command: MetaCommand): void {
  commands[name] = command;
}
