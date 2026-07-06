import type { NlColumnType } from "../core/types.js";
import type { SqlDialect } from "./dialect.js";

const typeNames: Record<NlColumnType, string> = {
  text: "TEXT",
  number: "INTEGER",
  decimal: "NUMERIC",
  boolean: "BOOLEAN",
  date: "DATE",
  timestamp: "TIMESTAMPTZ",
  json: "JSONB",
  uuid: "UUID",
  serial: "SERIAL PRIMARY KEY",
};

export const postgresDialect: SqlDialect = {
  name: "postgres",
  quoteIdent(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
  },
  placeholder(index: number): string {
    return `$${index}`;
  },
  supportsIlike: true,
  supportsReturning: true,
  typeName(type: NlColumnType): string {
    return typeNames[type];
  },
};
