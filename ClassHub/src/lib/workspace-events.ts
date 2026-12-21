import type { GroupAppearance } from "@/lib/group-appearance";

export const WORKSPACE_PREFIX = "[[classhub-workspace-v1]]";

export type WorkspaceEvent =
  | { kind: "appearance"; appearance: GroupAppearance }
  | { kind: "task"; id: string; title: string; due: string }
  | { kind: "task-done"; id: string; done: boolean }
  | { kind: "calendar"; id: string; title: string; starts: string }
  | { kind: "poll"; id: string; title: string; options: string[] }
  | { kind: "vote"; id: string; option: number }
  | { kind: "pin"; id: string; active: boolean; excerpt: string; author: string }
  | { kind: "post"; id: string; title: string; body: string }
  | { kind: "reaction"; id: string; emoji: string; active: boolean }
  | { kind: "status"; status: "online" | "lernen" | "beschaeftigt" | "abwesend" };

export type WorkspaceRecord = {
  id: string;
  user_id: string;
  created_at: string;
  body: string;
};

export function encodeWorkspaceEvent(event: WorkspaceEvent) {
  return WORKSPACE_PREFIX + JSON.stringify(event);
}

export function parseWorkspaceEvent(body: string): WorkspaceEvent | null {
  if (!body?.startsWith(WORKSPACE_PREFIX)) return null;
  try {
    const event = JSON.parse(body.slice(WORKSPACE_PREFIX.length));
    if (!event || !["appearance", "task", "task-done", "calendar", "poll", "vote", "pin", "post", "status", "reaction"].includes(event.kind)) return null;
    return event as WorkspaceEvent;
  } catch { return null; }
}

export function workspaceSnapshot(records: WorkspaceRecord[]) {
  const tasks = new Map<string, { id: string; title: string; due: string; done: boolean }>();
  const calendar = new Map<string, { id: string; title: string; starts: string }>();
  const polls = new Map<string, { id: string; title: string; options: string[]; votes: Map<string, number> }>();
  const pins = new Map<string, { id: string; excerpt: string; author: string }>();
  const posts = new Map<string, { id: string; title: string; body: string }>();
  const statuses = new Map<string, string>();
  const reactions = new Map<string, Map<string, Set<string>>>();
  for (const record of records) {
    const event = parseWorkspaceEvent(record.body);
    if (!event) continue;
    switch (event.kind) {
      case "task": if (typeof event.id === "string" && typeof event.title === "string") tasks.set(event.id, { ...event, done: false }); break;
      case "task-done": { const task = tasks.get(event.id); if (task) task.done = event.done === true; break; }
      case "calendar": if (typeof event.id === "string" && typeof event.starts === "string") calendar.set(event.id, event); break;
      case "poll": if (typeof event.id === "string" && typeof event.title === "string" && Array.isArray(event.options) && event.options.every((option) => typeof option === "string")) polls.set(event.id, { ...event, votes: new Map() }); break;
      case "vote": { const poll = polls.get(event.id); if (poll && Number.isInteger(event.option) && event.option >= 0 && event.option < poll.options.length) poll.votes.set(record.user_id, event.option); break; }
      case "pin": if (event.active) pins.set(event.id, event); else pins.delete(event.id); break;
      case "post": if (typeof event.id === "string") posts.set(event.id, event); break;
      case "reaction": {
        if (typeof event.id !== "string" || typeof event.emoji !== "string") break;
        const byEmoji = reactions.get(event.id) ?? new Map<string, Set<string>>();
        const users = byEmoji.get(event.emoji) ?? new Set<string>();
        if (event.active) users.add(record.user_id); else users.delete(record.user_id);
        byEmoji.set(event.emoji, users); reactions.set(event.id, byEmoji); break;
      }
      case "status": statuses.set(record.user_id, event.status); break;
    }
  }
  return { tasks: [...tasks.values()], calendar: [...calendar.values()], polls: [...polls.values()], pins: [...pins.values()], posts: [...posts.values()], statuses, reactions };
}
