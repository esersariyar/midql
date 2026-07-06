interface PostgresPlanNode {
  "Node Type": string;
  "Relation Name"?: string;
  "Index Name"?: string;
  "Plan Rows"?: number;
  "Total Cost"?: number;
  Filter?: string;
  "Index Cond"?: string;
  "Hash Cond"?: string;
  "Join Type"?: string;
  Plans?: PostgresPlanNode[];
}

function describeNode(node: PostgresPlanNode, depth: number): string[] {
  const indent = "  ".repeat(depth);
  const rows = node["Plan Rows"] !== undefined ? ` (~${node["Plan Rows"]} rows)` : "";
  const lines: string[] = [];
  switch (node["Node Type"]) {
    case "Seq Scan":
      lines.push(
        `${indent}- reads the whole "${node["Relation Name"]}" table row by row${rows}${node.Filter ? `, keeping rows where ${node.Filter}` : ""}`,
      );
      break;
    case "Index Scan":
    case "Index Only Scan":
      lines.push(
        `${indent}- uses the index "${node["Index Name"]}" on "${node["Relation Name"]}"${rows}${node["Index Cond"] ? ` matching ${node["Index Cond"]}` : ""}`,
      );
      break;
    case "Bitmap Heap Scan":
      lines.push(`${indent}- fetches matching pages from "${node["Relation Name"]}"${rows}`);
      break;
    case "Nested Loop":
      lines.push(`${indent}- joins by looping over one side for each row of the other${rows}`);
      break;
    case "Hash Join":
      lines.push(
        `${indent}- joins using an in-memory hash table${node["Hash Cond"] ? ` on ${node["Hash Cond"]}` : ""}${rows}`,
      );
      break;
    case "Merge Join":
      lines.push(`${indent}- joins two pre-sorted inputs${rows}`);
      break;
    case "Sort":
      lines.push(`${indent}- sorts the intermediate result${rows}`);
      break;
    case "Aggregate":
    case "HashAggregate":
    case "GroupAggregate":
      lines.push(`${indent}- computes the aggregate${rows}`);
      break;
    case "Limit":
      lines.push(`${indent}- stops early after the LIMIT is reached`);
      break;
    default:
      lines.push(`${indent}- ${node["Node Type"]}${rows}`);
  }
  for (const child of node.Plans ?? []) {
    lines.push(...describeNode(child, depth + 1));
  }
  return lines;
}

export function humanizePostgresPlan(planJson: unknown): string[] {
  const root = (Array.isArray(planJson) ? planJson[0] : planJson) as
    | { Plan?: PostgresPlanNode }
    | undefined;
  if (!root?.Plan) {
    return ["Could not parse the plan."];
  }
  const lines = describeNode(root.Plan, 0);
  const seqScans = collectSeqScans(root.Plan);
  if (seqScans.length > 0) {
    lines.push(
      `⚠ full table scan on ${seqScans.map((name) => `"${name}"`).join(", ")} — an index could speed this up if the table is large.`,
    );
  }
  return lines;
}

function collectSeqScans(node: PostgresPlanNode): string[] {
  const names: string[] = [];
  if (node["Node Type"] === "Seq Scan" && node["Relation Name"]) {
    names.push(node["Relation Name"]);
  }
  for (const child of node.Plans ?? []) {
    names.push(...collectSeqScans(child));
  }
  return names;
}

interface MysqlExplainRow {
  table?: string;
  type?: string;
  key?: string | null;
  rows?: number | string;
}

export function humanizeMysqlExplain(rows: Record<string, unknown>[]): string[] {
  const lines: string[] = [];
  for (const raw of rows as MysqlExplainRow[]) {
    if (!raw.table) {
      continue;
    }
    if (raw.type === "ALL") {
      lines.push(
        `- reads the whole "${raw.table}" table (~${raw.rows ?? "?"} rows) — no index used; an index could speed this up.`,
      );
    } else if (raw.key) {
      lines.push(`- uses the index "${raw.key}" on "${raw.table}" (~${raw.rows ?? "?"} rows)`);
    } else {
      lines.push(
        `- accesses "${raw.table}" via ${raw.type ?? "unknown"} (~${raw.rows ?? "?"} rows)`,
      );
    }
  }
  return lines.length > 0 ? lines : ["Could not parse the plan."];
}
