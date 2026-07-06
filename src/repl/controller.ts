import { type MidqlConfig, loadConfig } from "../config/config.js";
import type { ActiveConnection } from "../connections/manager.js";
import { ConnectionManager } from "../connections/manager.js";
import { AmbiguityError, MidqlError, ParseError } from "../core/errors.js";
import type { Ast, DangerLevel, EnvironmentTag, ResultSet, ScalarValue } from "../core/types.js";
import { translate } from "../nl/translate.js";
import { classifyRawSql, extractRawTargetTable, rawSqlIsWrite } from "../safety/guard.js";
import { formatResultSet } from "./format.js";
import { appendHistory, loadHistory } from "./history.js";

export type BlockKind = "info" | "warn" | "error" | "success" | "table" | "sql" | "plain";

export interface OutputBlock {
  kind: BlockKind;
  text: string;
}

export interface PendingPrompt {
  prompt: string;
  mask?: boolean;
  handle(input: string): Promise<HandleResult>;
}

export function confirmationPrompt(
  promptText: string,
  expectedText: string | null,
  execute: () => Promise<OutputBlock[]>,
): PendingPrompt {
  return {
    prompt: promptText,
    async handle(input: string): Promise<HandleResult> {
      const normalized = input.trim();
      const confirmed = expectedText ? normalized === expectedText : /^y(es)?$/i.test(normalized);
      if (!confirmed) {
        return { blocks: [block("info", "Cancelled.")] };
      }
      return { blocks: await execute() };
    },
  };
}

export interface HandleResult {
  blocks: OutputBlock[];
  exit?: boolean;
}

export interface PromptInfo {
  alias: string;
  database: string;
  dialect: string;
  env: EnvironmentTag;
  readonly: boolean;
  inTransaction: boolean;
  sqlLock: boolean;
}

export function block(kind: BlockKind, text: string): OutputBlock {
  return { kind, text };
}

const sqlStarters = new Set([
  "select",
  "insert",
  "update",
  "delete",
  "create",
  "alter",
  "drop",
  "truncate",
  "with",
  "begin",
  "start",
  "commit",
  "rollback",
  "end",
  "explain",
  "show",
  "set",
  "grant",
  "revoke",
  "vacuum",
  "analyze",
  "values",
  "table",
  "desc",
  "describe",
]);

