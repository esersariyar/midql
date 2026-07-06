import type { Token } from "./tokenizer.js";

export interface ExtractedClauses {
  subject: Token[];
  conditionTokens: Token[];
  sortTokens: Token[];
  limit: number | null;
  reverse: boolean;
}

const limitWords = new Set(["first", "top", "limit", "last"]);
const sortWords = new Set(["sorted", "ordered", "sort", "order"]);
const conditionIntros = new Set([
  "where",
  "which",
  "that",
  "who",
  "whose",
  "having",
  "has",
  "have",
  "with",
]);

export function extractClauses(tokens: Token[]): ExtractedClauses {
  const subject: Token[] = [];
  const conditionTokens: Token[] = [];
  const sortTokens: Token[] = [];
  let limit: number | null = null;
  let reverse = false;
  let mode: "subject" | "conditions" | "sort" = "subject";
  let index = 0;

  while (index < tokens.length) {
    const token = tokens[index]!;
    const next = tokens[index + 1];
    if (token.type === "word" && limitWords.has(token.value) && next?.type === "number") {
      limit = Number(next.value);
      if (token.value === "last") {
        reverse = true;
      }
      index += 2;
      continue;
    }
    if (
      token.type === "word" &&
      sortWords.has(token.value) &&
      next?.type === "word" &&
      next.value === "by"
    ) {
      mode = "sort";
      index += 2;
      continue;
    }
    if (mode === "subject" && token.type === "word" && conditionIntros.has(token.value)) {
      mode = "conditions";
      index += 1;
      continue;
    }
    if (mode === "subject") {
      subject.push(token);
    } else if (mode === "conditions") {
      conditionTokens.push(token);
    } else {
      sortTokens.push(token);
    }
    index += 1;
  }

  return { subject, conditionTokens, sortTokens, limit, reverse };
}
