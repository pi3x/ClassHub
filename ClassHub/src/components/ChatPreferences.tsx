"use client";

import { useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";

export type ChatPreferencesValue = {
  accent: "auto" | "0" | "1" | "2" | "3" | "4" | "5";
  density: "comfortable" | "compact";
  wallpaper: "plain" | "grid" | "glow";
  bubbles: boolean;
  timestamps: boolean;
};

const defaults: ChatPreferencesValue = {
  accent: "auto",
  density: "comfortable",
  wallpaper: "glow",
  bubbles: true,
  timestamps: true,
};

export function useChatPreferences(userId: string, groupId: string) {
  const [preferences, setPreferences] = useState(defaults);
  const key = `classhub:chat-preferences:${userId}:${groupId}`;

  useEffect(() => {
    try {
      const saved = groupId ? JSON.parse(localStorage.getItem(key) || "{}") : {};
      setPreferences({
        accent: ["auto", "0", "1", "2", "3", "4", "5"].includes(saved.accent) ? saved.accent : defaults.accent,
        density: saved.density === "compact" ? "compact" : defaults.density,
        wallpaper: ["plain", "grid", "glow"].includes(saved.wallpaper) ? saved.wallpaper : defaults.wallpaper,
        bubbles: typeof saved.bubbles === "boolean" ? saved.bubbles : defaults.bubbles,
        timestamps: typeof saved.timestamps === "boolean" ? saved.timestamps : defaults.timestamps,
      });
    } catch {
      setPreferences(defaults);
    }
  }, [key, groupId]);

  function update(value: ChatPreferencesValue) {
    setPreferences(value);
    if (groupId) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Speicher nicht verfügbar */ }
    }
  }

  return { preferences, update, reset: () => update(defaults) };
}

export default function ChatPreferences({
  value, onChange, onReset,
}: {
  value: ChatPreferencesValue;
  onChange: (value: ChatPreferencesValue) => void;
  onReset: () => void;
}) {
  return (
    <details className="personal-chat-settings">
      <summary><SlidersHorizontal size={17} aria-hidden="true" /> Dein Chat-Design</summary>
      <p>Diese Einstellungen gelten nur für dich auf diesem Gerät.</p>
      <label>Akzentfarbe
        <select value={value.accent} onChange={(e) => onChange({ ...value, accent: e.target.value as ChatPreferencesValue["accent"] })}>
          <option value="auto">Gruppenfarbe</option>
          <option value="0">Indigo</option><option value="1">Blau</option>
          <option value="2">Rosa</option><option value="3">Mint</option>
          <option value="4">Amber</option><option value="5">Lavendel</option>
        </select>
      </label>
      <label>Nachrichtenabstand
        <select value={value.density} onChange={(e) => onChange({ ...value, density: e.target.value as ChatPreferencesValue["density"] })}>
          <option value="comfortable">Komfortabel</option><option value="compact">Kompakt</option>
        </select>
      </label>
      <label>Chat-Hintergrund
        <select value={value.wallpaper} onChange={(e) => onChange({ ...value, wallpaper: e.target.value as ChatPreferencesValue["wallpaper"] })}>
          <option value="glow">Farbverlauf</option><option value="grid">Raster</option><option value="plain">Einfarbig</option>
        </select>
      </label>
      <label className="preference-check"><input type="checkbox" checked={value.bubbles} onChange={(e) => onChange({ ...value, bubbles: e.target.checked })} /> Nachrichtenflächen</label>
      <label className="preference-check"><input type="checkbox" checked={value.timestamps} onChange={(e) => onChange({ ...value, timestamps: e.target.checked })} /> Zeitstempel anzeigen</label>
      <button type="button" onClick={onReset}>Standard wiederherstellen</button>
    </details>
  );
}
