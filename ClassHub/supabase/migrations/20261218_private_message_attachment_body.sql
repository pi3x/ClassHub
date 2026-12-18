begin;

alter table public.private_messages
  alter column body set default '';

alter table public.private_messages
  drop constraint if exists private_messages_body_check;

alter table public.private_messages
  add constraint private_messages_body_or_attachment_check
  check (
    length(btrim(body)) between 0 and 2000
    and (length(btrim(body)) > 0 or attachment_path is not null)
  );

commit;
