"use client";

import { useCallback, useEffect, useState } from "react";
import PrivateCallWindow from "@/components/PrivateCallWindow";
import { Phone, Video } from "lucide-react";

type IncomingCall = {
  id: string;
  conversation_id: string;
  caller_id: string;
  callee_id: string;
  call_type: "audio" | "video";
  status: "ringing" | "accepted";
  created_at: string;
  expires_at: string;
};

export default function GlobalCallListener() {
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [activeCall, setActiveCall] = useState<IncomingCall | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCalls = useCallback(async () => {
    try {
      const response = await fetch("/api/private/calls", {
        cache: "no-store",
      });

      if (!response.ok) return;

      const data = await response.json();

      const call = (data.calls ?? []).find(
        (item: IncomingCall) =>
          item.status === "ringing" &&
          new Date(item.expires_at).getTime() > Date.now(),
      );

      setIncomingCall((current) => {
        if (activeCall || current?.id === call?.id) return current;
        return call ?? null;
      });
    } catch (error) {
      console.error("Incoming calls:", error);
    }
  }, [activeCall]);

  useEffect(() => {
    void loadCalls();

    const interval = window.setInterval(() => {
      void loadCalls();
    }, 2500);

    return () => window.clearInterval(interval);
  }, [loadCalls]);

  async function acceptCall() {
    if (!incomingCall || busy) return;

    setBusy(true);

    try {
      const response = await fetch(
        `/api/private/conversations/${incomingCall.conversation_id}/calls/${incomingCall.id}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "accept" }),
        },
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Anruf konnte nicht angenommen werden.");
      }

      setActiveCall({
        ...incomingCall,
        status: "accepted",
      });
      setIncomingCall(null);
    } catch (error) {
      console.error("Accept call:", error);
      await loadCalls();
    } finally {
      setBusy(false);
    }
  }

  async function rejectCall() {
    if (!incomingCall || busy) return;

    setBusy(true);

    try {
      const response = await fetch(
        `/api/private/conversations/${incomingCall.conversation_id}/calls/${incomingCall.id}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "reject" }),
        },
      );

      if (!response.ok) {
        throw new Error("Anruf konnte nicht abgelehnt werden.");
      }

      setIncomingCall(null);
    } catch (error) {
      console.error("Reject call:", error);
      await loadCalls();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {incomingCall && !activeCall && (
        <div className="global-call-backdrop">
          <section
            className="global-call-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="incoming-call-title"
          >
            <div className="global-call-icon">
              {incomingCall.call_type === "video" ? <Video size={28} /> : <Phone size={28} />}
            </div>

            <p className="global-call-eyebrow">EINGEHENDER ANRUF</p>

            <h2 id="incoming-call-title">
              {incomingCall.call_type === "video"
                ? "Videoanruf"
                : "Sprachanruf"}
            </h2>

            <p className="global-call-description">
              Jemand ruft dich über ClassHub an.
            </p>

            <div className="global-call-actions">
              <button
                type="button"
                className="global-call-reject"
                onClick={() => void rejectCall()}
                disabled={busy}
              >
                Ablehnen
              </button>

              <button
                type="button"
                className="global-call-accept"
                onClick={() => void acceptCall()}
                disabled={busy}
              >
                {busy ? "Bitte warten ..." : "Annehmen"}
              </button>
            </div>
          </section>
        </div>
      )}

      {activeCall && (
        <PrivateCallWindow
          conversationId={activeCall.conversation_id}
          callId={activeCall.id}
          callType={activeCall.call_type}
          role="callee"
          onClose={() => setActiveCall(null)}
        />
      )}
    </>
  );
}
