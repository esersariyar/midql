import { ConnectionError, ExecutionError } from "../core/errors.js";
import type { ResultSet, ScalarValue, Schema } from "../core/types.js";
import type { ConnectionOptions, DatabaseAdapter } from "./adapter.js";
import { trackTransactionState } from "./adapter.js";
import {
  assembleMysqlSchema,
  mysqlColumnsQuery,
  mysqlForeignKeysQuery,
  mysqlRowCountsQuery,
} from "./introspect/mysql.js";

type MysqlModule = typeof import("mysql2/promise");
type MysqlPool = ReturnType<MysqlModule["createPool"]>;
type MysqlConnection = Awaited<ReturnType<MysqlModule["createConnection"]>>;

interface MysqlOkPacket {
  affectedRows: number;
}

export class MysqlAdapter implements DatabaseAdapter {
  readonly dialect = "mysql" as const;
  readonly database: string;

  private readonly options: ConnectionOptions;
  private pool: MysqlPool | null = null;
  private sessionConnection: MysqlConnection | null = null;
  private transactionOpen = false;

  constructor(options: ConnectionOptions) {
    this.options = options;
    this.database = options.database;
  }

  async connect(): Promise<void> {
    const mysql = await import("mysql2/promise");
    const config = {
      host: this.options.host,
      port: this.options.port,
      database: this.options.database,
      user: this.options.user,
      password: this.options.password ?? undefined,
      ssl: this.options.ssl ? { rejectUnauthorized: false } : undefined,
      connectionLimit: 3,
    };
    try {
      this.pool = mysql.createPool(config);
      this.sessionConnection = await mysql.createConnection(config);
      await this.pool.query("SELECT 1");
    } catch (error) {
      await this.close();
      throw new ConnectionError(
        `Could not connect to mysql://${this.options.user}@${this.options.host}:${this.options.port}/${this.options.database}: ${(error as Error).message}`,
      );
    }
  }

  async query(sql: string, params: ScalarValue[] = []): Promise<ResultSet> {
    if (!this.pool) {
      throw new ConnectionError("Not connected");
    }
    return this.run(() => this.pool!.query(sql, params), sql);
  }

  async sessionQuery(sql: string, params: ScalarValue[] = []): Promise<ResultSet> {
    if (!this.sessionConnection) {
      throw new ConnectionError("Not connected");
    }
    const result = await this.run(() => this.sessionConnection!.query(sql, params), sql);
    this.transactionOpen = trackTransactionState(sql, this.transactionOpen);
    return result;
  }

  private async run(execute: () => Promise<[unknown, unknown]>, sql: string): Promise<ResultSet> {
    const started = performance.now();
    let rows: unknown;
    let fields: unknown;
    try {
      [rows, fields] = await execute();
    } catch (error) {
      throw new ExecutionError((error as Error).message);
    }
    const durationMs = Math.round(performance.now() - started);
    const command = sql.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
    if (Array.isArray(rows)) {
      const fieldNames = Array.isArray(fields)
        ? (fields as { name: string }[]).map((field) => field.name)
        : [];
      return {
        columns: fieldNames,
        rows: rows as Record<string, unknown>[],
        rowCount: rows.length,
        durationMs,
        command,
      };
    }
    return {
      columns: [],
      rows: [],
      rowCount: (rows as MysqlOkPacket)?.affectedRows ?? 0,
      durationMs,
      command,
    };
  }

  async introspect(): Promise<Schema> {
    const [columns, foreignKeys, rowCounts] = await Promise.all([
      this.query(mysqlColumnsQuery),
      this.query(mysqlForeignKeysQuery),
      this.query(mysqlRowCountsQuery),
    ]);
    return assembleMysqlSchema(
      columns.rows as never,
      foreignKeys.rows as never,
      rowCounts.rows as never,
    );
  }

  inTransaction(): boolean {
    return this.transactionOpen;
  }

  async close(): Promise<void> {
    if (this.sessionConnection) {
      try {
        await this.sessionConnection.end();
      } catch {}
      this.sessionConnection = null;
    }
    if (this.pool) {
      try {
        await this.pool.end();
      } catch {}
      this.pool = null;
    }
    this.transactionOpen = false;
  }
}
