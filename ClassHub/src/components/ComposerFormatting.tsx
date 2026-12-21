"use client";

import { useState, type RefObject } from "react";
import { Bold, Italic, List, Quote, Type } from "lucide-react";

export default function ComposerFormatting({
  inputRef,
  value,
  onChange,
  disabled = false,
}: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  function insert(before: string, after = "", example = "Text") {
    const input = inputRef.current;
    if (!input || disabled) return;
    const start = input.selectionStart,
      end = input.selectionEnd;
    const selected = value.slice(start, end) || example;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    if (next.length > 2000) return;
    onChange(next);
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  }
  function prefixLines(prefix: string) {
    const input = inputRef.current;
    if (!input || disabled) return;
    const start = value.lastIndexOf("\n", Math.max(0, input.selectionStart - 1)) + 1;
    const end = input.selectionEnd;
    const lines = value.slice(start, end) || "Text";
    const replacement = lines
      .split("\n")
      .map((line) => prefix + line)
      .join("\n");
    const next = value.slice(0, start) + replacement + value.slice(end);
    if (next.length > 2000) return;
    onChange(next);
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start, start + replacement.length);
    });
  }
  return (
    <div className="composer-formatting">
      <button
        type="button"
        className="format-toggle"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        title="Textformatierung"
      >
        <Type size={16} /> Format
      </button>
      {open && (
        <div className="format-tools" aria-label="Textformatierung">
          <button
            type="button"
            disabled={disabled}
            title="Fett"
            aria-label="Fett"
            onClick={() => insert("**", "**")}
          >
            <Bold size={16} />
          </button>
          <button
            type="button"
            disabled={disabled}
            title="Kursiv"
            aria-label="Kursiv"
            onClick={() => insert("*", "*")}
          >
            <Italic size={16} />
          </button>
          <button
            type="button"
            disabled={disabled}
            title="Zitat"
            aria-label="Zitat"
            onClick={() => prefixLines("> ")}
          >
            <Quote size={16} />
          </button>
          <button
            type="button"
            disabled={disabled}
            title="Liste"
            aria-label="Liste"
            onClick={() => prefixLines("- ")}
          >
            <List size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
