"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import LogoutButton from "@/components/LogoutButton";
import ProfileModal from "@/components/ProfileModal";
import GroupManagementPanel from "@/components/GroupManagementPanel";
import PushNotificationToggle from "@/components/PushNotificationToggle";
import GroupCallWindow from "@/components/GroupCallWindow";
import CopyGroupCode from "@/components/CopyGroupCode";
import GroupMark, { groupTone } from "@/components/GroupMark";
import WorkspaceOverview from "@/components/WorkspaceOverview";
import ChatPreferences, { accentStyle, useChatPreferences } from "@/components/ChatPreferences";
import ChatMuteButton from "@/components/ChatMuteButton";
import GroupWorkspaceTools, { publishWorkspaceEvent } from "@/components/GroupWorkspaceTools";
import WorkspaceSearch from "@/components/WorkspaceSearch";
import MessageThread from "@/components/MessageThread";
import FormattedMessage from "@/components/FormattedMessage";
import { readLocal, writeLocal, type SavedMessage } from "@/lib/personal-workspace";
import { workspaceSnapshot, type WorkspaceRecord } from "@/lib/workspace-events";
import { pollWhileVisible } from "@/lib/visible-polling";
import {
  CornerUpLeft,
  Phone,
  Video,
  FileText,
  Mic,
  Pause,
  Play,
  Plus,
  Smile,
  ThumbsUp,
  Heart,
  Laugh,
  CircleAlert,
  Frown,
  Flame,
  X,
  MessagesSquare,
  Download,
  Hash,
  LayoutGrid, Search, Bookmark, Bell, Pin, MessagesSquare as ThreadIcon, PanelsTopLeft, Star, Keyboard,
} from "lucide-react";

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
  private_code?: string | null;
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
  reply_to_message_id?: string | null;
  reply_to?: {
    id: string;
    body: string;
    profiles: { username: string } | { username: string }[] | null;
  } | null;
  reactions?: {
    emoji: string;
    count: number;
    reacted_by_me: boolean;
  }[];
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

