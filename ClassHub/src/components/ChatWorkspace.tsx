
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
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
  attachment_path?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_type?: string | null;
  attachment_size?: number | null;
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

function formatFileSize(size?: number | null) {
  if (!size) return "";
  return size < 1024 * 1024
    ? `${(size / 1024).toFixed(0)} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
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

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelRecordingRef = useRef(false);

  const selectedGroup = groups.find((group) => group.id === selectedId);

  const groupMembers = members.filter(
    (member) => member.group_id === selectedId
  );

  useEffect(() => {
    if (!selectedFile || !selectedFile.type.startsWith("image/")) {
      setPreviewUrl("");
      return;
    }

    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  useEffect(() => {
    if (!recording) return;

    const interval = window.setInterval(() => {
      setRecordingSeconds((seconds) => seconds + 1);
    }, 1000);

    return () => window.clearInterval(interval);
  }, [recording]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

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
        // Später erneut versuchen.
      }
    }

    sendTypingStatus(true);

    const interval = window.setInterval(() => {
      if (active) sendTypingStatus(true);
    }, 2000);

    return () => {
      active = false;
      window.clearInterval(interval);
      sendTypingStatus(false);
    };
  }, [selectedId, isTyping]);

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

  const loadMessages = useCallback(async () => {
    if (!selectedId) return;

    try {
      const response = await fetch(
        `/api/groups/${selectedId}/messages`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Nachrichten konnten nicht geladen werden.");
      }

      setMessages(data.messages ?? []);
      setError("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Ein Fehler ist aufgetreten."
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

  async function uploadFile(file: File, text = "") {
    if (!selectedId || sending) return;

    if (file.size > 20 * 1024 * 1024) {
      setError("Die Datei darf maximal 20 MB groß sein.");
      return;
    }

    setSending(true);
    setError("");

    const formData = new FormData();
    formData.append("file", file);
    formData.append("message", text);

    try {
      const response = await fetch(
        `/api/groups/${selectedId}/messages`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Upload fehlgeschlagen.");
      }

      setSelectedFile(null);
      setMessageText("");

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      await loadMessages();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Datei konnte nicht hochgeladen werden."
      );
    } finally {
      setSending(false);
    }
  }

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const text = messageText.trim();

    if ((!text && !selectedFile) || !selectedId || sending) return;

    setIsTyping(false);

    if (selectedFile) {
      await uploadFile(selectedFile, text);
      return;
    }

    setSending(true);
    setError("");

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
        throw new Error(data.error || "Nachricht konnte nicht gesendet werden.");
      }

      setMessageText("");
      await loadMessages();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Nachricht konnte nicht gesendet werden."
      );
    } finally {
      setSending(false);
    }
  }

  async function startRecording() {
    try {
      setError("");

      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        throw new Error("Dein Browser unterstützt keine Audio-Aufnahmen.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });

      streamRef.current = stream;
      chunksRef.current = [];
      cancelRecordingRef.current = false;

      const options: MediaRecorderOptions = {};

      if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
        options.mimeType = "audio/webm;codecs=opus";
      } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
        options.mimeType = "audio/mp4";
      }

      const recorder = new MediaRecorder(stream, options);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        setError("Bei der Audio-Aufnahme ist ein Fehler aufgetreten.");
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setRecording(false);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setRecording(false);

        if (cancelRecordingRef.current) return;

        const mimeType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mimeType });

        if (!blob.size) {
          setError("Die Aufnahme ist leer.");
          return;
        }

        const extension = mimeType.includes("mp4") ? "mp4" : "webm";

        const audioFile = new File(
          [blob],
          `sprachnachricht-${Date.now()}.${extension}`,
          { type: mimeType }
        );

        await uploadFile(audioFile);
      };

      recorder.start();
      setRecordingSeconds(0);
      setRecording(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Mikrofon konnte nicht gestartet werden."
      );
    }
  }

  function stopRecording(cancel = false) {
    const recorder = recorderRef.current;

    if (!recorder || recorder.state === "inactive") return;

    cancelRecordingRef.current = cancel;
    recorder.stop();
    recorderRef.current = null;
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
              className={`group-item ${selectedId === group.id ? "active" : ""}`}
              onClick={() => {
                if (recording) stopRecording(true);
                setIsTyping(false);
                setMessageText("");
                setSelectedFile(null);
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
                <div className="empty-chat">Nachrichten werden geladen …</div>
              ) : messages.length === 0 ? (
                <div className="empty-chat">
                  <h2>Willkommen in {selectedGroup.name}!</h2>
                  <p>Hier ist noch nichts los. Schreib die erste Nachricht.</p>
                </div>
              ) : (
                messages.map((message) => {
                  const isImage = message.attachment_type?.startsWith("image/");
                  const isAudio = message.attachment_type?.startsWith("audio/");

                  return (
                    <article className="chat-message" key={message.id}>
                      <div className="message-avatar">
                        {getUsername(message.profiles).slice(0, 1).toUpperCase()}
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

                        {message.body && (
                          <p className="message-body">{message.body}</p>
                        )}

                        {message.attachment_url && isImage && (
                          <a
                            href={message.attachment_url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <Image
                              className="chat-image"
                              src={message.attachment_url}
                              alt={message.attachment_name || "Bild"}
                              width={800}
                              height={800}
                              unoptimized
                            />
                          </a>
                        )}

                        {message.attachment_url && isAudio && (
                          <div className="chat-audio">
                            <audio controls preload="metadata">
                              <source
                                src={message.attachment_url}
                                type={message.attachment_type ?? undefined}
                              />
                            </audio>
                          </div>
                        )}

                        {message.attachment_url &&
                          !isImage &&
                          !isAudio && (
                            <a
                              className="chat-file"
                              href={message.attachment_url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <span className="file-icon">📄</span>
                              <span className="file-details">
                                <strong>{message.attachment_name}</strong>
                                <small>
                                  {formatFileSize(message.attachment_size)}
                                </small>
                              </span>
                              <span>↗</span>
                            </a>
                          )}

                        {message.attachment_path && !message.attachment_url && (
                          <span className="attachment-unavailable">
                            Anhang momentan nicht verfügbar
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })
              )}

              {typingText && (
                <div className="typing-indicator">
                  <span>{typingText}</span>
                  <span className="typing-dots"> ···</span>
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            <div className="chat-composer">
              {error && <div className="chat-error">{error}</div>}

              {selectedFile && (
                <div className="selected-attachment">
                  {previewUrl ? (
                    <Image
                      src={previewUrl}
                      alt="Bildvorschau"
                      width={200}
                      height={200}
                      unoptimized
                    />
                  ) : (
                    <span className="file-icon">📄</span>
                  )}

                  <div className="file-details">
                    <strong>{selectedFile.name}</strong>
                    <small>{formatFileSize(selectedFile.size)}</small>
                  </div>

                  <button
                    type="button"
                    className="remove-attachment"
                    onClick={() => {
                      setSelectedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    aria-label="Anhang entfernen"
                  >
                    ✕
                  </button>
                </div>
              )}

              {recording && (
                <div className="recording-bar">
                  <span className="recording-dot" />
                  Aufnahme läuft · {Math.floor(recordingSeconds / 60)
                    .toString()
                    .padStart(2, "0")}:
                  {(recordingSeconds % 60).toString().padStart(2, "0")}

                  <button
                    type="button"
                    onClick={() => stopRecording(true)}
                    disabled={sending}
                  >
                    Abbrechen
                  </button>

                  <button
                    type="button"
                    className="recording-send"
                    onClick={() => stopRecording(false)}
                    disabled={sending}
                  >
                    Aufnahme senden
                  </button>
                </div>
              )}

              <form className="composer-inner" onSubmit={sendMessage}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    setSelectedFile(file);
                  }}
                />

                <button
                  type="button"
                  className="composer-tool"
                  title="Bild oder Datei auswählen"
                  disabled={sending || recording}
                  onClick={() => fileInputRef.current?.click()}
                >
                  ＋
                </button>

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
                  disabled={recording}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />

                {!recording && !messageText.trim() && !selectedFile ? (
                  <button
                    type="button"
                    className="composer-tool mic-button"
                    title="Sprachnachricht aufnehmen"
                    disabled={sending}
                    onClick={startRecording}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="21"
                      height="21"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="9" y="2" width="6" height="13" rx="3" />
                      <path d="M5 10v2a7 7 0 0 0 14 0v-2" />
                      <path d="M12 19v3M9 22h6" />
                    </svg>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={sending || recording || (!messageText.trim() && !selectedFile)}
                  >
                    {sending ? "Lädt …" : "Senden"}
                  </button>
                )}
              </form>

              <div className="composer-hint">
                ＋ Dateien anhängen · Sprachnachrichten aufnehmen · Enter zum Senden
              </div>
            </div>
          </>
        ) : (
          <div className="empty-chat">
            <h2>Willkommen bei ClassHub, {username}!</h2>
            <p>Erstelle eine Gruppe oder tritt einer mit einem Code bei.</p>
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
          <p className="members-empty">Keine Mitglieder gefunden.</p>
        )}
      </aside>
    </main>
  );
}
