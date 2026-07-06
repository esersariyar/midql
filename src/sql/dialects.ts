import type { DialectName } from "../core/types.js";
import { mysqlDialect } from "./dialect-mysql.js";
import { postgresDialect } from "./dialect-postgres.js";
import type { SqlDialect } from "./dialect.js";

export function dialectFor(name: DialectName): SqlDialect {
  return name === "mysql" ? mysqlDialect : postgresDialect;
}
