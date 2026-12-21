"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import GroupCalendar from "@/components/GroupCalendar";
import {
  CalendarDays,
  ClipboardList,
  BarChart3,
  Pin,
  Image as ImageIcon,
  MessagesSquare,
  X,
  Megaphone,
  Circle,
  Plus,
} from "lucide-react";
import {
  encodeWorkspaceEvent,
  workspaceSnapshot,
  type WorkspaceEvent,
  type WorkspaceRecord,
} from "@/lib/workspace-events";

type MediaMessage = {
  id: string;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_type?: string | null;
};
type Tab = "Aufgaben" | "Kalender" | "Umfragen" | "Pinnwand" | "Angeheftet" | "Medien" | "Status";
const tabs: { name: Tab; icon: typeof CalendarDays }[] = [
  { name: "Aufgaben", icon: ClipboardList },
  { name: "Kalender", icon: CalendarDays },
  { name: "Umfragen", icon: BarChart3 },
  { name: "Pinnwand", icon: Megaphone },
  { name: "Angeheftet", icon: Pin },
  { name: "Medien", icon: ImageIcon },
  { name: "Status", icon: Circle },
];
const statuses = ["online", "lernen", "beschaeftigt", "abwesend"] as const;
const statusLabels = {
  online: "Online",
  lernen: "Beim Lernen",
  beschaeftigt: "Beschäftigt",
  abwesend: "Abwesend",
};

