# Photo Tags

Lokale Desktop-App (macOS) zum Taggen von Fotos in einem Ordner samt Unterordnern,
mit Filtern und Sortieren nach Tags.

**Stack:** Electron 45 · Angular 22 · TypeScript · SQLite (`node:sqlite`, in Electron eingebaut)

## Loslegen

```bash
npm install
npm run dev        # Angular-Dev-Server + Electron mit Live-Reload
npm run app        # Produktions-Build lokal starten
npm run dist       # macOS-Paket (.dmg) nach release/ bauen
npm test           # alle Tests (Electron-Seite + Angular)
npm run typecheck
```

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `electron/` | Main-Prozess: Fenster, IPC-Handler, SQLite (`db.ts`), Ordner-Scan (`scanner.ts`), Preload-Brücke |
| `shared/api.ts` | Typisierter Vertrag zwischen Main-Prozess und Oberfläche (IPC-Kanäle, DTOs) |
| `src/` | Angular-Oberfläche |
| `scripts/build-electron.mjs` | Bündelt Main- und Preload-Skript mit esbuild nach `dist-electron/` |

Die Datenbank liegt unter `~/Library/Application Support/photo-tags/photo-tags.sqlite`,
Vorschaubilder (max. 400 px) unter `…/photo-tags/thumbnails/`.
Die Fotos selbst werden nie verändert, Tags stehen nur in der Datenbank.

Die Oberfläche lädt Bilder über das eigene Protokoll `photo://full/<id>` bzw. `photo://thumb/<id>`.
Es liefert nur Fotos aus, die in der Datenbank stehen, also keine beliebigen Dateien.

## Bedienung

- Klick wählt ein Foto, Shift-Klick einen Bereich, Cmd-Klick fügt hinzu oder entfernt, Cmd+A wählt alle, Esc hebt die Auswahl auf
- Doppelklick oder Enter öffnet die Großansicht; ← → blättern, Esc schließt
- Der Regler „Größe“ ändert die Vorschaugröße

## Datenmodell

- `photos`: ein Eintrag pro JPEG (Pfad, relativer Pfad, Größe, Änderungszeit, EXIF-Aufnahmedatum, `missing`-Flag)
- `tags`: hierarchisch über `parent_id`; Namen sind unter Geschwistern eindeutig (ohne Groß-/Kleinschreibung)
- `photo_tags`: n:m-Zuordnung

Ein erneuter Scan liest nur geänderte Dateien neu ein. Gelöschte Dateien werden als
„fehlt“ markiert statt entfernt, damit ihre Tags erhalten bleiben, falls sie zurückkommen.
