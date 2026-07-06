import { describe, expect, it } from "vitest";
import { complete } from "../../src/repl/completion.js";
import { loadSchema } from "../helpers.js";

const shop = loadSchema("shop");

function texts(buffer: string, sqlLock = false): string[] {
  return complete(buffer, shop, sqlLock).suggestions.map((suggestion) => suggestion.text);
}

describe("natural language completion", () => {
  it("suggests intent verbs at the start", () => {
    expect(texts("sh")).toContain("show");
    expect(texts("co")).toContain("count");
  });

  it("suggests tables after a verb", () => {
    expect(texts("show ")).toContain("users");
    expect(texts("show us")).toContain("users");
  });

  it("suggests connectors after a table", () => {
    expect(texts("show users ")).toContain("which has");
    expect(texts("show users ")).toContain("sorted by");
  });

  it("suggests base columns first in conditions", () => {
    const suggestions = texts("show users which has ");
    expect(suggestions[0]).toBe("id");
    expect(suggestions).toContain("rank");
  });

  it("annotates joinable foreign columns", () => {
    const suggestions = complete("show users which has mo", shop, false).suggestions;
    const money = suggestions.find((suggestion) => suggestion.text === "money");
    expect(money?.detail).toBe("accounts, joined");
  });

  it("suggests operators after a column", () => {
    const suggestions = texts("show users which has rank ");
    expect(suggestions).toContain(">");
    expect(suggestions).toContain("between");
  });

  it("suggests text operators for text columns", () => {
    expect(texts("show users which has email ")).toContain("contains");
  });

  it("suggests columns after sorted by", () => {
    expect(texts("show users sorted by ")).toContain("rank");
  });

  it("applies a suggestion by replacing the partial word", () => {
    const result = complete("show us", shop, false);
    const top = result.suggestions[0]!;
    expect(result.apply(top)).toBe("show users ");
  });
});

describe("raw sql completion", () => {
  it("suggests tables after FROM", () => {
    expect(texts("SELECT * FROM ", true)).toContain("users");
  });

  it("suggests columns after WHERE", () => {
    expect(texts("SELECT * FROM users WHERE ", true)).toContain("rank");
  });

  it("suggests keywords otherwise", () => {
    expect(texts("SELECT * FROM users ", true)).toContain("WHERE");
  });
});

describe("guards", () => {
  it("returns nothing for meta commands", () => {
    expect(texts("\\c ")).toEqual([]);
  });

  it("returns nothing without a schema", () => {
    expect(complete("show ", null, false).suggestions).toEqual([]);
  });
});
