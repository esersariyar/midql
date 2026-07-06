import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ToolNotFoundError } from "../core/errors.js";

const installHints: Record<string, string> = {
  pg_dump:
    "Install PostgreSQL client tools (winget install PostgreSQL.PostgreSQL / apt install postgresql-client) or set tools.pgDumpPath in ~/.midql/config.json.",
  pg_restore: "Install PostgreSQL client tools or set tools.pgRestorePath in ~/.midql/config.json.",
  psql: "Install PostgreSQL client tools or set tools.psqlPath in ~/.midql/config.json.",
  mysqldump:
    "Install MySQL client tools (winget install Oracle.MySQL / apt install mysql-client) or set tools.mysqldumpPath in ~/.midql/config.json.",
  mysql: "Install MySQL client tools or set tools.mysqlPath in ~/.midql/config.json.",
};

function windowsCandidates(tool: string): string[] {
  const roots =
    tool.startsWith("pg") || tool === "psql"
      ? ["C:\\Program Files\\PostgreSQL", "C:\\Program Files (x86)\\PostgreSQL"]
      : ["C:\\Program Files\\MySQL", "C:\\Program Files (x86)\\MySQL"];
  const candidates: string[] = [];
  for (const root of roots) {
    if (!existsSync(root)) {
      continue;
    }
    for (const version of readdirSync(root).sort().reverse()) {
      const binary = join(root, version, "bin", `${tool}.exe`);
      if (existsSync(binary)) {
        candidates.push(binary);
      }
    }
  }
  return candidates;
}

async function isRunnable(command: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(command, ["--version"], { stdio: "ignore", shell: false });
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
  });
}

export async function findTool(tool: string, configuredPath: string | null): Promise<string> {
  if (configuredPath) {
    if (await isRunnable(configuredPath)) {
      return configuredPath;
    }
    throw new ToolNotFoundError(tool, `Configured path "${configuredPath}" is not runnable.`);
  }
  if (await isRunnable(tool)) {
    return tool;
  }
  if (process.platform === "win32") {
    for (const candidate of windowsCandidates(tool)) {
      if (await isRunnable(candidate)) {
        return candidate;
      }
    }
  }
  throw new ToolNotFoundError(
    tool,
    installHints[tool] ?? "Install it and make sure it is on PATH.",
  );
}

export interface ToolRun {
  code: number;
  stderr: string;
}

export function runTool(
  command: string,
  args: string[],
  env: Record<string, string | undefined>,
  stdio: { toFile?: string; fromFile?: string },
): Promise<ToolRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...env },
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
    });
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    if (stdio.toFile) {
      import("node:fs").then(({ createWriteStream }) => {
        child.stdout?.pipe(createWriteStream(stdio.toFile!));
      });
    }
    if (stdio.fromFile) {
      import("node:fs").then(({ createReadStream }) => {
        createReadStream(stdio.fromFile!).pipe(child.stdin!);
      });
    } else {
      child.stdin?.end();
    }
    child.on("error", reject);
    child.on("exit", (code) => resolve({ code: code ?? 1, stderr }));
  });
}
