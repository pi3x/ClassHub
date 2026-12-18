begin;

create table if not exists public.private_calls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null
    references public.private_conversations(id) on delete cascade,
  caller_id uuid not null references public.profiles(id) on delete cascade,
  callee_id uuid not null references public.profiles(id) on delete cascade,
  call_type text not null
    check (call_type in ('audio', 'video')),
  status text not null default 'ringing'
    check (status in (
      'ringing',
      'accepted',
      'rejected',
      'ended',
      'cancelled',
      'missed'
    )),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  ended_at timestamptz,
  expires_at timestamptz not null default (now() + interval '60 seconds'),
  constraint private_calls_different_users
    check (caller_id <> callee_id)
);

create index if not exists private_calls_caller_created_idx
  on public.private_calls (caller_id, created_at desc);

create index if not exists private_calls_callee_created_idx
  on public.private_calls (callee_id, created_at desc);

create unique index if not exists private_calls_one_active_per_conversation
  on public.private_calls (conversation_id)
  where status in ('ringing', 'accepted');

create table if not exists public.private_call_signals (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null
    references public.private_calls(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  signal_type text not null
    check (signal_type in ('offer', 'answer', 'ice_candidate')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  constraint private_call_signals_different_users
    check (sender_id <> recipient_id),
  constraint private_call_signals_payload_object
    check (
      jsonb_typeof(payload) = 'object'
      and octet_length(payload::text) <= 16384
    )
);

create index if not exists private_call_signals_recipient_created_idx
  on public.private_call_signals (recipient_id, created_at);

create index if not exists private_call_signals_call_created_idx
  on public.private_call_signals (call_id, created_at);

alter table public.private_calls enable row level security;
alter table public.private_call_signals enable row level security;

revoke all on public.private_calls, public.private_call_signals
  from public, anon, authenticated;

grant all on public.private_calls, public.private_call_signals
  to service_role;

commit;
