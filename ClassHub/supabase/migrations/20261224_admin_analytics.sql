
create or replace function public.admin_analytics_snapshot(
  p_days integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer;
  v_start timestamptz;
  v_result jsonb;
begin
  v_days := case
    when p_days in (7, 30, 90, 365) then p_days
    else 30
  end;

  v_start := now() - make_interval(days => v_days);

  select jsonb_build_object(
    'period_days', v_days,

    'users', jsonb_build_object(
      'total', (
        select count(*) from public.profiles
      ),
      'approved', (
        select count(*) from public.profiles
        where status = 'approved'
      ),
      'pending', (
        select count(*) from public.profiles
        where status = 'pending'
      ),
      'blocked', (
        select count(*) from public.profiles
        where status = 'blocked'
      ),
      'active_30d', (
        select count(*) from public.profiles
        where last_seen_at >= now() - interval '30 days'
      ),
      'new_period', (
        select count(*) from public.profiles
        where created_at >= v_start
      )
    ),

    'groups', jsonb_build_object(
      'total', (
        select count(*) from public.groups
      ),
      'new_period', (
        select count(*) from public.groups
        where created_at >= v_start
      ),
      'memberships', (
        select count(*) from public.group_members
      )
    ),

    'messages', jsonb_build_object(
      'group_total', (
        select count(*) from public.messages
      ),
      'group_period', (
        select count(*) from public.messages
        where created_at >= v_start
      ),
      'private_total', (
        select count(*) from public.private_messages
      ),
      'private_period', (
        select count(*) from public.private_messages
        where created_at >= v_start
      )
    ),

    'calls', jsonb_build_object(
      'group_total', (
        select count(*) from public.group_calls
      ),
      'group_period', (
        select count(*) from public.group_calls
        where created_at >= v_start
      ),
      'private_total', (
        select count(*) from public.private_calls
      ),
      'private_period', (
        select count(*) from public.private_calls
        where created_at >= v_start
      )
    ),

    'series', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'date', to_char(d.day, 'YYYY-MM-DD'),
            'users', coalesce(u.amount, 0),
            'groups', coalesce(g.amount, 0),
            'group_messages', coalesce(m.amount, 0),
            'private_messages', coalesce(pm.amount, 0)
          )
          order by d.day
        ),
        '[]'::jsonb
      )
      from generate_series(
        (current_date - (v_days - 1)),
        current_date,
        interval '1 day'
      ) as d(day)

      left join lateral (
        select count(*) as amount
        from public.profiles p
        where p.created_at >= d.day
          and p.created_at < d.day + interval '1 day'
      ) u on true

      left join lateral (
        select count(*) as amount
        from public.groups gr
        where gr.created_at >= d.day
          and gr.created_at < d.day + interval '1 day'
      ) g on true

      left join lateral (
        select count(*) as amount
        from public.messages msg
        where msg.created_at >= d.day
          and msg.created_at < d.day + interval '1 day'
      ) m on true

      left join lateral (
        select count(*) as amount
        from public.private_messages pmsg
        where pmsg.created_at >= d.day
          and pmsg.created_at < d.day + interval '1 day'
      ) pm on true
    )
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_analytics_snapshot(integer)
  from public, anon, authenticated;

grant execute on function public.admin_analytics_snapshot(integer)
  to service_role;
