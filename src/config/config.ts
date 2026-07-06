import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { ConfigError } from "../core/errors.js";
import type { ConnectionProfile, EnvironmentTag } from "../core/types.js";
import { configFilePath, ensureConfigDir } from "./paths.js";

export interface ToolPaths {
  pgDumpPath: string | null;
  pgRestorePath: string | null;
  psqlPath: string | null;
  mysqldumpPath: string | null;
  mysqlPath: string | null;
}

export interface MidqlConfig {
  profiles: ConnectionProfile[];
  safety: "on" | "off";
  maxJoinDepth: number;
  tools: ToolPaths;
}

const defaultTools: ToolPaths = {
  pgDumpPath: null,
  pgRestorePath: null,
  psqlPath: null,
  mysqldumpPath: null,
  mysqlPath: null,
};

export function defaultConfig(): MidqlConfig {
  return {
    profiles: [],
    safety: "on",
    maxJoinDepth: 3,
    tools: { ...defaultTools },
  };
}

const environmentTags: EnvironmentTag[] = ["dev", "staging", "prod"];

function validateProfile(raw: unknown, index: number): ConnectionProfile {
  if (typeof raw !== "object" || raw === null) {
    throw new ConfigError(`Profile at index ${index} is not an object`);
  }
  const p = raw as Record<string, unknown>;
  if (typeof p.name !== "string" || p.name.length === 0) {
    throw new ConfigError(`Profile at index ${index} is missing a name`);
  }
  if (p.dialect !== "postgres" && p.dialect !== "mysql") {
    throw new ConfigError(`Profile "${p.name}" has invalid dialect "${String(p.dialect)}"`);
  }
  if (typeof p.host !== "string" || typeof p.database !== "string" || typeof p.user !== "string") {
    throw new ConfigError(`Profile "${p.name}" is missing host, database, or user`);
  }
  const env = environmentTags.includes(p.env as EnvironmentTag) ? (p.env as EnvironmentTag) : "dev";
  return {
    name: p.name,
    dialect: p.dialect,
    host: p.host,
    port: typeof p.port === "number" ? p.port : p.dialect === "postgres" ? 5432 : 3306,
    database: p.database,
    user: p.user,
    encryptedPassword: typeof p.encryptedPassword === "string" ? p.encryptedPassword : null,
    passwordEnv: typeof p.passwordEnv === "string" ? p.passwordEnv : null,
    env,
    readonly: p.readonly === true,
    ssl: p.ssl === true,
  };
}

export function loadConfig(): MidqlConfig {
  const path = configFilePath();
  if (!existsSync(path)) {
    return defaultConfig();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new ConfigError(`Failed to parse ${path}: ${(error as Error).message}`);
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new ConfigError(`${path} must contain a JSON object`);
  }
  const raw = parsed as Record<string, unknown>;
  const profiles = Array.isArray(raw.profiles)
    ? raw.profiles.map((entry, index) => validateProfile(entry, index))
    : [];
  const tools =
    typeof raw.tools === "object" && raw.tools !== null
      ? { ...defaultTools, ...(raw.tools as Partial<ToolPaths>) }
      : { ...defaultTools };
  return {
    profiles,
    safety: raw.safety === "off" ? "off" : "on",
    maxJoinDepth: typeof raw.maxJoinDepth === "number" ? raw.maxJoinDepth : 3,
    tools,
  };
}

export function saveConfig(config: MidqlConfig): void {
  ensureConfigDir();
  writeFileSync(configFilePath(), `${JSON.stringify(config, null, 2)}\n`, "utf8");
}
