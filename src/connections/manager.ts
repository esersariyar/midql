import type { ConnectionOptions, DatabaseAdapter } from "../adapters/adapter.js";
import { PostgresAdapter } from "../adapters/postgres.js";
import { ConnectionError } from "../core/errors.js";
import type { ConnectionProfile, DialectName, EnvironmentTag, Schema } from "../core/types.js";
import { getProfile, resolvePassword } from "./profiles.js";

export interface ActiveConnection {
  alias: string;
  adapter: DatabaseAdapter;
  dialect: DialectName;
  database: string;
  env: EnvironmentTag;
  readonly: boolean;
  schema: Schema;
  schemaLoadedAt: number;
  options: ConnectionOptions;
}

export interface ConnectTarget {
  dialect: DialectName;
  options: ConnectionOptions;
  env: EnvironmentTag;
  readonly: boolean;
}

export function parseConnectionUrl(url: string): ConnectTarget {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ConnectionError(`Invalid connection URL: ${url}`);
  }
  const protocol = parsed.protocol.replace(":", "");
  let dialect: DialectName;
  if (protocol === "postgres" || protocol === "postgresql") {
    dialect = "postgres";
  } else if (protocol === "mysql") {
    dialect = "mysql";
  } else {
    throw new ConnectionError(`Unsupported protocol "${protocol}"; use postgres:// or mysql://`);
  }
  const database = parsed.pathname.replace(/^\//, "");
  if (!database) {
    throw new ConnectionError("Connection URL must include a database name");
  }
  return {
    dialect,
    options: {
      host: parsed.hostname || "localhost",
      port: parsed.port ? Number(parsed.port) : dialect === "postgres" ? 5432 : 3306,
      database,
      user: decodeURIComponent(parsed.username || "postgres"),
      password: parsed.password ? decodeURIComponent(parsed.password) : null,
      ssl:
        parsed.searchParams.get("ssl") === "true" ||
        parsed.searchParams.get("sslmode") === "require",
    },
    env: "dev",
    readonly: false,
  };
}

export function targetFromProfile(profile: ConnectionProfile): ConnectTarget {
  return {
    dialect: profile.dialect,
    options: {
      host: profile.host,
      port: profile.port,
      database: profile.database,
      user: profile.user,
      password: resolvePassword(profile),
      ssl: profile.ssl,
    },
    env: profile.env,
    readonly: profile.readonly,
  };
}

export function resolveTarget(profileNameOrUrl: string): ConnectTarget {
  if (profileNameOrUrl.includes("://")) {
    return parseConnectionUrl(profileNameOrUrl);
  }
  const profile = getProfile(profileNameOrUrl);
  if (!profile) {
    throw new ConnectionError(
      `No saved profile named "${profileNameOrUrl}". Use a connection URL or save a profile first.`,
    );
  }
  return targetFromProfile(profile);
}

async function createAdapter(target: ConnectTarget): Promise<DatabaseAdapter> {
  if (target.dialect === "postgres") {
    return new PostgresAdapter(target.options);
  }
  const { MysqlAdapter } = await import("../adapters/mysql.js");
  return new MysqlAdapter(target.options);
}

export class ConnectionManager {
  private readonly connections = new Map<string, ActiveConnection>();
  private activeAlias: string | null = null;

  async connect(profileNameOrUrl: string, alias?: string): Promise<ActiveConnection> {
    const target = resolveTarget(profileNameOrUrl);
    const resolvedAlias = alias ?? this.defaultAlias(profileNameOrUrl, target);
    if (this.connections.has(resolvedAlias)) {
      throw new ConnectionError(
        `Alias "${resolvedAlias}" is already connected; use \\use ${resolvedAlias} or pick another alias`,
      );
    }
    const adapter = await createAdapter(target);
    await adapter.connect();
    const schema = await adapter.introspect();
    const connection: ActiveConnection = {
      alias: resolvedAlias,
      adapter,
      dialect: target.dialect,
      database: target.options.database,
      env: target.env,
      readonly: target.readonly,
      schema,
      schemaLoadedAt: Date.now(),
      options: target.options,
    };
    this.connections.set(resolvedAlias, connection);
    this.activeAlias = resolvedAlias;
    return connection;
  }

  private defaultAlias(profileNameOrUrl: string, target: ConnectTarget): string {
    const base = profileNameOrUrl.includes("://") ? target.options.database : profileNameOrUrl;
    if (!this.connections.has(base)) {
      return base;
    }
    let suffix = 2;
    while (this.connections.has(`${base}${suffix}`)) {
      suffix += 1;
    }
    return `${base}${suffix}`;
  }

  use(alias: string): ActiveConnection {
    const connection = this.connections.get(alias);
    if (!connection) {
      throw new ConnectionError(`No connection with alias "${alias}"`);
    }
    this.activeAlias = alias;
    return connection;
  }

  async disconnect(alias: string): Promise<void> {
    const connection = this.connections.get(alias);
    if (!connection) {
      throw new ConnectionError(`No connection with alias "${alias}"`);
    }
    await connection.adapter.close();
    this.connections.delete(alias);
    if (this.activeAlias === alias) {
      this.activeAlias = this.connections.keys().next().value ?? null;
    }
  }

  list(): ActiveConnection[] {
    return [...this.connections.values()];
  }

  active(): ActiveConnection | null {
    if (!this.activeAlias) {
      return null;
    }
    return this.connections.get(this.activeAlias) ?? null;
  }

  async refreshSchema(alias?: string): Promise<ActiveConnection> {
    const connection = alias ? this.connections.get(alias) : this.active();
    if (!connection) {
      throw new ConnectionError("No active connection");
    }
    connection.schema = await connection.adapter.introspect();
    connection.schemaLoadedAt = Date.now();
    return connection;
  }

  setReadonly(readonly: boolean): ActiveConnection {
    const connection = this.active();
    if (!connection) {
      throw new ConnectionError("No active connection");
    }
    connection.readonly = readonly;
    return connection;
  }

  async closeAll(): Promise<void> {
    await Promise.all(this.list().map((connection) => connection.adapter.close()));
    this.connections.clear();
    this.activeAlias = null;
  }
}
