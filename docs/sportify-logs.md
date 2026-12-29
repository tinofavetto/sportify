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
  food/<id>.json
  alcohol/<id>.json
  garmin/latest.json
  badges/badges.json
  devices/…
  users/steffi/
    plan/current.json
    sessions/…
    food/…
    alcohol/…
```

`sessions/` bleibt nur für echte Trainingseinheiten. Automatisierung wertet jede neue `sessions/*.json` als neues Training. Essen und Alkohol liegen deshalb in eigenen Ordnern.

Der Dateipfad eines Essens- oder Alkoholeintrags bleibt `food/<id>.json` bzw. `alcohol/<id>.json`, auch wenn das Datum später geändert wird. Löschen entfernt die Datei nicht: `deleted` wird `true` und `updatedAt` neu gesetzt.

## Gemeinsame Felder

Neue Einträge haben:

| Feld | Bedeutung |
| --- | --- |
| `id` | Fest für die Lebensdauer des Eintrags |
| `date` | `YYYY-MM-DD` |
| `updatedAt` | ISO-Zeit der letzten Änderung durch die Nutzerin oder den Nutzer, nicht eines erneuten Sendeversuchs |
| `deleted` | `true`, wenn der Eintrag gelöscht wurde |

Feldnamen sind Englisch.

## Essen (`food/<id>.json`)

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

Die bisherige Tagesansicht (`kcal`, Eiweiß, importierte Mahlzeiten) bleibt auf dem Handy. Solche Tage gehen als Legacy-Datei `food/legacy-<datum>.json` hoch. Unbekannte Felder sind `null`, es werden keine Werte für gesund oder selbst gekocht erfunden. Spätere Änderungen an den Tagessummen schreiben dieselbe Datei mit neuem `updatedAt`.

Beispiel: [`examples/food-legacy-fictional.json`](../examples/food-legacy-fictional.json)

## Alkohol (`alcohol/<id>.json`)

Beispiel: [`examples/alcohol-fictional.json`](../examples/alcohol-fictional.json)

| Feld | Bedeutung |
| --- | --- |
| `kind` | `sportify-alcohol` |
| `drinks` | Anzahl Getränke |

## Training (`sessions/…`)

Unverändertes bisheriges Format. Die App legt den Pfad beim ersten Senden fest.

Fiktive Beispiele:

- Kraft: [`examples/session-strength-fictional.json`](../examples/session-strength-fictional.json)
- Cardio: [`examples/session-cardio-fictional.json`](../examples/session-cardio-fictional.json)

## Nachzug vom Handy

Einmalig, sobald der GitHub-Empfang eingerichtet ist. Bereits erfolgreiche Uploads werden nicht wiederholt. Schlägt das Speichern fehl, bleibt der Eintrag in einer Warteschlange auf dem Handy, die App zeigt einen dauerhaften Hinweis und versucht es später erneut.

Training wird nur nachgezogen, wenn **alle** Punkte gelten:

1. Der Tag ist kein Seed-Tag aus dem einmaligen Datenimport (`seed: true`).
2. In `sessions/` gibt es noch keine Datei, deren Name mit diesem Datum beginnt. Eine vorhandene Datei wird nicht überschrieben.
3. Der Tag ist auf dem Handy noch nicht als gesendet markiert (`sentAt`) und liegt nicht schon in der Trainings-Warteschlange.
4. Es gibt wirklich geloggten Inhalt: erledigte Sätze, erledigtes Cardio oder Intervall, oder einen erledigten Extra-Block.
5. Der Tag wirkt wie ein Log auf dem Handy: gespeichert, mit Sitzungs-ID, mit Satz-Zeitstempel `at`, oder Cardio/Intervall ohne Coach-Text aus einem fremden Update.

Leere Tage, nur angesehene Tage und von außen eingespielte Verlaufstage ohne eigenes Speichern werden nicht hochgeladen.

## Lesen für Athletic OS

Mit einem Read-only-Schlüssel:

- Tino: `GET /repos/tinofavetto/sportify-logs/contents/food` und `…/alcohol` und `…/sessions`
- Steffi: dieselben Ordner unter `users/steffi/`

Gelöschte Einträge bleiben als Datei mit `deleted: true` erhalten.
