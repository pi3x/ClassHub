import { BookOpen, GraduationCap, Layers3, Lightbulb, MessagesSquare, Shapes } from "lucide-react";
import Image from "next/image";
import { appearanceStyle, groupIcons, type GroupAppearance } from "@/lib/group-appearance";

const icons = [MessagesSquare, BookOpen, Lightbulb, Layers3, GraduationCap, Shapes];

export function groupTone(id: string) {
  let value = 0;
  for (const character of id) value = (value * 31 + character.charCodeAt(0)) >>> 0;
  return value % icons.length;
}

export default function GroupMark({
  id,
  appearance,
}: {
  id: string;
  appearance?: GroupAppearance;
}) {
  const tone = groupTone(id);
  const Icon = icons[appearance ? Math.max(0, groupIcons.indexOf(appearance.icon)) : tone];
  return (
    <span
      className="group-mark"
      data-tone={tone}
      style={appearanceStyle(appearance)}
      aria-hidden="true"
    >
      {appearance?.imageUrl ? (
        <Image
          className="group-avatar-image"
          src={appearance.imageUrl}
          alt=""
          width={48}
          height={48}
          unoptimized
        />
      ) : (
        <Icon size={20} strokeWidth={1.8} />
      )}
    </span>
  );
}
