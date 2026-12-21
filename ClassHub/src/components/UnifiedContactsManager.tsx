"use client";

import { useState, type FormEvent } from "react";
import { Copy, UserPlus } from "lucide-react";
import type { IncomingRequest } from "@/components/PrivateMessagesWorkspace";

export default function UnifiedContactsManager({
  code,
  requests,
  onChanged,
  onOpen,
}: {
  code: string;
  requests: IncomingRequest[];
  onChanged: () => Promise<void>;
  onOpen: (id: string) => void;
}) {
  const [input, setInput] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(method: "POST" | "PATCH", body: object) {
    if (busy) return;
    setBusy(true);
    setFeedback("");
    try {
      const response = await fetch("/api/private/requests", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Anfrage konnte nicht verarbeitet werden.");
      if (method === "POST") setInput("");
      setFeedback(method === "POST" ? "Anfrage gesendet." : "Anfrage bearbeitet.");
      await onChanged();
      if (method === "PATCH" && data.conversationId) onOpen(data.conversationId);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Ein Fehler ist aufgetreten.");
    } finally {
      setBusy(false);
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setFeedback("Code kopiert.");
    } catch {
      setFeedback("Du kannst deinen Code markieren und kopieren.");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send("POST", { code: input });
  }

  return (
    <details className="unified-contact-manager">
      <summary>
        <UserPlus size={16} /> Kontakte verwalten{" "}
        {requests.length > 0 && <span className="workspace-badge">{requests.length}</span>}
      </summary>
      <div className="unified-contact-content">
        {code && (
          <div className="unified-personal-code">
            <small>Dein persönlicher Code</small>
            <strong>{code}</strong>
            <button type="button" onClick={() => void copyCode()}>
              <Copy size={14} /> Kopieren
            </button>
          </div>
        )}
        <form onSubmit={submit}>
          <label htmlFor="unified-contact-code">Kontakt per Code hinzufügen</label>
          <input
            id="unified-contact-code"
            value={input}
            onChange={(event) => setInput(event.target.value.toUpperCase())}
            placeholder="CH-…"
            maxLength={19}
            required
          />
          <button type="submit" disabled={busy}>
            Anfrage senden
          </button>
        </form>
        {requests.map((request) => (
          <div className="unified-request" key={request.id}>
            <strong>{request.username}</strong>
            <small>Kontaktanfrage</small>
            <div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void send("PATCH", { requestId: request.id, action: "accept" })}
              >
                Annehmen
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void send("PATCH", { requestId: request.id, action: "decline" })}
              >
                Ablehnen
              </button>
            </div>
          </div>
        ))}
        {feedback && <p role="status">{feedback}</p>}
      </div>
    </details>
  );
}
