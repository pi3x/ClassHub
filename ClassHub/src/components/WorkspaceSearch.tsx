"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, X, Bookmark, Hash, MessagesSquare } from "lucide-react";
import type { SavedMessage } from "@/lib/personal-workspace";

type Group = { id: string; name: string };
type Result = { groupId: string; id: string; body: string; created_at: string };
type Contact = { conversationId: string; username: string };

export default function WorkspaceSearch({ mode, groups, saved, summaries, username, currentUserId, onClose, onSelect }: {
  mode: "search" | "saved" | "notifications"; groups: Group[]; saved: SavedMessage[];
  summaries: Record<string, { id: string; user_id: string; body: string; created_at: string; reply_to_me?: boolean }[]>; username: string; currentUserId: string;
  onClose: () => void; onSelect: (groupId: string, messageId?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [privateResults, setPrivateResults] = useState<{ conversationId: string; username: string; body: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/private/overview", { cache: "no-store" }).then(async (r) => {
      if (!r.ok) return;
      const data = await r.json();
      if (!cancelled) setContacts(data.contacts ?? []);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const term = query.trim();
    if (!term) return;
    setBusy(true); setError(""); setSearched(true);
    try {
      const groupResults = await Promise.all(groups.map(async (group) => {
        const response = await fetch(`/api/groups/${group.id}/messages?search=${encodeURIComponent(term)}`, { cache: "no-store" });
        if (!response.ok) throw new Error("Suche konnte nicht abgeschlossen werden.");
        const data = await response.json();
        return (data.messages ?? []).map((m: Result) => ({ ...m, groupId: group.id })) as Result[];
      }));
      setResults(groupResults.flat().sort((a,b) => b.created_at.localeCompare(a.created_at)));
      const privateMatches = await Promise.all(contacts.map(async (contact) => {
        const response = await fetch(`/api/private/conversations/${contact.conversationId}/messages`, { cache: "no-store" });
        if (!response.ok) return [];
        const data = await response.json();
        return (data.messages ?? []).filter((m: { body: string }) => m.body?.toLocaleLowerCase().includes(term.toLocaleLowerCase()))
          .map((m: { body: string }) => ({ ...contact, body: m.body }));
      }));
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
          <form className="workspace-search-form" onSubmit={search}><Search size={18} /><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Gruppen und Nachrichten suchen …" maxLength={100} /><button disabled={busy || !query.trim()}>Suchen</button></form>
          {groups.filter((g) => query.trim() && g.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map((g) => <button className="workspace-option" key={g.id} onClick={() => onSelect(g.id)}><Hash size={16} /> {g.name}</button>)}
          {results.map((r) => <button className="workspace-result" key={r.id} onClick={() => onSelect(r.groupId, r.id)}><strong>{groups.find((g) => g.id === r.groupId)?.name}</strong><span>{r.body}</span></button>)}
          {privateResults.map((r, i) => <Link className="workspace-result" key={i} href={`/private?conversationId=${encodeURIComponent(r.conversationId)}`}><strong><MessagesSquare size={15} /> {r.username}</strong><span>{r.body}</span></Link>)}
          {searched && !busy && !results.length && !privateResults.length && <p>Keine Nachrichten gefunden.</p>}
        </>}
        {mode === "saved" && (saved.length ? saved.map((m) => <button className="workspace-result" key={m.id} onClick={() => onSelect(m.groupId, m.id)}><strong><Bookmark size={15} /> {m.author}</strong><span>{m.body || "Anhang"}</span><small>{groups.find((g) => g.id === m.groupId)?.name}</small></button>) : <p>Speichere Nachrichten über das Lesezeichen im Chat.</p>)}
        {mode === "notifications" && <NotificationItems groups={groups} summaries={summaries} username={username} currentUserId={currentUserId} onSelect={onSelect} />}
        {error && <p role="alert" className="workspace-error">{error}</p>}
      </div>
    </section>
  </div>;
}

function NotificationItems({ groups, summaries, username, currentUserId, onSelect }: { groups: Group[]; summaries: Record<string, { id: string; user_id: string; body: string; created_at: string; reply_to_me?: boolean }[]>; username: string; currentUserId: string; onSelect: (id: string, messageId?: string) => void }) {
  const [requests, setRequests] = useState<{ id: string; username: string }[]>([]);
  useEffect(() => {
    fetch("/api/private/overview", { cache: "no-store" }).then((r) => r.json()).then((data) => setRequests(data.incomingRequests ?? [])).catch(() => {});
  }, []);
  const mentions = groups.flatMap((g) => (summaries[g.id] ?? []).filter((m) => m.user_id !== currentUserId && m.body?.toLocaleLowerCase().includes("@" + username.toLocaleLowerCase())).map((m) => ({ ...m, group: g }))).sort((a,b) => b.created_at.localeCompare(a.created_at));
  const replies = groups.flatMap((g) => (summaries[g.id] ?? []).filter((m) => m.user_id !== currentUserId && m.reply_to_me).map((m) => ({ ...m, group: g }))).sort((a,b) => b.created_at.localeCompare(a.created_at));
  return <><h3>Antworten auf dich</h3>{replies.length ? replies.map((m) => <button className="workspace-result" key={m.id} onClick={() => onSelect(m.group.id, m.id)}><strong>{m.group.name}</strong><span>{m.body || "Anhang"}</span></button>) : <p>Keine Antworten in den letzten Nachrichten.</p>}
    <h3>Erwähnungen</h3>{mentions.length ? mentions.map((m) => <button className="workspace-result" key={m.id} onClick={() => onSelect(m.group.id, m.id)}><strong>{m.group.name}</strong><span>{m.body}</span></button>) : <p>Keine neuen Erwähnungen in den letzten Nachrichten.</p>}
    <h3>Kontaktanfragen</h3>{requests.length ? requests.map((r) => <Link className="workspace-result" href="/private" key={r.id}><strong>{r.username}</strong><span>Kontaktanfrage ansehen</span></Link>) : <p>Keine offenen Kontaktanfragen.</p>}
    <h3>Gruppen</h3>{groups.map((g) => <button className="workspace-option" key={g.id} onClick={() => onSelect(g.id)}><Hash size={16} /> {g.name}</button>)}</>;
}
