import type { NlColumnType } from "../core/types.js";
import type { SqlDialect } from "./dialect.js";

const typeNames: Record<NlColumnType, string> = {
  text: "TEXT",
  number: "INT",
  decimal: "DECIMAL(12,2)",
  boolean: "BOOLEAN",
  date: "DATE",
  timestamp: "DATETIME",
  json: "JSON",
  uuid: "CHAR(36)",
  serial: "INT AUTO_INCREMENT PRIMARY KEY",
};

export const mysqlDialect: SqlDialect = {
  name: "mysql",
  quoteIdent(name: string): string {
    return `\`${name.replace(/`/g, "``")}\``;
  },
  placeholder(): string {
    return "?";
  },
  supportsIlike: false,
  supportsReturning: false,
  typeName(type: NlColumnType): string {
    return typeNames[type];
  },
};
