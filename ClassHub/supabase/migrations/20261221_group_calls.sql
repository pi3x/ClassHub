begin;

create table if not exists public.group_calls (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  caller_id uuid not null references public.profiles(id) on delete cascade,
  call_type text not null check (call_type in ('audio', 'video')),
  status text not null default 'ringing' check (status in ('ringing', 'active', 'ended', 'cancelled')),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  expires_at timestamptz not null default (now() + interval '60 seconds')
);

create unique index if not exists group_calls_one_active_per_group
  on public.group_calls(group_id) where status in ('ringing', 'active');
create index if not exists group_calls_created_idx on public.group_calls(created_at desc);

create table if not exists public.group_call_participants (
  call_id uuid not null references public.group_calls(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'invited'
    check (status in ('invited', 'accepted', 'rejected', 'left', 'missed')),
  joined_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (call_id, user_id)
);
create index if not exists group_call_participants_user_idx
  on public.group_call_participants(user_id, status);

create table if not exists public.group_call_signals (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.group_calls(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  signal_type text not null check (signal_type in ('offer', 'answer', 'ice_candidate')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  constraint group_call_signals_different_users check (sender_id <> recipient_id),
  constraint group_call_signals_payload_object check (
    jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 16384
  )
);
create index if not exists group_call_signals_recipient_idx
  on public.group_call_signals(call_id, recipient_id, created_at);

alter table public.group_calls enable row level security;
alter table public.group_call_participants enable row level security;
alter table public.group_call_signals enable row level security;
revoke all on public.group_calls, public.group_call_participants, public.group_call_signals
  from public, anon, authenticated;
grant all on public.group_calls, public.group_call_participants, public.group_call_signals
  to service_role;

commit;
