"use client";

import { useEffect, useState } from "react";
import { CornerUpLeft, X } from "lucide-react";

type Message = {
  id: string;
  body: string;
  user_id: string;
  created_at: string;
  reply_to_message_id?: string | null;
  profiles: { username: string } | { username: string }[] | null;
};

export default function MessageThread({
  groupId,
  root,
  messages,
  onClose,
  onRefresh,
}: {
  groupId: string;
  root: Message;
  messages: Message[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [threadMessages, setThreadMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function loadThread() {
    try {
      const r = await fetch(`/api/groups/${groupId}/messages?thread=${root.id}`, {
        cache: "no-store",
      });
      if (!r.ok) throw new Error("Antwortverlauf konnte nicht geladen werden.");
      const data = await r.json();
      setThreadMessages(data.messages ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Laden fehlgeschlagen.");
    }
  }
  useEffect(() => {
    void loadThread();
    const timer = window.setInterval(() => void loadThread(), 8000);
    return () => window.clearInterval(timer);
    // Der Verlauf wechselt mit der Gruppe oder der Ausgangsnachricht.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, root.id]);
  const combined = [...new Map([...messages, ...threadMessages].map((m) => [m.id, m])).values()];
  const ids = new Set([root.id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of combined)
      if (m.reply_to_message_id && ids.has(m.reply_to_message_id) && !ids.has(m.id)) {
        ids.add(m.id);
        changed = true;
      }
  }
  const thread = [root, ...combined.filter((m) => m.id !== root.id && ids.has(m.id))];
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/groups/${groupId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text.trim(), replyToMessageId: root.id }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Antwort konnte nicht gesendet werden.");
      setText("");
      await Promise.all([onRefresh(), loadThread()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Antwort fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="workspace-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="workspace-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Antwortverlauf"
      >
        <header>
          <div>
            <span className="workspace-eyebrow">
              <CornerUpLeft size={15} /> Gespräch
            </span>
            <h2>Antwortverlauf</h2>
          </div>
          <button className="workspace-icon" onClick={onClose} aria-label="Schließen">
            <X size={20} />
          </button>
        </header>
        <div className="workspace-content">
          {thread.map((m) => (
            <div className="workspace-item" key={m.id}>
              <strong>
                {Array.isArray(m.profiles)
                  ? m.profiles[0]?.username
                  : m.profiles?.username || "Mitglied"}
              </strong>
              <p>{m.body || "Anhang"}</p>
              <small>{new Date(m.created_at).toLocaleString("de-DE")}</small>
            </div>
          ))}
          <form className="workspace-form" onSubmit={send}>
            <label>
              Antwort
              <textarea
                autoFocus
                required
                maxLength={2000}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <button disabled={busy || !text.trim()}>Antwort senden</button>
          </form>
          {error && <p role="alert">{error}</p>}
        </div>
      </section>
    </div>
  );
}
