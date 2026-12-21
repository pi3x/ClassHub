"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

export default function CopyGroupCode({ code }: { code: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const timeout = useRef<number | undefined>(undefined);

  useEffect(() => {
    setStatus("idle");
    return () => window.clearTimeout(timeout.current);
  }, [code]);

  async function copyCode() {
    window.clearTimeout(timeout.current);
    try {
      await navigator.clipboard.writeText(code);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
    timeout.current = window.setTimeout(() => setStatus("idle"), 3000);
  }

  return (
    <div className="copy-group-code">
      <button
        type="button"
        className="chat-code copy-code-button"
        onClick={() => void copyCode()}
        aria-label={`Gruppencode ${code} kopieren`}
      >
        <span>
          Code: <strong>{code}</strong>
        </span>
        {status === "copied" ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <Copy size={16} aria-hidden="true" />
        )}
      </button>
      <span className="copy-code-status" role="status">
        {status === "copied"
          ? "Code kopiert!"
          : status === "error"
            ? "Kopieren nicht möglich."
            : ""}
      </span>
    </div>
  );
}
