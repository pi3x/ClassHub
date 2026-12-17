begin;

create table public.auth_rate_limits (
  key_hash text primary key
    check (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null default now(),
  attempts integer not null default 1
    check (attempts >= 0)
);

create index auth_rate_limits_window_idx
  on public.auth_rate_limits (window_started_at);

alter table public.auth_rate_limits enable row level security;

revoke all on table public.auth_rate_limits
  from public, anon, authenticated;

grant all on table public.auth_rate_limits to service_role;

create or replace function public.classhub_check_auth_rate_limit(
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer
) returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_window timestamptz;
  current_attempts integer;
  retry_seconds integer;
begin
  if p_key_hash !~ '^[0-9a-f]{64}$'
     or p_limit < 1
     or p_window_seconds < 1 then
    raise exception 'Invalid rate limit parameters';
  end if;

  insert into public.auth_rate_limits (
    key_hash, window_started_at, attempts
  )
  values (p_key_hash, now(), 1)
  on conflict (key_hash) do nothing;

  select window_started_at, attempts
  into current_window, current_attempts
  from public.auth_rate_limits
  where key_hash = p_key_hash
  for update;

  if current_window <= now() - make_interval(secs => p_window_seconds) then
    update public.auth_rate_limits
    set window_started_at = now(), attempts = 1
    where key_hash = p_key_hash;

    return json_build_object(
      'allowed', true,
      'retry_after_seconds', 0
    );
  end if;

  if current_attempts >= p_limit then
    retry_seconds := greatest(
      1,
      ceil(extract(epoch from (
        current_window
        + make_interval(secs => p_window_seconds)
        - now()
      )))::integer
    );

    return json_build_object(
      'allowed', false,
      'retry_after_seconds', retry_seconds
    );
  end if;

  update public.auth_rate_limits
  set attempts = attempts + 1
  where key_hash = p_key_hash;

  return json_build_object(
    'allowed', true,
    'retry_after_seconds', 0
  );
end;
$$;

revoke all on function public.classhub_check_auth_rate_limit(text, integer, integer)
  from public, anon, authenticated;

grant execute on function public.classhub_check_auth_rate_limit(text, integer, integer)
  to service_role;

commit;
