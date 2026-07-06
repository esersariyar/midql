import type { DeleteNode, SelectNode, UpdateNode } from "../core/types.js";

const SAMPLE_SIZE = 10;

export function previewSelect(ast: UpdateNode | DeleteNode): SelectNode {
  return {
    kind: "select",
    table: ast.table,
    columns: "*",
    aggregate: null,
    joins: ast.joins,
    where: ast.where,
    orderBy: [],
    limit: SAMPLE_SIZE,
    offset: null,
  };
}

export function countSelect(ast: UpdateNode | DeleteNode): SelectNode {
  return {
    kind: "select",
    table: ast.table,
    columns: "*",
    aggregate: { fn: "count", column: null },
    joins: ast.joins,
    where: ast.where,
    orderBy: [],
    limit: null,
    offset: null,
  };
}
