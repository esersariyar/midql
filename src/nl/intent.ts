import { ParseError } from "../core/errors.js";
import type { AggregateFunction } from "../core/types.js";
import { rankCandidates } from "./fuzzy.js";
import type { Token } from "./tokenizer.js";

export type Intent =
  | "select"
  | "count"
  | "aggregate"
  | "insert"
  | "update"
  | "delete"
  | "createTable"
  | "dropTable"
  | "describe"
  | "showTables";

export interface ClassifiedIntent {
  intent: Intent;
  tokens: Token[];
  aggregate: AggregateFunction | null;
}

const selectVerbs = new Set([
  "show",
  "list",
  "get",
  "select",
  "find",
  "search",
  "display",
  "fetch",
  "give",
  "view",
]);
const insertVerbs = new Set(["add", "insert", "register"]);
const updateVerbs = new Set(["update", "change", "modify", "set"]);
const deleteVerbs = new Set(["delete", "remove", "erase"]);
const describeVerbs = new Set(["describe", "desc", "inspect"]);

const aggregateWords = new Map<string, AggregateFunction>([
  ["average", "avg"],
  ["avg", "avg"],
  ["mean", "avg"],
  ["sum", "sum"],
  ["total", "sum"],
  ["min", "min"],
  ["minimum", "min"],
  ["lowest", "min"],
  ["smallest", "min"],
  ["max", "max"],
  ["maximum", "max"],
  ["highest", "max"],
  ["largest", "max"],
  ["biggest", "max"],
]);

const allVerbs = [
  ...selectVerbs,
  ...insertVerbs,
  ...updateVerbs,
  ...deleteVerbs,
  ...describeVerbs,
  ...aggregateWords.keys(),
  "count",
  "create",
  "drop",
  "how",
  "what",
];

function isTablesWord(token: Token | undefined): boolean {
  return token?.type === "word" && (token.value === "tables" || token.value === "table");
}

export function classifyIntent(tokens: Token[]): ClassifiedIntent {
  const first = tokens[0];
  if (!first || first.type !== "word") {
    throw new ParseError("Could not understand the input", {
      suggestions: ["show all users", "count orders", "\\help"],
    });
  }
  const second = tokens[1];
  const rest = tokens.slice(1);

  if (
    (selectVerbs.has(first.value) || first.value === "what") &&
    isTablesWord(second) &&
    tokens.length <= 3
  ) {
    return { intent: "showTables", tokens: [], aggregate: null };
  }
  if (first.value === "tables" && tokens.length === 1) {
    return { intent: "showTables", tokens: [], aggregate: null };
  }
  if (describeVerbs.has(first.value)) {
    return { intent: "describe", tokens: rest, aggregate: null };
  }
  if (first.value === "what") {
    const inIndex = tokens.findIndex((token) => token.type === "word" && token.value === "in");
    if (inIndex >= 0) {
      return { intent: "describe", tokens: tokens.slice(inIndex + 1), aggregate: null };
    }
    throw new ParseError(`Could not understand "what ..." — try "what is in <table>"`);
  }
  if (selectVerbs.has(first.value) && second?.type === "word" && second.value === "columns") {
    const ofIndex = tokens.findIndex(
      (token, index) =>
        index > 1 &&
        token.type === "word" &&
        (token.value === "of" || token.value === "in" || token.value === "from"),
    );
    return {
      intent: "describe",
      tokens: ofIndex >= 0 ? tokens.slice(ofIndex + 1) : tokens.slice(2),
      aggregate: null,
    };
  }
  if (first.value === "count") {
    return { intent: "count", tokens: rest, aggregate: null };
  }
  if (first.value === "how" && second?.type === "word" && second.value === "many") {
    return { intent: "count", tokens: tokens.slice(2), aggregate: null };
  }
  const aggregate = aggregateWords.get(first.value);
  if (aggregate) {
    return { intent: "aggregate", tokens: rest, aggregate };
  }
  if (first.value === "create") {
    if (isTablesWord(second)) {
      return { intent: "createTable", tokens: tokens.slice(2), aggregate: null };
    }
    return { intent: "insert", tokens: rest, aggregate: null };
  }
  if (first.value === "drop") {
    return {
      intent: "dropTable",
      tokens: isTablesWord(second) ? tokens.slice(2) : rest,
      aggregate: null,
    };
  }
  if (deleteVerbs.has(first.value)) {
    if (isTablesWord(second) && tokens.length === 3) {
      return { intent: "dropTable", tokens: tokens.slice(2), aggregate: null };
    }
    return { intent: "delete", tokens: rest, aggregate: null };
  }
  if (insertVerbs.has(first.value)) {
    return { intent: "insert", tokens: rest, aggregate: null };
  }
  if (updateVerbs.has(first.value)) {
    return { intent: "update", tokens: rest, aggregate: null };
  }
  if (selectVerbs.has(first.value)) {
    return { intent: "select", tokens: rest, aggregate: null };
  }

  const nearest = rankCandidates(first.value, allVerbs, (verb) => verb)
    .slice(0, 3)
    .filter((match) => match.score > 0.5)
    .map((match) => match.item);
  throw new ParseError(`Don't know how to "${first.raw}"`, {
    position: first.position,
    suggestions: nearest.length > 0 ? nearest : ["show", "count", "add", "update", "delete"],
  });
}
