# ClassHub

ClassHub ist eine responsive Web-App für Gruppen, Kontakte und private Chats. Die Oberfläche basiert auf Next.js, React und TypeScript. Supabase dient als Daten- und Dateispeicher.

## Funktionen

- Gruppen erstellen, per Code beitreten und Mitglieder verwalten
- Private Kontakte und Direktnachrichten in der gemeinsamen Seitenleiste
- Text-, Sprach- und Dateinachrichten sowie Antworten
- Sprach- und Videoanrufe, Gruppenwerkzeuge und persönliche Chat-Darstellung
- Benachrichtigungen, Web-App-Installation und mobile Navigation
- Chats für die eigene Ansicht leeren und den Verlauf wieder einblenden

## Lokal starten

Vorausgesetzt werden Node.js 20 oder neuer, npm und ein eingerichtetes Supabase-Projekt.

1. Im Projektordner `npm ci` ausführen.
2. Die für die lokale Umgebung benötigten Variablen in `.env.local` hinterlegen. Die Anwendung verwendet `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` und `SESSION_SECRET`. Für Push-Benachrichtigungen kommen `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` und gegebenenfalls `CRON_SECRET` hinzu.
3. `npm run dev` starten und [localhost:3000](http://localhost:3000) öffnen.

## Supabase

`supabase/schema.sql` enthält das Basisschema. Die Dateien in `supabase/migrations/` dokumentieren weitere Änderungen. Bei einer bestehenden Datenbank zuerst den tatsächlich angewendeten Stand ermitteln und die noch fehlenden Migrationen in der vorgesehenen Reihenfolge prüfen. Das Basisschema nicht ungeprüft erneut ausführen.

### Reihenfolge bei einer neuen Testdatenbank

Die ältere Migration `20261218_private_message_attachments.sql` setzt die Tabelle
`private_messages` und deren vier Anhangsspalten voraus. Die Tabelle entsteht in
`20261218_private_messaging.sql`; die Spalten ergänzt
`20261222000000_private_message_attachment_columns.sql`. Bei einer frischen
Testdatenbank diese Voraussetzungen vor der Anhangs-Migration herstellen.
Auch die Migration für private Anrufe benötigt die privaten Tabellen. Die
gleichnamigen Datumspräfixe der älteren Dateien ergeben allein keine verlässliche
Ausführungsreihenfolge.

Bei einer bestehenden Datenbank zuerst den angewendeten Stand und die
vorhandenen Spalten prüfen. Die neue Migration ist für die fehlenden Spalten
wiederholt ausführbar. Bestehende Migrationen bleiben unverändert.

Die Anwendung nutzt unter anderem die Storage-Buckets `chat-attachments` und `profile-avatars`. Vorhandene Dateien und ihre Referenzen müssen beim Umzug erhalten bleiben. Änderungen an einer produktiven Datenbank werden durch die lokalen Prüfungen nicht ausgeführt.

## Prüfungen

| Befehl                 | Zweck                                      |
| ---------------------- | ------------------------------------------ |
| `npm run typecheck`    | TypeScript prüfen                          |
| `npm run lint`         | ESLint ausführen                           |
| `npm run format:check` | Formatierung prüfen                        |
| `npm run format`       | Dateien formatieren                        |
| `npm run build`        | Produktions-Build erstellen                |
| `npm run verify`       | Typen, Lint, Formatierung und Build prüfen |

Es gibt derzeit keinen separaten Testbefehl in `package.json`. Für eine vollständige Funktionsprüfung gehören Gruppen- und Direktnachrichten, Anhänge, Audiowiedergabe, Anrufe und die mobile Ansicht in einen Test mit einem geeigneten Supabase-Testprojekt.

## Struktur

- `src/app/` enthält Seiten, API-Routen und Stylesheets.
- `src/components/` enthält die React-Komponenten.
- `src/lib/` enthält gemeinsam verwendete Hilfsfunktionen.
- `public/` enthält statische Dateien und Markenmaterial.
- `supabase/` enthält Basisschema und Migrationen.
- `scripts/` enthält Hilfsskripte für den Projektbetrieb.

`ARBEITSBERICHT.md` ist ein historischer Arbeitsbericht und kann einen früheren Projektstand beschreiben.
