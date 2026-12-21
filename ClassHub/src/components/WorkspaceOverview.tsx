import { ArrowUpRight, MessagesSquare, Sparkles } from "lucide-react";
import Link from "next/link";
import GroupMark, { groupTone } from "@/components/GroupMark";

type Props = {
  username: string;
  groups: { id: string; name: string; role: string }[];
  onSelectGroup: (id: string) => void;
};

export default function WorkspaceOverview({ username, groups, onSelectGroup }: Props) {
  return (
    <section className="workspace-overview" aria-label="Arbeitsbereich Übersicht">
      <div className="overview-hero">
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
            <button type="button" className="overview-group" key={group.id} data-tone={groupTone(group.id)} onClick={() => onSelectGroup(group.id)}>
              <span className="overview-card-top"><GroupMark id={group.id} /><ArrowUpRight size={17} aria-hidden="true" /></span>
              <strong>{group.name}</strong>
              <span>{group.role === "owner" ? "Owner" : group.role === "admin" ? "Admin" : "Mitglied"} · Gruppenchat</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="overview-empty">Du hast noch keine Gruppen. Über „Gruppe hinzufügen“ kannst du eine erstellen oder einem Code beitreten.</p>
      )}
    </section>
  );
}
