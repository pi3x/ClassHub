"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, AudioLines } from "lucide-react";

let activeAudio: HTMLAudioElement | null = null;
const speeds = [1, 1.25, 1.5, 2];
const placeholder = Array.from({ length: 40 }, (_, i) => 7 + Math.round(12 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * .21))));

function timeLabel(seconds: number) {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function waveformFrom(buffer: AudioBuffer) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const size = Math.max(1, Math.floor(buffer.length / 40));
  const levels = Array.from({ length: 40 }, (_, bar) => {
    let sum = 0, count = 0;
    for (const channel of channels) {
      const end = Math.min(channel.length, (bar + 1) * size);
      for (let i = bar * size; i < end; i += 4) { sum += channel[i] * channel[i]; count++; }
    }
    return count ? Math.sqrt(sum / count) : 0;
  });
  const peak = Math.max(.001, ...levels);
  return levels.map((level) => Math.round(5 + 23 * Math.sqrt(level / peak)));
}

export default function AudioMessagePlayer({ src }: { src: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [waveform, setWaveform] = useState(placeholder);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = card.current;
    if (!element || !("IntersectionObserver" in window)) { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "150px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    let context: AudioContext | null = null;
    async function analyze() {
      try {
        const response = await fetch(src, { signal: controller.signal });
        if (!response.ok) return;
        const bytes = await response.arrayBuffer();
        if (controller.signal.aborted) return;
        const AudioContextClass = window.AudioContext ||
          (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextClass) return;
        context = new AudioContextClass();
        const decoded = await context.decodeAudioData(bytes);
        if (!controller.signal.aborted) {
          setWaveform(waveformFrom(decoded));
          setDuration((old) => old || decoded.duration);
        }
      } catch { /* Wiedergabe bleibt ohne Wellenform verfügbar. */ }
      finally { if (context && context.state !== "closed") await context.close().catch(() => {}); }
    }
    void analyze();
    return () => controller.abort();
  }, [src, visible]);

  useEffect(() => {
    const element = audio.current;
    return () => {
      element?.pause();
      if (activeAudio === element) activeAudio = null;
    };
  }, []);

  async function toggle() {
    const element = audio.current;
    if (!element) return;
    if (!element.paused) { element.pause(); return; }
    try { setError(""); await element.play(); }
    catch { setError("Audio konnte nicht abgespielt werden."); }
  }

  function seek(value: number) {
    if (!audio.current || !duration) return;
    const next = Math.max(0, Math.min(duration, value));
    try { audio.current.currentTime = next; setPosition(next); } catch { /* Metadaten noch nicht verfügbar */ }
  }

  function updateDuration(value: number) {
    if (Number.isFinite(value) && value > 0) setDuration(value);
  }

  return <div ref={card} className={`voice-player voice-card ${playing ? "is-playing" : ""}`}>
    <audio ref={audio} src={src} preload="metadata"
      onLoadedMetadata={(e) => updateDuration(e.currentTarget.duration)}
      onDurationChange={(e) => updateDuration(e.currentTarget.duration)}
      onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
      onPlay={(e) => {
        if (activeAudio && activeAudio !== e.currentTarget) activeAudio.pause();
        activeAudio = e.currentTarget; setPlaying(true); setError("");
      }}
      onPause={(e) => { if (activeAudio === e.currentTarget) activeAudio = null; setPlaying(false); }}
      onEnded={(e) => { if (activeAudio === e.currentTarget) activeAudio = null; setPlaying(false); setPosition(0); }}
      onError={() => { setPlaying(false); setError("Audiodatei konnte nicht geladen werden."); }}
    />
    <button type="button" className="voice-play-button" aria-label={playing ? "Pausieren" : "Sprachnachricht abspielen"} onClick={() => void toggle()}>
      {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
    </button>
    <div className="voice-player-content">
      <div className="voice-waveform" role="slider" tabIndex={0} aria-label="Position der Sprachnachricht"
        aria-valuemin={0} aria-valuemax={Math.ceil(duration)} aria-valuenow={Math.floor(position)}
        aria-valuetext={`${timeLabel(position)} von ${timeLabel(duration)}`}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width) seek((e.clientX - rect.left) / rect.width * duration);
        }}
        onKeyDown={(e) => {
          const keys: Record<string, number> = { ArrowRight: position + 2, ArrowLeft: position - 2, Home: 0, End: duration };
          if (e.key in keys) { e.preventDefault(); seek(keys[e.key]); }
        }}>
        {waveform.map((height, i) => <span key={i} className={`voice-waveform-bar ${duration && i / waveform.length < position / duration ? "played" : ""}`} style={{ height }} />)}
      </div>
      <div className="voice-player-time"><span><AudioLines size={12} /> {timeLabel(position)}</span><span>{timeLabel(duration)}</span></div>
      {error && <span className="voice-player-error" role="status">{error}</span>}
    </div>
    <button type="button" className="voice-speed" aria-label="Wiedergabegeschwindigkeit ändern" onClick={() => {
      const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
      if (audio.current) audio.current.playbackRate = next;
      setSpeed(next);
    }}>{speed.toLocaleString("de-DE")}×</button>
  </div>;
}
