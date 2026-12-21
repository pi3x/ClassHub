"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";

type Props = {
  groupId: string;
  callId: string;
  callType: "audio" | "video";
  role: "caller" | "callee";
  onClose: () => void;
};
type PeerEntry = { peer: RTCPeerConnection; stream: MediaStream };

export default function GroupCallWindow({ groupId, callId, callType, role, onClose }: Props) {
  const localVideo = useRef<HTMLVideoElement>(null);
  const localStream = useRef<MediaStream | null>(null);
  const peers = useRef<Map<string, PeerEntry>>(new Map());
  const cursor = useRef<{ created_at: string; id: string } | null>(null);
  const processing = useRef(false);
  const offeredTo = useRef<Set<string>>(new Set());
  const pendingCandidates = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const closed = useRef(false);
  const [remoteStreams, setRemoteStreams] = useState<{ id: string; stream: MediaStream }[]>([]);
  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(false);
  const [camera, setCamera] = useState(callType === "video");
  const [error, setError] = useState("");
  const base = `/api/groups/${groupId}/calls/${callId}`;

  const signal = useCallback(
    async (
      recipientId: string,
      signalType: "offer" | "answer" | "ice_candidate",
      payload: RTCSessionDescriptionInit | RTCIceCandidateInit,
    ) => {
      const response = await fetch(`${base}/signals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipientId, signalType, payload }),
      });
      if (!response.ok) throw new Error("Gruppenanruf-Signal konnte nicht gesendet werden.");
    },
    [base],
  );

  const makePeer = useCallback(
    (remoteId: string) => {
      const existing = peers.current.get(remoteId);
      if (existing) return existing.peer;
      const peer = new RTCPeerConnection({
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
        ],
      });
      const stream = new MediaStream();
      const entry = { peer, stream };
      peers.current.set(remoteId, entry);
      localStream.current
        ?.getTracks()
        .forEach((track) => peer.addTrack(track, localStream.current!));
      peer.ontrack = (event) => {
        const incoming = event.streams[0];
        (incoming?.getTracks() ?? [event.track]).forEach((track) => {
          if (!stream.getTracks().some((item) => item.id === track.id)) stream.addTrack(track);
        });
        setRemoteStreams(Array.from(peers.current, ([id, item]) => ({ id, stream: item.stream })));
      };
      peer.onicecandidate = (event) => {
        if (event.candidate)
          void signal(remoteId, "ice_candidate", event.candidate.toJSON()).catch(setError);
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "failed" || peer.connectionState === "closed") {
          peer.close();
          peers.current.delete(remoteId);
          setRemoteStreams(
            Array.from(peers.current, ([id, item]) => ({ id, stream: item.stream })),
          );
        }
      };
      return peer;
    },
    [signal],
  );

  const start = useCallback(async () => {
    if (started || closed.current) return;
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === "video",
      });
      if (closed.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      localStream.current = media;
      if (localVideo.current) localVideo.current.srcObject = media;
      setStarted(true);
      const response = await fetch(base, { cache: "no-store" });
      const data = await response.json();
      const accepted = (data.participants ?? []).filter(
        (p: { user_id: string; status: string }) =>
          p.status === "accepted" && p.user_id !== data.currentUserId,
      );
      if (role === "caller") {
        for (const p of accepted) {
          offeredTo.current.add(p.user_id);
          const peer = makePeer(p.user_id);
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          await signal(p.user_id, "offer", offer);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Medien konnten nicht gestartet werden.");
      await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "end" }),
      }).catch(() => undefined);
    }
  }, [started, callType, base, role, makePeer, signal]);

  const finish = useCallback(
    async (notify = true) => {
      if (closed.current) return;
      closed.current = true;
      localStream.current?.getTracks().forEach((t) => t.stop());
      peers.current.forEach((p) => p.peer.close());
      peers.current.clear();
      if (notify)
        await fetch(base, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "end" }),
        }).catch(() => undefined);
      onClose();
    },
    [base, onClose],
  );

  useEffect(() => {
    if (!started) return;
    let alive = true;
    const poll = async () => {
      if (!alive || processing.current || closed.current) return;
      processing.current = true;
      try {
        const c = cursor.current;
        const params = new URLSearchParams();
        if (c) {
          params.set("after", c.created_at);
          params.set("afterId", c.id);
        }
        const response = await fetch(`${base}/signals?${params}`, { cache: "no-store" });
        if (!response.ok) throw new Error("Signale konnten nicht geladen werden.");
        const data = await response.json();
        for (const item of data.signals ?? []) {
          cursor.current = { created_at: item.created_at, id: item.id };
          const peer = makePeer(item.sender_id);
          if (item.signal_type === "offer" && role === "callee" && !peer.remoteDescription) {
            await peer.setRemoteDescription(item.payload);
            for (const candidate of pendingCandidates.current.get(item.sender_id) ?? [])
              await peer.addIceCandidate(candidate);
            pendingCandidates.current.delete(item.sender_id);
            const answer = await peer.createAnswer();
            await peer.setLocalDescription(answer);
            await signal(item.sender_id, "answer", answer);
          } else if (
            item.signal_type === "answer" &&
            role === "caller" &&
            !peer.remoteDescription
          ) {
            await peer.setRemoteDescription(item.payload);
            for (const candidate of pendingCandidates.current.get(item.sender_id) ?? [])
              await peer.addIceCandidate(candidate);
            pendingCandidates.current.delete(item.sender_id);
          } else if (item.signal_type === "ice_candidate") {
            if (peer.remoteDescription) {
              try {
                await peer.addIceCandidate(item.payload);
              } catch {
                /* ungültiger ICE-Kandidat */
              }
            } else {
              const queue = pendingCandidates.current.get(item.sender_id) ?? [];
              queue.push(item.payload);
              pendingCandidates.current.set(item.sender_id, queue);
            }
          }
        }
        const statusResponse = await fetch(base, { cache: "no-store" });
        if (statusResponse.ok) {
          const statusData = await statusResponse.json();
          if (statusData.call?.status === "ended") finish(false);
          if (role === "caller") {
            for (const participant of statusData.participants ?? []) {
              if (
                participant.status !== "accepted" ||
                participant.user_id === statusData.currentUserId ||
                offeredTo.current.has(participant.user_id)
              )
                continue;
              offeredTo.current.add(participant.user_id);
              const peer = makePeer(participant.user_id);
              const offer = await peer.createOffer();
              await peer.setLocalDescription(offer);
              await signal(participant.user_id, "offer", offer);
            }
          }
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Verbindung unterbrochen.");
      } finally {
        processing.current = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 900);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [started, base, role, makePeer, signal, finish]);

  return (
    <div className="private-call-backdrop">
      <section
        className="private-call-window"
        role="dialog"
        aria-modal="true"
        aria-label="Gruppenanruf"
      >
        <header className="private-call-topbar">
          <div>
            <strong>{callType === "video" ? "Gruppen-Videoanruf" : "Gruppen-Sprachanruf"}</strong>
            <span>{remoteStreams.length} weitere Teilnehmer verbunden</span>
          </div>
        </header>
        <div className="private-call-stage">
          {callType === "video" ? (
            <div className="group-call-grid">
              {remoteStreams.map((item) => (
                <video
                  key={item.id}
                  autoPlay
                  playsInline
                  ref={(node) => {
                    if (node && node.srcObject !== item.stream) node.srcObject = item.stream;
                  }}
                />
              ))}
              <video ref={localVideo} autoPlay muted playsInline />
            </div>
          ) : (
            <div className="private-call-audio-stage">
              <p>ClassHub-Gruppenanruf</p>
              <p>{remoteStreams.length} Teilnehmer verbunden</p>
              {remoteStreams.map((item) => (
                <audio
                  key={item.id}
                  autoPlay
                  ref={(node) => {
                    if (node && node.srcObject !== item.stream) node.srcObject = item.stream;
                  }}
                />
              ))}
            </div>
          )}
          {error && <p className="private-call-error">{error}</p>}
        </div>
        <footer className="private-call-controls private-call-discord-controls">
          {!started ? (
            <button className="private-call-start" onClick={() => void start()}>
              {role === "caller" ? "Anruf starten" : "Audio und Video aktivieren"}
            </button>
          ) : (
            <>
              <button
                className={`private-call-icon-button${muted ? " is-active" : ""}`}
                onClick={() => {
                  const t = localStream.current?.getAudioTracks()[0];
                  if (t) {
                    t.enabled = !t.enabled;
                    setMuted(!t.enabled);
                  }
                }}
                aria-label="Mikrofon umschalten"
              >
                {muted ? <MicOff /> : <Mic />}
              </button>
              {callType === "video" && (
                <button
                  className={`private-call-icon-button${!camera ? " is-active" : ""}`}
                  onClick={() => {
                    const t = localStream.current?.getVideoTracks()[0];
                    if (t) {
                      t.enabled = !t.enabled;
                      setCamera(t.enabled);
                    }
                  }}
                  aria-label="Kamera umschalten"
                >
                  {camera ? <Video /> : <VideoOff />}
                </button>
              )}
            </>
          )}
          <button
            className="private-call-hangup private-call-icon-button private-call-hangup-button"
            onClick={() => void finish()}
            aria-label="Anruf beenden"
          >
            <PhoneOff />
          </button>
        </footer>
      </section>
    </div>
  );
}
