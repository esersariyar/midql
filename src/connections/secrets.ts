import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { ensureConfigDir, keyFilePath } from "../config/paths.js";
import { ConfigError } from "../core/errors.js";

const KEY_LENGTH = 32;
const IV_LENGTH = 12;

function loadOrCreateKey(): Buffer {
  const path = keyFilePath();
  if (existsSync(path)) {
    const key = Buffer.from(readFileSync(path, "utf8").trim(), "base64");
    if (key.length !== KEY_LENGTH) {
      throw new ConfigError(`Key file ${path} is corrupted; delete it to generate a new key`);
    }
    return key;
  }
  ensureConfigDir();
  const key = randomBytes(KEY_LENGTH);
  writeFileSync(path, key.toString("base64"), { mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {}
  return key;
}

export function encryptSecret(plaintext: string): string {
  const key = loadOrCreateKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

export function decryptSecret(payload: string): string {
  const key = loadOrCreateKey();
  const raw = Buffer.from(payload, "base64");
  const iv = raw.subarray(0, IV_LENGTH);
  const tag = raw.subarray(IV_LENGTH, IV_LENGTH + 16);
  const encrypted = raw.subarray(IV_LENGTH + 16);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}
