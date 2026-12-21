"use client";

import {
  useEffect,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { AlignJustify, Palette, RotateCcw, SlidersHorizontal } from "lucide-react";

type Accent = "auto" | "0" | "1" | "2" | "3" | "4" | "5" | "custom";

export type ChatPreferencesValue = {
  accent: Accent;
  hue: number;
  saturation: number;
  lightness: number;
  density: "comfortable" | "compact";
  textSize: "standard" | "large";
  wallpaper: "plain" | "grid" | "glow";
  bubbles: boolean;
  timestamps: boolean;
  banner: "gradient" | "glow" | "plain";
};

const defaults: ChatPreferencesValue = {
  accent: "auto",
  hue: 255,
  saturation: 65,
  lightness: 76,
  density: "comfortable",
  textSize: "standard",
  wallpaper: "glow",
  bubbles: true,
  timestamps: true,
  banner: "gradient",
};

const presets = [
  { name: "Lavendel", hue: 265, saturation: 65, lightness: 78 },
  { name: "Himmel", hue: 205, saturation: 72, lightness: 76 },
  { name: "Mint", hue: 155, saturation: 55, lightness: 73 },
  { name: "Rosenquarz", hue: 330, saturation: 65, lightness: 78 },
  { name: "Pfirsich", hue: 28, saturation: 78, lightness: 77 },
];

function bounded(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

export function accentStyle(value: ChatPreferencesValue): CSSProperties {
  if (value.accent !== "custom") return {};
  const color = `hsl(${value.hue} ${value.saturation}% ${value.lightness}%)`;
  return {
    "--tone": color,
    "--tone-deep": `hsl(${value.hue} ${value.saturation}% 38%)`,
    "--tone-soft": `hsl(${value.hue} ${Math.round(value.saturation * 0.42)}% 22%)`,
  } as CSSProperties;
}

export function useChatPreferences(userId: string, groupId: string) {
  const [preferences, setPreferences] = useState(defaults);
  const key = `classhub:chat-preferences:${userId}:${groupId}`;

  useEffect(() => {
    try {
      const saved = groupId ? JSON.parse(localStorage.getItem(key) || "{}") : {};
      setPreferences({
        accent: ["auto", "0", "1", "2", "3", "4", "5", "custom"].includes(saved.accent)
          ? saved.accent
          : defaults.accent,
        hue: bounded(saved.hue, defaults.hue, 0, 359),
        saturation: bounded(saved.saturation, defaults.saturation, 15, 90),
        lightness: bounded(saved.lightness, defaults.lightness, 55, 88),
        density: saved.density === "compact" ? "compact" : defaults.density,
        textSize: saved.textSize === "large" ? "large" : defaults.textSize,
        wallpaper: ["plain", "grid", "glow"].includes(saved.wallpaper)
          ? saved.wallpaper
          : defaults.wallpaper,
        bubbles: typeof saved.bubbles === "boolean" ? saved.bubbles : defaults.bubbles,
        timestamps: typeof saved.timestamps === "boolean" ? saved.timestamps : defaults.timestamps,
        banner: ["gradient", "glow", "plain"].includes(saved.banner)
          ? saved.banner
          : defaults.banner,
      });
    } catch {
      setPreferences(defaults);
    }
  }, [key, groupId]);

  function update(value: ChatPreferencesValue) {
    setPreferences(value);
    if (groupId) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* Speicher nicht verfügbar */
      }
    }
  }

  return { preferences, update, reset: () => update(defaults) };
}

function HueWheel({
  value,
  color,
  onChange,
}: {
  value: number;
  color: string;
  onChange: (hue: number) => void;
}) {
  function fromPointer(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left - rect.width / 2;
    const y = event.clientY - rect.top - rect.height / 2;
    if (Math.hypot(x, y) < 8) return;
    const hue = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
    onChange(Math.round(hue) % 360);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowUp: 1,
      ArrowLeft: -1,
      ArrowDown: -1,
    };
    if (event.key in steps) {
      event.preventDefault();
      onChange((value + steps[event.key] + 360) % 360);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      onChange(event.key === "Home" ? 0 : 359);
    }
  }

  const angle = (value * Math.PI) / 180;
  const marker = { left: `${50 + Math.sin(angle) * 41}%`, top: `${50 - Math.cos(angle) * 41}%` };
  return (
    <div
      className="hue-wheel"
      role="slider"
      tabIndex={0}
      aria-label="Farbton"
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={value}
      aria-valuetext={`${value} Grad`}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        fromPointer(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event);
      }}
    >
      <span className="hue-wheel-center" style={{ background: color }} />
      <span className="hue-wheel-marker" style={marker} />
    </div>
  );
}

function Switch({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  children: string;
}) {
  return (
    <label className="design-switch">
      <span>{children}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="switch-track" aria-hidden="true" />
    </label>
  );
}

