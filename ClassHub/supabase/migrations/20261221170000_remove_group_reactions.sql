-- Entfernt Reaktionen aus Gruppenchat-Nachrichten.
-- Normale Nachrichten und andere Workspace-Einträge bleiben erhalten.
begin;

do $$
begin
  if to_regclass('public.message_reactions') is not null then
    delete from public.message_reactions r
    using public.messages m, public.rooms room
    where r.message_id = m.id
      and m.room_id = room.id
      and room.group_id is not null
      and room.name = 'Gruppenchat';
  end if;
end $$;

-- Frühere zusätzliche Reaktionen wurden als Workspace-Einträge gespeichert.
delete from public.messages m
using public.rooms room
where m.room_id = room.id
  and room.group_id is not null
  and room.name = 'Gruppenchat'
  and m.body like '[[classhub-workspace-v1]]{"kind":"reaction",%';

commit;
