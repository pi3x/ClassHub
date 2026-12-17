# ClassHub – Startversion

ClassHub ist eine mobilefreundliche Gruppen- und Chat-Webapp im dunklen Design.

## Enthalten

- Login und Registrierung mit Benutzername + Passwort (ohne E-Mail-Feld)
- Passwort-Hashing mit bcrypt
- Neue Konten starten als `pending` und benötigen Admin-Freigabe
- Geschützte, signierte Session-Cookies
- Supabase-Datenbankschema für Profile, Gruppen, sechsstellige Beitrittscodes, Gruppenrollen, öffentliche/private Räume und Nachrichten
- Responsive Login-Oberfläche und erster Hub-Bildschirm

## Noch nicht fertig

Gruppen erstellen/beitreten, sechsstellige Codes serverseitig erzeugen und prüfen, Admin-Freigabe-Oberfläche, Realtime-Chat, Direktnachrichten, Uploads, Reaktionen und Online-Status werden in den nächsten Ausbauschritten implementiert. Diese ZIP ist ein Startgerüst, keine bereits vollständig fertige Chatplattform.

## Voraussetzungen

- Node.js 20+
- Ein Supabase-Projekt

## Lokal starten

1. `npm install`
2. `.env.example` nach `.env.local` kopieren und Werte eintragen:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY` (nur serverseitig verwenden!)
   - `SESSION_SECRET` (mindestens 32 zufällige Zeichen)
3. In Supabase -> SQL Editor den Inhalt von `supabase/schema.sql` ausführen.
4. `npm run dev` und `http://localhost:3000` öffnen.

## Wichtig

- Die Service-Role-Key ist ein Geheimnis. Niemals in GitHub committen oder als `NEXT_PUBLIC_...` speichern.
- Für den produktiven Einsatz fehlen noch zusätzliche Schutzmaßnahmen (Rate-Limits, CSRF-/Origin-Prüfung, Moderations- und Admin-Workflows sowie vollständige Autorisierungsprüfungen für alle Gruppen- und Chat-Aktionen).
- Das Projekt ist absichtlich noch nicht öffentlich deployed.
