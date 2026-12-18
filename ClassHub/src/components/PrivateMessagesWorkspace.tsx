"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

type Contact = {
  conversationId: string;
  userId: string;
  username: string;
  avatarUrl: string | null;
};

type IncomingRequest = {
  id: string;
  userId: string;
  username: string;
  avatarUrl: string | null;
  createdAt: string;
};

type PrivateMessage = {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
};

function formatDisplayName(value: string) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

type Overview = {
  privateCode: string;
  incomingRequests: IncomingRequest[];
  contacts: Contact[];
};

export default function PrivateMessagesWorkspace({
  currentUserId,
  username,
}: {
  currentUserId: string;
  username: string;
}) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [selectedConversationId, setSelectedConversationId] = useState("");
  const [messages, setMessages] = useState<PrivateMessage[]>([]);
  const [codeInput, setCodeInput] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const selectedContact = useMemo(
    () => overview?.contacts.find((contact) => contact.conversationId === selectedConversationId) ?? null,
    [overview, selectedConversationId],
  );

  const loadOverview = useCallback(async () => {
    try {
      const response = await fetch("/api/private/overview", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Private Nachrichten konnten nicht geladen werden.");
      setOverview(data);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Private Nachrichten konnten nicht geladen werden.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMessages = useCallback(async (conversationId: string) => {
    try {
      const response = await fetch(
        "/api/private/conversations/" + encodeURIComponent(conversationId) + "/messages",
        { cache: "no-store" },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Nachrichten konnten nicht geladen werden.");
      setMessages(data.messages ?? []);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nachrichten konnten nicht geladen werden.");
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    const interval = window.setInterval(() => void loadOverview(), 8000);
    return () => window.clearInterval(interval);
  }, [loadOverview]);

  useEffect(() => {
    setMessages([]);
    if (!selectedConversationId) return;
    void loadMessages(selectedConversationId);
    const interval = window.setInterval(() => void loadMessages(selectedConversationId), 3000);
    return () => window.clearInterval(interval);
  }, [selectedConversationId, loadMessages]);

  async function addContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    setError("");

    try {
      const response = await fetch("/api/private/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeInput }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Anfrage konnte nicht gesendet werden.");
      setCodeInput("");
      setNotice("Kontaktanfrage wurde gesendet.");
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Anfrage konnte nicht gesendet werden.");
    }
  }

  async function respondToRequest(requestId: string, action: "accept" | "decline") {
    setNotice("");
    setError("");

    try {
      const response = await fetch("/api/private/requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, action }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Anfrage konnte nicht bearbeitet werden.");
      if (action === "accept" && data.conversationId) {
        setSelectedConversationId(data.conversationId);
        setNotice("Kontakt hinzugefügt. Dein privater Chat ist bereit.");
      } else {
        setNotice("Kontaktanfrage abgelehnt.");
      }
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Anfrage konnte nicht bearbeitet werden.");
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || !selectedConversationId || sending) return;

    setSending(true);
    setError("");
    try {
      const response = await fetch(
        "/api/private/conversations/" + encodeURIComponent(selectedConversationId) + "/messages",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message }),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Nachricht konnte nicht gesendet werden.");
      setDraft("");
      await loadMessages(selectedConversationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nachricht konnte nicht gesendet werden.");
    } finally {
      setSending(false);
    }
  }

  async function copyCode() {
    if (!overview?.privateCode) return;
    try {
      await navigator.clipboard.writeText(overview.privateCode);
      setNotice("Dein Code wurde kopiert.");
    } catch {
      setNotice("Dein Code: " + overview.privateCode);
    }
  }

  return (
    <main className="private-layout">
      <aside className="private-sidebar">
        <header className="private-brand-row">
          <a href="/hub" className="private-back-link" aria-label="Zurück zum Gruppenchat">←</a>
          <div>
            <strong>ClassHub</strong>
            <span>Private Nachrichten</span>
          </div>
        </header>

        <section className="private-code-card">
          <span className="private-eyebrow">DEIN PERSÖNLICHER CODE</span>
          <strong>{overview?.privateCode ?? (loading ? "Wird erstellt …" : "Nicht verfügbar")}</strong>
          <button type="button" onClick={copyCode} disabled={!overview?.privateCode}>
            Code kopieren
          </button>
          <small>Teile ihn nur mit Personen, die dich hinzufügen dürfen.</small>
        </section>

        <section className="private-add-section">
          <h2>Kontakt hinzufügen</h2>
          <form onSubmit={addContact}>
            <label htmlFor="private-contact-code">ClassHub-Code</label>
            <input
              id="private-contact-code"
              value={codeInput}
              onChange={(event) => setCodeInput(event.target.value.toUpperCase())}
              placeholder="CH-1234ABCD5678EF90"
              maxLength={19}
              autoCapitalize="characters"
              autoCorrect="off"
              required
            />
            <button type="submit" disabled={!codeInput.trim()}>Anfrage senden</button>
          </form>
        </section>

        <section className="private-requests-section">
          <h2>Anfragen {overview?.incomingRequests.length ? "(" + overview.incomingRequests.length + ")" : ""}</h2>
          {overview?.incomingRequests.length ? (
            overview.incomingRequests.map((request) => (
              <div className="private-request" key={request.id}>
                <div className="private-person">
                  <span className="private-avatar">{request.username.slice(0, 1).toUpperCase()}</span>
                  <strong>{formatDisplayName(request.username)}</strong>
                </div>
                <div className="private-request-actions">
                  <button type="button" onClick={() => respondToRequest(request.id, "accept")}>Annehmen</button>
                  <button type="button" className="secondary" onClick={() => respondToRequest(request.id, "decline")}>Ablehnen</button>
                </div>
              </div>
            ))
          ) : (
            <p className="private-muted">Keine offenen Anfragen.</p>
          )}
        </section>

        <section className="private-contacts-section">
          <h2>Deine Kontakte</h2>
          {overview?.contacts.length ? (
            overview.contacts.map((contact) => (
              <button
                type="button"
                key={contact.conversationId}
                className={"private-contact " + (selectedConversationId === contact.conversationId ? "active" : "")}
                onClick={() => setSelectedConversationId(contact.conversationId)}
              >
                <span className="private-avatar">{contact.username.slice(0, 1).toUpperCase()}</span>
                <span className="private-contact-name">{formatDisplayName(contact.username)}</span>
                <span className="private-contact-arrow">›</span>
              </button>
            ))
          ) : (
            <p className="private-muted">Noch keine Kontakte. Füge jemanden über den persönlichen Code hinzu.</p>
          )}
        </section>

        <footer className="private-sidebar-footer">
          Angemeldet als <strong>{username}</strong>
        </footer>
      </aside>

      <section className="private-chat-panel">
        {selectedContact ? (
          <>
            <header className="private-chat-header">
              <span className="private-avatar large">{selectedContact.username.slice(0, 1).toUpperCase()}</span>
              <div>
                <h1>{formatDisplayName(selectedContact.username)}</h1>
                <p>Privater Chat</p>
              </div>
            </header>

            <div className="private-message-list" aria-live="polite">
              {messages.length ? messages.map((message) => {
                const ownMessage = message.sender_id === currentUserId;
                return (
                  <article className={"private-message " + (ownMessage ? "own" : "")} key={message.id}>
                    <span className="private-message-author">{ownMessage ? formatDisplayName(username) : formatDisplayName(selectedContact.username)}</span>
                    <p>{message.body}</p>
                    <time dateTime={message.created_at}>
                      {new Date(message.created_at).toLocaleString("de-DE", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </article>
                );
              }) : (
                <div className="private-empty-chat">
                  <span className="private-avatar large">{selectedContact.username.slice(0, 1).toUpperCase()}</span>
                  <h2>Schreib {formatDisplayName(selectedContact.username)} eine Nachricht.</h2>
                  <p>Dieser Chat ist nur für euch beide sichtbar.</p>
                </div>
              )}
            </div>

            <form className="private-composer" onSubmit={sendMessage}>
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={"Nachricht an " + formatDisplayName(selectedContact.username) + " schreiben …"}
                maxLength={2000}
                rows={1}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button type="submit" disabled={sending || !draft.trim()}>
                {sending ? "Senden …" : "Senden"}
              </button>
            </form>
          </>
        ) : (
          <div className="private-welcome">
            <div className="private-welcome-icon">✉</div>
            <h1>Deine privaten Chats</h1>
            <p>Wähle einen Kontakt aus oder füge jemanden mit seinem ClassHub-Code hinzu.</p>
            <a href="/hub">Zurück zu deinen Gruppen</a>
          </div>
        )}

        {(error || notice) && (
          <div className={"private-feedback " + (error ? "error" : "")} role="status">
            {error || notice}
            <button type="button" onClick={() => { setError(""); setNotice(""); }} aria-label="Meldung schließen">×</button>
          </div>
        )}
      </section>
    </main>
  );
}
