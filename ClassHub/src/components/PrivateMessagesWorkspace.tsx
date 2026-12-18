"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

type Contact = { conversationId:string; userId:string; username:string; avatarUrl:string|null };
type IncomingRequest = { id:string; userId:string; username:string; avatarUrl:string|null; createdAt:string };
type PrivateMessage = {
  id:string; sender_id:string; body:string; created_at:string;
  attachment_url?:string|null; attachment_name?:string|null; attachment_type?:string|null; attachment_size?:number|null;
  reply_to_message_id?:string|null; reply_to?:{id:string;body:string;sender_id:string}|null;
  reactions?:{emoji:string;count:number;reacted_by_me:boolean}[];
};
type Overview = { privateCode:string; incomingRequests:IncomingRequest[]; contacts:Contact[] };
const EMOJIS=["👍","❤️","😂","😮","😢","🔥"];
const MAX_FILE_SIZE=20*1024*1024;

function formatDisplayName(value:string){return value?value.charAt(0).toUpperCase()+value.slice(1):value;}
function formatSize(size?:number|null){if(!size)return "";return size<1024*1024?Math.round(size/1024)+" KB":(size/(1024*1024)).toFixed(1)+" MB";}
function formatTime(value:string){return new Date(value).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});}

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

export default function PrivateMessagesWorkspace({currentUserId,username}:{currentUserId:string;username:string}) {
  const [overview,setOverview]=useState<Overview|null>(null);
  const [selectedConversationId,setSelectedConversationId]=useState("");
  const [messages,setMessages]=useState<PrivateMessage[]>([]);
  const [codeInput,setCodeInput]=useState("");
  const [draft,setDraft]=useState("");
  const [replyTo,setReplyTo]=useState<PrivateMessage|null>(null);
  const [selectedFile,setSelectedFile]=useState<File|null>(null);
  const [loading,setLoading]=useState(true);
  const [sending,setSending]=useState(false);
  const [recording,setRecording]=useState(false);
  const [recordingSeconds,setRecordingSeconds]=useState(0);
  const [openReactionId,setOpenReactionId]=useState<string|null>(null);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const fileInputRef=useRef<HTMLInputElement>(null);
  const recorderRef=useRef<MediaRecorder|null>(null);
  const streamRef=useRef<MediaStream|null>(null);
  const chunksRef=useRef<Blob[]>([]);
  const cancelRecordingRef=useRef(false);
  const bottomRef=useRef<HTMLDivElement>(null);

  const selectedContact=useMemo(()=>overview?.contacts.find(c=>c.conversationId===selectedConversationId)??null,[overview,selectedConversationId]);

  const loadOverview=useCallback(async()=>{
    try{const response=await fetch("/api/private/overview",{cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||"Private Nachrichten konnten nicht geladen werden.");setOverview(data);setError("");}
    catch(err){setError(err instanceof Error?err.message:"Private Nachrichten konnten nicht geladen werden.");}
    finally{setLoading(false);}
  },[]);
  const loadMessages=useCallback(async(conversationId:string)=>{
    try{const response=await fetch("/api/private/conversations/"+encodeURIComponent(conversationId)+"/messages",{cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||"Nachrichten konnten nicht geladen werden.");setMessages(data.messages??[]);setError("");}
    catch(err){setError(err instanceof Error?err.message:"Nachrichten konnten nicht geladen werden.");}
  },[]);

  useEffect(()=>{void loadOverview();const interval=window.setInterval(()=>void loadOverview(),8000);return()=>window.clearInterval(interval);},[loadOverview]);
  useEffect(()=>{setMessages([]);if(!selectedConversationId)return;void loadMessages(selectedConversationId);const interval=window.setInterval(()=>void loadMessages(selectedConversationId),3000);return()=>window.clearInterval(interval);},[selectedConversationId,loadMessages]);
  useEffect(()=>{bottomRef.current?.scrollIntoView({behavior:"smooth"});},[messages]);
  useEffect(()=>{if(!recording)return;const interval=window.setInterval(()=>setRecordingSeconds(s=>s+1),1000);return()=>window.clearInterval(interval);},[recording]);
  useEffect(()=>()=>{cancelRecordingRef.current=true;const recorder=recorderRef.current;if(recorder&&recorder.state!=="inactive")recorder.stop();streamRef.current?.getTracks().forEach(t=>t.stop());},[]);

  async function addContact(event:FormEvent<HTMLFormElement>){event.preventDefault();setNotice("");setError("");try{const response=await fetch("/api/private/requests",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:codeInput})});const data=await response.json();if(!response.ok)throw new Error(data.error||"Anfrage konnte nicht gesendet werden.");setCodeInput("");setNotice("Kontaktanfrage wurde gesendet.");await loadOverview();}catch(err){setError(err instanceof Error?err.message:"Anfrage konnte nicht gesendet werden.");}}
  async function respondToRequest(requestId:string,action:"accept"|"decline"){setNotice("");setError("");try{const response=await fetch("/api/private/requests",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId,action})});const data=await response.json();if(!response.ok)throw new Error(data.error||"Anfrage konnte nicht bearbeitet werden.");if(action==="accept"&&data.conversationId){setSelectedConversationId(data.conversationId);setNotice("Kontakt hinzugefügt. Dein privater Chat ist bereit.");}else setNotice("Kontaktanfrage abgelehnt.");await loadOverview();}catch(err){setError(err instanceof Error?err.message:"Anfrage konnte nicht bearbeitet werden.");}}

  async function sendContent(file:File|null=null){
    if(!selectedConversationId||sending||(!draft.trim()&&!file))return;
    if(file&&file.size>MAX_FILE_SIZE){setError("Dateien dürfen maximal 20 MB groß sein.");return;}
    setSending(true);setError("");
    try{
      const form=new FormData();form.append("message",draft.trim());if(file)form.append("file",file);if(replyTo)form.append("replyToMessageId",replyTo.id);
      const response=await fetch("/api/private/conversations/"+encodeURIComponent(selectedConversationId)+"/messages",{method:"POST",body:form});
      const data=await response.json();if(!response.ok)throw new Error(data.error||"Nachricht konnte nicht gesendet werden.");
      setDraft("");setReplyTo(null);setSelectedFile(null);if(fileInputRef.current)fileInputRef.current.value="";await loadMessages(selectedConversationId);
    }catch(err){setError(err instanceof Error?err.message:"Nachricht oder Datei konnte nicht gesendet werden.");}
    finally{setSending(false);}
  }
  async function sendMessage(event:FormEvent<HTMLFormElement>){event.preventDefault();await sendContent(selectedFile);}
  async function startRecording(){
    try{
      setError("");if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw new Error("Dein Browser unterstützt keine Audio-Aufnahmen.");
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      streamRef.current=stream;chunksRef.current=[];cancelRecordingRef.current=false;
      const options:MediaRecorderOptions={};
      if(MediaRecorder.isTypeSupported("audio/webm;codecs=opus"))options.mimeType="audio/webm;codecs=opus";
      else if(MediaRecorder.isTypeSupported("audio/mp4"))options.mimeType="audio/mp4";
      const recorder=new MediaRecorder(stream,options);recorderRef.current=recorder;
      recorder.ondataavailable=e=>{if(e.data.size)chunksRef.current.push(e.data);};
      recorder.onerror=()=>setError("Die Audio-Aufnahme wurde unterbrochen.");
      recorder.onstop=async()=>{
        stream.getTracks().forEach(t=>t.stop());streamRef.current=null;setRecording(false);
        if(cancelRecordingRef.current)return;
        const type=recorder.mimeType||"audio/webm";
        const blob=new Blob(chunksRef.current,{type});
        if(!blob.size){setError("Die Aufnahme ist leer.");return;}
        const ext=type.includes("mp4")?".m4a":type.includes("ogg")?".ogg":".webm";
        await sendContent(new File([blob],"Sprachnachricht"+ext,{type}));
      };
      recorder.start();setRecordingSeconds(0);setRecording(true);
    }catch(err){streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;setError(err instanceof Error?err.message:"Mikrofon konnte nicht gestartet werden.");}
  }
  function stopRecording(){const recorder=recorderRef.current;if(recorder&&recorder.state!=="inactive")recorder.stop();}
  function cancelRecording(){cancelRecordingRef.current=true;const recorder=recorderRef.current;if(recorder&&recorder.state!=="inactive")recorder.stop();setRecording(false);setRecordingSeconds(0);}
  async function toggleReaction(message:PrivateMessage,emoji:string){
    const selected=message.reactions?.find(r=>r.emoji===emoji)?.reacted_by_me;
    const url="/api/private/conversations/"+encodeURIComponent(selectedConversationId)+"/messages/"+encodeURIComponent(message.id)+"/reactions";
    try{const response=await fetch(selected?url+"?emoji="+encodeURIComponent(emoji):url,{method:selected?"DELETE":"POST",headers:selected?undefined:{"Content-Type":"application/json"},body:selected?undefined:JSON.stringify({emoji})});const data=await response.json();if(!response.ok)throw new Error(data.error||"Reaktion fehlgeschlagen.");await loadMessages(selectedConversationId);}
    catch(err){setError(err instanceof Error?err.message:"Reaktion fehlgeschlagen.");}
  }
  async function copyCode(){if(!overview?.privateCode)return;try{await navigator.clipboard.writeText(overview.privateCode);setNotice("Dein Code wurde kopiert.");}catch{setNotice("Dein Code: "+overview.privateCode);}}

  return (
    <main className="private-layout">
      <aside className="private-sidebar">
        <header className="private-brand-row"><a href="/hub" className="private-back-link" aria-label="Zurück zum Gruppenchat">←</a><div><strong>ClassHub</strong><span>Private Nachrichten</span></div></header>
        <section className="private-code-card"><span className="private-eyebrow">DEIN PERSÖNLICHER CODE</span><strong>{overview?.privateCode??(loading?"Wird erstellt …":"Nicht verfügbar")}</strong><button type="button" onClick={copyCode} disabled={!overview?.privateCode}>Code kopieren</button><small>Teile ihn nur mit Personen, die dich hinzufügen dürfen.</small></section>
        <section className="private-add-section"><h2>Kontakt hinzufügen</h2><form onSubmit={addContact}><label htmlFor="private-contact-code">ClassHub-Code</label><input id="private-contact-code" value={codeInput} onChange={e=>setCodeInput(e.target.value.toUpperCase())} placeholder="CH-1234ABCD5678EF90" maxLength={19} autoCapitalize="characters" autoCorrect="off" required/><button type="submit" disabled={!codeInput.trim()}>Anfrage senden</button></form></section>
        <section className="private-requests-section"><h2>Anfragen {overview?.incomingRequests.length?"("+overview.incomingRequests.length+")":""}</h2>{overview?.incomingRequests.length?overview.incomingRequests.map(request=><div className="private-request" key={request.id}><div className="private-person"><span className="private-avatar">{request.username.slice(0,1).toUpperCase()}</span><strong>{formatDisplayName(request.username)}</strong></div><div className="private-request-actions"><button type="button" onClick={()=>respondToRequest(request.id,"accept")}>Annehmen</button><button type="button" className="secondary" onClick={()=>respondToRequest(request.id,"decline")}>Ablehnen</button></div></div>):<p className="private-muted">Keine offenen Anfragen.</p>}</section>
        <section className="private-contacts-section"><h2>Deine Kontakte</h2>{overview?.contacts.length?overview.contacts.map(contact=><button type="button" key={contact.conversationId} className={"private-contact "+(selectedConversationId===contact.conversationId?"active":"")} onClick={()=>setSelectedConversationId(contact.conversationId)}><span className="private-avatar">{contact.username.slice(0,1).toUpperCase()}</span><span className="private-contact-name">{formatDisplayName(contact.username)}</span><span className="private-contact-arrow">›</span></button>):<p className="private-muted">Noch keine Kontakte. Füge jemanden über den persönlichen Code hinzu.</p>}</section>
        <footer className="private-sidebar-footer">Angemeldet als <strong>{username}</strong></footer>
      </aside>
      <section className="private-chat-panel">
        {selectedContact?<>
          <header className="private-chat-header"><div className="private-chat-heading"><div><h1>{formatDisplayName(selectedContact.username)}</h1><p>Privater Chat · Nur ihr beide</p></div><span className="private-chat-status" aria-label="Privater Einzelchat">1:1</span></div><span className="private-chat-code">PRIVAT</span></header>
          <div className="private-message-list" aria-live="polite">
            {messages.length?messages.map(message=>{
              const own=message.sender_id===currentUserId;
              return <article className={"private-message "+(own?"own":"")} key={message.id}>
                {message.reply_to&&<button type="button" className="private-reply-preview" onClick={()=>document.getElementById("private-message-"+message.reply_to!.id)?.scrollIntoView({behavior:"smooth",block:"center"})}><strong>↳ {message.reply_to.sender_id===currentUserId?formatDisplayName(username):formatDisplayName(selectedContact.username)}</strong><span>{message.reply_to.body||"Anhang"}</span></button>}
                {message.body&&<p className="private-message-body">{message.body}</p>}
                {message.attachment_url&&message.attachment_type?.startsWith("image/")&&<a href={message.attachment_url} target="_blank" rel="noreferrer"><img className="private-attachment-image" src={message.attachment_url} alt={message.attachment_name||"Bildanhang"}/></a>}
                {message.attachment_url&&message.attachment_type?.startsWith("audio/")&&<AudioMessagePlayer src={message.attachment_url}/>}
                {message.attachment_url&&!message.attachment_type?.startsWith("image/")&&!message.attachment_type?.startsWith("audio/")&&<a className="private-file-attachment" href={message.attachment_url} target="_blank" rel="noreferrer"><span>📎</span><span><strong>{message.attachment_name||"Datei"}</strong><small>{formatSize(message.attachment_size)}</small></span><span>↗</span></a>}
                <div className="private-message-footer"><span>{own?formatDisplayName(username):formatDisplayName(selectedContact.username)} · {formatTime(message.created_at)}</span><button type="button" onClick={()=>{setReplyTo(message);setOpenReactionId(null);}} aria-label="Auf Nachricht antworten">↩</button><button type="button" onClick={()=>setOpenReactionId(openReactionId===message.id?null:message.id)} aria-label="Mit Emoji reagieren">☺</button></div>
                {openReactionId===message.id&&<div className="private-reaction-picker">{EMOJIS.map(emoji=><button type="button" key={emoji} onClick={()=>{void toggleReaction(message,emoji);setOpenReactionId(null);}}>{emoji}</button>)}</div>}
                {!!message.reactions?.length&&<div className="private-reaction-bubbles">{message.reactions.map(reaction=><button type="button" key={reaction.emoji} className={reaction.reacted_by_me?"selected":""} onClick={()=>void toggleReaction(message,reaction.emoji)}>{reaction.emoji} <small>{reaction.count}</small></button>)}</div>}
              </article>;
            }):<div className="private-empty-chat"><span className="private-avatar large">{selectedContact.username.slice(0,1).toUpperCase()}</span><h2>Schreib {formatDisplayName(selectedContact.username)} eine Nachricht.</h2><p>Dieser Chat ist nur für euch beide sichtbar.</p></div>}
            <div ref={bottomRef}/>
          </div>
          {replyTo&&<div className="private-replying"><span><strong>Antwort an {replyTo.sender_id===currentUserId?formatDisplayName(username):formatDisplayName(selectedContact.username)}</strong><small>{replyTo.body||replyTo.attachment_name||"Anhang"}</small></span><button type="button" onClick={()=>setReplyTo(null)} aria-label="Antwort abbrechen">×</button></div>}
          {selectedFile&&<div className="private-selected-file"><span>📎 {selectedFile.name} · {formatSize(selectedFile.size)}</span><button type="button" onClick={()=>setSelectedFile(null)}>Entfernen</button></div>}
          <div className="private-composer-area">
            {recording&&<div className="private-recording-bar"><span className="private-recording-dot"/><span>Aufnahme läuft · {Math.floor(recordingSeconds/60).toString().padStart(2,"0")}:{String(recordingSeconds%60).padStart(2,"0")}</span><button type="button" onClick={cancelRecording} disabled={sending}>Abbrechen</button><button type="button" className="private-recording-send" onClick={stopRecording} disabled={sending}>Aufnahme senden</button></div>}
            <form className="private-composer" onSubmit={sendMessage}>
              <input ref={fileInputRef} type="file" className="private-file-input" accept="image/*,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,audio/*" onChange={e=>setSelectedFile(e.target.files?.[0]??null)}/>
              <button type="button" className="private-attach-button" onClick={()=>fileInputRef.current?.click()} disabled={sending||recording} aria-label="Datei anhängen">＋</button>
              <textarea value={draft} onChange={e=>setDraft(e.target.value)} placeholder={"Nachricht an "+formatDisplayName(selectedContact.username)+" schreiben …"} maxLength={2000} rows={1} disabled={recording} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();e.currentTarget.form?.requestSubmit();}}}/>
              {recording?<span className="private-recording-indicator">Aufnahme läuft …</span>:draft.trim()||selectedFile?<button type="submit" className="private-send-button" disabled={sending}>{sending?"Senden …":"Senden"}</button>:<button type="button" className="private-record-button" onClick={()=>void startRecording()} disabled={sending} aria-label="Sprachnachricht aufnehmen"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6"/></svg></button>}
            </form>
            <p className="private-composer-hint">＋ Dateien anhängen · Sprachnachrichten aufnehmen · Enter zum Senden</p>
          </div>
        </>:<div className="private-welcome"><div className="private-welcome-icon">✉</div><h1>Deine privaten Chats</h1><p>Wähle einen Kontakt aus oder füge jemanden mit seinem ClassHub-Code hinzu.</p><a href="/hub">Zurück zu deinen Gruppen</a></div>}
        {(error||notice)&&<div className={"private-feedback "+(error?"error":"")} role="status">{error||notice}<button type="button" onClick={()=>{setError("");setNotice("");}} aria-label="Meldung schließen">×</button></div>}
      </section>
    </main>
  );
}
