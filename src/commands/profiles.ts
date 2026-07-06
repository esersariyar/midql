import pc from "picocolors";
import { deleteProfile, listProfiles, saveProfile } from "../connections/profiles.js";
import type { ConnectionProfile, DialectName, EnvironmentTag } from "../core/types.js";
import { plainTable } from "../repl/format.js";

export function runProfilesList(): void {
  const profiles = listProfiles();
  if (profiles.length === 0) {
    console.log(pc.dim("No saved profiles. Add one with: midql profiles add <name> ..."));
    return;
  }
  const rows = profiles.map((profile) => [
    profile.name,
    profile.dialect,
    `${profile.user}@${profile.host}:${profile.port}/${profile.database}`,
    profile.env,
    profile.readonly ? "read-only" : "read-write",
    profile.encryptedPassword
      ? "stored (encrypted)"
      : profile.passwordEnv
        ? `env:${profile.passwordEnv}`
        : "none",
  ]);
  console.log(plainTable(["name", "dialect", "target", "env", "mode", "password"], rows));
}

export interface ProfileAddOptions {
  dialect: string;
  host: string;
  port?: string;
  database: string;
  user: string;
  password?: string;
  passwordEnv?: string;
  env: string;
  readonly: boolean;
  ssl: boolean;
}

export function runProfilesAdd(name: string, options: ProfileAddOptions): number {
  if (options.dialect !== "postgres" && options.dialect !== "mysql") {
    console.error(pc.red(`Invalid dialect "${options.dialect}"; use postgres or mysql.`));
    return 1;
  }
  const env: EnvironmentTag = ["dev", "staging", "prod"].includes(options.env)
    ? (options.env as EnvironmentTag)
    : "dev";
  const profile: ConnectionProfile = {
    name,
    dialect: options.dialect as DialectName,
    host: options.host,
    port: options.port ? Number(options.port) : options.dialect === "postgres" ? 5432 : 3306,
    database: options.database,
    user: options.user,
    encryptedPassword: null,
    passwordEnv: options.passwordEnv ?? null,
    env,
    readonly: options.readonly,
    ssl: options.ssl,
  };
  saveProfile(profile, options.password);
  console.log(pc.green(`Profile "${name}" saved.`));
  if (options.password) {
    console.log(
      pc.dim("Password stored encrypted in ~/.midql/config.json (key in ~/.midql/.key)."),
    );
  }
  return 0;
}

export function runProfilesRemove(name: string): number {
  deleteProfile(name);
  console.log(pc.green(`Profile "${name}" removed.`));
  return 0;
}
