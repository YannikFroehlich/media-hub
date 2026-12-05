# Media Hub

Media Hub ist ein lokales, TV-taugliches Dashboard für Medien, Websites und häufig verwendete Tools. Gruppen, Verknüpfungen, Farben und das Erscheinungsbild lassen sich direkt in der Oberfläche anpassen und werden ausschließlich im Browser gespeichert.

## Enthaltene Funktionen

- mehrere Dashboard-Profile mit eigenen Gruppen und eigenem Erscheinungsbild, umschaltbar über die Einstellungen
- responsives 16:9-Dashboard im ruhigen yfserver.de-Design mit Dark- und Light-Theme (manuell oder automatisch nach Tageszeit)
- Gruppen und Verknüpfungen erstellen, bearbeiten, löschen und per Drag-and-drop sortieren
- sichere URL- und Sucheingabe mit konfigurierbarer Suchmaschine und Google-Suchvorschlägen beim Tippen (über Cloudflare Pages Function `/api/suggest`); Präfixe wie `yt`, `wiki`, `ddg`, `g` oder `maps` leiten die Suche an den jeweiligen Dienst weiter, die Eingabe filtert zugleich das Dashboard
- Font-Awesome-Iconkatalog, Website-Icons, eigene Icon-Klassen und frei wählbare Akzentfarben
- Tastaturkürzel: `/` fokussiert die Suche, `E` schaltet den Editiermodus, `Esc` schließt Sidepanels, `1`–`9` öffnen die ersten neun Verknüpfungen
- räumliche Pfeilnavigation über das ganze Dashboard und Tastatur-Sortierung an den Handles
- Gamepad-Steuerung (Steuerkreuz/Stick, A bestätigt, B schließt) inklusive Sidepanels, Auswahllisten und Schiebereglern
- Wetter-Widget mit 5-Tage-Vorschau und automatischer Hell/Dunkel-Umschaltung nach Sonnenauf- und -untergang (Open-Meteo)
- Bildschirmschoner mit Uhr, Wetter und optional wechselnden Fotos nach 5 Minuten ohne Eingabe
- Kiosk-Sperre: optionale PIN für Editiermodus und Einstellungen, mit Bildschirm-Ziffernblock für das Gamepad
- lokale Speicherung mit Backup, validierter JSON-Import und -Export sowie Teilen der Konfiguration als Link mit QR-Code
- installierbar als PWA, das App-Gerüst funktioniert auch offline und meldet neue Versionen

## Entwicklung

Voraussetzung ist Node.js 24 LTS.

```powershell
npm ci
npm start
```

Die Entwicklungsansicht läuft standardmäßig unter `http://localhost:4200`.

## Prüfen

```powershell
npm test -- --watch=false
npm run build
```

Der Production-Build liegt anschließend unter `dist/media-hub/browser`.

## Deployment

Die App läuft auf Cloudflare Pages unter https://media.yfserver.de: Jeder Push auf `main` baut sie mit
`npm run build` und liefert `dist/media-hub/browser` aus. Die Sicherheits-Header stehen in `public/_headers`.

## CI

Jeder Push beziehungsweise Merge auf `main` und jeder Pull Request gegen `main` startet den
CI-Workflow mit Lint, Tests, Produktions-Build und End-to-End-Tests.
