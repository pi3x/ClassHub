"use client";

import PrivateCallWindow from "@/components/PrivateCallWindow";
import PushNotificationToggle from "@/components/PushNotificationToggle";
import ChatMuteButton from "@/components/ChatMuteButton";
import ClearChatControl, { isAfterClear } from "@/components/ClearChatControl";
import AudioMessagePlayer from "@/components/AudioMessagePlayer";
import ComposerFormatting from "@/components/ComposerFormatting";
import FormattedMessage from "@/components/FormattedMessage";
import MobileNavigation from "@/components/MobileNavigation";
import OfflineDraftNotice from "@/components/OfflineDraftNotice";
import { readLocal, writeLocal } from "@/lib/personal-workspace";
import Link from "next/link";
import Image from "next/image";
import { pollWhileVisible } from "@/lib/visible-polling";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Mic,
  Phone,
  Send,
  Video,
  X,
  Plus,
  Mail,
  CornerUpLeft,
} from "lucide-react";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

export type Contact = {
  conversationId: string;
  userId: string;
  username: string;
  avatarUrl: string | null;
  lastMessage?: { body: string; createdAt: string; senderId: string; type: string } | null;
};

export type IncomingRequest = {
  id: string;
  userId: string;
  username: string;
  avatarUrl: string | null;
  createdAt: string;
};

type PrivateMessage = {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
  message_type: "text" | "image" | "file" | "audio";
  attachment_path?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_type?: string | null;
  attachment_size?: number | null;
  optimistic?: boolean;
};

export type PrivateOverview = {
  privateCode: string;
  incomingRequests: IncomingRequest[];
  contacts: Contact[];
};

type ActivePrivateCall = {
  id: string;
  conversation_id: string;
  call_type: "audio" | "video";
};

function formatDisplayName(value: string) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function splitQuotedReply(body: string) {
  const match = body.match(/^> ([^\n]+)\n\n([\s\S]*)$/);
  return match ? { quote: match[1], text: match[2] } : { quote: "", text: body };
}

