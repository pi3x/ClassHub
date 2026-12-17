
"use client";

import { useState } from "react";

type Props = {
  groupId: string;
  groupName: string;
  role: string;
};

export default function GroupSettingsModal({
  groupId,
  groupName,
  role,
}: Props) {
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
      const response = await fetch(
        `/api/groups/${groupId}/settings`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ name: trimmedName }),
        }
      );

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
        <svg
          viewBox="0 0 24 24"
          width="19"
          height="19"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="3" />
          <path d="m19.4 15 .1.1a1.8 1.8 0 0 1-2.5 2.5l-.1-.1a1.8 1.8 0 0 0-3 .8v.2a1.8 1.8 0 0 1-3.6 0v-.2a1.8 1.8 0 0 0-3-.8l-.1.1a1.8 1.8 0 0 1-2.5-2.5l.1-.1a1.8 1.8 0 0 0-.8-3h-.2a1.8 1.8 0 0 1 0-3.6h.2a1.8 1.8 0 0 0 .8-3l-.1-.1a1.8 1.8 0 0 1 2.5-2.5l.1.1a1.8 1.8 0 0 0 3-.8v-.2a1.8 1.8 0 0 1 3.6 0v.2a1.8 1.8 0 0 0 3 .8l.1-.1a1.8 1.8 0 0 1 2.5 2.5l-.1.1a1.8 1.8 0 0 0 .8 3h.2a1.8 1.8 0 0 1 0 3.6h-.2a1.8 1.8 0 0 0-.8 3Z" />
        </svg>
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
                ×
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

                <button
                  type="submit"
                  className="primary-button"
                  disabled={loading}
                >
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
