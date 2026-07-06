import { ParseError } from "../core/errors.js";
import type {
  ColumnKind,
  ComparisonOperator,
  Condition,
  ConditionNode,
  ScalarValue,
  Schema,
  Table,
} from "../core/types.js";
import { resolveColumn } from "./entities.js";
import type { Token } from "./tokenizer.js";

export interface ParsedConditions {
  where: ConditionNode | null;
  foreignTables: string[];
}

interface OperatorRule {
  words: string[];
  operator: ComparisonOperator;
  pattern?: "contains" | "startsWith" | "endsWith";
}

const operatorRules: OperatorRule[] = [
  { words: ["is", "not", "null"], operator: "isNotNull" },
  { words: ["is", "not", "empty"], operator: "isNotNull" },
  { words: ["is", "null"], operator: "isNull" },
  { words: ["is", "empty"], operator: "isNull" },
  { words: ["is", "set"], operator: "isNotNull" },
  { words: ["exists"], operator: "isNotNull" },
  { words: ["greater", "than", "or", "equal", "to"], operator: ">=" },
  { words: ["less", "than", "or", "equal", "to"], operator: "<=" },
  { words: ["greater", "than"], operator: ">" },
  { words: ["more", "than"], operator: ">" },
  { words: ["bigger", "than"], operator: ">" },
  { words: ["higher", "than"], operator: ">" },
  { words: ["less", "than"], operator: "<" },
  { words: ["fewer", "than"], operator: "<" },
  { words: ["lower", "than"], operator: "<" },
  { words: ["smaller", "than"], operator: "<" },
  { words: ["at", "least"], operator: ">=" },
  { words: ["at", "most"], operator: "<=" },
  { words: ["over"], operator: ">" },
  { words: ["above"], operator: ">" },
  { words: ["under"], operator: "<" },
  { words: ["below"], operator: "<" },
  { words: ["is", "not"], operator: "!=" },
  { words: ["not"], operator: "!=" },
  { words: ["equal", "to"], operator: "=" },
  { words: ["equals"], operator: "=" },
  { words: ["is"], operator: "=" },
  { words: ["contains"], operator: "ilike", pattern: "contains" },
  { words: ["containing"], operator: "ilike", pattern: "contains" },
  { words: ["includes"], operator: "ilike", pattern: "contains" },
  { words: ["including"], operator: "ilike", pattern: "contains" },
  { words: ["like"], operator: "ilike", pattern: "contains" },
  { words: ["starts", "with"], operator: "ilike", pattern: "startsWith" },
  { words: ["begins", "with"], operator: "ilike", pattern: "startsWith" },
  { words: ["starting", "with"], operator: "ilike", pattern: "startsWith" },
  { words: ["ends", "with"], operator: "ilike", pattern: "endsWith" },
  { words: ["ending", "with"], operator: "ilike", pattern: "endsWith" },
  { words: ["between"], operator: "between" },
  { words: ["in"], operator: "in" },
];

const skippableWords = new Set(["has", "have", "had", "that", "who", "whose", "with", "value"]);

function isValueToken(token: Token | undefined): boolean {
  return (
    token !== undefined &&
    (token.type === "number" || token.type === "string" || token.type === "word")
  );
}

export function coerceValue(token: Token, kind: ColumnKind): ScalarValue {
  if (token.type === "number") {
    return Number(token.value);
  }
  if (token.type === "string") {
    return token.value;
  }
  const word = token.value;
  if (kind === "boolean" || word === "true" || word === "false") {
    if (["true", "yes", "on"].includes(word)) {
      return true;
    }
    if (["false", "no", "off"].includes(word)) {
      return false;
    }
  }
  if (word === "null" || word === "nothing" || word === "none") {
    return null;
  }
  if (kind === "number" && /^-?\d+(\.\d+)?$/.test(word)) {
    return Number(word);
  }
  return token.raw;
}

function applyPattern(value: ScalarValue, pattern: OperatorRule["pattern"]): ScalarValue {
  if (typeof value !== "string" || !pattern) {
    return value;
  }
  if (pattern === "contains") {
    return `%${value}%`;
  }
  if (pattern === "startsWith") {
    return `${value}%`;
  }
  return `%${value}`;
}

function matchOperator(
  tokens: Token[],
  index: number,
): { rule: OperatorRule; consumed: number } | null {
  const first = tokens[index];
  if (!first) {
    return null;
  }
  if (first.type === "operator") {
    return {
      rule: { words: [], operator: first.value as ComparisonOperator },
      consumed: 1,
    };
  }
  for (const rule of operatorRules) {
    const matches = rule.words.every((word, offset) => {
      const token = tokens[index + offset];
      return token?.type === "word" && token.value === word;
    });
    if (matches && rule.words.length > 0) {
      return { rule, consumed: rule.words.length };
    }
  }
  return null;
}