function formatFileSize(size?: number | null) {
  if (!size) return "";
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export default function PrivateMessagesWorkspace({
  currentUserId,
  username,
  embeddedContact,
  onBack,
  clearedAt,
  onClear,
  onRestore,
}: {
  currentUserId: string;
  username: string;
  embeddedContact?: Contact;
  onBack?: () => void;
  clearedAt?: string;
  onClear?: () => void;
  onRestore?: () => void;
}) {
  const [overview, setOverview] = useState<PrivateOverview | null>(null);
  const [selectedConversationId, setSelectedConversationId] = useState(
    embeddedContact?.conversationId ?? "",
  );
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [messages, setMessages] = useState<PrivateMessage[]>([]);
  const visibleMessages = messages.filter((message) => isAfterClear(message.created_at, clearedAt));
  const [codeInput, setCodeInput] = useState("");
  const [draft, setDraft] = useState("");

  function updateDraft(value: string) {
    setDraft(value);
    if (selectedConversationId)
      writeLocal(`private-draft:${currentUserId}:${selectedConversationId}`, value);
  }
  const [replyTarget, setReplyTarget] = useState<PrivateMessage | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [activeCall, setActiveCall] = useState<ActivePrivateCall | null>(null);
  const [startingCall, setStartingCall] = useState<"audio" | "video" | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelRecordingRef = useRef(false);

  const selectedContact = useMemo(
    () =>
      embeddedContact ??
      overview?.contacts.find((contact) => contact.conversationId === selectedConversationId) ??
      null,
    [embeddedContact, overview, selectedConversationId],
  );

  const loadOverview = useCallback(async () => {
    try {
      const response = await fetch("/api/private/overview", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Private Nachrichten konnten nicht geladen werden.");
      setOverview(data);
      setError("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Private Nachrichten konnten nicht geladen werden.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMessages = useCallback(async (conversationId: string, quiet = false) => {
    try {
      const response = await fetch(
        "/api/private/conversations/" + encodeURIComponent(conversationId) + "/messages",
        { cache: "no-store" },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Nachrichten konnten nicht geladen werden.");
      setMessages((current) => {
        const optimistic = current.filter((message) => message.optimistic);
        const serverIds = new Set((data.messages as PrivateMessage[]).map((message) => message.id));
        const remainingOptimistic = optimistic.filter(
          (message) =>
            !serverIds.has(message.id) &&
            !data.messages.some(
              (server: PrivateMessage) =>
                server.sender_id === message.sender_id &&
                server.body === message.body &&
                server.created_at >= message.created_at,
            ),
        );
        return [...(data.messages as PrivateMessage[]), ...remainingOptimistic].sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
        );
      });
      if (!quiet) setError("");
    } catch (err) {
      if (!quiet)
        setError(err instanceof Error ? err.message : "Nachrichten konnten nicht geladen werden.");
    }
  }, []);

  useEffect(() => {
    if (embeddedContact) return;
    const requestedConversationId = new URLSearchParams(window.location.search).get(
      "conversationId",
    );
    if (requestedConversationId) {
      setSelectedConversationId(requestedConversationId);
      setMobileShowChat(true);
    }
  }, [embeddedContact]);

  useEffect(() => {
    if (embeddedContact) return;
    return pollWhileVisible(loadOverview, 30000);
  }, [embeddedContact, loadOverview]);

  useEffect(() => {
    cancelRecordingRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    setRecording(false);
    setMessages([]);
    setDraft(
      selectedConversationId
        ? readLocal(`private-draft:${currentUserId}:${selectedConversationId}`, "")
        : "",
    );
    setReplyTarget(null);
    setSelectedFile(null);

    if (!selectedConversationId) return;

    void loadMessages(selectedConversationId);

    const eventsUrl = `/api/private/conversations/${encodeURIComponent(selectedConversationId)}/events`;

    const eventSource = new EventSource(eventsUrl);

    eventSource.onmessage = () => {
      void loadMessages(selectedConversationId, true);
    };

    eventSource.onerror = () => {
      // EventSource versucht automatisch, die Verbindung wiederherzustellen.
      void loadMessages(selectedConversationId, true);
    };

    // Sicherheitsnetz, falls Realtime vorübergehend nicht erreichbar ist.
    const fallbackInterval = window.setInterval(
      () => void loadMessages(selectedConversationId, true),
      30000,
    );

    return () => {
      eventSource.close();
      window.clearInterval(fallbackInterval);
    };
  }, [selectedConversationId, loadMessages, currentUserId]);

  useEffect(() => {
    if (
      !selectedFile ||
      !(selectedFile.type.startsWith("image/") || selectedFile.type.startsWith("audio/"))
    ) {
      setPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  useEffect(() => {
    if (!draft) {
      if (textareaRef.current) textareaRef.current.style.height = "40px";
      return;
    }
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "40px";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 130)}px`;
  }, [draft]);

  useEffect(() => {
    if (!recording) return;
    const interval = window.setInterval(() => setRecordingSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(interval);
  }, [recording]);

  useEffect(() => {
    if (shouldAutoScrollRef.current) {
      messageListRef.current?.scrollTo({
        top: messageListRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [messages]);

  useEffect(() => {
    return () => {
      cancelRecordingRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== "inactive")
        recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function addContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/private/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeInput }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Anfrage konnte nicht gesendet werden.");
      setCodeInput("");
      setNotice("Kontaktanfrage wurde gesendet.");
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Anfrage konnte nicht gesendet werden.");
    }
  }

  async function respondToRequest(requestId: string, action: "accept" | "decline") {
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/private/requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, action }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Anfrage konnte nicht bearbeitet werden.");
      if (action === "accept" && data.conversationId) {
        setSelectedConversationId(data.conversationId);
        setNotice("Kontakt hinzugefügt. Dein privater Chat ist bereit.");
      } else {
        setNotice("Kontaktanfrage abgelehnt.");
      }
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Anfrage konnte nicht bearbeitet werden.");
    }
  }

  async function uploadFile(file: File, text = "") {
    if (!selectedConversationId || sending) return;
    if (file.size > 20 * 1024 * 1024) {
      setError("Die Datei darf maximal 20 MB groß sein.");
      return;
    }

    setSending(true);
    setError("");
    shouldAutoScrollRef.current = true;

    const formData = new FormData();
    formData.append("file", file);
    formData.append("message", text);

    try {
      const response = await fetch(
        `/api/private/conversations/${encodeURIComponent(selectedConversationId)}/messages`,
        { method: "POST", body: formData },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Upload fehlgeschlagen.");
      updateDraft("");
      setReplyTarget(null);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadMessages(selectedConversationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Datei konnte nicht hochgeladen werden.");
    } finally {
      setSending(false);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const replyName =
      replyTarget?.sender_id === currentUserId ? username : (selectedContact?.username ?? "");
    const quote = replyTarget
      ? `> ${replyName}: ${(splitQuotedReply(replyTarget.body).text || replyTarget.attachment_name || "Anhang").replace(/\s+/g, " ").slice(0, 140)}\n\n`
      : "";
    const message = (quote + (draft.trim() || (selectedFile && quote ? "Anhang" : ""))).trim();
    if (message.length > 2000) {
      setError("Antwort und Nachricht dürfen zusammen höchstens 2000 Zeichen lang sein.");
      return;
    }
    if ((!draft.trim() && !selectedFile) || !selectedConversationId || sending) return;
    if (selectedFile) {
      await uploadFile(selectedFile, message);
      return;
    }

    setSending(true);
    setError("");
    shouldAutoScrollRef.current = true;

    const optimistic: PrivateMessage = {
      id: `optimistic-${crypto.randomUUID()}`,
      sender_id: currentUserId,
      body: message,
      created_at: new Date().toISOString(),
      message_type: "text",
      optimistic: true,
    };
    setMessages((current) => [...current, optimistic]);

    try {
      const response = await fetch(
        `/api/private/conversations/${encodeURIComponent(selectedConversationId)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message }),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Nachricht konnte nicht gesendet werden.");
      updateDraft("");
      setReplyTarget(null);
      setMessages((current) => {
        const withoutOptimistic = current.filter((item) => item.id !== optimistic.id);
        return [...withoutOptimistic, data.message as PrivateMessage].sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
        );
      });
      await loadMessages(selectedConversationId);
    } catch (err) {
      setMessages((current) => current.filter((item) => item.id !== optimistic.id));
      setError(err instanceof Error ? err.message : "Nachricht konnte nicht gesendet werden.");
    } finally {
      setSending(false);
    }
  }

  async function startRecording() {
    let stream: MediaStream | null = null;
    try {
      setError("");
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        throw new Error("Dein Browser unterstützt keine Audio-Aufnahmen.");
      }
      if (!selectedConversationId || sending) return;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      chunksRef.current = [];
      cancelRecordingRef.current = false;

      const options: MediaRecorderOptions = {};
      if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus"))
        options.mimeType = "audio/webm;codecs=opus";
      else if (MediaRecorder.isTypeSupported("audio/mp4")) options.mimeType = "audio/mp4";

      const recorder = new MediaRecorder(stream, options);
      recorderRef.current = recorder;
      let recordingFailed = false;

      recorder.ondataavailable = (event) => {
        if (event.data?.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        recordingFailed = true;
        setError("Die Audio-Aufnahme wurde durch einen Fehler unterbrochen.");
        if (recorder.state !== "inactive") recorder.stop();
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
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  async function copyCode() {
    if (!overview?.privateCode) return;
    try {
      await navigator.clipboard.writeText(overview.privateCode);
      setNotice("Dein Code wurde kopiert.");
    } catch {
      setNotice("Dein Code: " + overview.privateCode);
    }
  }

  async function startPrivateCall(callType: "audio" | "video") {
    if (!selectedConversationId || startingCall || activeCall) return;

    setStartingCall(callType);
    setError("");

    try {
      const response = await fetch(
        `/api/private/conversations/${encodeURIComponent(selectedConversationId)}/calls`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ callType }),
        },
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.call) {
        throw new Error(data.error || "Der Anruf konnte nicht gestartet werden.");
      }

      setActiveCall({
        id: data.call.id,
        conversation_id: data.call.conversation_id,
        call_type: data.call.call_type,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Der Anruf konnte nicht gestartet werden.");
    } finally {
      setStartingCall(null);
    }
  }

  const Layout = embeddedContact ? "div" : "main";
  return (
    <Layout
      className={embeddedContact ? "embedded-private-layout" : "private-layout"}
      data-mobile-chat={mobileShowChat ? "open" : "closed"}
    >
      {!embeddedContact && (
        <>
          <MobileNavigation active="private" onPrivate={() => setMobileShowChat(false)} />
          <aside className="private-sidebar">
            <header className="private-brand-row">
              <Link
                href="/hub"
                prefetch={false}
                className="private-back-link"
                aria-label="Zurück zum Gruppenchat"
              >
                <ChevronLeft size={20} aria-hidden="true" />
              </Link>
              <div>
                <strong>ClassHub</strong>
                <span>Private Nachrichten</span>
              </div>
            </header>
            <section className="private-code-card">
              <span className="private-eyebrow">DEIN PERSÖNLICHER CODE</span>
              <strong>
                {overview?.privateCode ?? (loading ? "Wird erstellt …" : "Nicht verfügbar")}
              </strong>
              <button type="button" onClick={copyCode} disabled={!overview?.privateCode}>
                <Copy size={16} aria-hidden="true" /> Code kopieren
              </button>
              <small>Teile ihn nur mit Personen, die dich hinzufügen dürfen.</small>
            </section>
            <section className="private-add-section">
              <h2>Kontakt hinzufügen</h2>
              <form onSubmit={addContact}>
                <label htmlFor="private-contact-code">ClassHub-Code</label>
                <input
                  id="private-contact-code"
                  value={codeInput}
                  onChange={(event) => setCodeInput(event.target.value.toUpperCase())}
                  placeholder="CH-1234ABCD5678EF90"
                  maxLength={19}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  required
                />
                <button type="submit" disabled={!codeInput.trim()}>
                  Anfrage senden
                </button>
              </form>
            </section>
            <section className="private-requests-section">
              <h2>
                Anfragen{" "}
                {overview?.incomingRequests.length ? `(${overview.incomingRequests.length})` : ""}
              </h2>
              {overview?.incomingRequests.length ? (
                overview.incomingRequests.map((request) => (
                  <div className="private-request" key={request.id}>
                    <div className="private-person">
                      <span className="private-avatar">
                        {request.username.slice(0, 1).toUpperCase()}
                      </span>
                      <strong>{formatDisplayName(request.username)}</strong>
                    </div>
                    <div className="private-request-actions">
                      <button type="button" onClick={() => respondToRequest(request.id, "accept")}>
                        Annehmen
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => respondToRequest(request.id, "decline")}
                      >
                        Ablehnen
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <p className="private-muted">Keine offenen Anfragen.</p>
              )}
            </section>
            <section className="private-contacts-section">
              <h2>Deine Kontakte</h2>
              {overview?.contacts.length ? (
                overview.contacts.map((contact) => (
                  <button
                    type="button"
                    key={contact.conversationId}
                    className={
                      "private-contact " +
                      (selectedConversationId === contact.conversationId ? "active" : "")
                    }
                    onClick={() => {
                      setSelectedConversationId(contact.conversationId);
                      setMobileShowChat(true);
                    }}
                  >
                    <span className="private-avatar">
                      {contact.username.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="private-contact-name">
                      {formatDisplayName(contact.username)}
                    </span>
                    <span className="private-contact-arrow">
                      <ChevronRight size={18} aria-hidden="true" />
                    </span>
                  </button>
                ))
              ) : (
                <p className="private-muted">
                  Noch keine Kontakte. Füge jemanden über den persönlichen Code hinzu.
                </p>
              )}
            </section>
            <footer className="private-sidebar-footer">
              Angemeldet als <strong>{username}</strong>
              <div className="device-push-setting">
                <span>Push auf diesem Gerät</span>
                <PushNotificationToggle />
              </div>
            </footer>
          </aside>
        </>
      )}

      <section className="private-chat-panel">
        {selectedContact ? (
          <>
            <header key={selectedContact.conversationId} className="private-chat-header">
              <button
                type="button"
                className="private-mobile-back"
                onClick={() => (onBack ? onBack() : setMobileShowChat(false))}
                aria-label="Zurück zu den Kontakten"
              >
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
              <span className="private-avatar large">
                {selectedContact.avatarUrl ? (
                  <Image
                    src={selectedContact.avatarUrl}
                    alt=""
                    width={48}
                    height={48}
                    unoptimized
                  />
                ) : (
                  selectedContact.username.slice(0, 1).toUpperCase()
                )}
              </span>
              <div className="private-chat-heading">
                <h1>{formatDisplayName(selectedContact.username)}</h1>
                <p>Privater Chat</p>
              </div>
              <div className="private-call-actions">
                <ChatMuteButton tag={`classhub-private-${selectedContact.conversationId}`} />
                {onClear && onRestore && (
                  <ClearChatControl clearedAt={clearedAt} onClear={onClear} onRestore={onRestore} />
                )}
                <button
                  type="button"
                  title="Sprachanruf starten"
                  aria-label="Sprachanruf starten"
                  disabled={!!startingCall || !!activeCall}
                  onClick={() => void startPrivateCall("audio")}
                >
                  {startingCall === "audio" ? "..." : <Phone size={20} aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  title="Videoanruf starten"
                  aria-label="Videoanruf starten"
                  disabled={!!startingCall || !!activeCall}
                  onClick={() => void startPrivateCall("video")}
                >
                  {startingCall === "video" ? "..." : <Video size={20} aria-hidden="true" />}
                </button>
              </div>
            </header>

            <div
              ref={messageListRef}
              className="private-message-list"
              aria-live="polite"
              onScroll={(event) => {
                const element = event.currentTarget;
                shouldAutoScrollRef.current =
                  element.scrollHeight - element.scrollTop - element.clientHeight < 120;
              }}
            >
              {visibleMessages.length ? (
                visibleMessages.map((message) => {
                  const ownMessage = message.sender_id === currentUserId;
                  const quoted = splitQuotedReply(message.body);
                  const isImage = message.attachment_type?.startsWith("image/");
                  const isAudio = message.attachment_type?.startsWith("audio/");
                  return (
                    <article
                      className={"private-message " + (ownMessage ? "own" : "")}
                      key={message.id}
                    >
                      <span className="private-message-author">
                        {ownMessage
                          ? formatDisplayName(username)
                          : formatDisplayName(selectedContact.username)}
                      </span>
                      {quoted.quote && (
                        <div className="private-reply-quote">
                          <CornerUpLeft size={14} aria-hidden="true" /> {quoted.quote}
                        </div>
                      )}
                      {quoted.text && <FormattedMessage text={quoted.text} />}
                      {message.attachment_url && isImage && (
                        <a
                          className="private-image-link"
                          href={message.attachment_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={message.attachment_url}
                            alt={message.attachment_name || "Bild"}
                          />
                        </a>
                      )}
                      {message.attachment_url && isAudio && (
                        <AudioMessagePlayer src={message.attachment_url} sourceKey={message.id} />
                      )}
                      {message.attachment_url && !isImage && !isAudio && (
                        <a
                          className="private-file-card"
                          href={message.attachment_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <span className="file-icon" aria-hidden="true">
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
                        <span className="private-attachment-unavailable">
                          Anhang ist momentan nicht verfügbar.
                        </span>
                      )}
                      <time dateTime={message.created_at}>
                        {new Date(message.created_at).toLocaleString("de-DE", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {message.optimistic ? " · Wird gesendet …" : ""}
                      </time>
                      {!message.optimistic && (
                        <button
                          type="button"
                          className="private-reply-action"
                          aria-label="Auf Nachricht antworten"
                          onClick={() => {
                            setReplyTarget(message);
                            textareaRef.current?.focus();
                          }}
                        >
                          <CornerUpLeft size={14} aria-hidden="true" /> Antworten
                        </button>
                      )}
                    </article>
                  );
                })
              ) : (
                <div className="private-empty-chat">
                  <span className="private-avatar large">
                    {selectedContact.username.slice(0, 1).toUpperCase()}
                  </span>
                  <h2>
                    {clearedAt
                      ? "Chatverlauf ausgeblendet"
                      : `Schreib ${formatDisplayName(selectedContact.username)} eine Nachricht.`}
                  </h2>
                  <p>
                    {clearedAt
                      ? "Neue Nachrichten erscheinen hier."
                      : "Dieser Chat ist nur für euch beide sichtbar."}
                  </p>
                </div>
              )}
            </div>

            <div className="private-composer-shell">
              <OfflineDraftNotice />
              {replyTarget && (
                <div className="composer-reply-preview">
                  <div>
                    <strong>
                      Antwort an{" "}
                      {replyTarget.sender_id === currentUserId
                        ? username
                        : selectedContact.username}
                    </strong>
                    <span>
                      {splitQuotedReply(replyTarget.body).text ||
                        replyTarget.attachment_name ||
                        "Anhang"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    aria-label="Antwort abbrechen"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>
              )}
              {selectedFile && (
                <div className="selected-attachment private-selected-attachment">
                  {previewUrl && selectedFile.type.startsWith("audio/") ? (
                    <AudioMessagePlayer src={previewUrl} />
                  ) : previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previewUrl} alt="Bildvorschau" />
                  ) : (
                    <span className="file-icon">
                      <FileText size={20} aria-hidden="true" />
                    </span>
                  )}
                  <div className="file-details">
                    <strong>
                      {selectedFile.type.startsWith("audio/")
                        ? "Sprachnachricht"
                        : selectedFile.name}
                    </strong>
                    <small>
                      {selectedFile.type.startsWith("audio/")
                        ? "Anhören vor dem Senden"
                        : formatFileSize(selectedFile.size)}
                    </small>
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
                  {`${Math.floor(recordingSeconds / 60)
                    .toString()
                    .padStart(2, "0")}:${(recordingSeconds % 60).toString().padStart(2, "0")}`}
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

              <ComposerFormatting
                inputRef={textareaRef}
                value={draft}
                onChange={updateDraft}
                disabled={recording}
              />
              <form className="private-composer" onSubmit={sendMessage}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,audio/webm,audio/mp4"
                  hidden
                  onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  className="composer-tool"
                  title="Bild oder Datei auswählen"
                  aria-label="Bild oder Datei auswählen"
                  disabled={sending || recording}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Plus size={20} aria-hidden="true" />
                </button>
                <textarea
                  ref={textareaRef}
                  value={draft}
                  onChange={(event) => updateDraft(event.target.value)}
                  placeholder={`Nachricht an ${formatDisplayName(selectedContact.username)} schreiben …`}
                  maxLength={2000}
                  rows={1}
                  disabled={recording}
                  onKeyDown={handleComposerKeyDown}
                />
                {!recording && !draft.trim() && !selectedFile ? (
                  <button
                    type="button"
                    className="composer-tool mic-button"
                    title="Sprachnachricht aufnehmen"
                    aria-label="Sprachnachricht aufnehmen"
                    disabled={sending}
                    onClick={startRecording}
                  >
                    <Mic size={21} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="private-send-button"
                    disabled={sending || recording || (!draft.trim() && !selectedFile)}
                  >
                    {sending ? (
                      "Lädt …"
                    ) : (
                      <>
                        <Send size={18} aria-hidden="true" /> Senden
                      </>
                    )}
                  </button>
                )}
              </form>
              <div className="composer-hint">
                Dateien anhängen · Sprachnachrichten aufnehmen · Enter zum Senden
              </div>
            </div>
          </>
        ) : (
          <div className="private-welcome">
            <div className="private-welcome-icon">
              <Mail size={28} aria-hidden="true" />
            </div>
            <h1>Deine privaten Chats</h1>
            <p>Wähle einen Kontakt aus oder füge jemanden mit seinem ClassHub-Code hinzu.</p>
            <a href="/hub">Zurück zu deinen Gruppen</a>
          </div>
        )}
        {activeCall && (
          <PrivateCallWindow
            conversationId={activeCall.conversation_id}
            callId={activeCall.id}
            callType={activeCall.call_type}
            role="caller"
            onClose={() => setActiveCall(null)}
          />
        )}
        {(error || notice) && (
          <div className={"private-feedback " + (error ? "error" : "")} role="status">
            {error || notice}
            <button
              type="button"
              onClick={() => {
                setError("");
                setNotice("");
              }}
              aria-label="Meldung schließen"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        )}
      </section>
    </Layout>
  );
}
