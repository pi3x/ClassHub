import { BookOpen, GraduationCap, Layers3, Lightbulb, MessagesSquare, Shapes } from "lucide-react";

const icons = [MessagesSquare, BookOpen, Lightbulb, Layers3, GraduationCap, Shapes];

export function groupTone(id: string) {
  let value = 0;
  for (const character of id) value = (value * 31 + character.charCodeAt(0)) >>> 0;
  return value % icons.length;
}

export default function GroupMark({ id }: { id: string }) {
  const tone = groupTone(id);
  const Icon = icons[tone];
  return (
    <span className="group-mark" data-tone={tone} aria-hidden="true">
      <Icon size={20} strokeWidth={1.8} />
    </span>
  );
}
