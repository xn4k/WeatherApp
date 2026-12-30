# ISOBAR · Prüfbericht zur Verifikation v2

## Datenwege

Die Vue-App bezieht die Kurzfristprognose über die Go-API oder direkt von Open-Meteo. Das aktuelle Wetter stammt aus einem Modell. Die Werte der DWD-Station dienen der späteren Prüfung. Nur im Firebase-Modus fragt die 30-Tage-Ansicht zuerst den zentralen Lauf ab. Für andere Koordinaten und direkte Läufe fehlt die persönliche Modellhistorie. Die Oberfläche markiert diese Lücke.

Der Collector verarbeitet vier geplante Läufe täglich. Überwacht werden Berlin, Hamburg, München, Frankfurt am Main, Stuttgart und Köln. Beim lokalen Abruf lag Station 02667 Köln/Bonn 17,1 km vom Prognosepunkt entfernt, mit 39 m Höhenunterschied. Das begrenzt besonders die Aussagekraft bei lokalem Regen. MOSMIX 10513 bleibt eine separate Punktprognose. EC46 wird separat angezeigt.

## Was die Auswertung jetzt misst

- DWD-Leerfelder, ungültige Kalendertage und fremde Stationszeilen erzeugten zuvor falsche Werte oder Zuordnungen. Der Parser verwirft ungültige Zeilen und bewahrt echte Nullen. Der Referenzstatus prüft die letzten drei abgeschlossenen lokalen Tage. Zwischen den monatlichen Klimaaktualisierungen lädt der Collector den jeweils passenden Kalendertag.
- MOSMIX rechnet Kelvin in °C um. Die letzte Stunde vor Mitternacht zählt zum abgelaufenen Tag. Für Temperatur und Regen prüft der Parser die Abdeckung getrennt. Im echten Abruf waren vom ersten Tag 7 von 24 Stunden vorhanden. Der Tagesmittelwert blieb leer. Für den Folgetag waren 24 Stunden verfügbar. Ausgaben über zwölf Stunden oder mit zukünftigem Ausgabezeitpunkt werden abgewiesen.
- Der Collector prüft den lokalen Kalendertag des Aufnahmezeitpunkts. Lauf und Ziel müssen mindestens einen Kalendertag auseinanderliegen. Zeitumstellungen und Lücken in Datumsreihen ändern den Horizont nicht. Nachträglich verfügbare oder korrigierte Stationswerte werden innerhalb des dreitägigen Fensters erneut berücksichtigt.
- Die Pipeline berücksichtigt für neue Scores nur Läufe aus Fusion v1.2.0. Alte Scores und Kalibrierungsprofile zählen nicht für v2. Frühere Läufe konnten unvollständige Tage und künstliche Regen-Nullen enthalten. Die Archive bleiben erhalten. Die Lernphase beginnt beim späteren Umstieg neu.
- MAE mittelt absolute Medianfehler. Der Shadow-Bias mittelt signierte Fehler (Prognose minus Messung) zunächst je Zieltag und wird ab 14 Tagen abgezogen. Für Gewichte zählen gemeinsame Prognosen je Horizont und Messgröße. Fehlende Regenmessungen dürfen keine Brier Scores erzeugen. Das kann die Aktivierung verzögern.
- Die angezeigte P10–P90-Trefferquote zählt gültige Intervalle einschließlich der Grenzen und gewichtet Tage gleich. Das Band hat keine garantierte Deckung. Das Gate vergleicht die archivierten Verteilungen über gepaarte CRPS-Differenzen. Die Intervallerweiterung ändert den CRPS der zugrunde liegenden Mitglieder nicht. Die 95-%-Näherung berücksichtigt keine serielle Abhängigkeit. Eine automatische Freigabe findet nicht statt.

## Betrieb und Oberfläche

Bei Ausfällen liefert Go Kurzfristdaten höchstens eine Stunde und Ausblicke höchstens acht Stunden nach dem Abruf. Der Firebase-Adapter bevorzugt Läufe bis acht Stunden und verwirft sie nach 24 Stunden. Der neue Firestore-Schreibvorgang ersetzt die Prognose als Ganzes, damit entfallene Felder nicht aus dem Vorgänger übernommen werden. Das GitHub-Secret steht nur im Veröffentlichungsschritt bereit.

