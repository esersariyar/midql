import { Box, Static, Text, useApp } from "ink";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LineEditor } from "./LineEditor.js";
import { type Suggestion, complete } from "./completion.js";
import type { BlockKind, OutputBlock, ReplController } from "./controller.js";
import { type PreviewState, livePreview } from "./livePreview.js";

interface AppProps {
  controller: ReplController;
  version: string;
  initialTarget: string | null;
}

interface LogItem {
  id: number;
  kind: BlockKind | "echo";
  text: string;
}

const blockColors: Record<string, string | undefined> = {
  info: "cyan",
  warn: "yellow",
  error: "red",
  success: "green",
  sql: "gray",
  plain: undefined,
  table: undefined,
  echo: "gray",
};

function dialectColor(dialect: string | undefined, env: string | undefined): string {
  if (env === "prod") {
    return "red";
  }
  if (dialect === "mysql") {
    return "yellow";
  }
  if (dialect === "postgres") {
    return "blue";
  }
  return "gray";
}

export function App({ controller, version, initialTarget }: AppProps) {
  const { exit } = useApp();
  const [items, setItems] = useState<LogItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [buffer, setBuffer] = useState("");
  const [searchMode, setSearchMode] = useState(false);
  const [, setTick] = useState(0);
  const nextId = useRef(0);

  const append = useCallback((blocks: (OutputBlock | LogItem)[]) => {
    setItems((current) => [
      ...current,
      ...blocks.map((entry) => ({
        id: nextId.current++,
        kind: entry.kind,
        text: entry.text,
      })),
    ]);
  }, []);

  const runInput = useCallback(
    async (value: string, echoPrefix: string) => {
      setBuffer("");
      setSearchMode(false);
      const masked = controller.pendingConfirmation()?.mask === true;
      if (value.trim().length > 0 || masked) {
        append([{ id: 0, kind: "echo", text: `${echoPrefix}${masked ? "••••••" : value}` }]);
      }
      setBusy(true);
      const result = await controller.handleInput(value);
      append(result.blocks);
      setBusy(false);
      setTick((tick) => tick + 1);
      if (result.exit) {
        exit();
      }
    },
    [append, controller, exit],
  );

  useEffect(() => {
    const banner: LogItem[] = [
      {
        id: 0,
        kind: "plain",
        text: `midql v${version} — plain English or raw SQL · \\help for commands · \\q to quit`,
      },
    ];
    if (!initialTarget) {
      const profiles = controller.config.profiles;
      if (profiles.length > 0) {
        banner.push({
          id: 0,
          kind: "info",
          text: `Saved profiles: ${profiles.map((profile) => profile.name).join(", ")} — connect with \\c <name>`,
        });
      } else {
        banner.push({
          id: 0,
          kind: "info",
          text: "Get started:  \\profile add   (guided setup)   or   \\c postgres://user:pass@host:5432/db",
        });
      }
    }
    append(banner);
    if (initialTarget) {
      void runInput(`\\c ${initialTarget}`, "");
    }
  }, [append, controller, initialTarget, runInput, version]);

  const info = controller.promptInfo();
  const pending = controller.pendingConfirmation();
  const connection = controller.manager.active();
  const schema = connection?.schema ?? null;

  const suggestions = useMemo<Suggestion[]>(() => {
    if (pending || busy) {
      return [];
    }
    if (searchMode) {
      const needle = buffer.toLowerCase();
      return controller.inputHistory
        .filter((entry, index, all) => all.lastIndexOf(entry) === index)
        .filter((entry) => entry.toLowerCase().includes(needle))
        .slice(-6)
        .reverse()
        .map((entry) => ({ text: entry, detail: "history" }));
    }
    if (!buffer.trim()) {
      return [];
    }
    return complete(buffer, schema, controller.sqlLock).suggestions;
  }, [buffer, busy, controller, pending, schema, searchMode]);

  const preview = useMemo<PreviewState>(() => {
    if (pending || busy || searchMode || !connection) {
      return { kind: "none" };
    }
    return livePreview(
      buffer,
      schema,
      connection.dialect,
      controller.sqlLock,
      controller.config.maxJoinDepth,
    );
  }, [buffer, busy, connection, controller, pending, schema, searchMode]);

  const handleTab = useCallback(
    (current: string): string | null => {
      if (searchMode) {
        const match = suggestions[0];
        if (match) {
          setSearchMode(false);
          return match.text;
        }
        return null;
      }
      const result = complete(current, schema, controller.sqlLock);
      const top = result.suggestions[0];
      if (!top) {
        return null;
      }
      return result.apply(top);
    },
    [controller, schema, searchMode, suggestions],
  );

  const handleExitRequest = useCallback(() => {
    void controller.shutdown().then((blocks) => {
      append(blocks);
      exit();
    });
  }, [append, controller, exit]);

  let promptText: string;
  let promptColor: string;
  if (pending) {
    promptText = `${pending.prompt}> `;
    promptColor = pending.prompt === "y/N" || pending.prompt.includes("confirm") ? "red" : "cyan";
  } else if (searchMode) {
    promptText = "(history search)> ";
    promptColor = "magenta";
  } else if (!info) {
    promptText = "midql (not connected)> ";
    promptColor = "gray";
  } else {
    const lock = info.sqlLock ? " sql" : "";
    const tx = info.inTransaction ? " [tx]" : "";
    const ro = info.readonly ? " [ro]" : "";
    const bang = info.env === "prod" ? "!" : "";
    promptText = `midql${lock} (${info.alias}:${info.database})${tx}${ro}${bang}> `;
    promptColor = dialectColor(info.dialect, info.env);
  }

  const connections = controller.manager.list();
  const statusParts = connections.map((entry) =>
    entry.alias === info?.alias ? `[${entry.alias}:${entry.env}]` : `${entry.alias}:${entry.env}`,
  );

  return (
    <Box flexDirection="column">
      <Static items={items}>
        {(item) => (
          <Box key={item.id} flexDirection="column">
            <Text color={blockColors[item.kind]}>{item.text}</Text>
          </Box>
        )}
      </Static>
      {busy ? (
        <Text color="cyan">… running</Text>
      ) : (
        <LineEditor
          promptText={promptText}
          promptColor={promptColor}
          disabled={busy}
          history={controller.inputHistory}
          mask={pending?.mask === true}
          onSubmit={(value) => void runInput(value, promptText)}
          onExitRequest={handleExitRequest}
          onChange={setBuffer}
          onTab={handleTab}
          onCtrlR={() => setSearchMode((mode) => !mode)}
          onEscape={() => setSearchMode(false)}
        />
      )}
      {preview.kind === "sql" && (
        <Text dimColor>
          {"→ "}
          {preview.sql}
          {preview.params ? `   ${preview.params}` : ""}
        </Text>
      )}
      {preview.kind === "hint" && <Text dimColor>… {preview.message}</Text>}
      {preview.kind === "raw" && <Text dimColor>→ raw SQL, runs as written</Text>}
      {preview.kind === "ambiguity" && (
        <Text color="yellow">
          "{preview.token}"? {preview.options.join("  ·  ")}
        </Text>
      )}
      {suggestions.length > 0 && (
        <Text>
          {suggestions.map((suggestion, index) => (
            <Text
              key={suggestion.text}
              color={index === 0 ? "cyan" : undefined}
              dimColor={index !== 0}
            >
              {index > 0 ? "   " : ""}
              {suggestion.text}
              {suggestion.detail ? ` (${suggestion.detail})` : ""}
            </Text>
          ))}
        </Text>
      )}
      <Text dimColor>
        {connections.length > 0 ? `${statusParts.join("  ")}   ` : ""}
        Tab completes · Ctrl+R history · \help
      </Text>
    </Box>
  );
}
