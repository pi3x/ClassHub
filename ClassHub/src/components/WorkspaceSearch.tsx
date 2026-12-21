"use client";

import { useEffect, useState } from "react";
import { Search, X, Bookmark, Hash, MessagesSquare, SlidersHorizontal, CheckCheck } from "lucide-react";
import { readLocal, writeLocal, type SavedMessage } from "@/lib/personal-workspace";
import { emptySearchFilters, hasSearchFilters, searchParams, type SearchFilters } from "@/lib/search-filters";

type Group = { id: string; name: string };
type Result = { groupId: string; id: string; body: string; created_at: string; attachment_name?: string | null };
type Contact = { conversationId: string; username: string };

async function mapInBatches<T, R>(items: T[], work: (item: T) => Promise<R>) {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += 6) {
    results.push(...await Promise.all(items.slice(i, i + 6).map(work)));
  }
  return results;
}

export default function WorkspaceSearch({ mode, groups, saved, summaries, username, currentUserId, onClose, onSelect, onSelectContact, onOpenContacts }: {
  mode: "search" | "saved" | "notifications"; groups: Group[]; saved: SavedMessage[];
  summaries: Record<string, { id: string; user_id: string; body: string; created_at: string; reply_to_me?: boolean }[]>;
  onSelectContact: (id: string) => void; onOpenContacts: () => void;
  username: string; currentUserId: string; onClose: () => void; onSelect: (groupId: string, messageId?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<SearchFilters>(emptySearchFilters);
  const [results, setResults] = useState<Result[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [privateResults, setPrivateResults] = useState<{ conversationId: string; username: string; body: string; id: string; attachment_name?: string | null }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  useEffect(() => {
    if (mode !== "search") return;
    const controller = new AbortController();
    fetch("/api/private/overview", { cache: "no-store", signal: controller.signal }).then(async (r) => {
      if (!r.ok) return;
      const data = await r.json();
      if (!controller.signal.aborted) setContacts(data.contacts ?? []);
    }).catch(() => {});
    return () => controller.abort();
  }, [mode]);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim() && !hasSearchFilters(filters)) return;
    if (filters.from && filters.to && filters.from > filters.to) {
      setError("Das Enddatum muss nach dem Startdatum liegen."); return;
    }
    setBusy(true); setError(""); setSearched(true); setResults([]); setPrivateResults([]);
    try {
      const params = searchParams(query, filters).toString();
      const groupResults = await mapInBatches(groups, async (group) => {
        const response = await fetch(`/api/groups/${group.id}/messages?${params}`, { cache: "no-store" });
        if (!response.ok) throw new Error("Suche konnte nicht abgeschlossen werden.");
        const data = await response.json();
        return (data.messages ?? []).map((m: Result) => ({ ...m, groupId: group.id })) as Result[];
      });
      setResults(groupResults.flat().sort((a,b) => b.created_at.localeCompare(a.created_at)));
      const privateMatches = await mapInBatches(contacts, async (contact) => {
        const response = await fetch(`/api/private/conversations/${contact.conversationId}/messages?${params}`, { cache: "no-store" });
        if (!response.ok) return [];
        const data = await response.json();
        return (data.messages ?? []).map((m: { id: string; body: string; attachment_name?: string | null }) => ({ ...contact, ...m }));
      });
      setPrivateResults(privateMatches.flat());
    } catch (err) { setError(err instanceof Error ? err.message : "Suche fehlgeschlagen."); }
    finally { setBusy(false); }
  }

  return <div className="workspace-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="workspace-dialog" role="dialog" aria-modal="true" aria-label="Arbeitsbereich">
      <header><div><span className="workspace-eyebrow">ClassHub</span><h2>{mode === "search" ? "Globale Suche" : mode === "saved" ? "Gespeicherte Nachrichten" : "Benachrichtigungscenter"}</h2></div>
        <button type="button" className="workspace-icon" onClick={onClose} aria-label="Schließen"><X size={20} /></button></header>
      <div className="workspace-content">
        {mode === "search" && <>
          <form onSubmit={search}>
            <div className="workspace-search-form"><Search size={18} /><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Gruppen und Nachrichten suchen …" maxLength={100} /><button disabled={busy || (!query.trim() && !hasSearchFilters(filters))}>{busy ? "Sucht …" : "Suchen"}</button></div>
            <details className="search-filters"><summary><SlidersHorizontal size={16} /> Suchfilter</summary>
              <div>
                <label>Person<input value={filters.author} maxLength={24} placeholder="Benutzername" onChange={(e) => setFilters({ ...filters, author: e.target.value })} /></label>
                <label>Ab<input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label>
                <label>Bis<input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label>
                <label>Inhalt<select value={filters.kind} onChange={(e) => setFilters({ ...filters, kind: e.target.value as SearchFilters["kind"] })}>
                  <option value="all">Alles</option><option value="files">Dateien</option><option value="images">Bilder</option><option value="audio">Audio</option>
                </select></label>
                <button type="button" onClick={() => setFilters(emptySearchFilters)}>Filter zurücksetzen</button>
              </div>
            </details>
          </form>
          {groups.filter((g) => query.trim() && g.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map((g) => <button className="workspace-option" key={g.id} onClick={() => onSelect(g.id)}><Hash size={16} /> {g.name}</button>)}
          {results.map((r) => <button className="workspace-result" key={r.id} onClick={() => onSelect(r.groupId, r.id)}><strong>{groups.find((g) => g.id === r.groupId)?.name}</strong><span>{r.body || r.attachment_name || "Anhang"}</span><small>{new Date(r.created_at).toLocaleString("de-DE")}</small></button>)}
          {privateResults.map((r) => <button type="button" className="workspace-result" key={r.id} onClick={() => onSelectContact(r.conversationId)}><strong><MessagesSquare size={15} /> {r.username}</strong><span>{r.body || r.attachment_name || "Anhang"}</span></button>)}
          {searched && !busy && !results.length && !privateResults.length && <p>Keine Nachrichten gefunden.</p>}
        </>}
        {mode === "saved" && (saved.length ? saved.map((m) => <button className="workspace-result" key={m.id} onClick={() => onSelect(m.groupId, m.id)}><strong><Bookmark size={15} /> {m.author}</strong><span>{m.body || "Anhang"}</span><small>{groups.find((g) => g.id === m.groupId)?.name}</small></button>) : <p>Speichere Nachrichten über das Lesezeichen im Chat.</p>)}
        {mode === "notifications" && <NotificationItems onOpenContacts={onOpenContacts} groups={groups} summaries={summaries} username={username} currentUserId={currentUserId} onSelect={onSelect} />}
        {error && <p role="alert" className="workspace-error">{error}</p>}
      </div>
    </section>
  </div>;
}

function NotificationItems({ groups, summaries, username, currentUserId, onSelect, onOpenContacts }: {
  groups: Group[]; summaries: Record<string, { id: string; user_id: string; body: string; created_at: string; reply_to_me?: boolean }[]>;
  onOpenContacts: () => void;
  username: string; currentUserId: string; onSelect: (id: string, messageId?: string) => void;
}) {
  const [requests, setRequests] = useState<{ id: string; username: string }[]>([]);
  const [read, setRead] = useState<string[]>([]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  useEffect(() => {
    setRead(readLocal(`notifications-read:${currentUserId}`, []));
    fetch("/api/private/overview", { cache: "no-store" }).then((r) => r.json()).then((data) => setRequests(data.incomingRequests ?? [])).catch(() => {});
  }, [currentUserId]);
  const items = groups.flatMap((g) => (summaries[g.id] ?? []).filter((m) =>
    m.user_id !== currentUserId && (m.reply_to_me || m.body?.toLocaleLowerCase().includes("@" + username.toLocaleLowerCase()))
  ).map((m) => ({ ...m, group: g }))).sort((a,b) => b.created_at.localeCompare(a.created_at));
  function mark(ids: string[]) {
    const next = [...new Set([...read, ...ids])];
    setRead(next); writeLocal(`notifications-read:${currentUserId}`, next);
  }
  return <>
    <div className="notification-controls">
      <button className="workspace-option" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(!unreadOnly)}>{unreadOnly ? "Nur ungelesen" : "Alle anzeigen"}</button>
      <button className="workspace-option" onClick={() => mark(items.map((m) => m.id))}><CheckCheck size={16} /> Gelesen markieren</button>
    </div>
    <h3>Antworten und Erwähnungen</h3>
    {items.filter((m) => !unreadOnly || !read.includes(m.id)).map((m) => <button className={`workspace-result ${read.includes(m.id) ? "" : "notification-unread"}`} key={m.id} onClick={() => { mark([m.id]); onSelect(m.group.id, m.id); }}>
      <strong>{m.group.name} · {m.reply_to_me ? "Antwort" : "Erwähnung"}</strong><span>{m.body || "Anhang"}</span><small>{new Date(m.created_at).toLocaleString("de-DE")}</small>
    </button>)}
    {!items.some((m) => !unreadOnly || !read.includes(m.id)) && <p>Keine passenden Benachrichtigungen in den letzten Nachrichten.</p>}
    <h3>Kontaktanfragen</h3>{requests.length ? requests.map((r) => <button type="button" className="workspace-result" onClick={onOpenContacts} key={r.id}><strong>{r.username}</strong><span>Kontaktanfrage ansehen</span></button>) : <p>Keine offenen Kontaktanfragen.</p>}
  </>;
}