export default function ChatPreferences({
  value,
  onChange,
  onReset,
}: {
  value: ChatPreferencesValue;
  onChange: (value: ChatPreferencesValue) => void;
  onReset: () => void;
}) {
  const color = `hsl(${value.hue} ${value.saturation}% ${value.lightness}%)`;
  function custom(patch: Partial<ChatPreferencesValue>) {
    onChange({ ...value, ...patch, accent: "custom" });
  }

  return (
    <details className="personal-chat-settings design-studio">
      <summary>
        <SlidersHorizontal size={17} aria-hidden="true" /> Dein Chat-Design
      </summary>
      <p>Gestalte diesen Chat für dich auf diesem Gerät.</p>
      <div
        className="studio-preview"
        style={
          {
            "--preview-color": value.accent === "custom" ? color : "var(--tone, #a5a1ff)",
          } as CSSProperties
        }
      >
        <span className="studio-preview-avatar" />
        <span>
          <strong>Vorschau</strong>
          <small>So wirkt dein Akzent</small>
        </span>
      </div>
      <div className="studio-heading">
        <Palette size={15} aria-hidden="true" /> Pastellfarben
      </div>
      <div className="preset-swatches">
        {presets.map((preset) => (
          <button
            type="button"
            key={preset.name}
            title={preset.name}
            aria-label={preset.name}
            aria-pressed={
              value.accent === "custom" &&
              value.hue === preset.hue &&
              value.saturation === preset.saturation &&
              value.lightness === preset.lightness
            }
            style={
              {
                "--swatch": `hsl(${preset.hue} ${preset.saturation}% ${preset.lightness}%)`,
              } as CSSProperties
            }
            onClick={() =>
              custom({
                hue: preset.hue,
                saturation: preset.saturation,
                lightness: preset.lightness,
              })
            }
          />
        ))}
      </div>
      <HueWheel value={value.hue} color={color} onChange={(hue) => custom({ hue })} />
      <label className="studio-range">
        Sättigung <output>{value.saturation}%</output>
        <input
          type="range"
          min="15"
          max="90"
          value={value.saturation}
          onChange={(e) => custom({ saturation: Number(e.target.value) })}
        />
      </label>
      <label className="studio-range">
        Helligkeit <output>{value.lightness}%</output>
        <input
          type="range"
          min="55"
          max="88"
          value={value.lightness}
          onChange={(e) => custom({ lightness: Number(e.target.value) })}
        />
      </label>
      <button
        type="button"
        className="studio-group-color"
        onClick={() => onChange({ ...value, accent: "auto" })}
        aria-pressed={value.accent === "auto"}
      >
        Gruppenfarbe verwenden
      </button>
      <div className="studio-heading">
        <AlignJustify size={15} aria-hidden="true" /> Darstellung
      </div>
      <label className="studio-select">
        Gruppenbanner
        <select
          value={value.banner}
          onChange={(e) =>
            onChange({ ...value, banner: e.target.value as ChatPreferencesValue["banner"] })
          }
        >
          <option value="gradient">Farbverlauf</option>
          <option value="glow">Leuchten</option>
          <option value="plain">Einfarbig</option>
        </select>
      </label>
      <label className="studio-select">
        Schnell-Look
        <select
          defaultValue=""
          onChange={(event) => {
            const look = event.target.value;
            if (look === "calm")
              onChange({
                ...value,
                accent: "custom",
                hue: 265,
                saturation: 65,
                lightness: 78,
                wallpaper: "glow",
                density: "comfortable",
                bubbles: true,
              });
            if (look === "focus")
              onChange({
                ...value,
                accent: "custom",
                hue: 205,
                saturation: 72,
                lightness: 76,
                wallpaper: "plain",
                density: "compact",
                bubbles: false,
              });
            if (look === "rose")
              onChange({
                ...value,
                accent: "custom",
                hue: 330,
                saturation: 65,
                lightness: 78,
                wallpaper: "glow",
                banner: "glow",
                density: "comfortable",
                bubbles: true,
              });
            if (look === "peach")
              onChange({
                ...value,
                accent: "custom",
                hue: 28,
                saturation: 78,
                lightness: 77,
                wallpaper: "grid",
                banner: "gradient",
                density: "compact",
                bubbles: true,
              });
            if (look === "mint")
              onChange({
                ...value,
                accent: "custom",
                hue: 155,
                saturation: 55,
                lightness: 73,
                wallpaper: "grid",
                density: "comfortable",
                bubbles: true,
              });
            event.target.value = "";
          }}
        >
          <option value="">Look auswählen …</option>
          <option value="calm">Lavendel · Sanft</option>
          <option value="focus">Himmel · Fokus</option>
          <option value="mint">Mint · Raster</option>
        </select>
      </label>
      <div className="studio-segments" aria-label="Nachrichtenabstand">
        {(["comfortable", "compact"] as const).map((density) => (
          <button
            key={density}
            type="button"
            aria-pressed={value.density === density}
            onClick={() => onChange({ ...value, density })}
          >
            {density === "comfortable" ? "Komfortabel" : "Kompakt"}
          </button>
        ))}
      </div>
      <div className="studio-segments studio-text-size" aria-label="Textgröße">
        {(["standard", "large"] as const).map((textSize) => (
          <button
            key={textSize}
            type="button"
            aria-pressed={value.textSize === textSize}
            onClick={() => onChange({ ...value, textSize })}
          >
            {textSize === "standard" ? "Text normal" : "Text groß"}
          </button>
        ))}
      </div>
      <label className="studio-select">
        Chat-Hintergrund
        <select
          value={value.wallpaper}
          onChange={(e) =>
            onChange({ ...value, wallpaper: e.target.value as ChatPreferencesValue["wallpaper"] })
          }
        >
          <option value="glow">Farbverlauf</option>
          <option value="grid">Raster</option>
          <option value="plain">Einfarbig</option>
        </select>
      </label>
      <Switch checked={value.bubbles} onChange={(bubbles) => onChange({ ...value, bubbles })}>
        Nachrichtenflächen
      </Switch>
      <Switch
        checked={value.timestamps}
        onChange={(timestamps) => onChange({ ...value, timestamps })}
      >
        Zeitstempel anzeigen
      </Switch>
      <button type="button" className="studio-reset" onClick={onReset}>
        <RotateCcw size={14} aria-hidden="true" /> Zurücksetzen
      </button>
    </details>
  );
}
