"use client";

import { useState } from "react";
import { Settings, X } from "lucide-react";

type Props = {
  groupId: string;
  groupName: string;
  role: string;
};

export default function GroupSettingsModal({ groupId, groupName, role }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState(groupName);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Owner hat automatisch alle Admin-Rechte.
  const canManage = role === "owner" || role === "admin";

  if (!canManage) return null;

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedName = name.trim();

    if (trimmedName.length < 2 || trimmedName.length > 40) {
      setError("Der Name muss zwischen 2 und 40 Zeichen lang sein.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch(`/api/groups/${groupId}/settings`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: trimmedName }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Die Gruppe konnte nicht umbenannt werden.");
        return;
      }

      // Die Serverdaten neu laden, damit der Name überall aktuell ist.
      window.location.reload();
    } catch {
      setError("Verbindung fehlgeschlagen. Bitte versuche es erneut.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="group-settings-trigger"
        onClick={() => {
          setName(groupName);
          setError("");
          setIsOpen(true);
        }}
        title="Gruppen-Einstellungen"
        aria-label="Gruppen-Einstellungen öffnen"
      >
        <Settings size={19} aria-hidden="true" />
      </button>

      {isOpen && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (!loading) setIsOpen(false);
          }}
        >
          <div
            className="modal-card group-settings-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2>Gruppen-Einstellungen</h2>
                <p>Verwalte die grundlegenden Einstellungen deiner Gruppe.</p>
              </div>

              <button
                type="button"
                className="modal-close"
                onClick={() => setIsOpen(false)}
                disabled={loading}
                aria-label="Schließen"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave}>
              <label htmlFor="group-name">Gruppenname</label>

              <input
                id="group-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={40}
                minLength={2}
                required
                autoFocus
              />

              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setIsOpen(false)}
                  disabled={loading}
                >
                  Abbrechen
                </button>

                <button type="submit" className="primary-button" disabled={loading}>
                  {loading ? "Speichert ..." : "Änderungen speichern"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
