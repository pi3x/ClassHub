"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import LogoutButton from "@/components/LogoutButton";
import ProfileModal from "@/components/ProfileModal";
import GroupManagementPanel from "@/components/GroupManagementPanel";
import PushNotificationToggle from "@/components/PushNotificationToggle";
import GroupCallWindow from "@/components/GroupCallWindow";
import CopyGroupCode from "@/components/CopyGroupCode";
import GroupMark, { groupTone } from "@/components/GroupMark";
import WorkspaceOverview from "@/components/WorkspaceOverview";
import PrivateMessagesWorkspace, { type PrivateOverview } from "@/components/PrivateMessagesWorkspace";
import UnifiedContactsManager from "@/components/UnifiedContactsManager";
import ChatPreferences, { accentStyle, useChatPreferences } from "@/components/ChatPreferences";
import ChatMuteButton from "@/components/ChatMuteButton";
import AudioMessagePlayer from "@/components/AudioMessagePlayer";
import ComposerFormatting from "@/components/ComposerFormatting";
import MobileNavigation from "@/components/MobileNavigation";
import OfflineDraftNotice from "@/components/OfflineDraftNotice";
import { BannerArtwork } from "@/components/SpaceArtwork";
import { appearanceStyle, type GroupAppearance } from "@/lib/group-appearance";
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
  LayoutGrid, Send, Search, Bookmark, Bell, Pin, MessagesSquare as ThreadIcon, PanelsTopLeft, Star, Keyboard, Users,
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
  const [selectedPrivateId, setSelectedPrivateId] = useState("");
  const [privateOverview, setPrivateOverview] = useState<PrivateOverview | null>(null);
  const [contactsError, setContactsError] = useState(false);
  const [sidebarQuery, setSidebarQuery] = useState("");
  const [privateSeen, setPrivateSeen] = useState<Record<string, string>>({});
  const refreshContacts = useCallback(async () => {
    try {
      const response = await fetch("/api/private/overview", { cache: "no-store" });
      if (!response.ok) throw new Error("Kontakte konnten nicht geladen werden.");
      setPrivateOverview(await response.json());
      setContactsError(false);
    } catch { setContactsError(true); }
  }, []);
  useEffect(() => pollWhileVisible(refreshContacts, 15000), [refreshContacts]);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [overlay, setOverlay] = useState<"search" | "saved" | "notifications" | "shortcuts" | null>(null);
  const [threadRoot, setThreadRoot] = useState<Message | null>(null);
  const [saved, setSaved] = useState<SavedMessage[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [seen, setSeen] = useState<Record<string, string>>({});
  const [summaries, setSummaries] = useState<Record<string, { id: string; user_id: string; body: string; created_at: string; reply_to_me?: boolean }[]>>({});
  const [workspaceRecords, setWorkspaceRecords] = useState<WorkspaceRecord[]>([]);
  const [appearances, setAppearances] = useState<Record<string, GroupAppearance>>({});
  const [focusMessage, setFocusMessage] = useState("");
  const messageRevision = useRef<{ key: string; value: string } | null>(null);
  const { preferences, update: updatePreferences, reset: resetPreferences } = useChatPreferences(currentUserId, selectedId);
  const [mobilePanel, setMobilePanel] = useState<"groups" | "members" | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const panel = params.get("panel");
    const conversationId = params.get("conversationId");
    if (conversationId) setSelectedPrivateId(conversationId);
    if (panel === "contacts") {
      if (window.matchMedia("(max-width: 700px)").matches) setMobilePanel("groups");
      window.setTimeout(() => {
        const details = document.querySelector<HTMLDetailsElement>(".unified-contact-manager");
        if (details) { details.open = true; details.scrollIntoView({ block: "nearest" }); }
      }, 100);
    }
    if (panel === "groups" && window.matchMedia("(max-width: 700px)").matches) setMobilePanel("groups");
    if (panel === "notifications") setOverlay("notifications");
  }, []);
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
  const composerRef = useRef<HTMLTextAreaElement>(null);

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
    setPrivateSeen(readLocal(`private-seen:${currentUserId}`, {}));
  }, [currentUserId]);

  useEffect(() => {
    const controller = new AbortController();
    const stop = pollWhileVisible(async () => {
      try {
        const response = await fetch("/api/group-appearances", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted) setAppearances((old) => {
          const incoming = data.appearances as Record<string, GroupAppearance> ?? {};
          const next: Record<string, GroupAppearance> = {};
          let changed = Object.keys(old).length !== Object.keys(incoming).length;
          for (const [id, value] of Object.entries(incoming)) {
            next[id] = JSON.stringify(old[id]) === JSON.stringify(value) ? old[id] : value;
            if (next[id] !== old[id]) changed = true;
          }
          return changed ? next : old;
        });
      } catch { /* Beim nächsten Aufruf erneut laden. */ }
    }, 120000);
    return () => { controller.abort(); stop(); };
  }, []);

  useEffect(() => {
    if (selectedId) writeLocal(`draft:${currentUserId}:${selectedId}`, messageText);
  }, [currentUserId, selectedId, messageText]);

  useEffect(() => {
    const controller = new AbortController();
    async function refreshSummaries() {
      try {
        const response = await fetch("/api/workspace-summary", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted) setSummaries(data.summaries ?? {});
      } catch { /* Beim nächsten Aufruf erneut laden. */ }
    }
    const stop = pollWhileVisible(refreshSummaries, 60000);
    return () => { controller.abort(); stop(); };
  }, [groups]);

  useEffect(() => {
    setWorkspaceRecords([]);
    if (!selectedId) return;
    const controller = new AbortController();
    let cursor: string | null = null;
    async function refreshWorkspace() {
      try {
        if (!cursor) {
          const pages: WorkspaceRecord[][] = [];
          let before: string | null = null;
          do {
            const params = new URLSearchParams({ workspace: "1" });
            if (before) params.set("before", before);
            const response = await fetch(`/api/groups/${selectedId}/messages?${params}`, { cache: "no-store", signal: controller.signal });
            if (!response.ok) return;
            const data = await response.json();
            pages.unshift(data.records ?? []); before = data.next ?? null;
          } while (before);
          const records = pages.flat();
          if (!controller.signal.aborted) {
            setWorkspaceRecords(records);
            cursor = records.at(-1)?.created_at ?? null;
          }
          return;
        }
        const incoming: WorkspaceRecord[] = [];
        let offset: number | null = 0;
        while (offset !== null) {
          const params: URLSearchParams = new URLSearchParams({ workspace: "1", after: cursor, offset: String(offset) });
          const response = await fetch(`/api/groups/${selectedId}/messages?${params}`, { cache: "no-store", signal: controller.signal });
          if (!response.ok) return;
          const data = await response.json();
          incoming.push(...(data.records ?? [])); offset = data.nextOffset ?? null;
        }
        if (!controller.signal.aborted && incoming.length) {
          cursor = incoming.at(-1)?.created_at ?? cursor;
          setWorkspaceRecords((old) => {
            const byId = new Map([...old, ...incoming].map((record) => [record.id, record]));
            return [...byId.values()].sort((a,b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
          });
        }
      } catch { /* Beim nächsten Intervall erneut laden. */ }
    }
    const stop = pollWhileVisible(refreshWorkspace, 30000);
    return () => { controller.abort(); stop(); };
  }, [selectedId]);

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
        setSelectedPrivateId(""); setSelectedId(id); setReplyToMessage(null); setSelectedFile(null); setFocusMessage(""); setMobilePanel(null);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [groups, selectedId, currentUserId, recording]);

  const workspace = workspaceSnapshot(workspaceRecords);
  const selectedGroup = groups.find((group) => group.id === selectedId);
  const selectedContact = privateOverview?.contacts.find((contact) => contact.conversationId === selectedPrivateId);
  const selectedLastCreatedAt = selectedContact?.lastMessage?.createdAt;
  useEffect(() => {
    if (!selectedPrivateId || !selectedLastCreatedAt) return;
    setPrivateSeen((old) => {
      if ((old[selectedPrivateId] ?? "") >= selectedLastCreatedAt) return old;
      const next = { ...old, [selectedPrivateId]: selectedLastCreatedAt };
      writeLocal(`private-seen:${currentUserId}`, next);
      return next;
    });
  }, [selectedPrivateId, selectedLastCreatedAt, currentUserId]);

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
    if (!selectedFile || !(selectedFile.type.startsWith("image/") || selectedFile.type.startsWith("audio/"))) {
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
    return pollWhileVisible(loadTypingUsers, 4000);
  }, [selectedId, loadTypingUsers]);

  /* NACHRICHTEN LADEN – AUDIO-URLS STABIL HALTEN */

  const loadMessages = useCallback(async () => {
    if (!selectedId) return false;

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
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ein Fehler ist aufgetreten.");
      return false;
    } finally {
      setLoading(false);
    }
  }, [selectedId, focusMessage]);

  const refreshMessages = useCallback(async () => {
    if (!selectedId) return;
    const key = selectedId + ":" + focusMessage;
    try {
      const response = await fetch(`/api/groups/${selectedId}/messages?revision=1`, { cache: "no-store" });
      if (!response.ok) { await loadMessages(); return; }
      const data = await response.json();
      if (messageRevision.current?.key === key && messageRevision.current.value === data.revision) return;
      if (await loadMessages()) messageRevision.current = { key, value: data.revision };
    } catch { await loadMessages(); }
  }, [selectedId, focusMessage, loadMessages]);

  useEffect(() => {
    setMessages([]);
    setLoading(true);
    messageRevision.current = null;
    if (!selectedId) return;
    return pollWhileVisible(refreshMessages, 10000);
  }, [selectedId, refreshMessages]);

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

        setSelectedFile(audioFile);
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

  function selectContact(id: string) {
    selectGroup("");
    setSelectedPrivateId(id);
    window.history.replaceState(null, "", `/hub?conversationId=${encodeURIComponent(id)}`);
    setOverlay(null);
  }

  function openContacts() {
    if (window.matchMedia("(max-width: 700px)").matches) setMobilePanel("groups");
    setOverlay(null);
    window.setTimeout(() => {
      const details = document.querySelector<HTMLDetailsElement>(".unified-contact-manager");
      if (details) { details.open = true; details.scrollIntoView({ block: "nearest" }); }
    }, 50);
  }

  function showGroupList() {
    if (window.matchMedia("(max-width: 700px)").matches) setMobilePanel("groups");
    window.setTimeout(() => document.getElementById("unified-groups-heading")?.scrollIntoView({ block: "nearest" }), 50);
  }

  function showContactList() {
    if (window.matchMedia("(max-width: 700px)").matches) setMobilePanel("groups");
    window.setTimeout(() => document.getElementById("unified-contacts-heading")?.scrollIntoView({ block: "nearest" }), 50);
  }

  function selectGroup(id: string) {
    if (new URLSearchParams(window.location.search).has("conversationId") || new URLSearchParams(window.location.search).has("panel")) {
      window.history.replaceState(null, "", "/hub");
    }
    setSelectedPrivateId("");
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
    <main className="chat-layout" style={{ ...appearanceStyle(preferences.accent === "auto" && selectedGroup ? appearances[selectedGroup.id] : undefined), ...accentStyle(preferences) }} data-view={selectedPrivateId ? "private" : selectedGroup ? "group" : "overview"} data-tone={preferences.accent === "auto" ? (selectedGroup ? groupTone(selectedGroup.id) : 0) : preferences.accent} data-density={preferences.density} data-text-size={preferences.textSize} data-wallpaper={preferences.wallpaper} data-bubbles={preferences.bubbles ? "on" : "off"} data-timestamps={preferences.timestamps ? "on" : "off"} data-banner={preferences.banner} data-mobile-panel={mobilePanel ?? undefined}>
      {selectedId && <GroupWorkspaceTools groupId={selectedId} userId={currentUserId} messages={messages} memberNames={Object.fromEntries(groupMembers.map((m) => [m.user_id, getUsername(m.profiles)]))} refresh={0} open={toolsOpen} onClose={() => setToolsOpen(false)} />}
      <MobileNavigation active={selectedPrivateId ? "private" : selectedGroup ? "groups" : "overview"}
        onOverview={() => selectGroup("")}
        onGroups={showGroupList}
        onPrivate={showContactList}
        onActivity={() => { setMobilePanel(null); setOverlay("notifications"); }} />
      {threadRoot && selectedId && <MessageThread groupId={selectedId} root={threadRoot} messages={messages} onClose={() => setThreadRoot(null)} onRefresh={async () => { await loadMessages(); }} />}
      {overlay && overlay !== "shortcuts" && <WorkspaceSearch key={overlay} mode={overlay} groups={groups} saved={saved} summaries={summaries} username={username} currentUserId={currentUserId} onClose={() => setOverlay(null)} onSelect={selectResult} onSelectContact={selectContact} onOpenContacts={openContacts} />}
      {overlay === "shortcuts" && <div className="workspace-overlay"><section className="workspace-dialog" role="dialog" aria-modal="true" aria-label="Tastenkürzel"><header><h2>Tastenkürzel</h2><button className="workspace-icon" onClick={() => setOverlay(null)} aria-label="Schließen"><X size={20} /></button></header><div className="workspace-content"><p>⌘ / Ctrl + K · Suche öffnen</p><p>Alt + Pfeil hoch / runter · Gruppe wechseln</p><p>Enter · Senden</p><p>Shift + Enter · Zeilenumbruch</p></div></section></div>}
      {mobilePanel && (
        <button className="chat-panel-backdrop" aria-label="Seitenleiste schließen" onClick={() => setMobilePanel(null)} />
      )}
      <aside className="chat-sidebar" aria-label="Chats und Kontakte">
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

        <button type="button" className={`group-item overview-nav ${!selectedGroup && !selectedPrivateId ? "active" : ""}`} onClick={() => selectGroup("")} aria-current={!selectedGroup && !selectedPrivateId ? "page" : undefined}>
          <span className="group-avatar"><LayoutGrid size={18} aria-hidden="true" /></span>
          <span>Übersicht</span>
        </button>
        <div className="workspace-sidebar-tools compact-tools">
          <button type="button" className="sidebar-search" onClick={() => setOverlay("search")}><Search size={16} /> <span>Suche</span><kbd>⌘/Ctrl K</kbd></button>
          <div className="sidebar-tool-row">
            <button type="button" title="Gespeichert" aria-label="Gespeichert" onClick={() => setOverlay("saved")}><Bookmark size={17} /></button>
            <button type="button" title="Benachrichtigungen" aria-label="Benachrichtigungen" onClick={() => setOverlay("notifications")}><Bell size={17} /></button>
            <button type="button" title="Tastenkürzel" aria-label="Tastenkürzel" onClick={() => setOverlay("shortcuts")}><Keyboard size={17} /></button>
          </div>
        </div>
        <label className="unified-sidebar-search">
          <Search size={16} aria-hidden="true" />
          <input value={sidebarQuery} onChange={(event) => setSidebarQuery(event.target.value)} placeholder="Chats filtern" aria-label="Gruppen und Kontakte filtern" />
          {sidebarQuery && <button type="button" aria-label="Filter löschen" onClick={() => setSidebarQuery("")}><X size={14} /></button>}
        </label>
        <div id="unified-groups-heading" className="sidebar-heading">GRUPPEN</div>

        <div className="group-list">
          {groups.filter((group) => group.name.toLocaleLowerCase().includes(sidebarQuery.trim().toLocaleLowerCase())).map((group) => (
            <button
              key={group.id}
              className={`group-item ${selectedId === group.id ? "active" : ""}`}
              onClick={() => selectGroup(group.id)}
              title={group.name}
            >
              <GroupMark id={group.id} appearance={appearances[group.id]} />
              <span>{group.name}</span>
              {favorites.includes(group.id) && <Star size={13} aria-label="Favorit" fill="currentColor" />}
              {unreadCount(group.id) > 0 && <span className="workspace-badge">{unreadCount(group.id)}</span>}
            </button>
          ))}
        </div>

        <div id="unified-contacts-heading" className="sidebar-heading unified-contacts-heading">KONTAKTE <span>{privateOverview?.contacts.length ?? 0}</span></div>
        <div className="group-list unified-contact-list">
          {privateOverview?.contacts
            .filter((contact) => contact.username.toLocaleLowerCase().includes(sidebarQuery.trim().toLocaleLowerCase()))
            .sort((a, b) => (b.lastMessage?.createdAt ?? "").localeCompare(a.lastMessage?.createdAt ?? "") || a.username.localeCompare(b.username))
            .map((contact) => {
              const last = contact.lastMessage;
              const unread = !!last && last.senderId !== currentUserId && last.createdAt > (privateSeen[contact.conversationId] ?? "") && selectedPrivateId !== contact.conversationId;
              const preview = last ? (last.type === "audio" ? "Sprachnachricht" : last.body || "Anhang") : "Chat starten";
              return <button type="button" key={contact.conversationId}
                className={`group-item unified-contact-row ${selectedPrivateId === contact.conversationId ? "active" : ""}`}
                onClick={() => selectContact(contact.conversationId)} aria-current={selectedPrivateId === contact.conversationId ? "page" : undefined}>
                <span className="unified-avatar">{contact.avatarUrl ? <Image src={contact.avatarUrl} alt="" width={36} height={36} unoptimized /> : contact.username.slice(0, 1).toUpperCase()}</span>
                <span className="unified-row-copy"><strong>{contact.username}</strong><small>{preview}</small></span>
                {unread && <span className="unified-unread-dot" aria-label="Ungelesene Nachricht" />}
              </button>;
            })}
          {contactsError && <p className="unified-sidebar-note">Kontakte konnten gerade nicht geladen werden.</p>}
          {!contactsError && privateOverview && !privateOverview.contacts.length && <p className="unified-sidebar-note">Noch keine Kontakte.</p>}
        </div>
        <UnifiedContactsManager code={privateOverview?.privateCode ?? ""} requests={privateOverview?.incomingRequests ?? []} onChanged={refreshContacts} onOpen={selectContact} />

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
        {selectedPrivateId ? (
          selectedContact ? <PrivateMessagesWorkspace key={selectedPrivateId} currentUserId={currentUserId} username={username} embeddedContact={selectedContact} onBack={showContactList} />
            : <div className="unified-loading">{contactsError ? "Kontakte konnten nicht geladen werden." : privateOverview ? "Dieser Kontakt ist nicht verfügbar." : "Kontakt wird geladen …"} <button type="button" onClick={() => selectGroup("")}>Zur Übersicht</button></div>
        ) : selectedGroup ? (
          <>
            <header key={selectedGroup.id} className="chat-header workspace-group-banner">
              <BannerArtwork seed={selectedGroup.id} pattern={appearances[selectedGroup.id]?.pattern} />
              <div className="chat-header-info">
                <div className="header-group-mark"><GroupMark id={selectedGroup.id} appearance={appearances[selectedGroup.id]} /></div>
                <div className="header-group-copy">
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
                  <button type="button" className="group-call-button mobile-members-trigger" title="Mitglieder und Einstellungen" aria-label="Mitglieder und Einstellungen" onClick={() => setMobilePanel("members")}><Users size={18} /></button>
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
              <OfflineDraftNotice />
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
                  {previewUrl && selectedFile.type.startsWith("audio/") ? (
                    <AudioMessagePlayer src={previewUrl} />
                  ) : previewUrl ? (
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
                    <strong>{selectedFile.type.startsWith("audio/") ? "Sprachnachricht" : selectedFile.name}</strong>
                    <small>{selectedFile.type.startsWith("audio/") ? "Anhören vor dem Senden" : formatFileSize(selectedFile.size)}</small>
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
                    Aufnahme fertigstellen
                  </button>
                </div>
              )}

              <ComposerFormatting inputRef={composerRef} value={messageText} onChange={setMessageText} disabled={recording} />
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
                  ref={composerRef}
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
                    {sending ? "Lädt …" : <><Send size={17} aria-hidden="true" /> Senden</>}
                  </button>
                )}
              </form>

              <div className="composer-hint">
                Dateien anhängen · Sprachnachrichten aufnehmen · Enter zum Senden
              </div>
            </div>
          </>
        ) : (
          <WorkspaceOverview contacts={privateOverview?.contacts ?? []} contactsError={contactsError} onSelectContact={selectContact} onOpenContacts={showContactList} appearances={appearances} username={username} summaries={summaries} seen={seen} currentUserId={currentUserId} onSelectMessage={selectResult} groups={groups.slice().sort((a,b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)) || (summaries[b.id]?.[0]?.created_at ?? "").localeCompare(summaries[a.id]?.[0]?.created_at ?? ""))} onSelectGroup={selectGroup} />
        )}
      </section>

      {/* RECHTE MITGLIEDERLISTE MIT ANKLICKBARER PROFILANSICHT */}

      <aside className="chat-sidebar right" aria-label="Mitglieder und Gruppeneinstellungen" tabIndex={0}>
        <button type="button" className="chat-panel-close" onClick={() => setMobilePanel(null)}>Schließen</button>
        <details className="workspace-panel-section" open>
        <summary><span>Mitglieder</span><small>{groupMembers.length}</small></summary>
        <div className="members-panel-title panel-title-hidden">Mitglieder</div>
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

        </details>
        {selectedGroup && <details className="workspace-panel-section">
          <summary><span>Gruppenwerkzeuge</span></summary>
          <button type="button" className="panel-open-tools" onClick={() => { setToolsOpen(true); setMobilePanel(null); }}><PanelsTopLeft size={16} /> Werkzeuge öffnen</button>
        </details>}
        {selectedGroup && <details className="workspace-panel-section">
          <summary><span>Persönliche Darstellung</span></summary>
          <ChatPreferences value={preferences} onChange={updatePreferences} onReset={resetPreferences} />
        </details>}

        {selectedGroup && <details className="workspace-panel-section">
          <summary><span>Gruppenverwaltung</span></summary>
          <GroupManagementPanel
            appearance={appearances[selectedGroup.id]}
            onAppearanceSaved={(appearance) => setAppearances((old) => ({ ...old, [selectedGroup.id]: appearance }))}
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
        </details>}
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
