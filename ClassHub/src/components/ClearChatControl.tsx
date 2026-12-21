"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";

export default function ClearChatControl({
  clearedAt,
  onClear,
  onRestore,
  className = "",
}: {
  clearedAt?: string;
  onClear: () => void;
  onRestore: () => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <button
        type="button"
        className={`clear-chat-trigger ${className}`}
        title="Chat für mich leeren"
        aria-label="Chat für mich leeren"
        onClick={() => setOpen(true)}
      >
        <Trash2 size={18} aria-hidden="true" />
      </button>
      <dialog
        ref={dialogRef}
        className="clear-chat-dialog"
        onClose={() => setOpen(false)}
        aria-labelledby="clear-chat-title"
      >
        <h2 id="clear-chat-title">Chat für mich leeren?</h2>
        <p>
          Die bisherigen Nachrichten werden auf diesem Gerät ausgeblendet. Andere Beteiligte sehen
          sie weiterhin.
        </p>
        <div className="clear-chat-dialog-actions">
          <button type="button" autoFocus onClick={() => setOpen(false)}>
            Abbrechen
          </button>
          <button
            type="button"
            className="clear-chat-confirm"
            onClick={() => {
              onClear();
              setOpen(false);
            }}
          >
            Chat leeren
          </button>
        </div>
        {clearedAt && (
          <button
            type="button"
            className="clear-chat-restore"
            onClick={() => {
              onRestore();
              setOpen(false);
            }}
          >
            Ausgeblendeten Verlauf wieder anzeigen
          </button>
        )}
      </dialog>
    </>
  );
}

export function isAfterClear(createdAt: string, clearedAt?: string) {
  return !clearedAt || new Date(createdAt).getTime() > new Date(clearedAt).getTime();
}
