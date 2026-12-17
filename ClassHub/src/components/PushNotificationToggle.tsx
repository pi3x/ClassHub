"use client";

import { useEffect, useState } from "react";

function decodeBase64Url(value: string) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);

  for (let index = 0; index < raw.length; index++) {
    output[index] = raw.charCodeAt(index);
  }

  return output;
}

function isIosDevice() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

function isStandaloneApp() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export default function PushNotificationToggle() {
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const available =
      "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

    setSupported(available);

    if (!available) return;

    navigator.serviceWorker
      .register("/sw.js")
      .then(async (registration) => {
        const subscription = await registration.pushManager.getSubscription();
        setEnabled(Boolean(subscription));
      })
      .catch(() => {
        setMessage("Push-Dienst konnte nicht gestartet werden.");
      });
  }, []);

  async function togglePush() {
    if (!supported || busy) return;

    if (isIosDevice() && !isStandaloneApp()) {
      setMessage("Auf iPhone und iPad: ClassHub zuerst über „Zum Home-Bildschirm“ installieren.");
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      const existing = await registration.pushManager.getSubscription();

      if (existing) {
        await fetch("/api/push/subscriptions", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: existing.endpoint }),
        });
        await existing.unsubscribe();
        setEnabled(false);
        setMessage("Push-Benachrichtigungen ausgeschaltet.");
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setMessage("Benachrichtigungen wurden nicht erlaubt.");
        return;
      }

      const keyResponse = await fetch("/api/push/public-key", { cache: "no-store" });
      const keyData = await keyResponse.json();

      if (!keyResponse.ok || !keyData.publicKey) {
        throw new Error(keyData.error || "Push ist noch nicht konfiguriert.");
      }

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeBase64Url(keyData.publicKey),
      });

      const saveResponse = await fetch("/api/push/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      const saveData = await saveResponse.json();

      if (!saveResponse.ok) {
        await subscription.unsubscribe();
        throw new Error(saveData.error || "Abonnement konnte nicht gespeichert werden.");
      }

      setEnabled(true);
      setMessage("Push-Benachrichtigungen sind aktiviert.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Push konnte nicht aktiviert werden.");
    } finally {
      setBusy(false);
    }
  }

  if (!supported) {
    return (
      <div className="push-toggle-wrap">
        <button
          type="button"
          className="push-toggle-button"
          disabled
          aria-label="Push-Benachrichtigungen werden von diesem Browser nicht unterstützt"
          title="Push wird von diesem Browser nicht unterstützt"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
            <path d="M10 21h4" />
          </svg>
        </button>
      </div>
    );
  }

  return (
    <div className="push-toggle-wrap">
      <button
        type="button"
        className={`push-toggle-button ${enabled ? "is-enabled" : "is-muted"}`}
        onClick={togglePush}
        disabled={busy}
        aria-pressed={enabled}
        aria-label={
          enabled ? "Push-Benachrichtigungen ausschalten" : "Push-Benachrichtigungen einschalten"
        }
        title={
          enabled ? "Push-Benachrichtigungen ausschalten" : "Push-Benachrichtigungen einschalten"
        }
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
          {!enabled && <path className="push-toggle-muted-slash" d="M19 5L5 19" />}
        </svg>
        {enabled && <span className="push-toggle-indicator" />}
      </button>
      {message && (
        <span className="push-toggle-status" role="status">
          {message}
        </span>
      )}
    </div>
  );
}
