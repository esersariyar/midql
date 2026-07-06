import { createRequire } from "node:module";
import { Command } from "commander";
import pc from "picocolors";

const pkg = createRequire(import.meta.url)("../package.json") as { version: string };

async function startRepl(target: string | null): Promise<void> {
  const [{ render }, { createElement }, { App }, { ReplController }] = await Promise.all([
    import("ink"),
    import("react"),
    import("./repl/App.js"),
    import("./repl/controller.js"),
  ]);
  const controller = new ReplController();
  const instance = render(
    createElement(App, { controller, version: pkg.version, initialTarget: target }),
    { exitOnCtrlC: false },
  );
  await instance.waitUntilExit();
  await controller.manager.closeAll();
}

function fail(error: unknown): never {
  console.error(pc.red((error as Error).message ?? String(error)));
  process.exit(1);
}

const program = new Command();

program
  .name("midql")
  .description(
    "Fast, safety-first PostgreSQL/MySQL CLI — schema-aware autocomplete, natural-language shortcuts, destructive-op previews",
  )
  .version(pkg.version);

program
  .argument("[connection]", "profile name or connection URL to connect on startup")
  .action(async (connection: string | undefined) => {
    try {
      await startRepl(connection ?? null);
    } catch (error) {
      fail(error);
    }
  });

program
  .command("query <input>")
  .description("run a single query (plain English or raw SQL) and exit")
  .requiredOption("--db <target>", "profile name or connection URL")
  .option("--yes", "allow destructive statements", false)
  .option("--format <format>", "output format: table, json, csv", "table")
  .action(async (input: string, options: { db: string; yes: boolean; format: string }) => {
    try {
      const { runQueryCommand } = await import("./commands/query.js");
      const format = ["table", "json", "csv"].includes(options.format)
        ? (options.format as "table" | "json" | "csv")
        : "table";
      process.exit(await runQueryCommand(input, { db: options.db, yes: options.yes, format }));
    } catch (error) {
      fail(error);
    }
  });

program
  .command("backup [file]")
  .description("back up a database via pg_dump / mysqldump")
  .requiredOption("--db <target>", "profile name or connection URL")
  .option("--sql", "write a plain SQL dump instead of the custom format", false)
  .action(async (file: string | undefined, options: { db: string; sql: boolean }) => {
    try {
      const { runBackupCommand } = await import("./commands/maintenance.js");
      process.exit(await runBackupCommand(file, options));
    } catch (error) {
      fail(error);
    }
  });

program
  .command("restore <file>")
  .description("restore a database from a backup file")
  .requiredOption("--db <target>", "profile name or connection URL")
  .option("--yes", "confirm overwriting the target database", false)
  .action(async (file: string, options: { db: string; yes: boolean }) => {
    try {
      const { runRestoreCommand } = await import("./commands/maintenance.js");
      process.exit(await runRestoreCommand(file, options));
    } catch (error) {
      fail(error);
    }
  });

const profiles = program.command("profiles").description("manage saved connection profiles");

profiles
  .command("list")
  .description("list saved profiles")
  .action(async () => {
    try {
      const { runProfilesList } = await import("./commands/profiles.js");
      runProfilesList();
    } catch (error) {
      fail(error);
    }
  });

profiles
  .command("add <name>")
  .description("save a connection profile")
  .requiredOption("--dialect <dialect>", "postgres or mysql")
  .requiredOption("--host <host>", "database host")
  .requiredOption("--database <database>", "database name")
  .requiredOption("--user <user>", "database user")
  .option("--port <port>", "database port")
  .option("--password <password>", "password to store encrypted")
  .option("--password-env <name>", "environment variable to read the password from")
  .option("--env <env>", "environment tag: dev, staging, prod", "dev")
  .option("--readonly", "open this connection read-only by default", false)
  .option("--ssl", "connect over SSL", false)
  .action(async (name: string, options: Record<string, unknown>) => {
    try {
      const { runProfilesAdd } = await import("./commands/profiles.js");
      process.exit(
        runProfilesAdd(name, {
          dialect: String(options.dialect),
          host: String(options.host),
          port: options.port ? String(options.port) : undefined,
          database: String(options.database),
          user: String(options.user),
          password: options.password ? String(options.password) : undefined,
          passwordEnv: options.passwordEnv ? String(options.passwordEnv) : undefined,
          env: String(options.env),
          readonly: options.readonly === true,
          ssl: options.ssl === true,
        }),
      );
    } catch (error) {
      fail(error);
    }
  });

profiles
  .command("remove <name>")
  .description("delete a saved profile")
  .action(async (name: string) => {
    try {
      const { runProfilesRemove } = await import("./commands/profiles.js");
      process.exit(runProfilesRemove(name));
    } catch (error) {
      fail(error);
    }
  });

program.parseAsync(process.argv);
