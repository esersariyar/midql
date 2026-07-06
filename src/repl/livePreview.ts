import { AmbiguityError, MidqlError, ParseError } from "../core/errors.js";
import type { DialectName, Schema } from "../core/types.js";
import { translate } from "../nl/translate.js";
import { buildQuery } from "../sql/builder.js";
import { dialectFor } from "../sql/dialects.js";
import { hasSqlShape, startsWithSqlKeyword } from "./controller.js";

export type PreviewState =
  | { kind: "none" }
  | { kind: "raw" }
  | { kind: "sql"; sql: string; params: string }
  | { kind: "hint"; message: string }
  | { kind: "ambiguity"; token: string; options: string[] };

export function livePreview(
  buffer: string,
  schema: Schema | null,
  dialect: DialectName,
  sqlLock: boolean,
  maxJoinDepth: number,
): PreviewState {
  const input = buffer.trim();
  if (!input || input.startsWith("\\") || !schema) {
    return { kind: "none" };
  }
  if (sqlLock || (startsWithSqlKeyword(input) && hasSqlShape(input))) {
    return { kind: "raw" };
  }
  try {
    const ast = translate(input, schema, { maxJoinDepth });
    if (ast.kind === "showTables") {
      return { kind: "hint", message: "lists all tables" };
    }
    if (ast.kind === "describe") {
      return { kind: "hint", message: `shows the structure of ${ast.table}` };
    }
    const built = buildQuery(ast, dialectFor(dialect));
    const params =
      built.params.length > 0
        ? built.params.map((value, index) => `$${index + 1}=${JSON.stringify(value)}`).join("  ")
        : "";
    return { kind: "sql", sql: built.sql, params };
  } catch (error) {
    if (error instanceof AmbiguityError) {
      return {
        kind: "ambiguity",
        token: error.token,
        options: error.candidates.map((candidate) => candidate.value),
      };
    }
    if (error instanceof ParseError) {
      const suggestion = error.suggestions[0] ? ` — try: ${error.suggestions.join(", ")}` : "";
      return { kind: "hint", message: `${error.message}${suggestion}` };
    }
    if (error instanceof MidqlError) {
      return { kind: "hint", message: error.message };
    }
    return { kind: "none" };
  }
}
