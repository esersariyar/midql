export type TokenType = "word" | "string" | "number" | "operator" | "comma";

export interface Token {
  type: TokenType;
  value: string;
  raw: string;
  position: number;
}

const operatorPattern = /^(>=|<=|!=|<>|=|>|<)/;
const datePattern = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?/;
const numberPattern = /^-?\d+(?:\.\d+)?(?![\w-])/;
const wordPattern = /^[\w.]+/;

export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < input.length) {
    const char = input[index]!;
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    const rest = input.slice(index);
    if (char === "'" || char === '"') {
      const closing = input.indexOf(char, index + 1);
      const end = closing === -1 ? input.length : closing;
      const value = input.slice(index + 1, end);
      tokens.push({ type: "string", value, raw: input.slice(index, end + 1), position: index });
      index = end + 1;
      continue;
    }
    if (char === ",") {
      tokens.push({ type: "comma", value: ",", raw: ",", position: index });
      index += 1;
      continue;
    }
    const operatorMatch = operatorPattern.exec(rest);
    if (operatorMatch) {
      const value = operatorMatch[0] === "<>" ? "!=" : operatorMatch[0];
      tokens.push({ type: "operator", value, raw: operatorMatch[0], position: index });
      index += operatorMatch[0].length;
      continue;
    }
    const dateMatch = datePattern.exec(rest);
    if (dateMatch) {
      tokens.push({ type: "string", value: dateMatch[0], raw: dateMatch[0], position: index });
      index += dateMatch[0].length;
      continue;
    }
    const numberMatch = numberPattern.exec(rest);
    if (numberMatch) {
      tokens.push({ type: "number", value: numberMatch[0], raw: numberMatch[0], position: index });
      index += numberMatch[0].length;
      continue;
    }
    const wordMatch = wordPattern.exec(rest);
    if (wordMatch) {
      tokens.push({
        type: "word",
        value: wordMatch[0].toLowerCase(),
        raw: wordMatch[0],
        position: index,
      });
      index += wordMatch[0].length;
      continue;
    }
    index += 1;
  }
  return tokens;
}

const fillerWords = new Set(["the", "a", "an", "me", "please", "all", "every", "new"]);

export function dropFillers(tokens: Token[]): Token[] {
  return tokens.filter((token) => token.type !== "word" || !fillerWords.has(token.value));
}
