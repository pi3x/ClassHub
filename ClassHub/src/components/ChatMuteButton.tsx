"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { isChatMuted, setChatMuted } from "@/lib/chat-notification-preferences";

export default function ChatMuteButton({ tag }: { tag: string }) {
  const [muted, setMuted] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setReady(false);
    setError("");
    isChatMuted(tag)
      .then((value) => {
        if (active) {
          setMuted(value);
          setReady(true);
        }
      })
      .catch(() => {
        if (active) setError("Einstellung nicht verfügbar.");
      });
    return () => {
      active = false;
    };
  }, [tag]);

  async function toggle() {
    setReady(false);
    try {
      await setChatMuted(tag, !muted);
      setMuted(!muted);
      setError("");
    } catch {
      setError("Einstellung konnte nicht gespeichert werden.");
    } finally {
      setReady(true);
    }
  }

  const label = muted
    ? "Benachrichtigungen für diesen Chat einschalten"
    : "Diesen Chat stummschalten";
  return (
    <div className="chat-mute-control">
      <button
        type="button"
        className={`chat-mute-button ${muted ? "is-muted" : ""}`}
        onClick={() => void toggle()}
        disabled={!ready}
        aria-pressed={muted}
        aria-label={label}
        title={label}
      >
        {muted ? <BellOff size={19} aria-hidden="true" /> : <Bell size={19} aria-hidden="true" />}
      </button>
      {error && <span role="status">{error}</span>}
    </div>
  );
}
