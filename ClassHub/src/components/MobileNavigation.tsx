"use client";

import Link from "next/link";
import { LayoutGrid, MessagesSquare, Users, Bell } from "lucide-react";

type Props = {
  active: "overview" | "groups" | "private";
  onOverview?: () => void;
  onGroups?: () => void;
  onPrivate?: () => void;
  onActivity?: () => void;
};

export default function MobileNavigation({ active, onOverview, onGroups, onPrivate, onActivity }: Props) {
  return (
    <nav className="mobile-bottom-nav" aria-label="Hauptnavigation">
      {onOverview ? (
        <button type="button" aria-current={active === "overview" ? "page" : undefined} onClick={onOverview}>
          <LayoutGrid size={21} /><span>Übersicht</span>
        </button>
      ) : (
        <Link href="/hub" prefetch={false}><LayoutGrid size={21} /><span>Übersicht</span></Link>
      )}
      {onGroups ? (
        <button type="button" aria-current={active === "groups" ? "page" : undefined} onClick={onGroups}>
          <Users size={21} /><span>Chats</span>
        </button>
      ) : (
        <Link href="/hub?panel=groups" prefetch={false}><Users size={21} /><span>Chats</span></Link>
      )}
      {onPrivate ? (
        <button type="button" aria-current={active === "private" ? "page" : undefined} onClick={onPrivate}>
          <MessagesSquare size={21} /><span>Kontakte</span>
        </button>
      ) : (
        <Link href="/private" prefetch={false} aria-current={active === "private" ? "page" : undefined}>
          <MessagesSquare size={21} /><span>Kontakte</span>
        </Link>
      )}
      {onActivity ? (
        <button type="button" onClick={onActivity}><Bell size={21} /><span>Aktivität</span></button>
      ) : (
        <Link href="/hub?panel=notifications" prefetch={false}><Bell size={21} /><span>Aktivität</span></Link>
      )}
    </nav>
  );
}
