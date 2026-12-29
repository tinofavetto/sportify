# sportify-logs: Ordner und Einträge

Athletic OS liest das **private** Repo `tinofavetto/sportify-logs` direkt über die GitHub-API, mit einem eigenen Schlüssel, der nur lesen darf. Die Sportify-App schreibt mit dem Schlüssel auf dem Handy. Es gibt keinen zusätzlichen Server.

Dieses öffentliche App-Repo enthält **keine** echten Logs, keinen echten Plan und keine Schlüssel. Die Dateien unter `examples/` sind fiktiv und gehören nicht nach `sportify-logs`.

## Ordner

Tino liegt in der Wurzel. Jedes weitere Profil liegt unter `users/<id>/`. Steffi: `users/steffi/`.

```
sportify-logs/
  plan/current.json
  sessions/<datum>-<typ>-<id>.json
  sessions/_test.json
  food/YYYY-MM/<id>.json
  food/YYYY-MM/legacy-<datum>.json
  alcohol/YYYY-MM/<id>.json
  movement/YYYY-MM/<id>.json
  history/<datum>.json
  garmin/latest.json
  badges/badges.json
  devices/…
  users/steffi/
    plan/current.json
    sessions/…
    food/…
    alcohol/…
    movement/…
    history/…
```

`sessions/` bleibt nur für echte Trainingseinheiten aus der App. Automatisierung wertet jede neue `sessions/*.json` als neues Training. Garmin-Tage und nachträglich rekonstruierte Coach-Tage liegen deshalb in `movement/`, nicht in `sessions/`. Ältere importierte Seed-Tage liegen in `history/`. Essen und Alkohol liegen in eigenen Ordnern.

Der Monatsordner kommt vom Datum beim Anlegen, nicht vom späteren Bearbeiten. Der Pfad bleibt `food/YYYY-MM/<id>.json` bzw. `alcohol/YYYY-MM/<id>.json`, auch wenn das Datum danach in einen anderen Monat wandert. Legacy-Tage liegen als `food/YYYY-MM/legacy-<datum>.json`. Löschen entfernt die Datei nicht: `deleted` wird `true` und `updatedAt` neu gesetzt.

Die Contents-API listet höchstens 1000 Dateien pro Ordner. Deshalb nicht nur `food/` oder `alcohol/` listen. Leser nehmen die Git Trees API rekursiv:

`GET /repos/tinofavetto/sportify-logs/git/trees/main?recursive=1`

Danach alle Blobs behalten, deren Pfad mit `food/`, `alcohol/`, `movement/` oder `history/` beginnt und auf `.json` endet. Für Steffi dasselbe unter `users/steffi/`. Ist `truncated` wahr, den Baum über die Unterbäume nachladen.

## Gemeinsame Felder

Neue Einträge haben:

| Feld | Bedeutung |
| --- | --- |
| `id` | Fest für die Lebensdauer des Eintrags |
| `date` | `YYYY-MM-DD` |
| `updatedAt` | ISO-Zeit der letzten Änderung durch die Nutzerin oder den Nutzer, nicht eines erneuten Sendeversuchs |
| `deleted` | `true`, wenn der Eintrag gelöscht wurde |

Feldnamen sind Englisch.

## Essen (`food/YYYY-MM/<id>.json`)

Beispiel: [`examples/food-fictional.json`](../examples/food-fictional.json)

| Feld | Bedeutung |
| --- | --- |
| `kind` | `sportify-food` |
| `time` | `HH:MM` oder `null` |
| `what` | Was gegessen wurde |
| `protein` | Gramm oder `null` |
| `healthy` | `true`, `false` oder `null` |
| `homeCooked` | `true`, `false` oder `null` |
| `legacy` | `false` bei neuen Einträgen |

Mehrere Einträge pro Tag sind erlaubt.

### Alte Ernährungstage

Die bisherige Tagesansicht (`kcal`, Eiweiß, importierte Mahlzeiten) bleibt auf dem Handy. Solche Tage gehen als Legacy-Datei `food/YYYY-MM/legacy-<datum>.json` hoch. Unbekannte Felder sind `null`, es werden keine Werte für gesund oder selbst gekocht erfunden. Spätere Änderungen an den Tagessummen schreiben dieselbe Datei mit neuem `updatedAt`.

Beispiel: [`examples/food-legacy-fictional.json`](../examples/food-legacy-fictional.json)

## Alkohol (`alcohol/YYYY-MM/<id>.json`)

Beispiel: [`examples/alcohol-fictional.json`](../examples/alcohol-fictional.json)

| Feld | Bedeutung |
| --- | --- |
| `kind` | `sportify-alcohol` |
| `drinks` | Anzahl Getränke |

## Bewegung (`movement/YYYY-MM/<id>.json`)

Eingespielte Garmin-Tage und manuell rekonstruierte Coach-Tage. Die ID ist fest: `garmin-<activityId>`, sonst `garmin-<datum>`. Der Monat kommt vom Datum des Tages. Beispiel: [`examples/movement-fictional.json`](../examples/movement-fictional.json)

