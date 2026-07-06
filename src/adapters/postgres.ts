import { ConnectionError, ExecutionError } from "../core/errors.js";
import type { ResultSet, ScalarValue, Schema } from "../core/types.js";
import type { ConnectionOptions, DatabaseAdapter } from "./adapter.js";
import { trackTransactionState } from "./adapter.js";
import {
  assembleSchema,
  columnsQuery,
  foreignKeysQuery,
  primaryKeysQuery,
  rowCountsQuery,
} from "./introspect/postgres.js";

type PgModule = typeof import("pg");
type PgPool = InstanceType<PgModule["Pool"]>;
type PgClient = InstanceType<PgModule["Client"]>;

interface PgQueryResult {
  rows: Record<string, unknown>[];
  rowCount: number | null;
  command: string;
  fields: { name: string }[];
}

export class PostgresAdapter implements DatabaseAdapter {
  readonly dialect = "postgres" as const;
  readonly database: string;

  private readonly options: ConnectionOptions;
  private pool: PgPool | null = null;
  private sessionClient: PgClient | null = null;
  private transactionOpen = false;

  constructor(options: ConnectionOptions) {
    this.options = options;
    this.database = options.database;
  }

  async connect(): Promise<void> {
    const { Pool, Client } = (await import("pg")).default ?? (await import("pg"));
    const config = {
      host: this.options.host,
      port: this.options.port,
      database: this.options.database,
      user: this.options.user,
      password: this.options.password ?? undefined,
      ssl: this.options.ssl ? { rejectUnauthorized: false } : undefined,
      max: 3,
    };
    try {
      this.pool = new Pool(config);
      this.sessionClient = new Client(config);
      await this.sessionClient.connect();
      await this.pool.query("SELECT 1");
    } catch (error) {
      await this.close();
      throw new ConnectionError(
        `Could not connect to postgres://${this.options.user}@${this.options.host}:${this.options.port}/${this.options.database}: ${(error as Error).message}`,
      );
    }
  }

  async query(sql: string, params: ScalarValue[] = []): Promise<ResultSet> {
    if (!this.pool) {
      throw new ConnectionError("Not connected");
    }
    return this.run(() => this.pool!.query(sql, params) as Promise<PgQueryResult>, sql);
  }

  async sessionQuery(sql: string, params: ScalarValue[] = []): Promise<ResultSet> {
    if (!this.sessionClient) {
      throw new ConnectionError("Not connected");
    }
    const result = await this.run(
      () => this.sessionClient!.query(sql, params) as Promise<PgQueryResult>,
      sql,
    );
    this.transactionOpen = trackTransactionState(sql, this.transactionOpen);
    return result;
  }

  private async run(execute: () => Promise<PgQueryResult>, sql: string): Promise<ResultSet> {
    const started = performance.now();
    let result: PgQueryResult;
    try {
      result = await execute();
    } catch (error) {
      throw new ExecutionError((error as Error).message);
    }
    return {
      columns: result.fields?.map((field) => field.name) ?? [],
      rows: result.rows ?? [],
      rowCount: result.rowCount ?? result.rows?.length ?? 0,
      durationMs: Math.round(performance.now() - started),
      command: result.command ?? sql.trim().split(/\s+/)[0]?.toUpperCase() ?? "",
    };
  }

  async introspect(): Promise<Schema> {
    const [columns, primaryKeys, foreignKeys, rowCounts] = await Promise.all([
      this.query(columnsQuery),
      this.query(primaryKeysQuery),
      this.query(foreignKeysQuery),
      this.query(rowCountsQuery),
    ]);
    return assembleSchema(
      columns.rows as never,
      primaryKeys.rows as never,
      foreignKeys.rows as never,
      rowCounts.rows as never,
    );
  }

  inTransaction(): boolean {
    return this.transactionOpen;
  }

  async close(): Promise<void> {
    if (this.sessionClient) {
      try {
        await this.sessionClient.end();
      } catch {}
      this.sessionClient = null;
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
