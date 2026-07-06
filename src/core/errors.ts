import type { AmbiguityCandidate } from "./types.js";

export class MidqlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ParseError extends MidqlError {
  readonly position: number | null;
  readonly suggestions: string[];

  constructor(message: string, options?: { position?: number; suggestions?: string[] }) {
    super(message);
    this.position = options?.position ?? null;
    this.suggestions = options?.suggestions ?? [];
  }
}

export class AmbiguityError extends MidqlError {
  readonly token: string;
  readonly candidates: AmbiguityCandidate[];

  constructor(token: string, candidates: AmbiguityCandidate[]) {
    super(`"${token}" is ambiguous`);
    this.token = token;
    this.candidates = candidates;
  }
}

export class ConnectionError extends MidqlError {}

export class ExecutionError extends MidqlError {}

export class ReadonlyViolationError extends MidqlError {
  constructor() {
    super("Connection is read-only; write statements are blocked");
  }
}

export class ToolNotFoundError extends MidqlError {
  readonly tool: string;
  readonly hint: string;

  constructor(tool: string, hint: string) {
    super(`${tool} not found. ${hint}`);
    this.tool = tool;
    this.hint = hint;
  }
}

export class ConfigError extends MidqlError {}
