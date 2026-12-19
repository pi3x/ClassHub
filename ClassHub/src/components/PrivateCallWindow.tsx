"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Phone, PhoneOff, Mic, MicOff, Video, VideoOff, Play } from "lucide-react";

type PrivateCallWindowProps = {
  conversationId: string;
  callId: string;
  callType: "audio" | "video";
  role: "caller" | "callee";
  onClose: () => void;
};

export default function PrivateCallWindow({
  conversationId,
  callId,
  callType,
  role,
  onClose,
}: PrivateCallWindowProps) {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const startedRef = useRef(false);
  const closedRef = useRef(false);
  const cursorRef = useRef<{ createdAt: string; id: string } | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  const [started, setStarted] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(callType === "video");
  const [error, setError] = useState("");

  const apiUrl = `/api/private/conversations/${conversationId}/calls/${callId}`;

  const stopMedia = useCallback(() => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    remoteStreamRef.current?.getTracks().forEach((track) => track.stop());

    localStreamRef.current = null;
    remoteStreamRef.current = null;

    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;

    peerRef.current?.close();
    peerRef.current = null;
  }, []);

  const sendSignal = useCallback(
    async (
      signalType: "offer" | "answer" | "ice_candidate",
      payload: RTCSessionDescriptionInit | RTCIceCandidateInit,
    ) => {
      const response = await fetch(`${apiUrl}/signals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signalType, payload }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Signal konnte nicht gesendet werden.");
      }
    },
    [apiUrl],
  );

  const flushCandidates = useCallback(async () => {
    const peer = peerRef.current;
    if (!peer?.remoteDescription) return;

    const candidates = pendingCandidatesRef.current.splice(0);

    for (const candidate of candidates) {
      await peer.addIceCandidate(new RTCIceCandidate(candidate));
    }
  }, []);

  const startMedia = useCallback(async () => {
    if (startedRef.current || closedRef.current) return;

    startedRef.current = true;
    setConnecting(true);
    setError("");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === "video",
      });

      if (closedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      localStreamRef.current = stream;

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      if (callType === "video" && remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      }

      if (callType === "audio" && remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
      }

      const peer = new RTCPeerConnection({
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
        ],
      });

      peerRef.current = peer;

      stream.getTracks().forEach((track) => {
        peer.addTrack(track, stream);
      });

      peer.ontrack = (event) => {
        const incomingStream = event.streams[0];

        if (incomingStream) {
          incomingStream.getTracks().forEach((track) => {
            if (
              !remoteStream.getTracks().some((item) => item.id === track.id)
            ) {
              remoteStream.addTrack(track);
            }
          });
        } else if (
          !remoteStream.getTracks().some(
            (item) => item.id === event.track.id,
          )
        ) {
          remoteStream.addTrack(event.track);
        }

        if (callType === "audio" && remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteStream;
        }

        setConnected(true);
      };

      peer.onicecandidate = (event) => {
        if (event.candidate) {
          void sendSignal("ice_candidate", event.candidate.toJSON()).catch(
            (signalError) => {
              console.error("ICE candidate:", signalError);
            },
          );
        }
      };

      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") {
          setConnected(true);
          setConnecting(false);
        } else if (
          peer.connectionState === "failed" ||
          peer.connectionState === "disconnected"
        ) {
          setConnected(false);
          setError("Die Verbindung wurde unterbrochen.");
        }
      };

      setStarted(true);
    } catch (mediaError) {
      startedRef.current = false;
      setConnecting(false);
      setConnected(false);
      stopMedia();

      const message =
        mediaError instanceof DOMException &&
        mediaError.name === "NotAllowedError"
          ? "Kamera- oder Mikrofonzugriff wurde verweigert."
          : mediaError instanceof Error
            ? mediaError.message
            : "Kamera oder Mikrofon konnten nicht gestartet werden.";

      setError(message);

      try {
        await fetch(apiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "end" }),
        });
      } catch (endError) {
        console.error("Call cleanup after media error:", endError);
      }
    }
  }, [callType, sendSignal, stopMedia, apiUrl]);

  useEffect(() => {
    if (!started || closedRef.current) return;

    let active = true;
    let processing = false;

    async function processSignals() {
      if (!active || processing || closedRef.current) return;
      processing = true;

      try {
        const cursor = cursorRef.current;
        const params = new URLSearchParams();

        if (cursor) {
          params.set("after", cursor.createdAt);
          params.set("afterId", cursor.id);
        }

        const response = await fetch(
          `${apiUrl}/signals?${params.toString()}`,
          { cache: "no-store" },
        );

        if (!response.ok) {
          if (response.status === 409) return;
          throw new Error("Signale konnten nicht geladen werden.");
        }

        const data = await response.json();

        for (const signal of data.signals ?? []) {
          if (!active || closedRef.current) break;

          cursorRef.current = {
            createdAt: signal.created_at,
            id: signal.id,
          };

          const peer = peerRef.current;
          if (!peer) break;

          if (signal.signal_type === "offer" && role === "callee") {
            if (!peer.remoteDescription) {
              await peer.setRemoteDescription(
                new RTCSessionDescription(signal.payload),
              );

              await flushCandidates();

              const answer = await peer.createAnswer();
              await peer.setLocalDescription(answer);

              await sendSignal("answer", answer);
            }
          } else if (
            signal.signal_type === "answer" &&
            role === "caller"
          ) {
            if (!peer.remoteDescription) {
              await peer.setRemoteDescription(
                new RTCSessionDescription(signal.payload),
              );

              await flushCandidates();
            }
          } else if (signal.signal_type === "ice_candidate") {
            const candidate = signal.payload as RTCIceCandidateInit;

            if (peer.remoteDescription) {
              await peer.addIceCandidate(
                new RTCIceCandidate(candidate),
              );
            } else {
              pendingCandidatesRef.current.push(candidate);
            }
          }
        }
      } catch (signalError) {
        console.error("Call signaling:", signalError);
      } finally {
        processing = false;
      }
    }

    const interval = window.setInterval(() => {
      void processSignals();
    }, 1000);

    void processSignals();

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [
    started,
    apiUrl,
    role,
    flushCandidates,
    sendSignal,
  ]);

  useEffect(() => {
    if (!started || closedRef.current) return;

    let active = true;
    let creatingOffer = false;

    async function checkCallStatus() {
      if (!active || creatingOffer || closedRef.current) return;

      try {
        const response = await fetch(apiUrl, { cache: "no-store" });
        if (!response.ok) return;

        const data = await response.json();
        const status = data.call?.status;

        if (
          ["rejected", "cancelled", "missed", "ended"].includes(status)
        ) {
          closedRef.current = true;
          stopMedia();
          setConnecting(false);
          setConnected(false);
          onClose();
          return;
        }

        if (
          role === "caller" &&
          status === "accepted" &&
          !peerRef.current?.localDescription
        ) {
          creatingOffer = true;

          const peer = peerRef.current;
          if (!peer) return;

          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          await sendSignal("offer", offer);
        }
      } catch (statusError) {
        console.error("Call status:", statusError);
      } finally {
        creatingOffer = false;
      }
    }

    const interval = window.setInterval(() => {
      void checkCallStatus();
    }, 1200);

    void checkCallStatus();

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [started, role, apiUrl, sendSignal, stopMedia, onClose]);

  const toggleMicrophone = () => {
    const track = localStreamRef.current
      ?.getAudioTracks()[0];

    if (!track) return;

    track.enabled = !track.enabled;
    setMuted(!track.enabled);
  };

  const toggleCamera = () => {
    const track = localStreamRef.current
      ?.getVideoTracks()[0];

    if (!track) return;

    track.enabled = !track.enabled;
    setCameraEnabled(track.enabled);
  };

  const endCall = async () => {
    if (closedRef.current) return;

    closedRef.current = true;
    stopMedia();

    try {
      await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "end" }),
      });
    } catch (endError) {
      console.error("End call:", endError);
    }

    onClose();
  };

  useEffect(() => {
    return () => {
      closedRef.current = true;
      stopMedia();
    };
  }, [stopMedia]);

  return (
    <div className="private-call-backdrop">
      <section
        className="private-call-window"
        role="dialog"
        aria-modal="true"
        aria-label={callType === "video" ? "Videoanruf" : "Sprachanruf"}
      >
        <header className="private-call-topbar">
          <div>
            <strong>
              {callType === "video" ? "Videoanruf" : "Sprachanruf"}
            </strong>
            <span>
              {connected
                ? "Verbunden"
                : connecting
                  ? "Verbindung wird aufgebaut ..."
                  : "Bereit"}
            </span>
          </div>
          <span className="private-call-status">
            <span className={connected ? "status-dot connected" : "status-dot"} aria-hidden="true" />
            {connected ? "Verbunden" : "Nicht verbunden"}
          </span>
        </header>

        <div className="private-call-stage">
          {callType === "video" ? (
            <>
              <video
                ref={remoteVideoRef}
                className="private-call-remote-video"
                autoPlay
                playsInline
              />
              <video
                ref={localVideoRef}
                className="private-call-local-video"
                autoPlay
                muted
                playsInline
              />
            </>
          ) : (
            <div className="private-call-audio-stage">
              <div className="private-call-avatar"><Phone size={32} aria-hidden="true" /></div>
              <p>ClassHub-Sprachanruf</p>
              <audio
                ref={remoteAudioRef}
                autoPlay
              />
            </div>
          )}

          {error && <p className="private-call-error">{error}</p>}
        </div>

        <footer className="private-call-controls private-call-discord-controls">
          {!started ? (
            <button
              type="button"
              className="private-call-start"
              onClick={() => void startMedia()}
            >
              <Play size={18} fill="currentColor" aria-hidden="true" />
              {role === "caller" ? "Anruf starten" : "Anruf annehmen"}
            </button>
          ) : (
            <div className="private-call-control-group">
              <button
                type="button"
                className={`private-call-icon-button${muted ? " is-active" : ""}`}
                onClick={toggleMicrophone}
                disabled={!localStreamRef.current}
                aria-label={muted ? "Mikrofon einschalten" : "Mikrofon stummschalten"}
                title={muted ? "Mikrofon einschalten" : "Mikrofon stummschalten"}
              >
                {muted ? <MicOff size={22} aria-hidden="true" /> : <Mic size={22} aria-hidden="true" />}
              </button>

              {callType === "video" && (
                <button
                  type="button"
                  className={`private-call-icon-button${!cameraEnabled ? " is-active" : ""}`}
                  onClick={toggleCamera}
                  disabled={!localStreamRef.current}
                  aria-label={cameraEnabled ? "Kamera ausschalten" : "Kamera einschalten"}
                  title={cameraEnabled ? "Kamera ausschalten" : "Kamera einschalten"}
                >
                  {cameraEnabled ? <Video size={22} aria-hidden="true" /> : <VideoOff size={22} aria-hidden="true" />}
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            className="private-call-hangup private-call-icon-button private-call-hangup-button"
            onClick={() => void endCall()}
            aria-label="Anruf beenden"
            title="Anruf beenden"
          >
            <PhoneOff size={22} aria-hidden="true" />
          </button>
        </footer>
      </section>
    </div>
  );
}
