"use client";

import { useEffect, useState } from "react";
import { ImagePlus, Palette, Trash2 } from "lucide-react";
import GroupMark, { groupTone } from "@/components/GroupMark";
import { BannerArtwork } from "@/components/SpaceArtwork";
import {
  appearanceStyle,
  groupIcons,
  groupPalettes,
  groupPatterns,
  type GroupAppearance,
} from "@/lib/group-appearance";

const iconLabels = ["Chat", "Buch", "Idee", "Ebenen", "Schule", "Formen"];
const colorLabels = ["Lavendel", "Himmel", "Rosa", "Mint", "Bernstein", "Periwinkle"];

export default function GroupAppearanceEditor({
  groupId,
  appearance,
  onSaved,
}: {
  groupId: string;
  appearance?: GroupAppearance;
  onSaved: (value: GroupAppearance) => void;
}) {
  const tone = groupTone(groupId);
  const [value, setValue] = useState<GroupAppearance>(
    appearance ?? {
      color: tone,
      icon: groupIcons[tone],
      pattern: groupPatterns[tone % 3],
      imageUrl: null,
    },
  );
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [removeImage, setRemoveImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (appearance) setValue(appearance);
  }, [appearance]);

  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const form = new FormData();
      form.set("groupId", groupId);
      form.set("color", String(value.color));
      form.set("icon", value.icon);
      form.set("pattern", value.pattern);
      if (removeImage) form.set("removeImage", "1");
      if (file) form.set("image", file);
      const response = await fetch("/api/group-appearances", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Gruppendesign konnte nicht gespeichert werden.");
      setValue(data.appearance);
      setFile(null);
      setRemoveImage(false);
      onSaved(data.appearance);
      setMessage("Gruppendesign gespeichert.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Speichern fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }

  const shown = { ...value, imageUrl: preview || (removeImage ? null : value.imageUrl) };
  return (
    <details className="group-appearance-editor">
      <summary>
        <Palette size={16} /> Gruppenbild und Banner
      </summary>
      <form onSubmit={save}>
        <div className="group-appearance-preview" style={appearanceStyle(shown)}>
          <BannerArtwork seed={groupId} pattern={value.pattern} />
          <GroupMark id={groupId} appearance={shown} />
        </div>
        <label className="appearance-upload">
          <ImagePlus size={16} /> Gruppenbild auswählen
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const next = e.target.files?.[0] ?? null;
              if (
                next &&
                (next.size > 2 * 1024 * 1024 ||
                  !["image/jpeg", "image/png", "image/webp"].includes(next.type))
              ) {
                setMessage("Bitte ein JPG-, PNG- oder WEBP-Bild bis 2 MB auswählen.");
                e.target.value = "";
                return;
              }
              setFile(next);
              setRemoveImage(false);
              setMessage("");
            }}
          />
        </label>
        {shown.imageUrl && (
          <button
            type="button"
            onClick={() => {
              setFile(null);
              setRemoveImage(true);
            }}
          >
            <Trash2 size={15} /> Bild entfernen
          </button>
        )}
        <fieldset>
          <legend>Farbe</legend>
          <div className="appearance-swatches">
            {groupPalettes.map((palette, index) => (
              <button
                type="button"
                key={palette.tone}
                aria-label={colorLabels[index]}
                title={colorLabels[index]}
                aria-pressed={value.color === index}
                style={{ backgroundColor: palette.tone }}
                onClick={() => setValue({ ...value, color: index })}
              />
            ))}
          </div>
        </fieldset>
        <label>
          Symbol
          <select
            value={value.icon}
            onChange={(e) =>
              setValue({ ...value, icon: e.target.value as GroupAppearance["icon"] })
            }
          >
            {groupIcons.map((icon, index) => (
              <option key={icon} value={icon}>
                {iconLabels[index]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Banner Muster
          <select
            value={value.pattern}
            onChange={(e) =>
              setValue({ ...value, pattern: e.target.value as GroupAppearance["pattern"] })
            }
          >
            <option value="orbit">Ringe</option>
            <option value="lines">Linien</option>
            <option value="tiles">Kacheln</option>
          </select>
        </label>
        <button type="submit" disabled={busy}>
          {busy ? "Speichert …" : "Design speichern"}
        </button>
        {message && <small role="status">{message}</small>}
      </form>
    </details>
  );
}
