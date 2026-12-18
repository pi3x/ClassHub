begin;

alter table public.private_messages
  add column if not exists message_type text;

update public.private_messages
set message_type = case
  when attachment_path is null or btrim(attachment_path) = '' then 'text'
  when lower(coalesce(attachment_type, '')) like 'audio/%' then 'audio'
  when lower(coalesce(attachment_type, '')) like 'image/%' then 'image'
  else 'file'
end;

alter table public.private_messages
  alter column message_type set default 'text',
  alter column message_type set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.private_messages'::regclass
      and conname = 'private_messages_message_type_check'
  ) then
    alter table public.private_messages
      add constraint private_messages_message_type_check
      check (message_type in ('text', 'image', 'file', 'audio'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.private_messages'::regclass
      and conname = 'private_messages_attachment_consistency_check'
  ) then
    alter table public.private_messages
      add constraint private_messages_attachment_consistency_check
      check (
        (
          message_type = 'text'
          and (attachment_path is null or btrim(attachment_path) = '')
        )
        or
        (
          message_type in ('image', 'file', 'audio')
          and attachment_path is not null
          and btrim(attachment_path) <> ''
          and attachment_name is not null
          and btrim(attachment_name) <> ''
          and attachment_type is not null
          and btrim(attachment_type) <> ''
          and attachment_size is not null
          and attachment_size > 0
          and attachment_size <= 20971520
          and (
            (message_type = 'audio' and lower(attachment_type) like 'audio/%')
            or (message_type = 'image' and lower(attachment_type) like 'image/%')
            or (message_type = 'file'
              and lower(attachment_type) not like 'audio/%'
              and lower(attachment_type) not like 'image/%')
          )
        )
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.private_messages'::regclass
      and conname = 'private_messages_attachment_size_check'
  ) then
    alter table public.private_messages
      add constraint private_messages_attachment_size_check
      check (
        attachment_size is null
        or (attachment_size > 0 and attachment_size <= 20971520)
      );
  end if;
end;
$$;

commit;