Die Übersicht zeigt die Spanne der heutigen Modellhöchstwerte. Die sechs Regenstunden beginnen mit der aktuellen Modellstunde. Ortswechsel verwerfen alte Antworten. Bei Verbindungsverlust bleibt der letzte Stand sichtbar, die App lädt nach Rückkehr der Verbindung neu. Eine PWA mit Offline-Kaltstart bleibt offen. Ein Service Worker müsste auch bei Versionswechseln die dynamischen Module konsistent halten und veraltete Wetterdaten zuverlässig kennzeichnen.

## Nachprüfung von Messfenstern und Lücken

Die [Stationsmetadaten Köln/Bonn](https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/daily/kl/recent/tageswerte_KL_02667_akt.zip) nennen für RSK seit April 2001 nominell 06 UTC bis 06 UTC am Folgetag (05:51 bis 05:50 UTC). Dieser Wert bleibt im Klimakalender. Verifikation v2 verwendet ausschließlich vollständige lokale Summen aus [RWS_10](https://cdc.dwd.de/sdi/pid/OBS_DEU_PT10M_RR/BESCHREIBUNG_OBS_DEU_PT10M_RR_de.pdf). Die UTC-Zeitstempel kennzeichnen Intervallenden. Der erste Wert endet um 00:10 Ortszeit, der letzte um 00:00 am Folgetag. Je nach Zeitumstellung werden 138, 144 oder 150 gültige eindeutige Intervalle verlangt. RADOLAN bleibt eine getrennte Flächenreferenz.

Bei sechs Stationen vom 25. bis 28. Dezember 2026 waren alle 24 geprüften Stationstage vollständig. Am 28. Dezember lag Köln/Bonn bei 1,70 mm lokal gegenüber 0,9 mm KL. Die 1-mm-Schwelle wird damit unterschiedlich bewertet. Das ist ein Nachweis der Auswirkung des Zeitfensters auf den Vergleich. Die Reihen können sich auch in Auflösung und Qualitätsprüfung unterscheiden.

Go und Vue erhalten fehlende Felder als null. Der Tagesvergleich gruppiert nach Datum und verwendet nur verfügbare Werte pro Messgröße. Die Sechs-Stunden-Angabe braucht sechs gültige Werte. Fehlende Regenreihen erzeugen weder trockene Szenarien noch eine Null-Linie im Diagramm. Die Tests decken echte Nullwerte, abgebrochene Reihen, fehlende Wettercodes und Zeitumstellungen ab.

Bei der Nachprüfung bestanden 53 Collector-, 11 Frontend- und 15 Go-Tests. Der erste produktive Lauf zeigte, dass die RADOLAN-Anreicherung den Stationswert noch überschreiben konnte. Ein Regressionstest prüft den vollständigen Weg vom komprimierten Radarraster bis zum Referenzdokument für Stationswerte mit Regen, ohne Regen und mit Messlücke.

## Lokale Nachweise der ersten Prüfung

| Prüfung | Ergebnis |
| --- | --- |
| Collector · npm test und npm run check | 40 Tests bestanden, zuvor 30. Syntaxprüfung erfolgreich |
| Collector · npm run collect:dry | Sechs Quellen, 30 Fusionstage, 366 Klimakalendertage, keine Warnungen oder Firestore-Schreibzugriffe |
| Backend · go test -count=1 ./... und go vet ./... | Erfolgreich, einschließlich neuer Tests für Regenzeitraum und Cache-Alter |
| Frontend · npm run lint, npm run build und npm run build:firebase | Erfolgreich. Lint verwendet vue-tsc. Beide Builds prüfen zusätzlich tsconfig.app.json. Vite meldet eine fehlende Nuxt-Basiskonfiguration außerhalb des Projekts |
| Browser mit lokaler Go-API | Köln, Bonn und Berlin, 1280 und 390 Pixel Breite, 30-Tage-Ansicht und Ortswahl mit Tab und Enter. Bei 360 × 800 sind Zeitstempel und Neuladen nach der Korrektur sichtbar |
| Vite-Standardbuild | JavaScript-Einstiegsdatei nach Aufteilung von 245,53 auf 89,74 kB, gzip von 74,25 auf 34,99 kB. Nachgeladene Module kommen hinzu. Keine Messung der Ladezeit |

## Grenzen und nächste Schritte

Eine Verbesserung realer MAE-, Bias- oder CRPS-Werte ist noch offen. Dafür müssen neue Zukunftstage vorliegen. Die Tests ersetzen weder einen Firestore-Integrationstest noch einen produktiven Actions-Lauf. Ein vollständiger Offline- und Screenreader-Test steht aus. Die Temperaturreferenz TMK bleibt ein DWD-Tagesmittel. Weitere Ziele sind saisonale Auswertung, Drift-Erkennung und Regenkalibrierung.
