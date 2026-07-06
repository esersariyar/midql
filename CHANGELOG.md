# Changelog

## 0.1.1

- Responsive result tables: column widths adapt to the terminal, and rows too wide to fit switch to an automatic vertical record view instead of wrapping into a broken grid.
- In-REPL profile management: `\profiles` lists saved profiles, `\profile add` walks through a guided setup with masked password input, `\profile remove <name>` deletes with confirmation.
- Startup screen now shows saved profiles (or a guided-setup hint) when launched without a connection.

## 0.1.0

Initial release.

- Interactive REPL (Ink) with schema-aware tab completion, live SQL preview, suggestion strip, history with Ctrl+R search, and a status bar.
- Rule-based natural-language engine: select/filter/sort/limit, count and aggregates, insert/update/delete, create/drop table, describe, show tables.
- Automatic JOIN inference from foreign keys (BFS over the FK graph, many-to-many via junction tables), with ambiguity prompts instead of guessing.
- Fuzzy table/column resolution: singular/plural, underscore-insensitive, typo-tolerant.
- Raw SQL as a first-class citizen: smart detection, pinned session connection for transactions, SQL keyword/table/column completion.
- Safety layer: affected-row previews with counts and samples, y/N and typed-name confirmations, `\safe`, `\readonly`, environment tags with enforced safety on prod.
- Multiple simultaneous connections with instant switching (`\c`, `\use`, `\connections`).
- PostgreSQL and MySQL adapters with parameterized queries throughout.
- Backup/restore via pg_dump/pg_restore/psql/mysqldump/mysql with binary discovery.
- `\export` to CSV/JSON, `\explain` with plain-English plan summaries.
- One-shot commands: `midql query`, `midql backup`, `midql restore`, `midql profiles`.
- Encrypted credential storage (AES-256-GCM) with `passwordEnv` alternative.
- Local audit history at `~/.midql/history.jsonl`.
