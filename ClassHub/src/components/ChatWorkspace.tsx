
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LogoutButton from "@/components/LogoutButton";

type Group = {
  id: string;
  name: string;
  join_code: string;
  role: string;
};

type Member = {
  group_id: string;
  user_id: string;
  role: string;
  profiles:
    | { username: string; last_seen_at?: string | null }
    | { username: string; last_seen_at?: string | null }[]
    | null;
};

type Message = {
  id: string;
  body: string;
  created_at: string;
  user_id: string;
  profiles: { username: string } | { username: string }[] | null;
};

type PresenceMember = {
  user_id: string;
  username: string;
  online: boolean;
  last_seen_at: string | null;
};

type TypingUser = {
  user_id: string;
  username: string;
};

type Props = {
  username: string;
  groups: Group[];
  members: Member[];
  createGroup: (formData: FormData) => void | Promise<void>;
  joinGroup: (formData: FormData) => void | Promise<void>;
};

function getUsername(
  profiles: Message["profiles"] | Member["profiles"]
) {
  if (Array.isArray(profiles)) return profiles[0]?.username ?? "Unbekannt";
  return profiles?.username ?? "Unbekannt";
}

export default function ChatWorkspace({
  username,
  groups,
  members,
  createGroup,
  joinGroup,
}: Props) {
  const [selectedId, setSelectedId] = useState(groups[0]?.id ?? "");
  const [messages, setMessages] = useState<Message[]>([]);
  const [messageText, setMessageText] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [presence, setPresence] = useState<PresenceMember[]>([]);
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [isTyping, setIsTyping] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);

  const selectedGroup = groups.find((group) => group.id === selectedId);

  const groupMembers = members.filter(
    (member) => member.group_id === selectedId
  );

  // Eigenen Online-Status alle 5 Sekunden aktualisieren.
  useEffect(() => {
    let active = true;

    async function updatePresence() {
      if (!active) return;

      try {
        await fetch("/api/presence", {
          method: "POST",
          cache: "no-store",
        });
      } catch {
        // Beim nächsten Durchlauf erneut versuchen.
      }
    }

    updatePresence();

    const interval = window.setInterval(updatePresence, 5000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  // Online-Status der Gruppenmitglieder laden.
  const loadPresence = useCallback(async () => {
    if (!selectedId) {
      setPresence([]);
      return;
    }

    try {
      const response = await fetch(
        `/api/presence?groupId=${encodeURIComponent(selectedId)}`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Online-Status konnte nicht geladen werden.");
      }

      setPresence(data.members ?? []);
    } catch {
      // Letzten bekannten Status beibehalten.
    }
  }, [selectedId]);

  useEffect(() => {
    loadPresence();

    if (!selectedId) return;

    const interval = window.setInterval(loadPresence, 5000);

    return () => window.clearInterval(interval);
  }, [selectedId, loadPresence]);

  // Eigenen Schreibstatus senden, solange Text eingegeben wird.
  useEffect(() => {
    if (!selectedId || !isTyping) return;

    let active = true;

    async function sendTypingStatus(typing: boolean) {
      try {
        await fetch(`/api/groups/${selectedId}/typing`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ typing }),
        });
      } catch {
        // Ein späterer Durchlauf versucht es erneut.
      }
    }

    sendTypingStatus(true);

    const interval = window.setInterval(() => {
      if (active) sendTypingStatus(true);
    }, 2000);

    return () => {
      active = false;
      window.clearInterval(interval);

      // Schreibstatus beim Aufhören oder Gruppenwechsel beenden.
      sendTypingStatus(false);
    };
  }, [selectedId, isTyping]);

  // Anzeigen, welche anderen Mitglieder gerade schreiben.
  const loadTypingUsers = useCallback(async () => {
    if (!selectedId) {
      setTypingUsers([]);
      return;
    }

    try {
      const response = await fetch(
        `/api/groups/${selectedId}/typing`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok) return;

      setTypingUsers(data.typingUsers ?? []);
    } catch {
      // Letzten bekannten Status beibehalten.
    }
  }, [selectedId]);

  useEffect(() => {
    setTypingUsers([]);
    loadTypingUsers();

    if (!selectedId) return;

    const interval = window.setInterval(loadTypingUsers, 2000);

    return () => window.clearInterval(interval);
  }, [selectedId, loadTypingUsers]);

  // Nachrichten laden.
  const loadMessages = useCallback(async () => {
    if (!selectedId) return;

    try {
      const response = await fetch(
        `/api/groups/${selectedId}/messages`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Nachrichten konnten nicht geladen werden."
        );
      }

      setMessages(data.messages ?? []);
      setError("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ein Fehler ist aufgetreten."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    setMessages([]);
    setLoading(true);
    loadMessages();

    if (!selectedId) return;

    const interval = window.setInterval(loadMessages, 4000);

    return () => window.clearInterval(interval);
  }, [selectedId, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const text = messageText.trim();
    if (!text || !selectedId || sending) return;

    setSending(true);
    setError("");
    setIsTyping(false);

    try {
      const response = await fetch(
        `/api/groups/${selectedId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Nachricht konnte nicht gesendet werden."
        );
      }

      setMessageText("");
      await loadMessages();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nachricht konnte nicht gesendet werden."
      );
    } finally {
      setSending(false);
    }
  }

  const typingNames = typingUsers.map((user) => user.username);

  let typingText = "";

  if (typingNames.length === 1) {
    typingText = `${typingNames[0]} schreibt gerade`;
  } else if (typingNames.length === 2) {
    typingText = `${typingNames[0]} und ${typingNames[1]} schreiben gerade`;
  } else if (typingNames.length > 2) {
    typingText = `${typingNames[0]}, ${typingNames[1]} und ${
      typingNames.length - 2
    } weitere schreiben gerade`;
  }

  return (
    <main className="chat-layout">
      <aside className="chat-sidebar">
        <div className="chat-logo">
          <div className="brand">
            <span className="brand-mark">C</span> ClassHub
          </div>
        </div>

        <div className="sidebar-heading">DEINE GRUPPEN</div>

        <div className="group-list">
          {groups.map((group) => (
            <button
              key={group.id}
              className={`group-item ${
                selectedId === group.id ? "active" : ""
              }`}
              onClick={() => {
                setIsTyping(false);
                setMessageText("");
                setSelectedId(group.id);
              }}
              title={group.name}
            >
              <span className="group-avatar">
                {group.name.slice(0, 1).toUpperCase()}
              </span>
              <span>{group.name}</span>
            </button>
          ))}
        </div>

        <div className="sidebar-heading">GRUPPE ERSTELLEN</div>

        <form action={createGroup} className="sidebar-form">
          <input
            name="name"
            placeholder="Gruppenname"
            minLength={2}
            maxLength={40}
            required
          />
          <button type="submit">＋ Erstellen</button>
        </form>

        <div className="sidebar-heading">CODE BEITRETEN</div>

        <form action={joinGroup} className="sidebar-form">
          <input
            name="code"
            placeholder="6-stelliger Code"
            minLength={6}
            maxLength={6}
            pattern="[0-9]{6}"
            inputMode="numeric"
            required
          />
          <button type="submit">Beitreten</button>
        </form>

        <div className="sidebar-bottom">
          <div className="sidebar-user">
            <span className="message-avatar">
              {username.slice(0, 1).toUpperCase()}
            </span>
            <div className="sidebar-user-name">
              <strong>{username}</strong>
              <span>Dein Konto</span>
            </div>
          </div>
          <LogoutButton />
        </div>
      </aside>

      <section className="chat-main">
        {selectedGroup ? (
          <>
            <header className="chat-header">
              <div>
                <h1>{selectedGroup.name}</h1>
                <p>
                  Gemeinsamer Gruppenchat · {groupMembers.length} Mitglieder
                </p>
              </div>

              <span className="chat-code">
                Code: <strong>{selectedGroup.join_code}</strong>
              </span>
            </header>

            <div className="chat-messages">
              {loading && messages.length === 0 ? (
                <div className="empty-chat">
                  Nachrichten werden geladen …
                </div>
              ) : messages.length === 0 ? (
                <div className="empty-chat">
                  <h2>Willkommen in {selectedGroup.name}!</h2>
                  <p>
                    Hier ist noch nichts los. Schreib die erste Nachricht.
                  </p>
                </div>
              ) : (
                messages.map((message) => (
                  <article className="chat-message" key={message.id}>
                    <div className="message-avatar">
                      {getUsername(message.profiles)
                        .slice(0, 1)
                        .toUpperCase()}
                    </div>

                    <div className="message-content">
                      <div className="message-meta">
                        <strong>{getUsername(message.profiles)}</strong>
                        <span>
                          {new Date(message.created_at).toLocaleString(
                            "de-DE",
                            {
                              dateStyle: "short",
                              timeStyle: "short",
                            }
                          )}
                        </span>
                      </div>

                      <p className="message-body">{message.body}</p>
                    </div>
                  </article>
                ))
              )}

              {typingText && (
                <div
                  className="typing-indicator"
                  style={{
                    padding: "8px 12px",
                    color: "#94a3b8",
                    fontSize: "13px",
                  }}
                >
                  <span>{typingText}</span>
                  <span className="typing-dots"> ···</span>
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            <div className="chat-composer">
              {error && <div className="chat-error">{error}</div>}

              <form className="composer-inner" onSubmit={sendMessage}>
                <textarea
                  value={messageText}
                  onChange={(event) => {
                    setMessageText(event.target.value);
                    setIsTyping(event.target.value.trim().length > 0);
                  }}
                  onBlur={() => setIsTyping(false)}
                  placeholder={`Nachricht an ${selectedGroup.name} schreiben …`}
                  maxLength={2000}
                  rows={1}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey
                    ) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />

                <button
                  type="submit"
                  disabled={!messageText.trim() || sending}
                >
                  {sending ? "…" : "Senden"}
                </button>
              </form>
            </div>
          </>
        ) : (
          <div className="empty-chat">
            <h2>Willkommen bei ClassHub, {username}!</h2>
            <p>
              Erstelle eine Gruppe oder tritt einer mit einem Code bei.
            </p>
          </div>
        )}
      </section>

      <aside className="chat-sidebar right">
        <div className="sidebar-heading">GRUPPENMITGLIEDER</div>

        {selectedGroup && groupMembers.length ? (
          groupMembers.map((member) => {
            const name = getUsername(member.profiles);

            const presenceMember = presence.find(
              (person) => person.user_id === member.user_id
            );

            const isOnline = presenceMember?.online ?? false;

            return (
              <div className="member-item" key={member.user_id}>
                <span className="message-avatar">
                  {name.slice(0, 1).toUpperCase()}
                </span>

                <span>{name}</span>

                <span
                  title={isOnline ? "Online" : "Offline"}
                  aria-label={isOnline ? "Online" : "Offline"}
                  style={{
                    display: "inline-block",
                    width: "9px",
                    height: "9px",
                    minWidth: "9px",
                    borderRadius: "50%",
                    backgroundColor: isOnline ? "#22c55e" : "#64748b",
                    marginLeft: "auto",
                    boxShadow: isOnline
                      ? "0 0 8px rgba(34, 197, 94, 0.5)"
                      : "none",
                  }}
                />

                {member.role === "owner" && (
                  <span className="member-role">Owner</span>
                )}

                {member.role === "admin" && (
                  <span className="member-role">Admin</span>
                )}
              </div>
            );
          })
        ) : (
          <p className="members-empty">
            Keine Mitglieder gefunden.
          </p>
        )}
      </aside>
    </main>
  );
}
