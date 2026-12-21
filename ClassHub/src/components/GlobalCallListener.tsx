"use client";

import { useCallback, useEffect, useState } from "react";
import PrivateCallWindow from "@/components/PrivateCallWindow";
import GroupCallWindow from "@/components/GroupCallWindow";
import { Phone, Video } from "lucide-react";

type PrivateIncoming = {
  kind: "private";
  id: string;
  conversation_id: string;
  caller_id: string;
  callee_id: string;
  call_type: "audio" | "video";
  status: "ringing" | "accepted";
  created_at: string;
  expires_at: string;
};
type GroupIncoming = {
  kind: "group";
  id: string;
  group_id: string;
  caller_id: string;
  call_type: "audio" | "video";
  status: "ringing";
  created_at: string;
  expires_at: string;
  group_name: string;
  caller_name: string;
};
type IncomingCall = PrivateIncoming | GroupIncoming;

export default function GlobalCallListener() {
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [activePrivate, setActivePrivate] = useState<PrivateIncoming | null>(null);
  const [activeGroup, setActiveGroup] = useState<{
    groupId: string;
    callId: string;
    callType: "audio" | "video";
    role: "caller" | "callee";
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCalls = useCallback(async () => {
    try {
      const [privateResponse, groupResponse] = await Promise.all([
        fetch("/api/private/calls", { cache: "no-store" }),
        fetch("/api/group-calls/incoming", { cache: "no-store" }),
      ]);
      const [privateData, groupData] = await Promise.all([
        privateResponse.ok ? privateResponse.json() : Promise.resolve({ calls: [] }),
        groupResponse.ok ? groupResponse.json() : Promise.resolve({ calls: [] }),
      ]);
      const privateCall = (privateData.calls ?? []).find(
        (item: PrivateIncoming) =>
          item.status === "ringing" && new Date(item.expires_at).getTime() > Date.now(),
      );
      const groupCall = (groupData.calls ?? []).find(
        (item: GroupIncoming) =>
          item.status === "ringing" && new Date(item.expires_at).getTime() > Date.now(),
      );
      const next: IncomingCall | null =
        [
          ...(privateCall ? [{ ...privateCall, kind: "private" as const }] : []),
          ...(groupCall ? [{ ...groupCall, kind: "group" as const }] : []),
        ].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())[0] ??
        null;
      setIncomingCall((current) =>
        activePrivate || activeGroup || current?.id === next?.id ? current : next,
      );
    } catch (error) {
      console.error("Incoming calls:", error);
    }
  }, [activePrivate, activeGroup]);

  useEffect(() => {
    void loadCalls();
    const interval = window.setInterval(() => void loadCalls(), 2500);
    return () => window.clearInterval(interval);
  }, [loadCalls]);

  async function respond(action: "accept" | "reject") {
    if (!incomingCall || busy) return;
    setBusy(true);
    try {
      const url =
        incomingCall.kind === "private"
          ? `/api/private/conversations/${incomingCall.conversation_id}/calls/${incomingCall.id}`
          : `/api/groups/${incomingCall.group_id}/calls/${incomingCall.id}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Anruf konnte nicht bearbeitet werden.");
      if (action === "accept") {
        if (incomingCall.kind === "private")
          setActivePrivate({ ...incomingCall, status: "accepted" });
        else
          setActiveGroup({
            groupId: incomingCall.group_id,
            callId: incomingCall.id,
            callType: incomingCall.call_type,
            role: "callee",
          });
      }
      setIncomingCall(null);
    } catch (error) {
      console.error("Call response:", error);
      await loadCalls();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {incomingCall && !activePrivate && !activeGroup && (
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
              {incomingCall.kind === "group"
                ? incomingCall.group_name
                : incomingCall.call_type === "video"
                  ? "Videoanruf"
                  : "Sprachanruf"}
            </h2>
            <p className="global-call-description">
              {incomingCall.kind === "group"
                ? `${incomingCall.caller_name} startet einen Gruppenanruf.`
                : "Jemand ruft dich über ClassHub an."}
            </p>
            <div className="global-call-actions">
              <button
                type="button"
                className="global-call-reject"
                onClick={() => void respond("reject")}
                disabled={busy}
              >
                Ablehnen
              </button>
              <button
                type="button"
                className="global-call-accept"
                onClick={() => void respond("accept")}
                disabled={busy}
              >
                {busy ? "Bitte warten ..." : "Annehmen"}
              </button>
            </div>
          </section>
        </div>
      )}
      {activePrivate && (
        <PrivateCallWindow
          conversationId={activePrivate.conversation_id}
          callId={activePrivate.id}
          callType={activePrivate.call_type}
          role="callee"
          onClose={() => setActivePrivate(null)}
        />
      )}
      {activeGroup && <GroupCallWindow {...activeGroup} onClose={() => setActiveGroup(null)} />}
    </>
  );
}
