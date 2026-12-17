-- Security hardening for ClassHub.
-- Review and apply manually in the Supabase SQL Editor.

create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists description text,
  add column if not exists last_seen_at timestamptz;

do $$
begin
  if exists (
    select 1
    from public.profiles
    group by lower(username)
    having count(*) > 1
  ) then
    raise exception 'Case-insensitive username duplicates exist; resolve them before applying the unique index.';
  end if;
end;
$$;

create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username));

create table if not exists public.typing_status (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists typing_status_group_updated_idx
  on public.typing_status(group_id, updated_at);

insert into storage.buckets (id, name, public)
values
  ('chat-attachments', 'chat-attachments', false),
  ('profile-avatars', 'profile-avatars', true)
on conflict (id) do update set
  name = excluded.name,
  public = excluded.public;

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.typing_status enable row level security;
alter table public.push_subscriptions enable row level security;

revoke all on table public.profiles, public.groups, public.group_members,
  public.rooms, public.room_members, public.messages, public.message_reactions,
  public.typing_status, public.push_subscriptions
  from public, anon, authenticated;

grant all on table public.profiles, public.groups, public.group_members,
  public.rooms, public.room_members, public.messages, public.message_reactions,
  public.typing_status, public.push_subscriptions
  to service_role;


create or replace function public.classhub_assert_approved_actor(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_status text;
begin
  select status into actor_status
  from public.profiles
  where id = p_user_id;

  if actor_status is distinct from 'approved' then
    raise exception 'Das Konto ist nicht freigeschaltet.';
  end if;
end;
$$;

revoke all on function public.classhub_assert_approved_actor(uuid) from public, anon, authenticated;
grant execute on function public.classhub_assert_approved_actor(uuid) to service_role;

create or replace function public.classhub_create_group(p_user_id uuid, p_name text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_group_id uuid;
  new_code char(6);
  clean_name text;
  attempt_count integer := 0;
begin
  perform public.classhub_assert_approved_actor(p_user_id);

  clean_name := btrim(p_name);

  if clean_name is null or length(clean_name) < 2 or length(clean_name) > 40 then
    raise exception 'Ungültiger Gruppenname.';
  end if;

  loop
    attempt_count := attempt_count + 1;

    if attempt_count > 20 then
      raise exception 'Es konnte kein freier Gruppencode erzeugt werden.';
    end if;

    new_code := lpad(
      (mod(('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint, 1000000))::text,
      6,
      '0'
    );

    insert into public.groups (name, join_code, created_by)
    values (clean_name, new_code, p_user_id)
    on conflict (join_code) do nothing
    returning id into new_group_id;

    if new_group_id is not null then
      exit;
    end if;
  end loop;

  insert into public.group_members (group_id, user_id, role)
  values (new_group_id, p_user_id, 'owner');

  insert into public.rooms (group_id, name, visibility, created_by)
  values (new_group_id, 'Gruppenchat', 'public', p_user_id);

  return json_build_object('group_id', new_group_id);
end;
$$;

create or replace function public.classhub_join_group(p_user_id uuid, p_code text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_group_id uuid;
begin
  perform public.classhub_assert_approved_actor(p_user_id);
  if p_code is null or p_code !~ '^\d{6}$' then
    raise exception 'Ungültiger Beitrittscode.';
  end if;

  select id into target_group_id
  from public.groups
  where join_code = p_code;

  if target_group_id is null then
    raise exception 'Die Gruppe wurde nicht gefunden.';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (target_group_id, p_user_id, 'member')
  on conflict (group_id, user_id) do nothing;

  return json_build_object('group_id', target_group_id);
end;
$$;

revoke all on function public.classhub_create_group(uuid, text) from public, anon, authenticated;
revoke all on function public.classhub_join_group(uuid, text) from public, anon, authenticated;
grant execute on function public.classhub_create_group(uuid, text) to service_role;
grant execute on function public.classhub_join_group(uuid, text) to service_role;