const sqlShapeMarkers = /(\bfrom\b|\binto\b|\bvalues\s*\(|\bjoin\b|\*|;|=|\breturning\b)/i;

export function startsWithSqlKeyword(input: string): boolean {
  const first = input.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return sqlStarters.has(first);
}

export function hasSqlShape(input: string): boolean {
  return sqlShapeMarkers.test(input);
}

const ddlPattern = /^\s*(create|drop|alter|truncate)\b/i;

export class ReplController {
  readonly manager = new ConnectionManager();
  readonly config: MidqlConfig;
  safety: "on" | "off";
  sqlLock = false;
  lastResult: ResultSet | null = null;
  lastSql: string | null = null;
  lastParams: ScalarValue[] = [];
  readonly inputHistory: string[];

  private pending: PendingPrompt | null = null;

  constructor() {
    this.config = loadConfig();
    this.safety = this.config.safety;
    this.inputHistory = loadHistory().map((entry) => entry.input);
  }

  promptInfo(): PromptInfo | null {
    const connection = this.manager.active();
    if (!connection) {
      return null;
    }
    return {
      alias: connection.alias,
      database: connection.database,
      dialect: connection.dialect,
      env: connection.env,
      readonly: connection.readonly,
      inTransaction: connection.adapter.inTransaction(),
      sqlLock: this.sqlLock,
    };
  }

  pendingConfirmation(): PendingPrompt | null {
    return this.pending;
  }

  setPending(prompt: PendingPrompt | null): void {
    this.pending = prompt;
  }

  async handleInput(rawInput: string): Promise<HandleResult> {
    const input = rawInput.trim();
    if (!input) {
      return { blocks: [] };
    }
    if (this.pending) {
      return this.respondToPending(input);
    }
    try {
      if (input.startsWith("\\")) {
        const { dispatchMeta } = await import("./meta.js");
        return await dispatchMeta(this, input);
      }
      return await this.handleQuery(input);
    } catch (error) {
      return { blocks: [this.errorBlock(error)] };
    }
  }

  private errorBlock(error: unknown): OutputBlock {
    if (error instanceof ParseError) {
      const lines = [error.message];
      if (error.suggestions.length > 0) {
        lines.push(`Try: ${error.suggestions.join("  ·  ")}`);
      }
      return block("error", lines.join("\n"));
    }
    if (error instanceof AmbiguityError) {
      const lines = [
        error.message,
        ...error.candidates.map((candidate) => `  - ${candidate.label} (${candidate.detail})`),
      ];
      return block("warn", lines.join("\n"));
    }
    if (error instanceof MidqlError) {
      return block("error", error.message);
    }
    return block("error", (error as Error).message ?? String(error));
  }

  private async respondToPending(input: string): Promise<HandleResult> {
    const pending = this.pending!;
    this.pending = null;
    try {
      return await pending.handle(input);
    } catch (error) {
      return { blocks: [this.errorBlock(error)] };
    }
  }

  safetyEnforced(connection: ActiveConnection): boolean {
    return this.safety === "on" || connection.env === "prod";
  }

  private async handleQuery(input: string): Promise<HandleResult> {
    const connection = this.manager.active();
    if (!connection) {
      return {
        blocks: [
          block("error", "Not connected. Use \\c <profile|url> to connect."),
          block("info", "Example: \\c postgres://user:pass@localhost:5432/mydb"),
        ],
      };
    }
    if (this.sqlLock) {
      return this.runRawSql(connection, input);
    }
    if (startsWithSqlKeyword(input) && hasSqlShape(input)) {
      return this.runRawSql(connection, input);
    }
    try {
      const ast = translate(input, connection.schema, {
        maxJoinDepth: this.config.maxJoinDepth,
      });
      return await this.runAst(connection, input, ast);
    } catch (error) {
      if (error instanceof ParseError && startsWithSqlKeyword(input)) {
        return this.runRawSql(connection, input);
      }
      throw error;
    }
  }

  private async runAst(
    connection: ActiveConnection,
    input: string,
    ast: Ast,
  ): Promise<HandleResult> {
    const { executeAst } = await import("./execute.js");
    return executeAst(this, connection, input, ast);
  }

  async runRawSql(connection: ActiveConnection, sql: string): Promise<HandleResult> {
    if (connection.readonly && rawSqlIsWrite(sql)) {
      return {
        blocks: [
          block("error", "Connection is read-only; write statements are blocked."),
          block("info", "Use \\readonly off to allow writes on this connection."),
        ],
      };
    }
    const danger = classifyRawSql(sql);
    if (danger !== "safe" && this.safetyEnforced(connection)) {
      return this.confirmRawSql(connection, sql, danger);
    }
    return { blocks: await this.executeRaw(connection, sql) };
  }

  private confirmRawSql(
    connection: ActiveConnection,
    sql: string,
    danger: DangerLevel,
  ): HandleResult {
    const table = extractRawTargetTable(sql);
    const verb = sql.trim().split(/\s+/)[0]?.toUpperCase() ?? "STATEMENT";
    const prodBanner = connection.env === "prod" ? " (PRODUCTION)" : "";
    const blocks: OutputBlock[] = [];
    if (danger === "catastrophic") {
      const expected = table ?? "yes";
      blocks.push(
        block(
          "error",
          `⚠${prodBanner} ${verb} on ${table ?? "this database"}${/\bwhere\b/i.test(sql) ? "" : " affects every row"}.`,
        ),
      );
      blocks.push(block("warn", `Type '${expected}' to confirm:`));
      this.pending = confirmationPrompt(`confirm ${expected}`, expected, () =>
        this.executeRaw(connection, sql),
      );
    } else {
      blocks.push(block("warn", `⚠${prodBanner} ${verb} will modify ${table ?? "data"}.`));
      blocks.push(block("warn", "Proceed? [y/N]"));
      this.pending = confirmationPrompt("y/N", null, () => this.executeRaw(connection, sql));
    }
    return { blocks };
  }

  async executeRaw(connection: ActiveConnection, sql: string): Promise<OutputBlock[]> {
    let result: ResultSet;
    try {
      result = await connection.adapter.sessionQuery(sql);
    } catch (error) {
      this.record(connection.alias, sql, sql, null, false);
      throw error;
    }
    this.lastResult = result;
    this.lastSql = sql;
    this.lastParams = [];
    this.record(connection.alias, sql, sql, result.rowCount, true);
    if (ddlPattern.test(sql)) {
      await this.manager.refreshSchema(connection.alias).catch(() => connection);
    }
    return [block("table", formatResultSet(result))];
  }

  record(
    connectionAlias: string,
    input: string,
    sql: string | null,
    rowCount: number | null,
    ok: boolean,
  ): void {
    this.inputHistory.push(input);
    appendHistory({
      ts: new Date().toISOString(),
      connection: connectionAlias,
      input,
      sql,
      rowCount,
      ok,
    });
  }

  async shutdown(): Promise<OutputBlock[]> {
    const openTx = this.manager
      .list()
      .filter((connection) => connection.adapter.inTransaction())
      .map((connection) => connection.alias);
    await this.manager.closeAll();
    if (openTx.length > 0) {
      return [
        block("warn", `Open transactions on ${openTx.join(", ")} were rolled back on disconnect.`),
      ];
    }
    return [];
  }
}