function getUsername(profiles: Message["profiles"] | Member["profiles"]) {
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

function ReactionIcon({ emoji, size = 18 }: { emoji: string; size?: number }) {
  const props = { size, strokeWidth: 2, "aria-hidden": true as const };
  if (emoji === "❤️") return <Heart {...props} fill="currentColor" />;
  if (emoji === "😂") return <Laugh {...props} />;
  if (emoji === "😮") return <CircleAlert {...props} />;
  if (emoji === "😢") return <Frown {...props} />;
  if (emoji === "🔥") return <Flame {...props} />;
  return <ThumbsUp {...props} />;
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

    const rms = sampleCount > 0 ? Math.sqrt(sumSquares / sampleCount) : 0;

    levels.push(rms);
  }

  const maxLevel = Math.max(...levels, 0.001);

  return levels.map((level) => {
    const normalized = Math.sqrt(level / maxLevel);

    return Math.max(4, Math.min(38, Math.round(4 + normalized * 34)));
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
  const [speed, setSpeed] = useState(1);

  const [waveform, setWaveform] = useState<number[]>(Array.from({ length: 48 }, () => 10));

  const progress = duration > 0 ? Math.min(currentTime / duration, 1) : 0;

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
          (
            window as typeof window & {
              webkitAudioContext?: typeof AudioContext;
            }
          ).webkitAudioContext;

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

  function handleWaveformClick(event: React.MouseEvent<HTMLDivElement>) {
    const element = waveformRef.current;

    if (!element || !duration) return;

    const rect = element.getBoundingClientRect();

    if (rect.width <= 0) return;

    seekTo((event.clientX - rect.left) / rect.width);
  }

  function handleWaveformKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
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

          if (activeAudioElement && activeAudioElement !== currentAudio) {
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
          <Pause size={20} fill="currentColor" aria-hidden="true" />
        ) : (
          <Play size={20} fill="currentColor" aria-hidden="true" />
        )}
      </button>

      <button type="button" className="voice-speed" aria-label="Wiedergabegeschwindigkeit ändern" onClick={() => {
        const speeds = [1, 1.25, 1.5, 2];
        const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
        if (audioRef.current) audioRef.current.playbackRate = next;
        setSpeed(next);
      }}>{speed.toLocaleString("de-DE")}×</button>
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
  groups: initialGroups,
  members,
  createGroup,
  joinGroup,
}: Props) {
  const [groups, setGroups] = useState(initialGroups);
  const [selectedId, setSelectedId] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [overlay, setOverlay] = useState<"search" | "saved" | "notifications" | "shortcuts" | null>(null);
  const [threadRoot, setThreadRoot] = useState<Message | null>(null);
  const [saved, setSaved] = useState<SavedMessage[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [seen, setSeen] = useState<Record<string, string>>({});
  const [summaries, setSummaries] = useState<Record<string, { id: string; user_id: string; body: string; created_at: string; reply_to_me?: boolean }[]>>({});
  const [workspaceRecords, setWorkspaceRecords] = useState<WorkspaceRecord[]>([]);
  const [focusMessage, setFocusMessage] = useState("");
  const { preferences, update: updatePreferences, reset: resetPreferences } = useChatPreferences(currentUserId, selectedId);
  const [mobilePanel, setMobilePanel] = useState<"groups" | "members" | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [messageText, setMessageText] = useState("");
  const [replyToMessage, setReplyToMessage] = useState<Message | null>(null);
  const [openReactionMessageId, setOpenReactionMessageId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [activeGroupCall, setActiveGroupCall] = useState<{ groupId: string; callId: string; callType: "audio" | "video"; role: "caller" | "callee" } | null>(null);
  const [availableGroupCall, setAvailableGroupCall] = useState<{ id: string; group_id: string; caller_id: string; call_type: "audio" | "video"; status: "ringing" | "active"; participants: { user_id: string; status: string }[] } | null>(null);
  const [joiningGroupCall, setJoiningGroupCall] = useState(false);
  const [startingGroupCall, setStartingGroupCall] = useState<"audio" | "video" | null>(null);

  const [presence, setPresence] = useState<PresenceMember[]>([]);
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [isTyping, setIsTyping] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");

  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const lastScrolledMessageId = useRef("");
  const shouldAutoScrollRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelRecordingRef = useRef(false);

  async function startGroupCall(callType: "audio" | "video") {
    if (!selectedGroup || startingGroupCall || activeGroupCall) return;
    setStartingGroupCall(callType);
    setError("");
    try {
      const response = await fetch(`/api/groups/${selectedGroup.id}/calls`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callType }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Gruppenanruf konnte nicht gestartet werden.");
      setActiveGroupCall({ groupId: selectedGroup.id, callId: data.call.id, callType, role: "caller" });
    } catch (callError) {
      setError(callError instanceof Error ? callError.message : "Gruppenanruf konnte nicht gestartet werden.");
    } finally {
      setStartingGroupCall(null);
    }
  }

  useEffect(() => {
    if (!selectedId || activeGroupCall?.groupId === selectedId) {
      setAvailableGroupCall(null);
      return;
    }

    let alive = true;
    async function checkActiveCall() {
      try {
        const response = await fetch(`/api/groups/${selectedId}/calls`, { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        const call = (data.calls ?? []).find((item: {
          id: string;
          group_id: string;
          caller_id: string;
          call_type: "audio" | "video";
          status: "ringing" | "active";
          participants: { user_id: string; status: string }[];
        }) => ["ringing", "active"].includes(item.status) &&
          item.participants?.some((participant) => participant.user_id === currentUserId && participant.status === "invited"));
        if (alive) setAvailableGroupCall(call ?? null);
      } catch {
        // Beim nächsten Poll erneut versuchen.
      }
    }

    void checkActiveCall();
    const interval = window.setInterval(checkActiveCall, 3000);
    return () => {
      alive = false;
      window.clearInterval(interval);
    };
  }, [selectedId, currentUserId, activeGroupCall?.groupId]);

  async function joinActiveGroupCall() {
    if (!selectedGroup || !availableGroupCall || joiningGroupCall || activeGroupCall) return;
    setJoiningGroupCall(true);
    setError("");
    try {
      const response = await fetch(`/api/groups/${selectedGroup.id}/calls/${availableGroupCall.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "accept" }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Beitritt zum Gruppenanruf fehlgeschlagen.");
      setActiveGroupCall({
        groupId: selectedGroup.id,
        callId: availableGroupCall.id,
        callType: availableGroupCall.call_type,
        role: "callee",
      });
      setAvailableGroupCall(null);
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : "Beitritt zum Gruppenanruf fehlgeschlagen.");
    } finally {
      setJoiningGroupCall(false);
    }
  }

  useEffect(() => {
    setSaved(readLocal(`saved:${currentUserId}`, []));
    setFavorites(readLocal(`favorites:${currentUserId}`, []));
    setSeen(readLocal(`seen:${currentUserId}`, {}));
  }, [currentUserId]);

  useEffect(() => {
    if (selectedId) writeLocal(`draft:${currentUserId}:${selectedId}`, messageText);
  }, [currentUserId, selectedId, messageText]);

  useEffect(() => {
    let cancelled = false;
    async function refreshSummaries() {
      const entries = await Promise.all(groups.map(async (group) => {
        try {
          const r = await fetch(`/api/groups/${group.id}/messages?summary=1`, { cache: "no-store" });
          if (!r.ok) return [group.id, []] as const;
          const data = await r.json();
          return [group.id, data.messages ?? []] as const;
        } catch { return [group.id, []] as const; }
      }));
      if (!cancelled) setSummaries(Object.fromEntries(entries));
    }
    void refreshSummaries();
    const timer = window.setInterval(() => void refreshSummaries(), 60000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [groups]);

  useEffect(() => {
    setWorkspaceRecords([]);
    if (!selectedId) return;
    const controller = new AbortController();
    async function refreshWorkspace() {
      try {
        const pages: WorkspaceRecord[][] = [];
        let before: string | null = null;
        do {
          const params = new URLSearchParams({ workspace: "1" });
          if (before) params.set("before", before);
          const r = await fetch(`/api/groups/${selectedId}/messages?${params}`, { cache: "no-store", signal: controller.signal });
          if (!r.ok) return;
          const data = await r.json();
          pages.unshift(data.records ?? []); before = data.next ?? null;
        } while (before);
        if (!controller.signal.aborted) setWorkspaceRecords(pages.flat());
      } catch { /* Beim nächsten Intervall erneut laden */ }
    }
    void refreshWorkspace();
    const timer = window.setInterval(() => void refreshWorkspace(), 30000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [selectedId, toolsOpen]);

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); setOverlay("search");
      }
      if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp") && groups.length) {
        event.preventDefault();
        const index = groups.findIndex((g) => g.id === selectedId);
        const next = (index + (event.key === "ArrowDown" ? 1 : -1) + groups.length) % groups.length;
        if (recording) return;
        const id = groups[next].id;
        setMessageText(readLocal(`draft:${currentUserId}:${id}`, ""));
        setSeen((old) => {
          const nextSeen = { ...old, ...(selectedId ? { [selectedId]: new Date().toISOString() } : {}), [id]: new Date().toISOString() };
          writeLocal(`seen:${currentUserId}`, nextSeen); return nextSeen;
        });
        setSelectedId(id); setReplyToMessage(null); setSelectedFile(null); setFocusMessage(""); setMobilePanel(null);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [groups, selectedId, currentUserId, recording]);

  const workspace = workspaceSnapshot(workspaceRecords);
  const selectedGroup = groups.find((group) => group.id === selectedId);

  const groupMembers = members.filter((member) => member.group_id === selectedId);

  const mentionMatch = messageText.match(/(?:^|\s)@([a-zA-Z0-9_.-]*)$/);
  const mentionSuggestions = mentionMatch
    ? groupMembers
        .map((member) => ({
          userId: member.user_id,
          username: Array.isArray(member.profiles)
            ? (member.profiles[0]?.username ?? "")
            : (member.profiles?.username ?? ""),
        }))
        .filter((member) => member.username.toLowerCase().includes(mentionMatch[1].toLowerCase()))
        .slice(0, 6)
    : [];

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
      const response = await fetch(`/api/presence?groupId=${encodeURIComponent(selectedId)}`, {
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Online-Status konnte nicht geladen werden.");
      }

      setPresence(data.members ?? []);
    } catch {
      // Letzten bekannten Status beibehalten.
    }
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    return pollWhileVisible(loadPresence, 5000);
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
      const response = await fetch(`/api/groups/${selectedId}/typing`, { cache: "no-store" });

      const data = await response.json();

      if (!response.ok) return;

      setTypingUsers(data.typingUsers ?? []);
    } catch {
      // Letzten bekannten Status beibehalten.
    }
  }, [selectedId]);

  useEffect(() => {
    setTypingUsers([]);
    if (!selectedId) return;
    return pollWhileVisible(loadTypingUsers, 2000);
  }, [selectedId, loadTypingUsers]);

  /* NACHRICHTEN LADEN – AUDIO-URLS STABIL HALTEN */

  const loadMessages = useCallback(async () => {
    if (!selectedId) return;

    try {
      const response = await fetch(`/api/groups/${selectedId}/messages${focusMessage ? "?around=" + encodeURIComponent(focusMessage) : ""}`, { cache: "no-store" });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Nachrichten konnten nicht geladen werden.");
      }

      const incomingMessages: Message[] = data.messages ?? [];

      setMessages((previousMessages) => {
        const previousById = new Map(previousMessages.map((message) => [message.id, message]));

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
      setError(err instanceof Error ? err.message : "Ein Fehler ist aufgetreten.");
    } finally {
      setLoading(false);
    }
  }, [selectedId, focusMessage]);

  useEffect(() => {
    setMessages([]);
    setLoading(true);
    if (!selectedId) return;
    return pollWhileVisible(loadMessages, 4000);
  }, [selectedId, loadMessages]);

  useEffect(() => {
    shouldAutoScrollRef.current = true;
    lastScrolledMessageId.current = "";
    setOpenReactionMessageId(null);
  }, [selectedId]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    const lastId = messages.at(-1)?.id ?? "";
    if (!container || !lastId || lastId === lastScrolledMessageId.current) return;
    const initialScroll = !lastScrolledMessageId.current;
    lastScrolledMessageId.current = lastId;
    if (focusMessage) {
      const target = container.querySelector(`[data-message-id="${focusMessage}"]`);
      target?.scrollIntoView({ block: "center" });
      return;
    }
    if (!shouldAutoScrollRef.current) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: initialScroll || reducedMotion ? "auto" : "smooth",
    });
  }, [messages, focusMessage]);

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
    if (replyToMessage) {
      formData.append("replyToMessageId", replyToMessage.id);
    }

    try {
      const response = await fetch(`/api/groups/${selectedId}/messages`, {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Upload fehlgeschlagen.");
      }

      setSelectedFile(null);
      setMessageText("");
      setReplyToMessage(null);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Datei konnte nicht hochgeladen werden.");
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
    shouldAutoScrollRef.current = true;

    if (selectedFile) {
      await uploadFile(selectedFile, text);
      return;
    }

    setSending(true);
    setError("");

    try {
      const response = await fetch(`/api/groups/${selectedId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          replyToMessageId: replyToMessage?.id ?? null,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Nachricht konnte nicht gesendet werden.");
      }

      setMessageText("");
      setReplyToMessage(null);
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nachricht konnte nicht gesendet werden.");
    } finally {
      setSending(false);
    }
  }

  async function toggleReaction(message: Message, emoji: string) {
    const existing = message.reactions?.find(
      (reaction) => reaction.emoji === emoji && reaction.reacted_by_me,
    );

    try {
      const response = await fetch(
        `/api/groups/${selectedId}/messages/${message.id}/reactions${existing ? `?emoji=${encodeURIComponent(emoji)}` : ""}`,
        {
          method: existing ? "DELETE" : "POST",
          headers: existing ? undefined : { "Content-Type": "application/json" },
          body: existing ? undefined : JSON.stringify({ emoji }),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Reaktion fehlgeschlagen.");
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reaktion fehlgeschlagen.");
    }
  }

  function insertMention(memberUsername: string) {
    setMessageText((current) =>
      current.replace(
        /(^|\s)@[a-zA-Z0-9_.-]*$/,
        (_match, prefix: string) => `${prefix}@${memberUsername} `,
      ),
    );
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

        const audioFile = new File([blob], `sprachnachricht-${Date.now()}.${extension}`, {
          type: mimeType,
        });

        await uploadFile(audioFile);
      };

      recorder.start(1000);

      setRecordingSeconds(0);
      setRecording(true);
    } catch (err) {
      stream?.getTracks().forEach((track) => track.stop());

      if (streamRef.current === stream) streamRef.current = null;

      setRecording(false);

      setError(err instanceof Error ? err.message : "Mikrofon konnte nicht gestartet werden.");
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

  function selectGroup(id: string) {
    if (recording) stopRecording(true);
    setIsTyping(false);
    setMessageText(id ? readLocal(`draft:${currentUserId}:${id}`, "") : "");
    setSelectedFile(null);
    setReplyToMessage(null);
    setFocusMessage("");
    setThreadRoot(null); setToolsOpen(false); setOverlay(null);
    if (id || selectedId) {
      const nextSeen = { ...seen, ...(selectedId ? { [selectedId]: new Date().toISOString() } : {}), ...(id ? { [id]: new Date().toISOString() } : {}) };
      setSeen(nextSeen); writeLocal(`seen:${currentUserId}`, nextSeen);
    }
    setSelectedId(id);
    setMobilePanel(null);
  }

  function selectResult(id: string, messageId?: string) {
    selectGroup(id);
    if (messageId) setFocusMessage(messageId);
  }

  function toggleSaved(message: Message) {
    const next = saved.some((m) => m.id === message.id) ? saved.filter((m) => m.id !== message.id)
      : [...saved, { id: message.id, groupId: selectedId, body: message.body, author: getUsername(message.profiles), created_at: message.created_at }];
    setSaved(next); writeLocal(`saved:${currentUserId}`, next);
  }

  function toggleFavorite(id: string) {
    const next = favorites.includes(id) ? favorites.filter((v) => v !== id) : [...favorites, id];
    setFavorites(next); writeLocal(`favorites:${currentUserId}`, next);
  }

  async function addWorkspaceEvent(event: Parameters<typeof publishWorkspaceEvent>[1]) {
    try {
      const record = await publishWorkspaceEvent(selectedId, event);
      setWorkspaceRecords((old) => [...old, record]);
    } catch (err) { setError(err instanceof Error ? err.message : "Änderung fehlgeschlagen."); }
  }

  function unreadCount(id: string) {
    if (id === selectedId) return 0;
    return (summaries[id] ?? []).filter((m) => m.user_id !== currentUserId && m.created_at > (seen[id] || "")).length;
  }

  return (
    <main className="chat-layout" style={accentStyle(preferences)} data-view={selectedGroup ? "group" : "overview"} data-tone={preferences.accent === "auto" ? (selectedGroup ? groupTone(selectedGroup.id) : 0) : preferences.accent} data-density={preferences.density} data-text-size={preferences.textSize} data-wallpaper={preferences.wallpaper} data-bubbles={preferences.bubbles ? "on" : "off"} data-timestamps={preferences.timestamps ? "on" : "off"} data-banner={preferences.banner} data-mobile-panel={mobilePanel ?? undefined}>
      {selectedId && <GroupWorkspaceTools groupId={selectedId} userId={currentUserId} messages={messages} memberNames={Object.fromEntries(groupMembers.map((m) => [m.user_id, getUsername(m.profiles)]))} refresh={0} open={toolsOpen} onClose={() => setToolsOpen(false)} />}
      {threadRoot && selectedId && <MessageThread groupId={selectedId} root={threadRoot} messages={messages} onClose={() => setThreadRoot(null)} onRefresh={loadMessages} />}
      {overlay && overlay !== "shortcuts" && <WorkspaceSearch key={overlay} mode={overlay} groups={groups} saved={saved} summaries={summaries} username={username} currentUserId={currentUserId} onClose={() => setOverlay(null)} onSelect={selectResult} />}
      {overlay === "shortcuts" && <div className="workspace-overlay"><section className="workspace-dialog" role="dialog" aria-modal="true" aria-label="Tastenkürzel"><header><h2>Tastenkürzel</h2><button className="workspace-icon" onClick={() => setOverlay(null)} aria-label="Schließen"><X size={20} /></button></header><div className="workspace-content"><p>⌘ / Ctrl + K · Suche öffnen</p><p>Alt + Pfeil hoch / runter · Gruppe wechseln</p><p>Enter · Senden</p><p>Shift + Enter · Zeilenumbruch</p></div></section></div>}
      {mobilePanel && (
        <button className="chat-panel-backdrop" aria-label="Seitenleiste schließen" onClick={() => setMobilePanel(null)} />
      )}
      <aside className="chat-sidebar" aria-label="Gruppen">
        <button type="button" className="chat-panel-close" onClick={() => setMobilePanel(null)}>Schließen</button>
        <div className="chat-logo">
          <div className="brand">
            <Image
              className="brand-mark brand-logo"
              src="/brand/logo.svg"
              alt=""
              width={38}
              height={38}
            />
            <span>ClassHub</span>
          </div>
        </div>

        <button type="button" className={`group-item overview-nav ${!selectedGroup ? "active" : ""}`} onClick={() => selectGroup("")} aria-current={!selectedGroup ? "page" : undefined}>
          <span className="group-avatar"><LayoutGrid size={18} aria-hidden="true" /></span>
          <span>Übersicht</span>
        </button>
        <Link href="/private" prefetch={false} className="group-item private-messages-link" title="Private Nachrichten">
          <span className="group-avatar">
            <MessagesSquare size={18} aria-hidden="true" />
          </span>
          <span>Private Nachrichten</span>
        </Link>

        <div className="workspace-sidebar-tools">
          <button type="button" onClick={() => setOverlay("search")}><Search size={16} /> Suche <kbd>⌘/Ctrl K</kbd></button>
          <button type="button" onClick={() => setOverlay("saved")}><Bookmark size={16} /> Gespeichert</button>
          <button type="button" onClick={() => setOverlay("notifications")}><Bell size={16} /> Benachrichtigungen</button>
          <button type="button" onClick={() => setOverlay("shortcuts")}><Keyboard size={16} /> Tastenkürzel</button>
        </div>
        <div className="sidebar-heading">DEINE GRUPPEN</div>

        <div className="group-list">
          {groups.map((group) => (
            <button
              key={group.id}
              className={`group-item ${selectedId === group.id ? "active" : ""}`}
              onClick={() => selectGroup(group.id)}
              title={group.name}
            >
              <GroupMark id={group.id} />
              <span>{group.name}</span>
              {favorites.includes(group.id) && <Star size={13} aria-label="Favorit" fill="currentColor" />}
              {unreadCount(group.id) > 0 && <span className="workspace-badge">{unreadCount(group.id)}</span>}
            </button>
          ))}
        </div>

        <details className="group-actions-disclosure">
          <summary><Plus size={17} aria-hidden="true" /> Gruppe hinzufügen</summary>
        <div className="sidebar-heading">GRUPPE ERSTELLEN</div>

        <form action={createGroup} className="sidebar-form">
          <input name="name" placeholder="Gruppenname" minLength={2} maxLength={40} required />
          <button type="submit">
            <Plus size={18} aria-hidden="true" /> Erstellen
          </button>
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
        </details>

        <div className="sidebar-bottom">
          <ProfileModal
            username={username}
            initialDescription={initialDescription}
            initialAvatarUrl={initialAvatarUrl}
            role={selectedGroup?.role ?? null}
          />
          <div className="device-push-setting"><span>Push auf diesem Gerät</span><PushNotificationToggle /></div>
          <LogoutButton />
        </div>
      </aside>

      <section className="chat-main">
        <nav className="chat-mobile-nav" aria-label="Chat-Navigation">
          <button type="button" onClick={() => setMobilePanel("groups")}>Gruppen</button>
          {selectedGroup && <button type="button" onClick={() => setMobilePanel("members")}>Mitglieder &amp; Einstellungen</button>}
        </nav>
        {selectedGroup ? (
          <>
            <header className="chat-header workspace-group-banner">
              <div className="chat-header-info">
                <div>
                  <div className="chat-context"><Hash size={14} aria-hidden="true" /> Gruppenraum</div>
                  <h1>{selectedGroup.name}</h1>
                  <p>Gemeinsamer Gruppenchat · {groupMembers.length} Mitglieder</p>
                </div>
                <div className="group-call-actions">
                  <button type="button" className="group-call-button" title="Gruppen-Sprachanruf starten" aria-label="Gruppen-Sprachanruf starten" disabled={!!startingGroupCall || !!activeGroupCall || !!availableGroupCall || groupMembers.length < 2} onClick={() => void startGroupCall("audio")}>
                    <Phone size={18} aria-hidden="true" />
                  </button>
                  <button type="button" className="group-call-button" title="Gruppen-Videoanruf starten" aria-label="Gruppen-Videoanruf starten" disabled={!!startingGroupCall || !!activeGroupCall || groupMembers.length < 2} onClick={() => void startGroupCall("video")}>
                    <Video size={18} aria-hidden="true" />
                  </button>
                  <button type="button" className="group-call-button" title="Gruppenwerkzeuge" aria-label="Gruppenwerkzeuge" onClick={() => setToolsOpen(true)}><PanelsTopLeft size={18} /></button>
                  <button type="button" className="group-call-button" title="Favorit umschalten" aria-label="Favorit umschalten" aria-pressed={favorites.includes(selectedGroup.id)} onClick={() => toggleFavorite(selectedGroup.id)}><Star size={18} fill={favorites.includes(selectedGroup.id) ? "currentColor" : "none"} /></button>
                  <ChatMuteButton tag={`classhub-group-${selectedGroup.id}`} />
                </div>
              </div>

              <CopyGroupCode code={selectedGroup.join_code} />
            </header>

            {focusMessage && <button type="button" className="workspace-latest" onClick={() => setFocusMessage("")}>Zu den neuesten Nachrichten</button>}
            {availableGroupCall && (
              <div className="active-group-call-banner" role="status">
                <div className="active-group-call-copy">
                  <strong>{availableGroupCall.call_type === "video" ? "Videoanruf läuft" : "Sprachanruf läuft"}</strong>
                  <span>
                    {groupMembers.find((member) => member.user_id === availableGroupCall.caller_id)
                      ? getUsername(groupMembers.find((member) => member.user_id === availableGroupCall.caller_id)?.profiles ?? null)
                      : "Ein Gruppenmitglied"} hat den Anruf gestartet.
                  </span>
                </div>
                <button type="button" onClick={() => void joinActiveGroupCall()} disabled={joiningGroupCall}>
                  {joiningGroupCall ? "Verbinde …" : "Beitreten"}
                </button>
              </div>
            )}

            <div
              className="chat-messages"
              ref={messagesContainerRef}
              onScroll={(event) => {
                const element = event.currentTarget;
                shouldAutoScrollRef.current =
                  element.scrollHeight - element.scrollTop - element.clientHeight < 120;
              }}
            >
              {loading && messages.length === 0 ? (
                <div className="empty-chat">Nachrichten werden geladen …</div>
              ) : messages.length === 0 ? (
                <div className="empty-chat">
                  <span className="empty-chat-symbol"><MessagesSquare size={26} aria-hidden="true" /></span>
                  <h2>Willkommen in {selectedGroup.name}!</h2>
                  <p>Hier ist noch nichts los. Schreib die erste Nachricht.</p>
                </div>
              ) : (
                messages.map((message) => {
                  const isImage = message.attachment_type?.startsWith("image/");
                  const isAudio = message.attachment_type?.startsWith("audio/");

                  return (
                    <article data-message-id={message.id} className={`chat-message ${message.user_id === currentUserId ? "is-own" : ""}`} key={message.id}>
                      <div className="message-avatar" data-tone={groupTone(message.user_id)}>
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

                        {message.reply_to && (
                          <div className="message-reply-preview">
                            <strong>
                              <CornerUpLeft size={14} aria-hidden="true" />{" "}
                              {getUsername(message.reply_to.profiles)}
                            </strong>
                            <span>{message.reply_to.body || "Anhang"}</span>
                          </div>
                        )}

                        {message.body && <FormattedMessage text={message.body} />}

                        {message.attachment_url && isImage && (
                          <a href={message.attachment_url} target="_blank" rel="noreferrer">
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
                          <AudioMessagePlayer key={message.id} src={message.attachment_url} />
                        )}

                        {message.attachment_url && !isImage && !isAudio && (
                          <a
                            className="chat-file"
                            href={message.attachment_url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <span className="file-icon">
                              <FileText size={20} aria-hidden="true" />
                            </span>
                            <span className="file-details">
                              <strong>{message.attachment_name}</strong>
                              <small>{formatFileSize(message.attachment_size)}</small>
                            </span>
                            <Download size={18} aria-hidden="true" />
                          </a>
                        )}

                        {message.attachment_path && !message.attachment_url && (
                          <span className="attachment-unavailable">
                            Anhang momentan nicht verfügbar
                          </span>
                        )}

                        {message.reactions?.some((reaction) => reaction.count > 0) && (
                          <div className="message-reaction-bubbles" aria-label="Reaktionen auf diese Nachricht">
                            {message.reactions.filter((reaction) => reaction.count > 0).map((reaction) => (
                              <button type="button" key={reaction.emoji}
                                className={`message-reaction-bubble ${reaction.reacted_by_me ? "is-selected" : ""}`}
                                aria-pressed={reaction.reacted_by_me}
                                title={`Reaktion · ${reaction.count}`}
                                onClick={() => toggleReaction(message, reaction.emoji)}>
                                <ReactionIcon emoji={reaction.emoji} /><small>{reaction.count}</small>
                              </button>
                            ))}
                          </div>
                        )}

                        {[...(workspace.reactions.get(message.id) ?? new Map<string, Set<string>>())].filter(([, users]) => users.size > 0).map(([emoji, users]) =>
                          <button type="button" key={emoji} className={`message-reaction-bubble ${users.has(currentUserId) ? "is-selected" : ""}`} aria-pressed={users.has(currentUserId)} onClick={() => void addWorkspaceEvent({ kind: "reaction", id: message.id, emoji, active: !users.has(currentUserId) })}>{emoji} <small>{users.size}</small></button>)}
                        <div className="message-actions">
                          <button
                            type="button"
                            className="message-reply-button"
                            onClick={() => setReplyToMessage(message)}
                          >
                            <CornerUpLeft size={16} aria-hidden="true" /> Antworten
                          </button>

                          <button type="button" className="message-reply-button" title="Antwortverlauf öffnen" aria-label="Antwortverlauf öffnen" onClick={() => setThreadRoot(message)}><ThreadIcon size={16} /></button>
                          <button type="button" className="message-reply-button" title="Lesezeichen umschalten" aria-label="Lesezeichen umschalten" aria-pressed={saved.some((m) => m.id === message.id)} onClick={() => toggleSaved(message)}><Bookmark size={16} fill={saved.some((m) => m.id === message.id) ? "currentColor" : "none"} /></button>
                          <button type="button" className="message-reply-button" title="Nachricht anheften" aria-label="Nachricht anheften" onClick={() => void addWorkspaceEvent({ kind: "pin", id: message.id, active: true, excerpt: (message.body || message.attachment_name || "Anhang").slice(0, 1000), author: getUsername(message.profiles) })}><Pin size={16} /></button>
                          <div className="message-reaction-picker">
                            <button
                              type="button"
                              className="message-reaction-trigger"
                              title="Mit Reaktion reagieren"
                              aria-label="Mit Reaktion reagieren"
                              aria-expanded={openReactionMessageId === message.id}
                              onClick={() =>
                                setOpenReactionMessageId(
                                  openReactionMessageId === message.id ? null : message.id,
                                )
                              }
                            >
                              <Smile size={19} aria-hidden="true" />
                            </button>

                            {openReactionMessageId === message.id && (
                              <div className="message-reaction-menu">
                                {["👍", "❤️", "😂", "😮", "😢", "🔥", "🎉", "👏", "💡", "✅", "👀", "🙌"].map((emoji) => (
                                  <button
                                    type="button"
                                    key={emoji}
                                    title="Mit Reaktion antworten"
                                    onClick={() => {
                                      setOpenReactionMessageId(null);
                                      if (["👍", "❤️", "😂", "😮", "😢", "🔥"].includes(emoji)) void toggleReaction(message, emoji);
                                      else {
                                        const active = workspace.reactions.get(message.id)?.get(emoji)?.has(currentUserId) ?? false;
                                        void addWorkspaceEvent({ kind: "reaction", id: message.id, emoji, active: !active });
                                      }
                                    }}
                                  >
                                    {["👍", "❤️", "😂", "😮", "😢", "🔥"].includes(emoji) ? <ReactionIcon emoji={emoji} size={20} /> : <span>{emoji}</span>}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })
              )}

              {typingText && (
                <div className="typing-indicator">
                  <span>{typingText}</span>
                  <span className="typing-dots" aria-label="Schreibt">
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
              )}

            </div>

            <div className="chat-composer">
              {error && <div className="chat-error">{error}</div>}

              {replyToMessage && (
                <div className="composer-reply-preview">
                  <div>
                    <strong>Antwort an {getUsername(replyToMessage.profiles)}</strong>
                    <span>{replyToMessage.body || replyToMessage.attachment_name || "Anhang"}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyToMessage(null)}
                    aria-label="Antwort abbrechen"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>
              )}

              {mentionSuggestions.length > 0 && (
                <div className="mention-suggestions">
                  {mentionSuggestions.map((member) => (
                    <button
                      type="button"
                      key={member.userId}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertMention(member.username)}
                    >
                      <span className="mention-avatar">
                        {member.username.slice(0, 1).toUpperCase()}
                      </span>
                      @{member.username}
                    </button>
                  ))}
                </div>
              )}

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
                    <span className="file-icon">
                      <FileText size={20} aria-hidden="true" />
                    </span>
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
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>
              )}

              {recording && (
                <div className="recording-bar">
                  <span className="recording-dot" />
                  Aufnahme läuft ·{" "}
                  {Math.floor(recordingSeconds / 60)
                    .toString()
                    .padStart(2, "0")}
                  :{(recordingSeconds % 60).toString().padStart(2, "0")}
                  <button type="button" onClick={() => stopRecording(true)} disabled={sending}>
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
                  <Plus size={20} aria-hidden="true" />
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
                    <Mic size={21} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={sending || recording || (!messageText.trim() && !selectedFile)}
                  >
                    {sending ? "Lädt …" : "Senden"}
                  </button>
                )}
              </form>

              <div className="composer-hint">
                Dateien anhängen · Sprachnachrichten aufnehmen · Enter zum Senden
              </div>
            </div>
          </>
        ) : (
          <WorkspaceOverview username={username} summaries={summaries} seen={seen} currentUserId={currentUserId} onSelectMessage={selectResult} groups={groups.slice().sort((a,b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)) || (summaries[b.id]?.[0]?.created_at ?? "").localeCompare(summaries[a.id]?.[0]?.created_at ?? ""))} onSelectGroup={selectGroup} />
        )}
      </section>

      {/* RECHTE MITGLIEDERLISTE MIT ANKLICKBARER PROFILANSICHT */}

      <aside className="chat-sidebar right" aria-label="Mitglieder und Gruppeneinstellungen" tabIndex={0}>
        <button type="button" className="chat-panel-close" onClick={() => setMobilePanel(null)}>Schließen</button>
        <div className="members-panel-title">Mitglieder</div>
        <div className="members-panel-status">
          <span className="profile-online-dot online" />
          {presence.filter((person) => person.online && groupMembers.some((member) => member.user_id === person.user_id)).length} online · {groupMembers.length} Mitglieder
        </div>
        <div className="sidebar-heading">GRUPPENMITGLIEDER</div>

      {selectedGroup && groupMembers.length ? (
          groupMembers.map((member) => {
            const profile = Array.isArray(member.profiles) ? member.profiles[0] : member.profiles;

            const name = profile?.username ?? "Unbekannt";

            const presenceMember = presence.find((person) => person.user_id === member.user_id);

            const isOnline = presenceMember?.online ?? false;
            const isOwnProfile = member.user_id === currentUserId;

            return (
              <div className="member-item" key={member.user_id}>
                {workspace.statuses.has(member.user_id) && <span className="workspace-member-status">{({ online: "Online", lernen: "Beim Lernen", beschaeftigt: "Beschäftigt", abwesend: "Abwesend" } as Record<string, string>)[workspace.statuses.get(member.user_id) ?? ""] || ""}</span>}
                <ProfileModal
                  username={name}
                  initialDescription={profile?.description ?? ""}
                  initialAvatarUrl={profile?.avatar_url ?? null}
                  role={member.role}
                  isOwnProfile={isOwnProfile}
                  isOnline={isOnline}
                  privateCode={profile?.private_code ?? null}
                />
              </div>
            );
          })
        ) : (
          <p className="members-empty">Keine Mitglieder gefunden.</p>
        )}

        {selectedGroup && (
          <ChatPreferences value={preferences} onChange={updatePreferences} onReset={resetPreferences} />
        )}

        {selectedGroup && (
          <GroupManagementPanel
            groupId={selectedGroup.id}
            groupName={selectedGroup.name}
            joinCode={selectedGroup.join_code}
            role={selectedGroup.role}
            currentUserId={currentUserId}
            members={groupMembers}
            onGroupUpdated={(name, joinCode) => {
              setGroups((previous) =>
                previous.map((group) =>
                  group.id === selectedGroup.id
                    ? { ...group, name, join_code: joinCode ?? group.join_code }
                    : group,
                ),
              );
            }}
          />
        )}
      </aside>

      {activeGroupCall && (
        <GroupCallWindow
          groupId={activeGroupCall.groupId}
          callId={activeGroupCall.callId}
          callType={activeGroupCall.callType}
          role={activeGroupCall.role}
          onClose={() => setActiveGroupCall(null)}
        />
      )}
    </main>
  );
}