| Feld | Bedeutung |
| --- | --- |
| `kind` | `sportify-movement` |
| `type` | z. B. `cardio` |
| `durationMin` | Dauer in Minuten oder `null` |
| `distance` | Kilometer oder `null` |
| `hr` / `hrMax` | Puls oder `null` |
| `garminActivityId` | Garmin-ID oder `null` |
| `note` | falls vorhanden |
| `coach` | Coach-Text, falls der Tag rekonstruiert wurde |
| `interval` | Runden mit Steigung, Tempo und Puls, falls vorhanden |
| `kcal` / `steps` | aus Garmin, falls vorhanden |
| `garminActivityIds` | weitere Aktivitäts-IDs, falls vorhanden |
| `deleted` | `true` nur wenn der Eintrag gelöscht würde |

Dauer kommt zuerst aus `durationMin` des Tages, sonst aus Cardio, Garmin-Sekunden oder dem Intervall. Puls kommt aus Cardio, sonst Intervall, sonst Garmin. Der Fingerprint enthält Intervall, kcal, Schritte und die übrigen übernommenen Felder, damit eine spätere Ergänzung erneut hochgeladen wird.

Diese Dateien lösen keine Workout-Auswertung aus. Ein später in der App geloggtes Training desselben Tages kommt zusätzlich nach `sessions/`. Beide bleiben erhalten.

Neue eingespielte Tage werden weiter hochgeladen, nicht nur einmal. Gleicher Inhalt wird nicht erneut geschrieben.

## Alter Verlauf (`history/<datum>.json`)

Importierte Seed-Tage von vor `sessions/`. Einmalig, Datei `history/<datum>.json`, ID `history-<datum>`. Leere Tage ohne Sätze, Cardio, Intervall, Notiz, Coach, Rücken, Muskelkater oder Gewicht werden übersprungen. Beispiel: [`examples/history-fictional.json`](../examples/history-fictional.json)

| Feld | Bedeutung |
| --- | --- |
| `kind` | `sportify-history` |
| `type` | Tagestyp |
| `exercises` | Übungen mit Sätzen `weight`, `reps`, `rir`, `done` |
| `cardio` / `interval` / `free` / `extras` | falls vorhanden |
| `note` / `coach` / `back` / `soreness` / `weight` | falls vorhanden |
| `deleted` | `false` |

Diese Dateien liegen nicht in `sessions/` und überschreiben keine Session-Datei.

## Training (`sessions/…`)

Unverändertes bisheriges Format. Die App legt den Pfad beim ersten Senden fest.

Fiktive Beispiele:

- Kraft: [`examples/session-strength-fictional.json`](../examples/session-strength-fictional.json)
- Cardio: [`examples/session-cardio-fictional.json`](../examples/session-cardio-fictional.json)

## Nachzug vom Handy

Einmalig, sobald der GitHub-Empfang eingerichtet ist. Bereits erfolgreiche Uploads werden nicht wiederholt. Schlägt das Speichern fehl, bleibt der Eintrag in einer Warteschlange auf dem Handy, die App zeigt einen dauerhaften Hinweis und versucht es später erneut.

Training wird nur nachgezogen, wenn **alle** Punkte gelten:

1. Der Tag ist kein Seed-Tag aus dem einmaligen Datenimport (`seed: true` oder `seed: 1`). Solche Tage gehen nach `history/`.
2. In `sessions/` gibt es noch keine Datei, deren Name mit diesem Datum beginnt. Eine vorhandene Datei wird nicht überschrieben.
3. Der Tag ist auf dem Handy noch nicht als gesendet markiert (`sentAt`) und liegt nicht schon in der Trainings-Warteschlange.
4. Es gibt wirklich geloggten Inhalt: erledigte Sätze, erledigtes Cardio oder Intervall, oder einen erledigten Extra-Block.
5. Eingespielte Garmin-Tage und rekonstruierte Coach-Tage gehen nach `movement/`, nicht nach `sessions/`. Nur wenn derselbe Tag zusätzlich in der App gespeichert wurde oder eigene Kraftsätze mit Zeitstempel `at` hat, entsteht auch eine Session-Datei. Die Movement-Datei bleibt.
6. Heute und künftige App-Trainings nur, wenn schon gespeichert wurde. Ein laufendes Training von heute bleibt lokal, bis Speichern gedrückt wird. Der Nachzug gilt dann noch nicht als erledigt, damit der Tag später weder verloren noch doppelt angelegt wird. Eingespielte Movement-Tage dürfen auch für heute und später hochgeladen werden.

Leere Tage und nur angesehene Tage werden nicht nach `sessions/` geschrieben. Vorhandene Session-Dateien werden nie überschrieben. Ohne geladenen Plan wird der Session-Nachzug nicht als erledigt markiert. Ein schon wartender Session-Eintrag wird nicht ein zweites Mal erzeugt.

## Lesen für Athletic OS

Mit einem Read-only-Schlüssel:

- Tino: rekursiver Git-Baum, dann `food/**/*.json`, `alcohol/**/*.json`, `movement/**/*.json`, `history/*.json` und `sessions/*.json`
- Steffi: dieselben Pfade unter `users/steffi/`

Gelöschte Einträge bleiben als Datei mit `deleted: true` erhalten.
