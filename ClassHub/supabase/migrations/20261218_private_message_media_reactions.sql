begin;

alter table public.private_messages
  add column if not exists attachment_path text,
  add column if not exists attachment_name text,
  add column if not exists attachment_type text,
  add column if not exists attachment_size bigint,
  add column if not exists reply_to_message_id uuid references public.private_messages(id) on delete set null;

create index if not exists private_messages_reply_to_idx
  on public.private_messages(reply_to_message_id);

create table if not exists public.private_message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.private_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('👍','❤️','😂','😮','😢','🔥')),
  created_at timestamptz not null default now(),
  unique (message_id, user_id, emoji)
);

create index if not exists private_message_reactions_message_idx
  on public.private_message_reactions(message_id);

alter table public.private_message_reactions enable row level security;
revoke all on public.private_message_reactions from public, anon, authenticated;
grant all on public.private_message_reactions to service_role;

commit;