export function parseConditions(
  tokens: Token[],
  baseTable: Table,
  schema: Schema,
): ParsedConditions {
  if (tokens.length === 0) {
    return { where: null, foreignTables: [] };
  }
  const foreignTables = new Set<string>();
  const conditions: Condition[] = [];
  const connectors: ("and" | "or")[] = [];
  let index = 0;

  while (index < tokens.length) {
    while (tokens[index]?.type === "word" && skippableWords.has(tokens[index]!.value)) {
      index += 1;
    }
    const columnToken = tokens[index];
    if (!columnToken || columnToken.type !== "word") {
      throw new ParseError("Expected a column name in the condition", {
        position: columnToken?.position ?? tokens[tokens.length - 1]?.position,
      });
    }
    const resolved = resolveColumn(columnToken.value, baseTable, schema);
    if (resolved.requiresJoin) {
      foreignTables.add(resolved.tableName);
    }
    index += 1;

    const operatorMatch = matchOperator(tokens, index);
    let operator: ComparisonOperator = "=";
    let pattern: OperatorRule["pattern"];
    if (operatorMatch) {
      operator = operatorMatch.rule.operator;
      pattern = operatorMatch.rule.pattern;
      index += operatorMatch.consumed;
    }

    const columnRef = { table: resolved.tableName, column: resolved.column.name };
    if (operator === "isNull" || operator === "isNotNull") {
      conditions.push({ type: "condition", column: columnRef, operator, values: [] });
    } else if (operator === "between") {
      const low = tokens[index];
      const connector = tokens[index + 1];
      const high = tokens[index + 2];
      if (!isValueToken(low) || connector?.value !== "and" || !isValueToken(high)) {
        throw new ParseError(`"between" needs two values joined by "and"`, {
          position: low?.position,
        });
      }
      conditions.push({
        type: "condition",
        column: columnRef,
        operator,
        values: [coerceValue(low!, resolved.column.kind), coerceValue(high!, resolved.column.kind)],
      });
      index += 3;
    } else if (operator === "in") {
      const values: ScalarValue[] = [];
      while (isValueToken(tokens[index])) {
        values.push(coerceValue(tokens[index]!, resolved.column.kind));
        index += 1;
        const separator = tokens[index];
        if (
          separator?.type === "comma" ||
          (separator?.type === "word" && separator.value === "or")
        ) {
          index += 1;
        } else {
          break;
        }
      }
      if (values.length === 0) {
        throw new ParseError(`"in" needs at least one value`, {
          position: tokens[index]?.position,
        });
      }
      conditions.push({ type: "condition", column: columnRef, operator, values });
    } else {
      const valueToken = tokens[index];
      if (!isValueToken(valueToken)) {
        throw new ParseError(`Expected a value for "${resolved.column.name}"`, {
          position: valueToken?.position ?? columnToken.position,
        });
      }
      const value = coerceValue(valueToken!, resolved.column.kind);
      if (value === null) {
        conditions.push({
          type: "condition",
          column: columnRef,
          operator: operator === "!=" ? "isNotNull" : "isNull",
          values: [],
        });
      } else {
        conditions.push({
          type: "condition",
          column: columnRef,
          operator,
          values: [applyPattern(value, pattern)],
        });
      }
      index += 1;
    }

    const connectorToken = tokens[index];
    if (
      connectorToken?.type === "word" &&
      (connectorToken.value === "and" || connectorToken.value === "or")
    ) {
      connectors.push(connectorToken.value);
      index += 1;
      continue;
    }
    if (connectorToken !== undefined && connectorToken.type === "comma") {
      connectors.push("and");
      index += 1;
      continue;
    }
    if (connectorToken !== undefined) {
      throw new ParseError(`Unexpected "${connectorToken.raw}" in condition`, {
        position: connectorToken.position,
      });
    }
  }

  return { where: groupConditions(conditions, connectors), foreignTables: [...foreignTables] };
}

function groupConditions(
  conditions: Condition[],
  connectors: ("and" | "or")[],
): ConditionNode | null {
  if (conditions.length === 0) {
    return null;
  }
  if (conditions.length === 1) {
    return conditions[0]!;
  }
  const orGroups: ConditionNode[][] = [[conditions[0]!]];
  connectors.forEach((connector, index) => {
    const condition = conditions[index + 1];
    if (!condition) {
      return;
    }
    if (connector === "or") {
      orGroups.push([condition]);
    } else {
      orGroups[orGroups.length - 1]!.push(condition);
    }
  });
  const andNodes: ConditionNode[] = orGroups.map((group) =>
    group.length === 1 ? group[0]! : { type: "group", combinator: "and", items: group },
  );
  if (andNodes.length === 1) {
    return andNodes[0]!;
  }
  return { type: "group", combinator: "or", items: andNodes };
}
