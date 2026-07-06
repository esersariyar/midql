import { AmbiguityError, ParseError } from "../core/errors.js";
import type { Join, Schema } from "../core/types.js";

interface FkEdge {
  from: string;
  to: string;
  fromColumn: string;
  toColumn: string;
}

export function buildFkGraph(schema: Schema): Map<string, FkEdge[]> {
  const graph = new Map<string, FkEdge[]>();
  const add = (edge: FkEdge) => {
    const edges = graph.get(edge.from) ?? [];
    edges.push(edge);
    graph.set(edge.from, edges);
  };
  for (const table of schema.tables) {
    for (const fk of table.foreignKeys) {
      const fromColumn = fk.columns[0];
      const toColumn = fk.referencedColumns[0];
      if (!fromColumn || !toColumn) {
        continue;
      }
      add({ from: table.name, to: fk.referencedTable, fromColumn, toColumn });
      add({ from: fk.referencedTable, to: table.name, fromColumn: toColumn, toColumn: fromColumn });
    }
  }
  return graph;
}

interface PathState {
  table: string;
  path: FkEdge[];
}

function describePath(base: string, path: FkEdge[]): string {
  return [base, ...path.map((edge) => `${edge.to} (on ${edge.from}.${edge.fromColumn})`)].join(
    " → ",
  );
}

export function findJoinPath(
  baseTable: string,
  targetTable: string,
  schema: Schema,
  maxDepth: number,
): Join[] {
  if (baseTable === targetTable) {
    return [];
  }
  const graph = buildFkGraph(schema);
  let frontier: PathState[] = [{ table: baseTable, path: [] }];
  const visitedDepth = new Map<string, number>([[baseTable, 0]]);

  for (let depth = 1; depth <= maxDepth; depth++) {
    const next: PathState[] = [];
    const arrivals: PathState[] = [];
    for (const state of frontier) {
      for (const edge of graph.get(state.table) ?? []) {
        const known = visitedDepth.get(edge.to);
        if (known !== undefined && known < depth) {
          continue;
        }
        visitedDepth.set(edge.to, depth);
        const extended: PathState = { table: edge.to, path: [...state.path, edge] };
        if (edge.to === targetTable) {
          arrivals.push(extended);
        } else {
          next.push(extended);
        }
      }
    }
    if (arrivals.length > 0) {
      const unique = new Map(arrivals.map((state) => [describePath(baseTable, state.path), state]));
      if (unique.size > 1) {
        throw new AmbiguityError(
          targetTable,
          [...unique.values()].map((state) => ({
            value: describePath(baseTable, state.path),
            label: describePath(baseTable, state.path),
            detail: `${state.path.length} join${state.path.length === 1 ? "" : "s"}`,
          })),
        );
      }
      return pathToJoins(arrivals[0]!.path);
    }
    frontier = next;
    if (frontier.length === 0) {
      break;
    }
  }
  throw new ParseError(
    `No relationship found between "${baseTable}" and "${targetTable}" within ${maxDepth} joins`,
    { suggestions: [`\\d ${baseTable}`, `\\d ${targetTable}`, "write the join in raw SQL"] },
  );
}

function pathToJoins(path: FkEdge[]): Join[] {
  return path.map((edge) => ({
    table: edge.to,
    leftColumn: { table: edge.from, column: edge.fromColumn },
    rightColumn: { table: edge.to, column: edge.toColumn },
  }));
}

export function resolveJoins(
  baseTable: string,
  foreignTables: string[],
  schema: Schema,
  maxDepth: number,
): Join[] {
  const joins: Join[] = [];
  const joined = new Set<string>([baseTable]);
  for (const target of foreignTables) {
    if (joined.has(target)) {
      continue;
    }
    for (const join of findJoinPath(baseTable, target, schema, maxDepth)) {
      if (!joined.has(join.table)) {
        joins.push(join);
        joined.add(join.table);
      }
    }
  }
  return joins;
}
