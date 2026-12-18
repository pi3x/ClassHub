begin;

alter table public.profiles
  add column if not exists private_code text;

create unique index if not exists profiles_private_code_unique
  on public.profiles (private_code)
  where private_code is not null;

create table if not exists public.private_contact_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint private_contact_requests_not_self check (requester_id <> recipient_id),
  constraint private_contact_requests_pair_unique unique (requester_id, recipient_id)
);

create index if not exists private_contact_requests_recipient_status_idx
  on public.private_contact_requests (recipient_id, status, created_at desc);

create unique index if not exists private_contact_requests_undirected_pair_unique
  on public.private_contact_requests (
    least(requester_id, recipient_id),
    greatest(requester_id, recipient_id)
  );

create table if not exists public.private_conversations (
  id uuid primary key default gen_random_uuid(),
  user_one_id uuid not null references public.profiles(id) on delete cascade,
  user_two_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint private_conversations_sorted_pair check (user_one_id < user_two_id),
  constraint private_conversations_pair_unique unique (user_one_id, user_two_id)
);

create index if not exists private_conversations_user_two_idx
  on public.private_conversations (user_two_id);

create table if not exists public.private_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.private_conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists private_messages_conversation_created_idx
  on public.private_messages (conversation_id, created_at);

alter table public.private_contact_requests enable row level security;
alter table public.private_conversations enable row level security;
alter table public.private_messages enable row level security;

revoke all on table public.private_contact_requests,
  public.private_conversations, public.private_messages
  from public, anon, authenticated;

grant all on table public.private_contact_requests,
  public.private_conversations, public.private_messages
  to service_role;

create or replace function public.classhub_respond_private_contact_request(
  p_request_id uuid,
  p_recipient_id uuid,
  p_accept boolean
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_row public.private_contact_requests%rowtype;
  conversation_id uuid;
  first_user uuid;
  second_user uuid;
begin
  perform public.classhub_assert_approved_actor(p_recipient_id);

  select * into request_row
  from public.private_contact_requests
  where id = p_request_id
  for update;

  if not found
     or request_row.recipient_id is distinct from p_recipient_id
     or request_row.status is distinct from 'pending' then
    raise exception 'Diese Kontaktanfrage ist nicht mehr verfügbar.';
  end if;

  if p_accept then
    perform public.classhub_assert_approved_actor(request_row.requester_id);

    first_user := least(request_row.requester_id, request_row.recipient_id);
    second_user := greatest(request_row.requester_id, request_row.recipient_id);

    insert into public.private_conversations (user_one_id, user_two_id)
    values (first_user, second_user)
    on conflict (user_one_id, user_two_id) do nothing;

    select id into conversation_id
    from public.private_conversations
    where user_one_id = first_user and user_two_id = second_user;

    update public.private_contact_requests
    set status = 'accepted', updated_at = now()
    where id = p_request_id;

    return conversation_id;
  end if;

  update public.private_contact_requests
  set status = 'declined', updated_at = now()
  where id = p_request_id;

  return null;
end;
$$;

revoke all on function public.classhub_respond_private_contact_request(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.classhub_respond_private_contact_request(uuid, uuid, boolean)
  to service_role;

commit;
