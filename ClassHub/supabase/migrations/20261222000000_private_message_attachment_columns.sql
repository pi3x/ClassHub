-- Ergänzt die von privaten Nachrichten verwendeten Anhangsreferenzen.
-- Bei einer neuen Testdatenbank muss private_messages bereits existieren.
begin;

alter table public.private_messages
  add column if not exists attachment_path text,
  add column if not exists attachment_name text,
  add column if not exists attachment_type text,
  add column if not exists attachment_size bigint;

commit;
