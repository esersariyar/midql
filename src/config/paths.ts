import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function configDir(): string {
  return process.env.MIDQL_HOME ?? join(homedir(), ".midql");
}

export function configFilePath(): string {
  return join(configDir(), "config.json");
}

export function keyFilePath(): string {
  return join(configDir(), ".key");
}

export function historyFilePath(): string {
  return join(configDir(), "history.jsonl");
}

export function ensureConfigDir(): string {
  const dir = configDir();
  mkdirSync(dir, { recursive: true });
  return dir;
}
