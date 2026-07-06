import pluralize from "pluralize";

export const ACCEPT_THRESHOLD = 0.72;
export const AMBIGUITY_GAP = 0.08;

export interface ScoredMatch<T> {
  item: T;
  score: number;
}

export function normalizeIdentifier(value: string): string {
  return value.toLowerCase().replace(/[_\s-]/g, "");
}

export function damerauLevenshtein(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  const rows = a.length + 1;
  const cols = b.length + 1;
  const matrix: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i++) {
    matrix[i]![0] = i;
  }
  for (let j = 0; j < cols; j++) {
    matrix[0]![j] = j;
  }
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(
        matrix[i - 1]![j]! + 1,
        matrix[i]![j - 1]! + 1,
        matrix[i - 1]![j - 1]! + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, matrix[i - 2]![j - 2]! + 1);
      }
      matrix[i]![j] = value;
    }
  }
  return matrix[a.length]![b.length]!;
}

function similarity(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) {
    return 1;
  }
  return 1 - damerauLevenshtein(a, b) / longest;
}

export function scoreName(input: string, candidate: string): number {
  const inputLower = input.toLowerCase();
  const candidateLower = candidate.toLowerCase();
  if (inputLower === candidateLower) {
    return 1;
  }
  if (
    pluralize.singular(inputLower) === pluralize.singular(candidateLower) ||
    pluralize.plural(inputLower) === candidateLower ||
    pluralize.singular(inputLower) === candidateLower
  ) {
    return 0.95;
  }
  const inputNorm = normalizeIdentifier(input);
  const candidateNorm = normalizeIdentifier(candidate);
  if (inputNorm === candidateNorm) {
    return 0.9;
  }
  if (pluralize.singular(inputNorm) === pluralize.singular(candidateNorm) && inputNorm.length > 2) {
    return 0.88;
  }
  if (candidateNorm.startsWith(inputNorm) && inputNorm.length >= 3) {
    return 0.8;
  }
  const base = similarity(pluralize.singular(inputNorm), pluralize.singular(candidateNorm));
  return Math.min(base, 0.79);
}

export function rankCandidates<T>(
  input: string,
  candidates: T[],
  nameOf: (item: T) => string,
): ScoredMatch<T>[] {
  return candidates
    .map((item) => ({ item, score: scoreName(input, nameOf(item)) }))
    .sort((a, b) => b.score - a.score);
}
