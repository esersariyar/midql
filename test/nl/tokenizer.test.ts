import { describe, expect, it } from "vitest";
import { dropFillers, tokenize } from "../../src/nl/tokenizer.js";

describe("tokenize", () => {
  it("splits words, numbers and operators", () => {
    const tokens = tokenize("rank >= 20");
    expect(tokens.map((token) => token.type)).toEqual(["word", "operator", "number"]);
    expect(tokens[1]!.value).toBe(">=");
  });

  it("keeps quoted strings as single tokens", () => {
    const tokens = tokenize("name is 'John Doe'");
    expect(tokens[2]).toMatchObject({ type: "string", value: "John Doe" });
  });

  it("recognizes dates as string tokens", () => {
    const tokens = tokenize("created_at > 2024-01-01");
    expect(tokens[2]).toMatchObject({ type: "string", value: "2024-01-01" });
  });

  it("keeps negative and decimal numbers", () => {
    expect(tokenize("-3.5")[0]).toMatchObject({ type: "number", value: "-3.5" });
  });

  it("lowercases word values but keeps raw casing", () => {
    const tokens = tokenize("Show Users");
    expect(tokens[0]).toMatchObject({ value: "show", raw: "Show" });
  });

  it("tracks positions", () => {
    const tokens = tokenize("show users");
    expect(tokens[0]!.position).toBe(0);
    expect(tokens[1]!.position).toBe(5);
  });

  it("normalizes <> to !=", () => {
    expect(tokenize("rank <> 5")[1]!.value).toBe("!=");
  });
});

describe("dropFillers", () => {
  it("removes filler words", () => {
    const tokens = dropFillers(tokenize("show me all the users please"));
    expect(tokens.map((token) => token.value)).toEqual(["show", "users"]);
  });
});
