import type { DialectName, ResultSet, ScalarValue, Schema } from "../core/types.js";

export interface ConnectionOptions {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string | null;
  ssl: boolean;
}

export interface DatabaseAdapter {
  readonly dialect: DialectName;
  readonly database: string;
  connect(): Promise<void>;
  query(sql: string, params?: ScalarValue[]): Promise<ResultSet>;
  sessionQuery(sql: string, params?: ScalarValue[]): Promise<ResultSet>;
  introspect(): Promise<Schema>;
  inTransaction(): boolean;
  close(): Promise<void>;
}

const beginPattern = /^\s*(begin|start\s+transaction)\b/i;
const endPattern = /^\s*(commit|rollback|end)\b/i;

export function trackTransactionState(sql: string, current: boolean): boolean {
  if (beginPattern.test(sql)) {
    return true;
  }
  if (endPattern.test(sql)) {
    return false;
  }
  return current;
}
