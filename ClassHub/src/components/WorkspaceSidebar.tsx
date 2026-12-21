"use client";

import Image from "next/image";
import { LayoutGrid, Plus, Star } from "lucide-react";
import LogoutButton from "@/components/LogoutButton";
import ProfileModal from "@/components/ProfileModal";
import PushNotificationToggle from "@/components/PushNotificationToggle";
import GroupMark from "@/components/GroupMark";
import UnifiedContactsManager from "@/components/UnifiedContactsManager";
import { isAfterClear } from "@/components/ClearChatControl";
import type { PrivateOverview } from "@/components/PrivateMessagesWorkspace";
import type { GroupAppearance } from "@/lib/group-appearance";

type SidebarGroup = { id: string; name: string; join_code: string; role: string };
type Props = {
  groups: SidebarGroup[];
  selectedGroup: SidebarGroup | undefined;
  selectedId: string;
  selectedPrivateId: string;
  selectGroup: (id: string) => void;
  selectContact: (id: string) => void;
  onClose: () => void;
  favorites: string[];
  appearances: Record<string, GroupAppearance>;
  unreadCount: (id: string) => number;
  privateOverview: PrivateOverview | null;
  privateSeen: Record<string, string>;
  clearedChats: Record<string, string>;
  currentUserId: string;
  contactsError: boolean;
  refreshContacts: () => Promise<void>;
  createGroup: (formData: FormData) => void | Promise<void>;
  joinGroup: (formData: FormData) => void | Promise<void>;
  username: string;
  initialDescription: string;
  initialAvatarUrl: string | null;
};

export default function WorkspaceSidebar({
  groups,
  selectedGroup,
  selectedId,
  selectedPrivateId,
  selectGroup,
  selectContact,
  onClose,
  favorites,
  appearances,
  unreadCount,
  privateOverview,
  privateSeen,
  clearedChats,
  currentUserId,
  contactsError,
  refreshContacts,
  createGroup,
  joinGroup,
  username,
  initialDescription,
  initialAvatarUrl,
}: Props) {
  return (
    <aside className="chat-sidebar" aria-label="Chats und Kontakte">
      <button type="button" className="chat-panel-close" onClick={onClose}>
        Schließen
      </button>
      <div className="chat-logo">
        <div className="brand">
          <Image
            className="brand-lockup"
            src="/brand/lockup-dark.svg"
            alt="ClassHub"
            width={167}
            height={41}
            priority
          />
        </div>
      </div>

      <button
        type="button"
        className={`group-item overview-nav ${!selectedGroup && !selectedPrivateId ? "active" : ""}`}
        onClick={() => selectGroup("")}
        aria-current={!selectedGroup && !selectedPrivateId ? "page" : undefined}
      >
        <span className="group-avatar">
          <LayoutGrid size={18} aria-hidden="true" />
        </span>
        <span>Übersicht</span>
      </button>
      <div id="unified-groups-heading" className="sidebar-heading">
        GRUPPEN
      </div>

      <div className="group-list">
        {groups.map((group) => (
          <button
            key={group.id}
            className={`group-item ${selectedId === group.id ? "active" : ""}`}
            onClick={() => selectGroup(group.id)}
            title={group.name}
          >
            <GroupMark id={group.id} appearance={appearances[group.id]} />
            <span>{group.name}</span>
            {favorites.includes(group.id) && (
              <Star size={13} aria-label="Favorit" fill="currentColor" />
            )}
            {unreadCount(group.id) > 0 && (
              <span className="workspace-badge">{unreadCount(group.id)}</span>
            )}
          </button>
        ))}
      </div>

      <div id="unified-contacts-heading" className="sidebar-heading unified-contacts-heading">
        KONTAKTE <span>{privateOverview?.contacts.length ?? 0}</span>
      </div>
      <div className="group-list unified-contact-list">
        {privateOverview?.contacts
          .sort(
            (a, b) =>
              (b.lastMessage?.createdAt ?? "").localeCompare(a.lastMessage?.createdAt ?? "") ||
              a.username.localeCompare(b.username),
          )
          .map((contact) => {
            const last =
              contact.lastMessage &&
              isAfterClear(
                contact.lastMessage.createdAt,
                clearedChats[`private:${contact.conversationId}`],
              )
                ? contact.lastMessage
                : null;
            const unread =
              !!last &&
              last.senderId !== currentUserId &&
              last.createdAt > (privateSeen[contact.conversationId] ?? "") &&
              selectedPrivateId !== contact.conversationId;
            const preview = last
              ? last.type === "audio"
                ? "Sprachnachricht"
                : last.body || "Anhang"
              : "Chat starten";
            return (
              <button
                type="button"
                key={contact.conversationId}
                className={`group-item unified-contact-row ${selectedPrivateId === contact.conversationId ? "active" : ""}`}
                onClick={() => selectContact(contact.conversationId)}
                aria-current={selectedPrivateId === contact.conversationId ? "page" : undefined}
              >
                <span className="unified-avatar">
                  {contact.avatarUrl ? (
                    <Image src={contact.avatarUrl} alt="" width={36} height={36} unoptimized />
                  ) : (
                    contact.username.slice(0, 1).toUpperCase()
                  )}
                </span>
                <span className="unified-row-copy">
                  <strong>{contact.username}</strong>
                  <small>{preview}</small>
                </span>
                {unread && (
                  <span className="unified-unread-dot" aria-label="Ungelesene Nachricht" />
                )}
              </button>
            );
          })}
        {contactsError && (
          <p className="unified-sidebar-note">Kontakte konnten gerade nicht geladen werden.</p>
        )}
        {!contactsError && privateOverview && !privateOverview.contacts.length && (
          <p className="unified-sidebar-note">Noch keine Kontakte.</p>
        )}
      </div>
      <UnifiedContactsManager
        code={privateOverview?.privateCode ?? ""}
        requests={privateOverview?.incomingRequests ?? []}
        onChanged={refreshContacts}
        onOpen={selectContact}
      />

      <details className="group-actions-disclosure">
        <summary>
          <Plus size={17} aria-hidden="true" /> Gruppe hinzufügen
        </summary>
        <div className="sidebar-heading">GRUPPE ERSTELLEN</div>

        <form action={createGroup} className="sidebar-form">
          <input name="name" placeholder="Gruppenname" minLength={2} maxLength={40} required />
          <button type="submit">
            <Plus size={18} aria-hidden="true" /> Erstellen
          </button>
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
      </details>

      <div className="sidebar-bottom">
        <ProfileModal
          username={username}
          initialDescription={initialDescription}
          initialAvatarUrl={initialAvatarUrl}
          role={selectedGroup?.role ?? null}
        />
        <div className="device-push-setting">
          <span>Push auf diesem Gerät</span>
          <PushNotificationToggle />
        </div>
        <LogoutButton />
      </div>
    </aside>
  );
}
