import { loadConfig, saveConfig } from "../config/config.js";
import { ConfigError } from "../core/errors.js";
import type { ConnectionProfile } from "../core/types.js";
import { decryptSecret, encryptSecret } from "./secrets.js";

export function listProfiles(): ConnectionProfile[] {
  return loadConfig().profiles;
}

export function getProfile(name: string): ConnectionProfile | null {
  return loadConfig().profiles.find((profile) => profile.name === name) ?? null;
}

export function saveProfile(profile: ConnectionProfile, password?: string): void {
  const config = loadConfig();
  const stored: ConnectionProfile = {
    ...profile,
    encryptedPassword: password ? encryptSecret(password) : profile.encryptedPassword,
  };
  const index = config.profiles.findIndex((existing) => existing.name === profile.name);
  if (index >= 0) {
    config.profiles[index] = stored;
  } else {
    config.profiles.push(stored);
  }
  saveConfig(config);
}

export function deleteProfile(name: string): void {
  const config = loadConfig();
  const index = config.profiles.findIndex((profile) => profile.name === name);
  if (index < 0) {
    throw new ConfigError(`Profile "${name}" not found`);
  }
  config.profiles.splice(index, 1);
  saveConfig(config);
}

export function resolvePassword(profile: ConnectionProfile): string | null {
  if (profile.passwordEnv) {
    const value = process.env[profile.passwordEnv];
    if (value) {
      return value;
    }
  }
  if (profile.encryptedPassword) {
    return decryptSecret(profile.encryptedPassword);
  }
  return null;
}
