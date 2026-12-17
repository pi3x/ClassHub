begin;

create table public.group_join_attempts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  window_started_at timestamptz,
  failed_attempts integer not null default 0
    check (failed_attempts >= 0)
);

alter table public.group_join_attempts enable row level security;

revoke all on table public.group_join_attempts
  from public, anon, authenticated;

grant all on table public.group_join_attempts to service_role;


create or replace function public.classhub_join_group(
  p_user_id uuid,
  p_code text
) returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_group_id uuid;
  current_window timestamptz;
  current_attempts integer;
  retry_seconds integer;
begin
  perform public.classhub_assert_approved_actor(p_user_id);

  insert into public.group_join_attempts (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select window_started_at, failed_attempts
  into current_window, current_attempts
  from public.group_join_attempts
  where user_id = p_user_id
  for update;

  if current_attempts > 0
     and current_window <= now() - interval '15 minutes' then
    update public.group_join_attempts
    set window_started_at = null,
        failed_attempts = 0
    where user_id = p_user_id;

    current_window := null;
    current_attempts := 0;
  end if;

  if current_attempts >= 10 then
    retry_seconds := greatest(
      1,
      ceil(extract(epoch from (
        current_window + interval '15 minutes' - now()
      )))::integer
    );

    return json_build_object(
      'error', 'Zu viele falsche Beitrittscodes.',
      'rate_limited', true,
      'retry_after_seconds', retry_seconds
    );
  end if;

  if p_code is null or p_code !~ '^\d{6}$' then
    update public.group_join_attempts
    set window_started_at = coalesce(window_started_at, now()),
        failed_attempts = failed_attempts + 1
    where user_id = p_user_id;

    return json_build_object('error', 'Ungültiger Beitrittscode.');
  end if;

  select id
  into target_group_id
  from public.groups
  where join_code = p_code;

  if target_group_id is null then
    update public.group_join_attempts
    set window_started_at = coalesce(window_started_at, now()),
        failed_attempts = failed_attempts + 1
    where user_id = p_user_id;

    return json_build_object(
      'error', 'Der Beitrittscode ist ungültig.'
    );
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (target_group_id, p_user_id, 'member')
  on conflict (group_id, user_id) do nothing;

  return json_build_object('group_id', target_group_id);
end;
$$;

revoke all on function public.classhub_join_group(uuid, text)
  from public, anon, authenticated;

grant execute on function public.classhub_join_group(uuid, text)
  to service_role;

commit;
