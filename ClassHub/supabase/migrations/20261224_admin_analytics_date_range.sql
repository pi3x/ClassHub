create or replace function public.admin_analytics_snapshot(
  p_start_date date,
  p_end_date date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_end timestamptz;
  v_days integer;
  v_result jsonb;
begin
  if p_start_date is null or p_end_date is null
     or p_end_date < p_start_date
     or p_end_date - p_start_date > 365 then
    raise exception 'Invalid analytics date range';
  end if;

  v_start := p_start_date::timestamp at time zone 'Europe/Berlin';
  v_end := (p_end_date + 1)::timestamp at time zone 'Europe/Berlin';
  v_days := p_end_date - p_start_date + 1;

  select jsonb_build_object(
    'period_days', v_days,
    'period_start', to_char(p_start_date, 'YYYY-MM-DD'),
    'period_end', to_char(p_end_date, 'YYYY-MM-DD'),
    'users', jsonb_build_object(
      'total', (select count(*) from public.profiles),
      'approved', (select count(*) from public.profiles where status = 'approved'),
      'pending', (select count(*) from public.profiles where status = 'pending'),
      'blocked', (select count(*) from public.profiles where status = 'blocked'),
      'active_30d', (select count(*) from public.profiles where last_seen_at >= now() - interval '30 days'),
      'new_period', (select count(*) from public.profiles where created_at >= v_start and created_at < v_end)
    ),
    'groups', jsonb_build_object(
      'total', (select count(*) from public.groups),
      'new_period', (select count(*) from public.groups where created_at >= v_start and created_at < v_end),
      'memberships', (select count(*) from public.group_members)
    ),
    'messages', jsonb_build_object(
      'group_total', (select count(*) from public.messages),
      'group_period', (select count(*) from public.messages where created_at >= v_start and created_at < v_end),
      'private_total', (select count(*) from public.private_messages),
      'private_period', (select count(*) from public.private_messages where created_at >= v_start and created_at < v_end)
    ),
    'calls', jsonb_build_object(
      'group_total', (select count(*) from public.group_calls),
      'group_period', (select count(*) from public.group_calls where created_at >= v_start and created_at < v_end),
      'private_total', (select count(*) from public.private_calls),
      'private_period', (select count(*) from public.private_calls where created_at >= v_start and created_at < v_end)
    ),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'users', coalesce(u.amount, 0),
        'groups', coalesce(g.amount, 0),
        'group_messages', coalesce(m.amount, 0),
        'private_messages', coalesce(pm.amount, 0)
      ) order by d.day), '[]'::jsonb)
      from generate_series(p_start_date::timestamp, p_end_date::timestamp, interval '1 day') as d(day)
      left join lateral (select count(*) amount from public.profiles p where p.created_at >= (d.day at time zone 'Europe/Berlin') and p.created_at < ((d.day + interval '1 day') at time zone 'Europe/Berlin')) u on true
      left join lateral (select count(*) amount from public.groups gr where gr.created_at >= (d.day at time zone 'Europe/Berlin') and gr.created_at < ((d.day + interval '1 day') at time zone 'Europe/Berlin')) g on true
      left join lateral (select count(*) amount from public.messages msg where msg.created_at >= (d.day at time zone 'Europe/Berlin') and msg.created_at < ((d.day + interval '1 day') at time zone 'Europe/Berlin')) m on true
      left join lateral (select count(*) amount from public.private_messages pmsg where pmsg.created_at >= (d.day at time zone 'Europe/Berlin') and pmsg.created_at < ((d.day + interval '1 day') at time zone 'Europe/Berlin')) pm on true
    ),
    'hourly', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'hour', h.hour,
        'group_messages', coalesce(gm.amount, 0),
        'private_messages', coalesce(pm.amount, 0)
      ) order by h.hour), '[]'::jsonb)
      from generate_series(0, 23) as h(hour)
      left join lateral (
        select count(*) amount from public.messages msg
        where msg.created_at >= v_start and msg.created_at < v_end
          and extract(hour from msg.created_at at time zone 'Europe/Berlin') = h.hour
      ) gm on true
      left join lateral (
        select count(*) amount from public.private_messages pmsg
        where pmsg.created_at >= v_start and pmsg.created_at < v_end
          and extract(hour from pmsg.created_at at time zone 'Europe/Berlin') = h.hour
      ) pm on true
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_analytics_snapshot(date, date) from public, anon, authenticated;
grant execute on function public.admin_analytics_snapshot(date, date) to service_role;
