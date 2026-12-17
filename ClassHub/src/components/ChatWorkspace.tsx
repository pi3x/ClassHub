
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import LogoutButton from "@/components/LogoutButton";
import ProfileModal from "@/components/ProfileModal";


type Group = {
  id: string;
  name: string;
  join_code: string;
  role: string;
};

type MemberProfile = {
  username: string;
  last_seen_at?: string | null;
  description?: string | null;
  avatar_url?: string | null;
};

type Member = {
  group_id: string;
  user_id: string;
  role: string;
  profiles: MemberProfile | MemberProfile[] | null;
};

type Message = {
  id: string;
  body: string;
  created_at: string;
  user_id: string;
  profiles: { username: string } | { username: string }[] | null;
  attachment_path?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_type?: string | null;
  attachment_size?: number | null;
};

type PresenceMember = {
  user_id: string;
  username: string;
  online: boolean;
  last_seen_at: string | null;
};

type TypingUser = {
  user_id: string;
  username: string;
};

type Props = {
  currentUserId: string;
  username: string;
  initialDescription: string;
  initialAvatarUrl: string | null;
  groups: Group[];
  members: Member[];
  createGroup: (formData: FormData) => void | Promise<void>;
  joinGroup: (formData: FormData) => void | Promise<void>;
};

function getUsername(
  profiles: Message["profiles"] | Member["profiles"]
) {
  if (Array.isArray(profiles)) return profiles[0]?.username ?? "Unbekannt";
  return profiles?.username ?? "Unbekannt";
}

