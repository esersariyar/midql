import type { DialectName, NlColumnType } from "../core/types.js";

export interface SqlDialect {
  name: DialectName;
  quoteIdent(name: string): string;
  placeholder(index: number): string;
  supportsIlike: boolean;
  supportsReturning: boolean;
  typeName(type: NlColumnType): string;
}