export async function publishWorkspaceEvent(groupId: string, event: WorkspaceEvent) {
  const response = await fetch(`/api/groups/${groupId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: encodeWorkspaceEvent(event) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Änderung konnte nicht gespeichert werden.");
  return data.message as WorkspaceRecord;
}

export default function GroupWorkspaceTools({
  groupId,
  userId,
  messages,
  memberNames,
  refresh,
  open,
  onClose,
}: {
  groupId: string;
  userId: string;
  messages: MediaMessage[];
  memberNames: Record<string, string>;
  refresh: number;
  open: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("Aufgaben");
  const [records, setRecords] = useState<WorkspaceRecord[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [date, setDate] = useState("");
  const [reload, setReload] = useState(0);
  const [media, setMedia] = useState<MediaMessage[]>([]);
  const [mediaNext, setMediaNext] = useState<string | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const snapshot = useMemo(() => workspaceSnapshot(records), [records]);

  useEffect(() => {
    if (!groupId || !open) return;
    const controller = new AbortController();
    async function load() {
      try {
        const pages: WorkspaceRecord[][] = [];
        let before: string | null = null;
        do {
          const query = new URLSearchParams({ workspace: "1" });
          if (before) query.set("before", before);
          const response = await fetch(`/api/groups/${groupId}/messages?${query}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          const data = await response.json();
          if (!response.ok)
            throw new Error(data.error || "Gruppenwerkzeuge konnten nicht geladen werden.");
          pages.unshift(data.records ?? []);
          before = data.next ?? null;
        } while (before);
        if (!controller.signal.aborted) {
          setRecords(pages.flat());
          setError("");
        }
      } catch (err) {
        if (!controller.signal.aborted)
          setError(err instanceof Error ? err.message : "Laden fehlgeschlagen.");
      }
    }
    void load();
    return () => controller.abort();
  }, [groupId, open, refresh, reload]);

  useEffect(() => {
    setRecords([]);
    setMedia([]);
    setMediaNext(null);
  }, [groupId]);

  useEffect(() => {
    if (!open || tab !== "Medien") return;
    const controller = new AbortController();
    fetch(`/api/groups/${groupId}/messages?media=1`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw new Error("Medien konnten nicht geladen werden.");
        const data = await r.json();
        if (!controller.signal.aborted) {
          setMedia(data.messages ?? []);
          setMediaNext(data.next ?? null);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [groupId, open, tab]);

  async function moreMedia() {
    if (!mediaNext || mediaBusy) return;
    setMediaBusy(true);
    try {
      const r = await fetch(
        `/api/groups/${groupId}/messages?media=1&before=${encodeURIComponent(mediaNext)}`,
        { cache: "no-store" },
      );
      if (!r.ok) throw new Error("Medien konnten nicht geladen werden.");
      const data = await r.json();
      setMedia((old) => [...old, ...(data.messages ?? [])]);
      setMediaNext(data.next ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Laden fehlgeschlagen.");
    } finally {
      setMediaBusy(false);
    }
  }

  useEffect(() => {
    setTitle("");
    setDetail("");
    setDate("");
    setError("");
  }, [groupId, tab]);

  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open, onClose]);

  async function publish(event: WorkspaceEvent) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      const record = await publishWorkspaceEvent(groupId, event);
      setRecords((old) => [...old, record]);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Speichern fehlgeschlagen.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const id = crypto.randomUUID();
    let event: WorkspaceEvent;
    if (tab === "Aufgaben") event = { kind: "task", id, title: title.trim(), due: date };
    else if (tab === "Kalender") {
      if (!date) return;
      event = { kind: "calendar", id, title: title.trim(), starts: date };
    } else if (tab === "Umfragen") {
      const options = detail
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean)
        .slice(0, 8);
      if (options.length < 2) {
        setError("Bitte mindestens zwei Antworten eingeben.");
        return;
      }
      event = { kind: "poll", id, title: title.trim(), options };
    } else if (tab === "Pinnwand")
      event = { kind: "post", id, title: title.trim(), body: detail.trim() };
    else return;
    if (await publish(event)) {
      setTitle("");
      setDetail("");
      setDate("");
    }
  }

  if (!open) return null;
  const formatDate = (value: string) =>
    value
      ? new Date(value).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })
      : "";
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
        aria-label="Gruppenwerkzeuge"
      >
        <header>
          <div>
            <span className="workspace-eyebrow">
              <MessagesSquare size={15} /> Gruppenraum
            </span>
            <h2>Gruppenwerkzeuge</h2>
          </div>
          <button type="button" className="workspace-icon" onClick={onClose} aria-label="Schließen">
            <X size={20} />
          </button>
        </header>
        <nav className="workspace-tabs" aria-label="Gruppenwerkzeuge">
          {tabs.map(({ name, icon: Icon }) => (
            <button
              type="button"
              key={name}
              aria-pressed={tab === name}
              onClick={() => setTab(name)}
            >
              <Icon size={16} />
              {name}
            </button>
          ))}
        </nav>
        <div className="workspace-content">
          {error && (
            <p role="alert" className="workspace-error">
              {error}{" "}
              <button type="button" onClick={() => setReload((n) => n + 1)}>
                Neu laden
              </button>
            </p>
          )}
          {tab === "Kalender" && (
            <GroupCalendar events={snapshot.calendar} tasks={snapshot.tasks} onPickDate={setDate} />
          )}
          {["Aufgaben", "Kalender", "Umfragen", "Pinnwand"].includes(tab) && (
            <form className="workspace-form" onSubmit={create}>
              <label>
                {tab === "Umfragen" ? "Frage" : "Titel"}
                <input
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    tab === "Aufgaben" ? "z. B. Präsentation vorbereiten" : "Titel eingeben"
                  }
                />
              </label>
              {(tab === "Kalender" || tab === "Aufgaben") && (
                <label>
                  {tab === "Kalender" ? "Termin" : "Fällig am (optional)"}
                  <input
                    type="datetime-local"
                    required={tab === "Kalender"}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
              )}
              {(tab === "Umfragen" || tab === "Pinnwand") && (
                <label>
                  {tab === "Umfragen" ? "Antworten, eine pro Zeile" : "Beitrag"}
                  <textarea
                    required
                    maxLength={1200}
                    value={detail}
                    onChange={(e) => setDetail(e.target.value)}
                  />
                </label>
              )}
              <button type="submit" disabled={busy}>
                <Plus size={16} /> Hinzufügen
              </button>
            </form>
          )}
          {tab === "Aufgaben" &&
            snapshot.tasks.map((task) => (
              <div className="workspace-item" key={task.id}>
                <label className="workspace-check">
                  <input
                    type="checkbox"
                    checked={task.done}
                    disabled={busy}
                    onChange={() =>
                      void publish({ kind: "task-done", id: task.id, done: !task.done })
                    }
                  />
                  <strong>{task.title}</strong>
                </label>
                {task.due && <small>{formatDate(task.due)}</small>}
              </div>
            ))}
          {tab === "Umfragen" &&
            snapshot.polls.map((poll) => (
              <div className="workspace-item" key={poll.id}>
                <strong>{poll.title}</strong>
                {poll.options.map((option, index) => (
                  <button
                    type="button"
                    key={index}
                    className="workspace-option"
                    aria-pressed={poll.votes.get(userId) === index}
                    disabled={busy}
                    onClick={() => void publish({ kind: "vote", id: poll.id, option: index })}
                  >
                    {option}
                    <span>{[...poll.votes.values()].filter((v) => v === index).length}</span>
                  </button>
                ))}
              </div>
            ))}
          {tab === "Pinnwand" &&
            snapshot.posts
              .slice()
              .reverse()
              .map((post) => (
                <div className="workspace-item" key={post.id}>
                  <strong>{post.title}</strong>
                  <p>{post.body}</p>
                </div>
              ))}
          {tab === "Angeheftet" &&
            (snapshot.pins.length ? (
              snapshot.pins.map((pin) => (
                <div className="workspace-item" key={pin.id}>
                  <strong>{pin.author}</strong>
                  <p>{pin.excerpt}</p>
                  <button
                    type="button"
                    className="workspace-option"
                    onClick={() => void publish({ kind: "pin", ...pin, active: false })}
                    disabled={busy}
                  >
                    Lösen
                  </button>
                </div>
              ))
            ) : (
              <p>Noch keine angehefteten Nachrichten.</p>
            ))}
          {tab === "Medien" && (
            <div className="workspace-media">
              {(media.length ? media : messages.filter((m) => m.attachment_url)).map((m) => (
                <a key={m.id} href={m.attachment_url!} target="_blank" rel="noreferrer">
                  {m.attachment_type?.startsWith("image/") ? (
                    <span className="workspace-media-image">
                      <Image src={m.attachment_url!} alt="" width={140} height={90} unoptimized />
                    </span>
                  ) : (
                    <span className="workspace-media-icon">
                      <ClipboardList size={24} />
                    </span>
                  )}
                  {m.attachment_name || "Anhang"}
                </a>
              ))}
            </div>
          )}
          {tab === "Medien" && mediaNext && (
            <button
              className="workspace-option"
              disabled={mediaBusy}
              onClick={() => void moreMedia()}
            >
              Weitere Medien laden
            </button>
          )}
          {tab === "Medien" && !media.length && !messages.some((m) => m.attachment_url) && (
            <p>Noch keine Medien in den geladenen Nachrichten.</p>
          )}
          {tab === "Status" && (
            <>
              <p>Dein Status für diese Gruppe</p>
              {statuses.map((status) => (
                <button
                  className="workspace-option"
                  key={status}
                  aria-pressed={snapshot.statuses.get(userId) === status}
                  disabled={busy}
                  onClick={() => void publish({ kind: "status", status })}
                >
                  {statusLabels[status]}
                </button>
              ))}
              {snapshot.statuses.size > 0 && (
                <div className="workspace-item">
                  <strong>Aktuelle Gruppenstatus</strong>
                  {[...snapshot.statuses].map(([id, status]) => (
                    <small key={id}>
                      {id === userId ? "Du" : memberNames[id] || "Mitglied"} ·{" "}
                      {statusLabels[status as keyof typeof statusLabels] || status}
                    </small>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