function formatFileSize(size?: number | null) {
  if (!size) return "";

  return size < 1024 * 1024
    ? `${(size / 1024).toFixed(0)} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatAudioTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);

  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

/* =========================================
   AUDIO-PLAYER VERWALTUNG
========================================= */

let activeAudioElement: HTMLAudioElement | null = null;

/* =========================================
   WAVEFORM BERECHNEN
========================================= */

function createWaveform(audioBuffer: AudioBuffer, barCount = 48): number[] {
  const channelCount = audioBuffer.numberOfChannels;
  const samplesPerBar = Math.max(1, Math.floor(audioBuffer.length / barCount));
  const levels: number[] = [];

  for (let bar = 0; bar < barCount; bar++) {
    const start = bar * samplesPerBar;
    const end =
      bar === barCount - 1
        ? audioBuffer.length
        : Math.min(audioBuffer.length, start + samplesPerBar);

    let sumSquares = 0;
    let sampleCount = 0;

    for (let channel = 0; channel < channelCount; channel++) {
      const samples = audioBuffer.getChannelData(channel);

      for (let i = start; i < end; i++) {
        const sample = samples[i] ?? 0;
        sumSquares += sample * sample;
        sampleCount++;
      }
    }

    const rms =
      sampleCount > 0
        ? Math.sqrt(sumSquares / sampleCount)
        : 0;

    levels.push(rms);
  }

  const maxLevel = Math.max(...levels, 0.001);

  return levels.map((level) => {
    const normalized = Math.sqrt(level / maxLevel);

    return Math.max(
      4,
      Math.min(38, Math.round(4 + normalized * 34))
    );
  });
}

/* =========================================
   SPRACHNACHRICHTEN-PLAYER
========================================= */

function AudioMessagePlayer({ src }: { src: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const waveformRef = useRef<HTMLDivElement>(null);
  const animationRef = useRef<number | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [audioError, setAudioError] = useState("");

  const [waveform, setWaveform] = useState<number[]>(
    Array.from({ length: 48 }, () => 10)
  );

  const progress =
    duration > 0
      ? Math.min(currentTime / duration, 1)
      : 0;

  useEffect(() => {
    let cancelled = false;
    let audioContext: AudioContext | null = null;

    async function loadWaveform() {
      try {
        const response = await fetch(src, { cache: "force-cache" });

        if (!response.ok) {
          throw new Error("Audioanalyse nicht möglich.");
        }

        const buffer = await response.arrayBuffer();

        if (cancelled) return;

        const AudioContextClass =
          window.AudioContext ||
          (window as typeof window & {
            webkitAudioContext?: typeof AudioContext;
          }).webkitAudioContext;

        if (!AudioContextClass) return;

        audioContext = new AudioContextClass();

        const decoded = await audioContext.decodeAudioData(buffer);

        if (!cancelled) {
          setWaveform(createWaveform(decoded));
        }
      } catch {
        // Player bleibt auch ohne Analyse bedienbar.
      } finally {
        if (audioContext && audioContext.state !== "closed") {
          await audioContext.close().catch(() => {});
        }
      }
    }

    loadWaveform();

    return () => {
      cancelled = true;
    };
  }, [src]);

  useEffect(() => {
    if (!playing) {
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }

      return;
    }

    const update = () => {
      const audio = audioRef.current;

      if (!audio) return;

      setCurrentTime(audio.currentTime);

      if (!audio.paused && !audio.ended) {
        animationRef.current = requestAnimationFrame(update);
      }
    };

    animationRef.current = requestAnimationFrame(update);

    return () => {
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
    };
  }, [playing]);

  async function togglePlayback() {
    const audio = audioRef.current;

    if (!audio) return;

    if (audio.paused) {
      setAudioError("");

      try {
        await audio.play();
      } catch (error) {
        console.error("Audio playback error:", error);
        setPlaying(false);
        setAudioError("Audio konnte nicht abgespielt werden.");
      }
    } else {
      audio.pause();
    }
  }

  function seekTo(position: number) {
    const audio = audioRef.current;

    if (!audio || !Number.isFinite(audio.duration)) return;

    const clamped = Math.max(0, Math.min(1, position));

    audio.currentTime = clamped * audio.duration;
    setCurrentTime(audio.currentTime);
  }

  function handleWaveformClick(
    event: React.MouseEvent<HTMLDivElement>
  ) {
    const element = waveformRef.current;

    if (!element || !duration) return;

    const rect = element.getBoundingClientRect();

    if (rect.width <= 0) return;

    seekTo((event.clientX - rect.left) / rect.width);
  }

  function handleWaveformKeyDown(
    event: React.KeyboardEvent<HTMLDivElement>
  ) {
    if (!duration) return;

    if (event.key === "ArrowRight") {
      event.preventDefault();
      seekTo((currentTime + 2) / duration);
    }

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      seekTo((currentTime - 2) / duration);
    }

    if (event.key === "Home") {
      event.preventDefault();
      seekTo(0);
    }

    if (event.key === "End") {
      event.preventDefault();
      seekTo(1);
    }
  }

  return (
    <div className={`voice-player ${playing ? "is-playing" : ""}`}>
      <audio
        ref={audioRef}
        src={src}
        preload="auto"
        playsInline
        onLoadedMetadata={(event) => {
          const value = event.currentTarget.duration;
          setDuration(Number.isFinite(value) ? value : 0);
          setAudioError("");
        }}
        onDurationChange={(event) => {
          const value = event.currentTarget.duration;
          setDuration(Number.isFinite(value) ? value : 0);
        }}
        onTimeUpdate={(event) => {
          setCurrentTime(event.currentTarget.currentTime);
        }}
        onPlay={(event) => {
          const currentAudio = event.currentTarget;

          if (
            activeAudioElement &&
            activeAudioElement !== currentAudio
          ) {
            activeAudioElement.pause();
          }

          activeAudioElement = currentAudio;

          setPlaying(true);
          setAudioError("");
        }}
        onPause={(event) => {
          if (activeAudioElement === event.currentTarget) {
            activeAudioElement = null;
          }

          setPlaying(false);
        }}
        onEnded={(event) => {
          if (activeAudioElement === event.currentTarget) {
            activeAudioElement = null;
          }

          setPlaying(false);
          setCurrentTime(0);
        }}
        onError={() => {
          setPlaying(false);
          setAudioError("Audiodatei konnte nicht geladen werden.");
        }}
      />

      <button
        type="button"
        className="voice-play-button"
        onClick={togglePlayback}
        aria-label={playing ? "Pausieren" : "Abspielen"}
      >
        {playing ? (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1.5" />
            <rect x="14" y="4" width="4" height="16" rx="1.5" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5.8c0-.8.9-1.3 1.6-.9l10 6.1a1.2 1.2 0 0 1 0 2l-10 6.1c-.7.4-1.6-.1-1.6-.9V5.8Z" />
          </svg>
        )}
      </button>

      <div className="voice-player-content">
        <div
          ref={waveformRef}
          className="voice-waveform"
          role="slider"
          aria-label="Position der Sprachnachricht"
          aria-valuemin={0}
          aria-valuemax={Math.floor(duration)}
          aria-valuenow={Math.floor(currentTime)}
          aria-valuetext={`${formatAudioTime(currentTime)} von ${formatAudioTime(duration)}`}
          tabIndex={0}
          onClick={handleWaveformClick}
          onKeyDown={handleWaveformKeyDown}
        >
          {waveform.map((height, index) => {
            const played = (index + 1) / waveform.length <= progress;

            return (
              <span
                key={index}
                className={`voice-waveform-bar ${played ? "played" : ""}`}
                style={{ height: `${height}px` }}
              />
            );
          })}
        </div>

        <div className="voice-player-time">
          <span>{formatAudioTime(currentTime)}</span>
          <span>{formatAudioTime(duration)}</span>
        </div>

        {audioError && (
          <div className="voice-player-error" role="status">
            {audioError}
          </div>
        )}
      </div>
    </div>
  );
}

/* =========================================
   HAUPTKOMPONENTE
========================================= */

export default function ChatWorkspace({
  currentUserId,
  username,
  initialDescription,
  initialAvatarUrl,
  groups,
  members,
  createGroup,
  joinGroup,
}: Props) {
  const [selectedId, setSelectedId] = useState(groups[0]?.id ?? "");
  const [messages, setMessages] = useState<Message[]>([]);
  const [messageText, setMessageText] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const [presence, setPresence] = useState<PresenceMember[]>([]);
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [isTyping, setIsTyping] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");

  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelRecordingRef = useRef(false);

  const selectedGroup = groups.find((group) => group.id === selectedId);

  const groupMembers = members.filter(
    (member) => member.group_id === selectedId
  );


const [memberActionLoading, setMemberActionLoading] = useState("");
const [memberActionError, setMemberActionError] = useState("");

async function updateMemberRole(userId: string, role: "admin" | "member") {
  if (!selectedId || memberActionLoading) return;

  setMemberActionLoading(userId);
  setMemberActionError("");

  try {
    const response = await fetch(
      `/api/groups/${selectedId}/members`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Rolle konnte nicht geändert werden.");
    }

    window.location.reload();
  } catch (error) {
    setMemberActionError(
      error instanceof Error ? error.message : "Ein Fehler ist aufgetreten."
    );
  } finally {
    setMemberActionLoading("");
  }
}

async function removeGroupMember(userId: string, memberName: string) {
  if (!selectedId || memberActionLoading) return;

  const confirmed = window.confirm(
    `Möchtest du ${memberName} wirklich aus der Gruppe entfernen?`
  );

  if (!confirmed) return;

  setMemberActionLoading(userId);
  setMemberActionError("");

  try {
    const response = await fetch(
      `/api/groups/${selectedId}/members`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Mitglied konnte nicht entfernt werden.");
    }

    window.location.reload();
  } catch (error) {
    setMemberActionError(
      error instanceof Error ? error.message : "Ein Fehler ist aufgetreten."
    );
  } finally {
    setMemberActionLoading("");
  }
}


async function renameGroup(event: React.FormEvent<HTMLFormElement>) {
  event.preventDefault();

  if (!selectedId) return;

  const formData = new FormData(event.currentTarget);
  const name = String(formData.get("groupName") ?? "").trim();

  if (name.length < 2 || name.length > 40) {
    setMemberActionError("Der Gruppenname muss 2 bis 40 Zeichen lang sein.");
    return;
  }

  setMemberActionLoading("group-name");
  setMemberActionError("");

  try {
    const response = await fetch(`/api/groups/${selectedId}/settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Gruppenname konnte nicht geändert werden.");
    }

    window.location.reload();
  } catch (error) {
    setMemberActionError(
      error instanceof Error ? error.message : "Ein Fehler ist aufgetreten."
    );
  } finally {
    setMemberActionLoading("");
  }
}



  useEffect(() => {
    if (!selectedFile || !selectedFile.type.startsWith("image/")) {
      setPreviewUrl("");
      return;
    }

    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  useEffect(() => {
    if (!recording) return;

    const interval = window.setInterval(() => {
      setRecordingSeconds((seconds) => seconds + 1);
    }, 1000);

    return () => window.clearInterval(interval);
  }, [recording]);

  useEffect(() => {
    return () => {
      cancelRecordingRef.current = true;

      const recorder = recorderRef.current;

      if (recorder && recorder.state !== "inactive") {
        recorder.stop();
      }

      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function updatePresence() {
      if (!active) return;

      try {
        await fetch("/api/presence", {
          method: "POST",
          cache: "no-store",
        });
      } catch {
        // Beim nächsten Durchlauf erneut versuchen.
      }
    }

    updatePresence();

    const interval = window.setInterval(updatePresence, 5000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const loadPresence = useCallback(async () => {
    if (!selectedId) {
      setPresence([]);
      return;
    }

    try {
      const response = await fetch(
        `/api/presence?groupId=${encodeURIComponent(selectedId)}`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Online-Status konnte nicht geladen werden."
        );
      }

      setPresence(data.members ?? []);
    } catch {
      // Letzten bekannten Status beibehalten.
    }
  }, [selectedId]);

  useEffect(() => {
    loadPresence();

    if (!selectedId) return;

    const interval = window.setInterval(loadPresence, 5000);

    return () => window.clearInterval(interval);
  }, [selectedId, loadPresence]);

  useEffect(() => {
    if (!selectedId || !isTyping) return;

    let active = true;

    async function sendTypingStatus(typing: boolean) {
      try {
        await fetch(`/api/groups/${selectedId}/typing`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ typing }),
        });
      } catch {
        // Später erneut versuchen.
      }
    }

    sendTypingStatus(true);

    const interval = window.setInterval(() => {
      if (active) sendTypingStatus(true);
    }, 2000);

    return () => {
      active = false;
      window.clearInterval(interval);
      sendTypingStatus(false);
    };
  }, [selectedId, isTyping]);

  const loadTypingUsers = useCallback(async () => {
    if (!selectedId) {
      setTypingUsers([]);
      return;
    }

    try {
      const response = await fetch(
        `/api/groups/${selectedId}/typing`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok) return;

      setTypingUsers(data.typingUsers ?? []);
    } catch {
      // Letzten bekannten Status beibehalten.
    }
  }, [selectedId]);

  useEffect(() => {
    setTypingUsers([]);
    loadTypingUsers();

    if (!selectedId) return;

    const interval = window.setInterval(loadTypingUsers, 2000);

    return () => window.clearInterval(interval);
  }, [selectedId, loadTypingUsers]);

  /* NACHRICHTEN LADEN – AUDIO-URLS STABIL HALTEN */

  const loadMessages = useCallback(async () => {
    if (!selectedId) return;

    try {
      const response = await fetch(
        `/api/groups/${selectedId}/messages`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Nachrichten konnten nicht geladen werden."
        );
      }

      const incomingMessages: Message[] = data.messages ?? [];

      setMessages((previousMessages) => {
        const previousById = new Map(
          previousMessages.map((message) => [message.id, message])
        );

        return incomingMessages.map((message) => {
          const previous = previousById.get(message.id);

          if (
            previous &&
            previous.attachment_path === message.attachment_path &&
            previous.attachment_url
          ) {
            return {
              ...message,
              attachment_url: previous.attachment_url,
            };
          }

          return message;
        });
      });

      setError("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ein Fehler ist aufgetreten."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    setMessages([]);
    setLoading(true);

    loadMessages();

    if (!selectedId) return;

    const interval = window.setInterval(loadMessages, 4000);

    return () => window.clearInterval(interval);
  }, [selectedId, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  /* DATEIEN HOCHLADEN */

  async function uploadFile(file: File, text = "") {
    if (!selectedId || sending) return;

    if (file.size > 20 * 1024 * 1024) {
      setError("Die Datei darf maximal 20 MB groß sein.");
      return;
    }

    setSending(true);
    setError("");

    const formData = new FormData();
    formData.append("file", file);
    formData.append("message", text);

    try {
      const response = await fetch(
        `/api/groups/${selectedId}/messages`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Upload fehlgeschlagen.");
      }

      setSelectedFile(null);
      setMessageText("");

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      await loadMessages();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Datei konnte nicht hochgeladen werden."
      );
    } finally {
      setSending(false);
    }
  }

  /* NACHRICHT SENDEN */

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const text = messageText.trim();

    if ((!text && !selectedFile) || !selectedId || sending) return;

    setIsTyping(false);

    if (selectedFile) {
      await uploadFile(selectedFile, text);
      return;
    }

    setSending(true);
    setError("");

    try {
      const response = await fetch(
        `/api/groups/${selectedId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Nachricht konnte nicht gesendet werden."
        );
      }

      setMessageText("");
      await loadMessages();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nachricht konnte nicht gesendet werden."
      );
    } finally {
      setSending(false);
    }
  }

  /* SPRACHAUFNAHME STARTEN */

  async function startRecording() {
    let stream: MediaStream | null = null;

    try {
      setError("");

      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        throw new Error("Dein Browser unterstützt keine Audio-Aufnahmen.");
      }

      if (!selectedId || sending) return;

      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      streamRef.current = stream;
      chunksRef.current = [];
      cancelRecordingRef.current = false;

      const options: MediaRecorderOptions = {};

      if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
        options.mimeType = "audio/webm;codecs=opus";
      } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
        options.mimeType = "audio/mp4";
      }

      const recorder = new MediaRecorder(stream, options);
      recorderRef.current = recorder;

      let recordingFailed = false;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        recordingFailed = true;
        setError("Die Audio-Aufnahme wurde durch einen Fehler unterbrochen.");

        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      };

      recorder.onstop = async () => {
        stream?.getTracks().forEach((track) => track.stop());

        if (streamRef.current === stream) streamRef.current = null;
        if (recorderRef.current === recorder) recorderRef.current = null;

        setRecording(false);

        if (cancelRecordingRef.current || recordingFailed) {
          chunksRef.current = [];
          return;
        }

        const mimeType = recorder.mimeType || "audio/webm";

        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];

        if (!blob.size) {
          setError("Die Aufnahme ist leer. Bitte versuche es erneut.");
          return;
        }

        const extension = mimeType.includes("mp4") ? "mp4" : "webm";

        const audioFile = new File(
          [blob],
          `sprachnachricht-${Date.now()}.${extension}`,
          { type: mimeType }
        );

        await uploadFile(audioFile);
      };

      recorder.start(1000);

      setRecordingSeconds(0);
      setRecording(true);
    } catch (err) {
      stream?.getTracks().forEach((track) => track.stop());

      if (streamRef.current === stream) streamRef.current = null;

      setRecording(false);

      setError(
        err instanceof Error
          ? err.message
          : "Mikrofon konnte nicht gestartet werden."
      );
    }
  }

  /* SPRACHAUFNAHME STOPPEN */

  function stopRecording(cancel = false) {
    const recorder = recorderRef.current;

    if (!recorder || recorder.state === "inactive") return;

    cancelRecordingRef.current = cancel;

    try {
      recorder.stop();
    } catch {
      setError("Die Aufnahme konnte nicht korrekt beendet werden.");

      streamRef.current?.getTracks().forEach((track) => track.stop());

      streamRef.current = null;
      setRecording(false);
      recorderRef.current = null;
    }
  }

  const typingNames = typingUsers.map((user) => user.username);

  let typingText = "";

  if (typingNames.length === 1) {
    typingText = `${typingNames[0]} schreibt gerade`;
  } else if (typingNames.length === 2) {
    typingText = `${typingNames[0]} und ${typingNames[1]} schreiben gerade`;
  } else if (typingNames.length > 2) {
    typingText = `${typingNames[0]}, ${typingNames[1]} und ${typingNames.length - 2} weitere schreiben gerade`;
  }

  return (
    <main className="chat-layout">
      <aside className="chat-sidebar">
        <div className="chat-logo">
          <div className="brand">
            <span className="brand-mark">C</span> ClassHub
          </div>
        </div>

        <div className="sidebar-heading">DEINE GRUPPEN</div>

        <div className="group-list">
          {groups.map((group) => (
            <button
              key={group.id}
              className={`group-item ${selectedId === group.id ? "active" : ""}`}
              onClick={() => {
                if (recording) stopRecording(true);

                setIsTyping(false);
                setMessageText("");
                setSelectedFile(null);
                setSelectedId(group.id);
              }}
              title={group.name}
            >
              <span className="group-avatar">
                {group.name.slice(0, 1).toUpperCase()}
              </span>
              <span>{group.name}</span>
            </button>
          ))}
        </div>

        <div className="sidebar-heading">GRUPPE ERSTELLEN</div>

        <form action={createGroup} className="sidebar-form">
          <input
            name="name"
            placeholder="Gruppenname"
            minLength={2}
            maxLength={40}
            required
          />
          <button type="submit">＋ Erstellen</button>
        </form>

        <div className="sidebar-heading">CODE BEITRETEN</div>

        <form action={joinGroup} className="sidebar-form">
          <input
            name="code"
            placeholder="6-stelliger Code"
            minLength={6}
            maxLength={6}
            pattern="[0-9]{6}"
            inputMode="numeric"
            required
          />
          <button type="submit">Beitreten</button>
        </form>

        <div className="sidebar-bottom">
          <ProfileModal
            username={username}
            initialDescription={initialDescription}
            initialAvatarUrl={initialAvatarUrl}
            role={selectedGroup?.role ?? null}
          />
          <LogoutButton />
        </div>
      </aside>

      <section className="chat-main">
        {selectedGroup ? (
          <>
            <header className="chat-header">
  <div>
  <h1>{selectedGroup.name}</h1>
  <p>
    Gemeinsamer Gruppenchat · {groupMembers.length} Mitglieder
  </p>
</div>

  <span className="chat-code">
    Code: <strong>{selectedGroup.join_code}</strong>
  </span>
</header>

            <div className="chat-messages">
              {loading && messages.length === 0 ? (
                <div className="empty-chat">Nachrichten werden geladen …</div>
              ) : messages.length === 0 ? (
                <div className="empty-chat">
                  <h2>Willkommen in {selectedGroup.name}!</h2>
                  <p>Hier ist noch nichts los. Schreib die erste Nachricht.</p>
                </div>
              ) : (
                messages.map((message) => {
                  const isImage = message.attachment_type?.startsWith("image/");
                  const isAudio = message.attachment_type?.startsWith("audio/");

                  return (
                    <article className="chat-message" key={message.id}>
                      <div className="message-avatar">
                        {getUsername(message.profiles).slice(0, 1).toUpperCase()}
                      </div>

                      <div className="message-content">
                        <div className="message-meta">
                          <strong>{getUsername(message.profiles)}</strong>
                          <span>
                            {new Date(message.created_at).toLocaleString("de-DE", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </span>
                        </div>

                        {message.body && (
                          <p className="message-body">{message.body}</p>
                        )}

                        {message.attachment_url && isImage && (
                          <a
                            href={message.attachment_url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <Image
                              className="chat-image"
                              src={message.attachment_url}
                              alt={message.attachment_name || "Bild"}
                              width={800}
                              height={800}
                              unoptimized
                            />
                          </a>
                        )}

                        {message.attachment_url && isAudio && (
                          <AudioMessagePlayer
                            key={message.id}
                            src={message.attachment_url}
                          />
                        )}

                        {message.attachment_url && !isImage && !isAudio && (
                          <a
                            className="chat-file"
                            href={message.attachment_url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <span className="file-icon">📄</span>
                            <span className="file-details">
                              <strong>{message.attachment_name}</strong>
                              <small>{formatFileSize(message.attachment_size)}</small>
                            </span>
                            <span>↗</span>
                          </a>
                        )}

                        {message.attachment_path && !message.attachment_url && (
                          <span className="attachment-unavailable">
                            Anhang momentan nicht verfügbar
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })
              )}

              {typingText && (
                <div className="typing-indicator">
                  <span>{typingText}</span>
                  <span className="typing-dots"> ···</span>
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            <div className="chat-composer">
              {error && <div className="chat-error">{error}</div>}

              {selectedFile && (
                <div className="selected-attachment">
                  {previewUrl ? (
                    <Image
                      src={previewUrl}
                      alt="Bildvorschau"
                      width={200}
                      height={200}
                      unoptimized
                    />
                  ) : (
                    <span className="file-icon">📄</span>
                  )}

                  <div className="file-details">
                    <strong>{selectedFile.name}</strong>
                    <small>{formatFileSize(selectedFile.size)}</small>
                  </div>

                  <button
                    type="button"
                    className="remove-attachment"
                    onClick={() => {
                      setSelectedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    aria-label="Anhang entfernen"
                  >
                    ✕
                  </button>
                </div>
              )}

              {recording && (
                <div className="recording-bar">
                  <span className="recording-dot" />
                  Aufnahme läuft ·{" "}
                  {Math.floor(recordingSeconds / 60).toString().padStart(2, "0")}:
                  {(recordingSeconds % 60).toString().padStart(2, "0")}

                  <button
                    type="button"
                    onClick={() => stopRecording(true)}
                    disabled={sending}
                  >
                    Abbrechen
                  </button>

                  <button
                    type="button"
                    className="recording-send"
                    onClick={() => stopRecording(false)}
                    disabled={sending}
                  >
                    Aufnahme senden
                  </button>
                </div>
              )}

              <form className="composer-inner" onSubmit={sendMessage}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    setSelectedFile(file);
                  }}
                />

                <button
                  type="button"
                  className="composer-tool"
                  title="Bild oder Datei auswählen"
                  disabled={sending || recording}
                  onClick={() => fileInputRef.current?.click()}
                >
                  ＋
                </button>

                <textarea
                  value={messageText}
                  onChange={(event) => {
                    setMessageText(event.target.value);
                    setIsTyping(event.target.value.trim().length > 0);
                  }}
                  onBlur={() => setIsTyping(false)}
                  placeholder={`Nachricht an ${selectedGroup.name} schreiben …`}
                  maxLength={2000}
                  rows={1}
                  disabled={recording}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />

                {!recording && !messageText.trim() && !selectedFile ? (
                  <button
                    type="button"
                    className="composer-tool mic-button"
                    title="Sprachnachricht aufnehmen"
                    disabled={sending}
                    onClick={startRecording}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="21"
                      height="21"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="9" y="2" width="6" height="13" rx="3" />
                      <path d="M5 10v2a7 7 0 0 0 14 0v-2" />
                      <path d="M12 19v3M9 22h6" />
                    </svg>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={
                      sending ||
                      recording ||
                      (!messageText.trim() && !selectedFile)
                    }
                  >
                    {sending ? "Lädt …" : "Senden"}
                  </button>
                )}
              </form>

              <div className="composer-hint">
                ＋ Dateien anhängen · Sprachnachrichten aufnehmen · Enter zum Senden
              </div>
            </div>
          </>
        ) : (
          <div className="empty-chat">
            <h2>Willkommen bei ClassHub, {username}!</h2>
            <p>Erstelle eine Gruppe oder tritt einer mit einem Code bei.</p>
          </div>
        )}
      </section>

      {/* RECHTE MITGLIEDERLISTE MIT ANKLICKBARER PROFILANSICHT */}

      
{/* RECHTE SEITENLEISTE – MITGLIEDER UND GRUPPENVERWALTUNG */}

<aside className="chat-sidebar right">
  <div className="sidebar-heading">
    GRUPPENMITGLIEDER · {groupMembers.length}
  </div>

  {selectedGroup && groupMembers.length > 0 ? (
    <div className="managed-member-list">
      {groupMembers.map((member) => {
        const profile = Array.isArray(member.profiles)
          ? member.profiles[0]
          : member.profiles;

        const name = profile?.username ?? "Unbekannt";
        const isOwnProfile = member.user_id === currentUserId;
        const isOnline =
          presence.find((person) => person.user_id === member.user_id)
            ?.online ?? false;

        const isOwner = member.role === "owner";
        const isAdmin = member.role === "admin";
        const canChangeRole =
          selectedGroup.role === "owner" && !isOwnProfile && !isOwner;
        const canRemove =
          ["owner", "admin"].includes(selectedGroup.role) &&
          !isOwnProfile &&
          !isOwner;

        return (
          <div className="managed-member" key={member.user_id}>
            <div className="managed-member-profile">
              <ProfileModal
                username={name}
                initialDescription={profile?.description ?? ""}
                initialAvatarUrl={profile?.avatar_url ?? null}
                role={member.role}
                isOwnProfile={isOwnProfile}
                isOnline={isOnline}
              />

              <div className="managed-member-details">
                <span className="managed-member-name">{name}</span>
                <span className={`role-label role-${member.role}`}>
                  {isOwner ? "Owner" : isAdmin ? "Admin" : "Mitglied"}
                </span>
              </div>
            </div>

            {(canChangeRole || canRemove) && (
              <div className="managed-member-actions">
                {canChangeRole && (
                  <select
                    value={member.role}
                    disabled={memberActionLoading === member.user_id}
                    aria-label={`Rolle von ${name} ändern`}
                    onChange={(event) =>
                      updateMemberRole(
                        member.user_id,
                        event.target.value as "admin" | "member"
                      )
                    }
                  >
                    <option value="member">Mitglied</option>
                    <option value="admin">Admin</option>
                  </select>
                )}

                {canRemove && (
                  <button
                    type="button"
                    className="member-remove-button"
                    disabled={memberActionLoading === member.user_id}
                    title={`${name} entfernen`}
                    onClick={() =>
                      removeGroupMember(member.user_id, name)
                    }
                  >
                    {memberActionLoading === member.user_id ? "…" : "Entfernen"}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  ) : (
    <p className="members-empty">Keine Mitglieder gefunden.</p>
  )}

  {memberActionError && (
    <p className="member-action-error" role="alert">
      {memberActionError}
    </p>
  )}

  {selectedGroup && (
    <div className="group-management-panel">
      <div className="sidebar-heading">GRUPPENVERWALTUNG</div>

      <div className="group-management-card">
        
<div className="group-management-info">
  <strong>Gruppenname bearbeiten</strong>

  <form className="group-rename-form" onSubmit={renameGroup}>
    <input
      name="groupName"
      type="text"
      defaultValue={selectedGroup.name}
      minLength={2}
      maxLength={40}
      required
      disabled={
        !["owner", "admin"].includes(selectedGroup.role) ||
        memberActionLoading === "group-name"
      }
    />

    {["owner", "admin"].includes(selectedGroup.role) && (
      <button
        type="submit"
        disabled={memberActionLoading === "group-name"}
      >
        {memberActionLoading === "group-name"
          ? "Speichert …"
          : "Namen speichern"}
      </button>
    )}
  </form>

  <div className={`group-role-badge role-${selectedGroup.role}`}>
  {selectedGroup.role === "owner"
    ? "Owner"
    : selectedGroup.role === "admin"
      ? "Admin"
      : "Mitglied"}
</div>
</div>

        <div className="group-management-code">
          <span>Beitrittscode</span>
          <strong>{selectedGroup.join_code}</strong>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(selectedGroup.join_code);
            }}
          >
            Code kopieren
          </button>
        </div>

        
      </div>
    </div>
    
  )}
</aside>

    </main>
  );
}
