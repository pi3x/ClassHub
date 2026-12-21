import { Fragment } from "react";

function inline(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|@[a-zA-Z0-9_.-]+)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**"))
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
    if (part.startsWith("@"))
      return (
        <span className="message-mention" key={i}>
          {part}
        </span>
      );
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export default function FormattedMessage({ text }: { text: string }) {
  return (
    <div className="message-body formatted-message">
      {text.split("\n").map((line, i) =>
        line.startsWith("> ") ? (
          <blockquote key={i}>{inline(line.slice(2))}</blockquote>
        ) : /^[-*] /.test(line) ? (
          <div className="formatted-list-line" key={i}>
            <span>•</span>
            <span>{inline(line.slice(2))}</span>
          </div>
        ) : (
          <div key={i}>
            {inline(line) || "\u00a0"}
            {!line && <br />}
          </div>
        ),
      )}
    </div>
  );
}
