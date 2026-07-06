import { Text, useInput } from "ink";
import { useState } from "react";

interface LineEditorProps {
  promptText: string;
  promptColor: string;
  disabled: boolean;
  history: string[];
  mask?: boolean;
  onSubmit(value: string): void;
  onExitRequest(): void;
  onChange?(value: string): void;
  onTab?(value: string): string | null;
  onCtrlR?(): void;
  onEscape?(): void;
}

export function LineEditor({
  promptText,
  promptColor,
  disabled,
  history,
  mask,
  onSubmit,
  onExitRequest,
  onChange,
  onTab,
  onCtrlR,
  onEscape,
}: LineEditorProps) {
  const [buffer, setBuffer] = useState("");
  const [cursor, setCursor] = useState(0);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState("");

  const update = (nextBuffer: string, nextCursor: number) => {
    setBuffer(nextBuffer);
    setCursor(Math.max(0, Math.min(nextCursor, nextBuffer.length)));
    onChange?.(nextBuffer);
  };

  useInput(
    (input, key) => {
      if (key.return) {
        const value = buffer;
        update("", 0);
        setHistoryIndex(null);
        setDraft("");
        onSubmit(value);
        return;
      }
      if (key.ctrl && input === "c") {
        if (buffer.length === 0) {
          onExitRequest();
        } else {
          update("", 0);
          setHistoryIndex(null);
        }
        return;
      }
      if (key.ctrl && input === "d") {
        onExitRequest();
        return;
      }
      if (key.ctrl && input === "u") {
        update("", 0);
        return;
      }
      if (key.ctrl && input === "r") {
        onCtrlR?.();
        return;
      }
      if (key.ctrl && input === "a") {
        setCursor(0);
        return;
      }
      if (key.ctrl && input === "e") {
        setCursor(buffer.length);
        return;
      }
      if (key.backspace || key.delete) {
        if (cursor > 0) {
          update(buffer.slice(0, cursor - 1) + buffer.slice(cursor), cursor - 1);
        }
        return;
      }
      if (key.leftArrow) {
        setCursor(Math.max(0, cursor - 1));
        return;
      }
      if (key.rightArrow) {
        setCursor(Math.min(buffer.length, cursor + 1));
        return;
      }
      if (key.upArrow) {
        if (history.length === 0) {
          return;
        }
        const nextIndex =
          historyIndex === null ? history.length - 1 : Math.max(0, historyIndex - 1);
        if (historyIndex === null) {
          setDraft(buffer);
        }
        setHistoryIndex(nextIndex);
        const entry = history[nextIndex] ?? "";
        update(entry, entry.length);
        return;
      }
      if (key.downArrow) {
        if (historyIndex === null) {
          return;
        }
        if (historyIndex >= history.length - 1) {
          setHistoryIndex(null);
          update(draft, draft.length);
          return;
        }
        const nextIndex = historyIndex + 1;
        setHistoryIndex(nextIndex);
        const entry = history[nextIndex] ?? "";
        update(entry, entry.length);
        return;
      }
      if (key.tab) {
        if (onTab) {
          const completed = onTab(buffer);
          if (completed !== null) {
            update(completed, completed.length);
          }
        }
        return;
      }
      if (key.escape) {
        onEscape?.();
        return;
      }
      if (input && !key.ctrl && !key.meta) {
        const clean = input.replace(/[\r\n]+/g, " ");
        update(buffer.slice(0, cursor) + clean + buffer.slice(cursor), cursor + clean.length);
      }
    },
    { isActive: !disabled },
  );

  const display = mask ? "•".repeat(buffer.length) : buffer;
  const before = display.slice(0, cursor);
  const at = display[cursor] ?? " ";
  const after = display.slice(cursor + 1);

  return (
    <Text>
      <Text color={promptColor} bold>
        {promptText}
      </Text>
      <Text>{before}</Text>
      <Text inverse>{at}</Text>
      <Text>{after}</Text>
    </Text>
  );
}
