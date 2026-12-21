"use client";

import Image from "next/image";
import { useEffect, useState, type ChangeEvent } from "react";
import { Copy, Pencil, Send, X } from "lucide-react";
import { groupTone } from "@/components/GroupMark";
import { BannerArtwork } from "@/components/SpaceArtwork";

type ProfileModalProps = {
  username: string;
  initialDescription: string;
  initialAvatarUrl: string | null;
  role: string | null;
  isOwnProfile?: boolean;
  isOnline?: boolean;
  privateCode?: string | null;
};

function getRoleName(role: string | null) {
  switch (role) {
    case "owner":
      return "Owner";
    case "admin":
      return "Admin";
    case "member":
      return "Member";
    default:
      return "Keine Gruppe ausgewählt";
  }
}

export default function ProfileModal({
  username,
  initialDescription,
  initialAvatarUrl,
  role,
  isOwnProfile = true,
  isOnline = false,
  privateCode = null,
}: ProfileModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [description, setDescription] = useState(initialDescription);
  const [avatarUrl, setAvatarUrl] = useState(initialAvatarUrl);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [contactStatus, setContactStatus] = useState("");
  const [sendingRequest, setSendingRequest] = useState(false);

  useEffect(() => {
    if (!avatarFile) {
      setPreviewUrl(null);
      return;
    }

    const url = URL.createObjectURL(avatarFile);
    setPreviewUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [avatarFile]);

  function openProfile() {
    // Gespeicherte lokale Änderungen nicht mit alten Props überschreiben.
    setAvatarFile(null);
    setError("");
    setContactStatus("");
    setIsOpen(true);
  }

  function closeProfile() {
    if (saving) return;
    setIsOpen(false);
    setAvatarFile(null);
    setError("");
  }

  function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

    if (!allowedTypes.includes(file.type)) {
      setError("Bitte wähle ein JPG-, PNG- oder WEBP-Bild aus.");
      event.target.value = "";
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setError("Das Bild darf maximal 2 MB groß sein.");
      event.target.value = "";
      return;
    }

    setError("");
    setAvatarFile(file);
  }

  async function saveProfile() {
    if (!isOwnProfile) return;

    setSaving(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("description", description);

      if (avatarFile) {
        formData.append("avatar", avatarFile);
      }

      const response = await fetch("/api/profile", {
        method: "POST",
        body: formData,
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Speichern fehlgeschlagen.");
      }

      setDescription(result.description ?? "");
      setAvatarUrl(result.avatar_url ?? avatarUrl);
      setAvatarFile(null);
      setIsOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dein Profil konnte nicht gespeichert werden.");
    } finally {
      setSaving(false);
    }
  }

  const displayedAvatar = previewUrl || avatarUrl;
  const title = isOwnProfile ? "Dein Profil" : "Profil ansehen";

  async function sendContactRequest() {
    if (!privateCode || sendingRequest) return;
    setSendingRequest(true);
    setContactStatus("");
    try {
      const response = await fetch("/api/private/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: privateCode }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Anfrage konnte nicht gesendet werden.");
      setContactStatus("Kontaktanfrage gesendet.");
    } catch (error) {
      setContactStatus(
        error instanceof Error ? error.message : "Anfrage konnte nicht gesendet werden.",
      );
    } finally {
      setSendingRequest(false);
    }
  }

  async function copyPrivateCode() {
    if (!privateCode) return;
    try {
      await navigator.clipboard.writeText(privateCode);
      setContactStatus("Code kopiert.");
    } catch {
      setContactStatus("Code konnte nicht kopiert werden.");
    }
  }

  return (
    <>
      <button
        type="button"
        className={isOwnProfile ? "sidebar-user profile-trigger" : "member-profile-trigger"}
        onClick={openProfile}
        aria-label={`${username}s Profil öffnen`}
      >
        {displayedAvatar ? (
          <Image
            className="message-avatar profile-trigger-avatar"
            src={displayedAvatar}
            alt=""
            width={40}
            height={40}
            unoptimized
          />
        ) : (
          <span className="message-avatar">{username.slice(0, 1).toUpperCase()}</span>
        )}

        <span className="sidebar-user-name">
          <strong>{username}</strong>
          <span>{isOwnProfile ? "Dein Profil" : isOnline ? "Online" : "Offline"}</span>
        </span>

        {!isOwnProfile && (
          <span
            className={`profile-online-dot ${isOnline ? "online" : "offline"}`}
            aria-label={isOnline ? "Online" : "Offline"}
          />
        )}

        {isOwnProfile && (
          <span className="profile-trigger-icon">
            <Pencil size={14} aria-hidden="true" />
          </span>
        )}
      </button>

      {isOpen && (
        <div
          className="profile-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeProfile();
            }
          }}
        >
          <section
            className="profile-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-modal-title"
          >
            <div className="profile-modal-header">
              <div>
                <span className="profile-modal-eyebrow">CLASSHUB PROFIL</span>
                <h2 id="profile-modal-title">{title}</h2>
              </div>

              <button
                type="button"
                className="profile-close-button"
                onClick={closeProfile}
                disabled={saving}
                aria-label="Profil schließen"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="profile-banner" data-tone={groupTone(username)}>
              <BannerArtwork seed={username} />
            </div>
            <div className="profile-avatar-section">
              {isOwnProfile ? (
                <label className="profile-avatar-upload">
                  {displayedAvatar ? (
                    <Image
                      src={displayedAvatar}
                      alt="Dein Profilbild"
                      width={96}
                      height={96}
                      unoptimized
                    />
                  ) : (
                    <span>{username.slice(0, 1).toUpperCase()}</span>
                  )}

                  <span className="profile-avatar-edit">
                    <Pencil size={16} aria-hidden="true" />
                  </span>

                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAvatarChange}
                    hidden
                  />
                </label>
              ) : displayedAvatar ? (
                <Image
                  className="profile-view-avatar"
                  src={displayedAvatar}
                  alt={`Profilbild von ${username}`}
                  width={96}
                  height={96}
                  unoptimized
                />
              ) : (
                <div className="profile-view-avatar profile-view-avatar-fallback">
                  {username.slice(0, 1).toUpperCase()}
                </div>
              )}

              <div className="profile-avatar-info">
                <strong>{username}</strong>
                <span>{isOwnProfile ? "Dein persönliches Profil" : "Mitglied von ClassHub"}</span>
                {isOwnProfile && <small>JPG, PNG oder WEBP · maximal 2 MB</small>}
              </div>
            </div>

            <div className="profile-field">
              <label>Benutzername</label>
              <div className="profile-readonly-field">{username}</div>
            </div>

            {privateCode && (
              <div className="profile-field profile-contact-code">
                <label>Persönlicher Kontaktcode</label>
                <div className="profile-code-row">
                  <strong>{privateCode}</strong>
                  <button
                    type="button"
                    onClick={() => void copyPrivateCode()}
                    aria-label="Kontaktcode kopieren"
                  >
                    <Copy size={16} aria-hidden="true" />
                  </button>
                </div>
                {!isOwnProfile && (
                  <button
                    type="button"
                    className="profile-request-button"
                    disabled={sendingRequest}
                    onClick={() => void sendContactRequest()}
                  >
                    <Send size={16} aria-hidden="true" />{" "}
                    {sendingRequest ? "Wird gesendet …" : "Kontaktanfrage senden"}
                  </button>
                )}
                {contactStatus && <span role="status">{contactStatus}</span>}
              </div>
            )}

            <div className="profile-field">
              <label>{isOwnProfile ? "Deine Beschreibung" : "Beschreibung"}</label>

              {isOwnProfile ? (
                <>
                  <textarea
                    value={description}
                    onChange={(event) => setDescription(event.target.value.slice(0, 300))}
                    placeholder="Schreib etwas über dich ..."
                    maxLength={300}
                    rows={4}
                  />

                  <div className="profile-character-count">{description.length}/300</div>
                </>
              ) : (
                <div className="profile-readonly-field profile-description-view">
                  {description.trim() || "Dieses Mitglied hat noch keine Beschreibung."}
                </div>
              )}
            </div>

            <div className="profile-field">
              <label>Rolle in der aktuellen Gruppe</label>
              <div className="profile-role-field">
                <span className={`profile-role-dot ${role || "none"}`} />
                <strong>{getRoleName(role)}</strong>
              </div>
            </div>

            {!isOwnProfile && (
              <div className="profile-field">
                <label>Online-Status</label>
                <div className="profile-role-field">
                  <span className={`profile-online-dot ${isOnline ? "online" : "offline"}`} />
                  <strong>{isOnline ? "Online" : "Offline"}</strong>
                </div>
              </div>
            )}

            {error && <div className="profile-error">{error}</div>}

            <div className="profile-modal-actions">
              <button
                type="button"
                className="profile-cancel-button"
                onClick={closeProfile}
                disabled={saving}
              >
                {isOwnProfile ? "Abbrechen" : "Schließen"}
              </button>

              {isOwnProfile && (
                <button
                  type="button"
                  className="profile-save-button"
                  onClick={saveProfile}
                  disabled={saving}
                >
                  {saving ? "Wird gespeichert ..." : "Änderungen speichern"}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
