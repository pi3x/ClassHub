"use client";

import { useState } from "react";
import GroupSettingsModal from "@/components/GroupSettingsModal";
import CopyGroupCode from "@/components/CopyGroupCode";
import GroupAppearanceEditor from "@/components/GroupAppearanceEditor";
import type { GroupAppearance } from "@/lib/group-appearance";

type Member = {
  group_id: string;
  user_id: string;
  role: string;
  profiles: { username: string } | { username: string }[] | null;
};

type Props = {
  groupId: string;
  groupName: string;
  joinCode: string;
  role: string;
  currentUserId: string;
  members: Member[];
  onGroupUpdated: (name: string, joinCode?: string) => void;
  appearance?: GroupAppearance;
  onAppearanceSaved: (appearance: GroupAppearance) => void;
};

function memberName(member: Member) {
  const profile = Array.isArray(member.profiles) ? member.profiles[0] : member.profiles;
  return profile?.username ?? "Unbekannt";
}

export default function GroupManagementPanel(props: Props) {
  const { groupId, groupName, joinCode, role, currentUserId, members, onGroupUpdated } = props;
  const [successorId, setSuccessorId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const isOwner = role === "owner";
  const isAdmin = role === "admin";
  const admins = members.filter(
    (member) => member.role === "admin" && member.user_id !== currentUserId,
  );

  async function perform(path: string, method: string, body?: Record<string, string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Die Aktion ist fehlgeschlagen.");
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verbindung fehlgeschlagen.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(targetUserId: string, nextRole: string) {
    if (
      !window.confirm(
        nextRole === "admin"
          ? "Dieses Mitglied zum Admin ernennen?"
          : "Adminrechte dieses Mitglieds entfernen?",
      )
    )
      return;
    const result = await perform("/api/groups/" + groupId + "/members", "PATCH", {
      targetUserId,
      role: nextRole,
    });
    if (result) window.location.reload();
  }

  async function removeMember(targetUserId: string, name: string) {
    if (!window.confirm(name + " wirklich aus der Gruppe entfernen?")) return;
    const result = await perform("/api/groups/" + groupId + "/members", "DELETE", { targetUserId });
    if (result) window.location.reload();
  }

  async function regenerateCode() {
    if (
      !window.confirm(
        "Einen neuen Beitrittscode erstellen? Der bisherige Code funktioniert danach nicht mehr.",
      )
    )
      return;
    const result = await perform("/api/groups/" + groupId + "/join-code", "POST");
    if (result) {
      onGroupUpdated(groupName, result.join_code);
      setNotice("Der Beitrittscode wurde erneuert.");
    }
  }

  async function leaveGroup() {
    if (isOwner && !successorId) {
      setError("Wähle zuerst einen bestehenden Admin als Nachfolger.");
      return;
    }
    const confirmation = isOwner
      ? "Gruppe verlassen und die Owner-Rolle an den ausgewählten Admin übertragen?"
      : "Diese Gruppe wirklich verlassen?";
    if (!window.confirm(confirmation)) return;
    const result = await perform(
      "/api/groups/" + groupId + "/leave",
      "POST",
      isOwner ? { successorUserId: successorId } : {},
    );
    if (result) window.location.assign("/hub");
  }

  async function deleteGroup() {
    const confirmation = window.prompt(
      'Zum endgültigen Löschen bitte den Gruppennamen "' + groupName + '" eingeben.',
    );
    if (confirmation !== groupName) {
      if (confirmation !== null) setError("Der Gruppenname stimmt nicht überein.");
      return;
    }
    const result = await perform("/api/groups/" + groupId, "DELETE");
    if (result) window.location.assign("/hub");
  }

  return (
    <section className="group-management">
      <div className="group-management-heading">
        <strong>GRUPPENVERWALTUNG</strong>
        <div className="group-management-heading-actions">
          <span className={"group-role-badge role-" + role}>
            {isOwner ? "Owner" : isAdmin ? "Admin" : "Mitglied"}
          </span>
          {(isOwner || isAdmin) && (
            <GroupSettingsModal groupId={groupId} groupName={groupName} role={role} />
          )}
        </div>
      </div>

      {(isOwner || isAdmin) && (
        <>
          <GroupAppearanceEditor
            key={groupId}
            groupId={groupId}
            appearance={props.appearance}
            onSaved={props.onAppearanceSaved}
          />
          <div className="group-code-management">
            <span>Beitrittscode</span>
            <CopyGroupCode code={joinCode} />
            <button type="button" onClick={regenerateCode} disabled={busy}>
              Neuen Code erstellen
            </button>
          </div>
        </>
      )}

      {error && (
        <p className="group-management-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="group-management-notice" role="status">
          {notice}
        </p>
      )}

      {(isOwner || isAdmin) && (
        <details className="group-settings-section">
          <summary>Mitglieder &amp; Rollen</summary>
          <div className="group-member-controls">
            {members
              .filter((member) => member.user_id !== currentUserId)
              .map((member) => (
                <div className="group-member-control" key={member.user_id}>
                  <span>{memberName(member)}</span>
                  <small>
                    {member.role === "owner"
                      ? "Owner"
                      : member.role === "admin"
                        ? "Admin"
                        : "Mitglied"}
                  </small>
                  {isOwner && member.role !== "owner" && (
                    <select
                      aria-label={"Rolle von " + memberName(member)}
                      value={member.role}
                      disabled={busy}
                      onChange={(event) => changeRole(member.user_id, event.target.value)}
                    >
                      <option value="member">Mitglied</option>
                      <option value="admin">Admin</option>
                    </select>
                  )}
                  {member.role !== "owner" && (
                    <button
                      type="button"
                      className="group-remove-button"
                      disabled={busy}
                      onClick={() => removeMember(member.user_id, memberName(member))}
                    >
                      Entfernen
                    </button>
                  )}
                </div>
              ))}
          </div>
          {isOwner && (
            <div className="group-owner-transfer">
              <label htmlFor={"successor-" + groupId}>Nachfolger beim Verlassen</label>
              <select
                id={"successor-" + groupId}
                value={successorId}
                onChange={(event) => setSuccessorId(event.target.value)}
              >
                <option value="">Admin auswählen …</option>
                {admins.map((admin) => (
                  <option key={admin.user_id} value={admin.user_id}>
                    {memberName(admin)}
                  </option>
                ))}
              </select>
              {admins.length === 0 && (
                <small>Es gibt noch keinen Admin. Ernenne zuerst ein Mitglied zum Admin.</small>
              )}
            </div>
          )}
        </details>
      )}

      <div className="group-management-actions">
        <button type="button" className="group-leave-button" disabled={busy} onClick={leaveGroup}>
          Gruppe verlassen
        </button>
        {isOwner && (
          <button
            type="button"
            className="group-delete-button"
            disabled={busy}
            onClick={deleteGroup}
          >
            Gruppe endgültig löschen
          </button>
        )}
      </div>
    </section>
  );
}
