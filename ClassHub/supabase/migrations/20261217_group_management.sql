-- ClassHub group-management RPCs.
-- Apply in Supabase SQL Editor before deploying the matching application code.

create or replace function public.classhub_set_group_member_role(
  p_group_id uuid,
  p_actor_id uuid,
  p_target_user_id uuid,
  p_role text
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_role text;
  target_role text;
  actor_status text;
begin
  select status into actor_status from public.profiles where id = p_actor_id;
  if actor_status is distinct from 'approved' then
    raise exception 'Das Konto ist nicht freigeschaltet.';
  end if;
  if p_role is null or p_role not in ('admin', 'member') then
    raise exception 'Ungültige Rolle.';
  end if;

  perform 1 from public.groups where id = p_group_id for update;
  if not found then raise exception 'Gruppe nicht gefunden.'; end if;

  select role into actor_role
  from public.group_members
  where group_id = p_group_id and user_id = p_actor_id;

  if actor_role is distinct from 'owner' then
    raise exception 'Nur der Gruppen-Owner darf Admins ernennen oder entfernen.';
  end if;

  if p_actor_id = p_target_user_id then
    raise exception 'Du kannst deine eigene Rolle nicht ändern.';
  end if;

  select role into target_role
  from public.group_members
  where group_id = p_group_id and user_id = p_target_user_id
  for update;

  if not found then raise exception 'Mitglied nicht gefunden.'; end if;
  if target_role = 'owner' then raise exception 'Die Owner-Rolle kann hier nicht geändert werden.'; end if;

  update public.group_members
  set role = p_role
  where group_id = p_group_id and user_id = p_target_user_id;
end;
$$;

create or replace function public.classhub_remove_group_member(
  p_group_id uuid,
  p_actor_id uuid,
  p_target_user_id uuid
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_role text;
  target_role text;
  actor_status text;
begin
  select status into actor_status from public.profiles where id = p_actor_id;
  if actor_status is distinct from 'approved' then
    raise exception 'Das Konto ist nicht freigeschaltet.';
  end if;
  perform 1 from public.groups where id = p_group_id for update;
  if not found then raise exception 'Gruppe nicht gefunden.'; end if;

  select role into actor_role
  from public.group_members
  where group_id = p_group_id and user_id = p_actor_id;

  if actor_role is null or actor_role not in ('owner', 'admin') then
    raise exception 'Du hast keine Berechtigung, Mitglieder zu entfernen.';
  end if;

  if p_actor_id = p_target_user_id then
    raise exception 'Zum Verlassen der Gruppe bitte die Funktion „Gruppe verlassen“ verwenden.';
  end if;

  select role into target_role
  from public.group_members
  where group_id = p_group_id and user_id = p_target_user_id
  for update;

  if not found then raise exception 'Mitglied nicht gefunden.'; end if;
  if target_role = 'owner' then raise exception 'Der Owner kann nicht entfernt werden.'; end if;

  delete from public.group_members
  where group_id = p_group_id and user_id = p_target_user_id;
end;
$$;

create or replace function public.classhub_transfer_group_ownership(
  p_group_id uuid,
  p_actor_id uuid,
  p_target_user_id uuid
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_role text;
  target_role text;
  actor_status text;
begin
  select status into actor_status from public.profiles where id = p_actor_id;
  if actor_status is distinct from 'approved' then
    raise exception 'Das Konto ist nicht freigeschaltet.';
  end if;
  perform 1 from public.groups where id = p_group_id for update;
  if not found then raise exception 'Gruppe nicht gefunden.'; end if;

  select role into actor_role
  from public.group_members
  where group_id = p_group_id and user_id = p_actor_id
  for update;

  if actor_role is distinct from 'owner' then
    raise exception 'Nur der aktuelle Owner darf die Inhaberschaft übertragen.';
  end if;

  select role into target_role
  from public.group_members
  where group_id = p_group_id and user_id = p_target_user_id
  for update;

  if target_role is distinct from 'admin' then
    raise exception 'Die neue Owner-Person muss bereits Admin sein.';
  end if;

  update public.group_members set role = 'admin'
  where group_id = p_group_id and user_id = p_actor_id;

  update public.group_members set role = 'owner'
  where group_id = p_group_id and user_id = p_target_user_id;
end;
$$;

create or replace function public.classhub_leave_group(
  p_group_id uuid,
  p_user_id uuid,
  p_successor_user_id uuid default null
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_role text;
  successor_role text;
  actor_status text;
begin
  select status into actor_status from public.profiles where id = p_user_id;
  if actor_status is distinct from 'approved' then
    raise exception 'Das Konto ist nicht freigeschaltet.';
  end if;
  perform 1 from public.groups where id = p_group_id for update;
  if not found then raise exception 'Gruppe nicht gefunden.'; end if;

  select role into actor_role
  from public.group_members
  where group_id = p_group_id and user_id = p_user_id
  for update;

  if actor_role is null then raise exception 'Du bist kein Mitglied dieser Gruppe.'; end if;

  if actor_role = 'owner' then
    if p_successor_user_id is null or p_successor_user_id = p_user_id then
      raise exception 'Als Owner musst du einen bestehenden Admin als Nachfolger auswählen.';
    end if;

    select role into successor_role
    from public.group_members
    where group_id = p_group_id and user_id = p_successor_user_id
    for update;

    if successor_role is distinct from 'admin' then
      raise exception 'Der Nachfolger muss bereits Admin dieser Gruppe sein.';
    end if;

    update public.group_members set role = 'owner'
    where group_id = p_group_id and user_id = p_successor_user_id;
  end if;

  delete from public.group_members
  where group_id = p_group_id and user_id = p_user_id;
end;
$$;

create or replace function public.classhub_delete_group(
  p_group_id uuid,
  p_actor_id uuid
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_role text;
  actor_status text;
begin
  select status into actor_status from public.profiles where id = p_actor_id;
  if actor_status is distinct from 'approved' then
    raise exception 'Das Konto ist nicht freigeschaltet.';
  end if;
  perform 1 from public.groups where id = p_group_id for update;
  if not found then raise exception 'Gruppe nicht gefunden.'; end if;

  select role into actor_role
  from public.group_members
  where group_id = p_group_id and user_id = p_actor_id;

  if actor_role is distinct from 'owner' then
    raise exception 'Nur der Gruppen-Owner darf die Gruppe löschen.';
  end if;

  delete from public.groups where id = p_group_id;
end;
$$;

create or replace function public.classhub_regenerate_group_code(
  p_group_id uuid,
  p_actor_id uuid
) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_role text;
  new_code text;
  attempts integer := 0;
  actor_status text;
begin
  select status into actor_status from public.profiles where id = p_actor_id;
  if actor_status is distinct from 'approved' then
    raise exception 'Das Konto ist nicht freigeschaltet.';
  end if;
  perform 1 from public.groups where id = p_group_id for update;
  if not found then raise exception 'Gruppe nicht gefunden.'; end if;

  select role into actor_role
  from public.group_members
  where group_id = p_group_id and user_id = p_actor_id;

  if actor_role is null or actor_role not in ('owner', 'admin') then
    raise exception 'Nur Owner und Admins dürfen den Beitrittscode erneuern.';
  end if;

  loop
    attempts := attempts + 1;
    if attempts > 20 then raise exception 'Es konnte kein freier Beitrittscode erzeugt werden.'; end if;
    new_code := lpad(floor(random() * 1000000)::text, 6, '0');
    begin
      update public.groups set join_code = new_code where id = p_group_id;
      return new_code;
    exception when unique_violation then
      -- Generate another code and retry.
    end;
  end loop;
end;
$$;

revoke all on function public.classhub_set_group_member_role(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.classhub_remove_group_member(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.classhub_transfer_group_ownership(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.classhub_leave_group(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.classhub_delete_group(uuid, uuid) from public, anon, authenticated;
revoke all on function public.classhub_regenerate_group_code(uuid, uuid) from public, anon, authenticated;

grant execute on function public.classhub_set_group_member_role(uuid, uuid, uuid, text) to service_role;
grant execute on function public.classhub_remove_group_member(uuid, uuid, uuid) to service_role;
grant execute on function public.classhub_transfer_group_ownership(uuid, uuid, uuid) to service_role;
grant execute on function public.classhub_leave_group(uuid, uuid, uuid) to service_role;
grant execute on function public.classhub_delete_group(uuid, uuid) to service_role;
grant execute on function public.classhub_regenerate_group_code(uuid, uuid) to service_role;
