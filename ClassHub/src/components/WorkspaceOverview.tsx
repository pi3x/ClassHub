"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, MessagesSquare, Sparkles } from "lucide-react";
import Link from "next/link";
import GroupMark, { groupTone } from "@/components/GroupMark";
import { BannerArtwork, OverviewArtwork } from "@/components/SpaceArtwork";
import { appearanceStyle, type GroupAppearance } from "@/lib/group-appearance";

type Props = {
  username: string;
  appearances: Record<string, GroupAppearance>;
  groups: { id: string; name: string; role: string }[];
  onSelectGroup: (id: string) => void;
  onSelectMessage: (id: string, messageId?: string) => void;
  summaries: Record<string, { id: string; user_id: string; body: string; created_at: string }[]>;
  seen: Record<string, string>;
  currentUserId: string;
};

export default function WorkspaceOverview({ username, groups, onSelectGroup, onSelectMessage, summaries, seen, currentUserId, appearances }: Props) {
  const [contacts, setContacts] = useState<{ conversationId: string; username: string }[]>([]);
  const [contactsError, setContactsError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/private/overview", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Kontakte nicht verfügbar");
        const data = await response.json();
        if (!controller.signal.aborted) setContacts(data.contacts ?? []);
      })
      .catch(() => { if (!controller.signal.aborted) setContactsError(true); });
    return () => controller.abort();
  }, []);

  return (
    <section className="workspace-overview" aria-label="Arbeitsbereich Übersicht">
      <div className="overview-hero">
        <OverviewArtwork />
        <div className="overview-kicker"><Sparkles size={15} aria-hidden="true" /> Dein Arbeitsbereich</div>
        <h1>Hallo, {username}.</h1>
        <p>Deine Gruppen und Gespräche an einem Ort.</p>
        <Link href="/private" prefetch={false} className="overview-private-link">
          <MessagesSquare size={18} aria-hidden="true" /> Private Nachrichten <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <div className="overview-section-heading">
        <div><span className="overview-label">ARBEITSBEREICH</span><h2>Deine Gruppen</h2></div>
        <span className="overview-count">{groups.length}</span>
      </div>
      {groups.length ? (
        <div className="overview-grid">
          {groups.map((group) => (
            <button type="button" className="overview-group" key={group.id} data-tone={groupTone(group.id)} style={appearanceStyle(appearances[group.id])} onClick={() => onSelectGroup(group.id)}>
              <span className="overview-group-art" aria-hidden="true"><BannerArtwork seed={group.id} pattern={appearances[group.id]?.pattern} /></span>
              <span className="overview-card-top"><GroupMark id={group.id} appearance={appearances[group.id]} /><ArrowUpRight size={17} aria-hidden="true" /></span>
              <strong>{group.name}</strong>
              {(summaries[group.id] ?? []).filter((m) => m.user_id !== currentUserId && m.created_at > (seen[group.id] || "")).length > 0 && <small className="overview-unread">{(summaries[group.id] ?? []).filter((m) => m.user_id !== currentUserId && m.created_at > (seen[group.id] || "")).length} ungelesen</small>}
              <span>{group.role === "owner" ? "Owner" : group.role === "admin" ? "Admin" : "Mitglied"} · Gruppenchat</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="overview-empty">Du hast noch keine Gruppen. Über „Gruppe hinzufügen“ kannst du eine erstellen oder einem Code beitreten.</p>
      )}
      <div className="overview-section-heading">
        <div><span className="overview-label">AKTUELL</span><h2>Letzte Gruppenaktivität</h2></div>
      </div>
      <div className="overview-activity">
        {groups.flatMap((g) => (summaries[g.id] ?? []).slice(0, 3).map((m) => ({ ...m, group: g })))
          .sort((a,b) => b.created_at.localeCompare(a.created_at)).slice(0, 6)
          .map((m) => <button type="button" key={m.id} onClick={() => onSelectMessage(m.group.id, m.id)}>
            <strong>{m.group.name}</strong><span>{m.body || "Anhang"}</span><small>{new Date(m.created_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</small>
          </button>)}
      </div>
      <div className="overview-section-heading">
        <div><span className="overview-label">DIREKTKONTAKTE</span><h2>Private Nachrichten</h2></div>
        <Link href="/private" prefetch={false} className="overview-all-contacts">Alle Kontakte <ArrowUpRight size={15} aria-hidden="true" /></Link>
      </div>
      {contactsError ? <p className="overview-empty">Kontakte konnten gerade nicht geladen werden.</p> : contacts.length ? (
        <div className="overview-grid">
          {contacts.map((contact) => (
            <Link key={contact.conversationId} href={`/private?conversationId=${encodeURIComponent(contact.conversationId)}`} prefetch={false} className="overview-contact">
              <span className="message-avatar">{contact.username.slice(0, 1).toUpperCase()}</span>
              <strong>{contact.username}</strong><ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          ))}
        </div>
      ) : <p className="overview-empty">Deine privaten Kontakte erscheinen hier, sobald eine Anfrage angenommen wurde.</p>}
    </section>
  );
}
