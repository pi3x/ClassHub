import type { CSSProperties } from "react";

export const groupPalettes = [
  { tone: "#b9afff", deep: "#51479e", soft: "#352f61" },
  { tone: "#86ccff", deep: "#316aab", soft: "#223b59" },
  { tone: "#f0a6d8", deep: "#a45191", soft: "#492c4d" },
  { tone: "#83d9bb", deep: "#32866e", soft: "#21463f" },
  { tone: "#efbf7b", deep: "#a26d37", soft: "#493a2b" },
  { tone: "#b6baff", deep: "#656dad", soft: "#30375a" },
] as const;

export const groupIcons = ["chat", "book", "idea", "layers", "school", "shapes"] as const;
export const groupPatterns = ["orbit", "lines", "tiles"] as const;
export type GroupAppearance = {
  color: number;
  icon: (typeof groupIcons)[number];
  pattern: (typeof groupPatterns)[number];
  imageUrl: string | null;
};

export function appearanceStyle(appearance?: GroupAppearance): CSSProperties {
  const palette = appearance && groupPalettes[appearance.color];
  return palette
    ? ({
        "--tone": palette.tone,
        "--tone-deep": palette.deep,
        "--tone-soft": palette.soft,
      } as CSSProperties)
    : {};
}
