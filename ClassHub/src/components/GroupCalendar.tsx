"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, CalendarDays, ClipboardList } from "lucide-react";

type CalendarItem = { id: string; title: string; starts: string };
type TaskItem = { id: string; title: string; due: string; done: boolean };

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function GroupCalendar({
  events,
  tasks,
  onPickDate,
}: {
  events: CalendarItem[];
  tasks: TaskItem[];
  onPickDate: (date: string) => void;
}) {
  const [selected, setSelected] = useState(() => dayKey(new Date()));
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const offset = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const count = Math.ceil((offset + days) / 7) * 7;
  const cells = Array.from(
    { length: count },
    (_, i) => new Date(month.getFullYear(), month.getMonth(), i - offset + 1),
  );
  const today = dayKey(new Date());
  const entries = [
    ...events.map((event) => ({
      id: event.id,
      title: event.title,
      date: event.starts,
      task: false,
      done: false,
    })),
    ...tasks
      .filter((task) => task.due)
      .map((task) => ({
        id: task.id,
        title: task.title,
        date: task.due,
        task: true,
        done: task.done,
      })),
  ];
  function move(delta: number) {
    const next = new Date(month.getFullYear(), month.getMonth() + delta, 1);
    setMonth(next);
    setSelected(dayKey(next));
  }
  const selectedEntries = entries
    .filter((entry) => entry.date.slice(0, 10) === selected)
    .sort((a, b) => a.date.localeCompare(b.date));
  return (
    <section className="group-calendar" aria-label="Gruppenkalender">
      <header>
        <button type="button" aria-label="Vorheriger Monat" onClick={() => move(-1)}>
          <ChevronLeft size={18} />
        </button>
        <strong>{month.toLocaleDateString("de-DE", { month: "long", year: "numeric" })}</strong>
        <button type="button" aria-label="Nächster Monat" onClick={() => move(1)}>
          <ChevronRight size={18} />
        </button>
      </header>
      <div className="calendar-grid">
        {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((day) => (
          <span className="calendar-weekday" key={day}>
            {day}
          </span>
        ))}
        {cells.map((date) => {
          const key = dayKey(date);
          const count = entries.filter((entry) => entry.date.slice(0, 10) === key).length;
          return (
            <button
              type="button"
              key={key}
              className={date.getMonth() !== month.getMonth() ? "outside" : ""}
              aria-pressed={key === selected}
              aria-current={key === today ? "date" : undefined}
              aria-label={`${date.toLocaleDateString("de-DE")}, ${count} Einträge`}
              onClick={() => {
                setSelected(key);
                onPickDate(key + "T09:00");
                if (date.getMonth() !== month.getMonth())
                  setMonth(new Date(date.getFullYear(), date.getMonth(), 1));
              }}
            >
              {date.getDate()}
              {count > 0 && <span className="calendar-dot" />}
            </button>
          );
        })}
      </div>
      <div className="calendar-day-list">
        <strong>
          {new Date(selected + "T12:00:00").toLocaleDateString("de-DE", {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </strong>
        {selectedEntries.length ? (
          selectedEntries.map((entry) => (
            <div key={entry.id}>
              {entry.task ? <ClipboardList size={16} /> : <CalendarDays size={16} />}
              <span>
                {entry.title}
                {entry.done ? " · Erledigt" : ""}
              </span>
              <small>{entry.date.slice(11, 16)}</small>
            </div>
          ))
        ) : (
          <p>Keine Termine oder Aufgaben an diesem Tag.</p>
        )}
      </div>
    </section>
  );
}
