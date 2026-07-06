import { describe, expect, it } from "vitest";
import { damerauLevenshtein, normalizeIdentifier, scoreName } from "../../src/nl/fuzzy.js";

describe("damerauLevenshtein", () => {
  it("computes distances including transpositions", () => {
    expect(damerauLevenshtein("users", "users")).toBe(0);
    expect(damerauLevenshtein("usres", "users")).toBe(1);
    expect(damerauLevenshtein("user", "users")).toBe(1);
    expect(damerauLevenshtein("abc", "xyz")).toBe(3);
  });
});

describe("scoreName", () => {
  it("scores exact matches highest", () => {
    expect(scoreName("users", "users")).toBe(1);
  });

  it("scores singular/plural variants just below exact", () => {
    expect(scoreName("user", "users")).toBe(0.95);
    expect(scoreName("people", "person")).toBe(0.95);
  });

  it("ignores underscores and case", () => {
    expect(scoreName("firstname", "first_name")).toBe(0.9);
    expect(scoreName("orderitems", "order_items")).toBe(0.9);
  });

  it("rewards prefixes", () => {
    expect(scoreName("cre", "created_at")).toBe(0.8);
  });

  it("keeps typos above the accept threshold", () => {
    expect(scoreName("usres", "users")).toBeGreaterThanOrEqual(0.72);
  });

  it("keeps unrelated names below the accept threshold", () => {
    expect(scoreName("banana", "users")).toBeLessThan(0.72);
  });
});

describe("normalizeIdentifier", () => {
  it("strips separators and lowercases", () => {
    expect(normalizeIdentifier("First_Name")).toBe("firstname");
    expect(normalizeIdentifier("order items")).toBe("orderitems");
  });
});
