# Photo Tags

Lokale Desktop-App (macOS) zum Taggen von Fotos in einem Ordner samt Unterordnern,
mit Filtern und Sortieren nach Tags.

**Stack:** Electron 45 · Angular 22 · TypeScript · SQLite (`node:sqlite`, in Electron eingebaut)

## Loslegen

```bash
npm install
npm run dev        # Angular-Dev-Server + Electron mit Live-Reload
npm run app        # Produktions-Build lokal starten
npm run dist       # macOS-Paket (.dmg) nach release/ bauen (nur auf einem Mac)
npm test           # alle Tests (Electron-Seite + Angular)
npm run typecheck
```

### Installieren

`npm run dist` erzeugt `release/Photo Tags-<version>.dmg` für die Architektur deines Macs.
Das Paket ist nicht signiert. Beim ersten Start deshalb im Finder per Rechtsklick → „Öffnen“
starten (oder unter Systemeinstellungen → Datenschutz & Sicherheit „Dennoch öffnen“).

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `electron/` | Main-Prozess: Fenster, IPC-Handler, SQLite (`db.ts`), Ordner-Scan und -Abgleich (`scanner.ts`, `folder-watcher.ts`), Preload-Brücke |
| `shared/api.ts` | Typisierter Vertrag zwischen Main-Prozess und Oberfläche (IPC-Kanäle, DTOs) |
| `src/` | Angular-Oberfläche |
| `scripts/build-electron.mjs` | Bündelt Main- und Preload-Skript mit esbuild nach `dist-electron/` |

Die Datenbank liegt unter `~/Library/Application Support/photo-tags/photo-tags.sqlite`,
Vorschaubilder (max. 400 px) unter `…/photo-tags/thumbnails/`.
Die Fotos selbst werden nie verändert, Tags stehen nur in der Datenbank.

### Dateiformate

| Format | Endungen |
| --- | --- |
| JPEG, PNG | `.jpg` `.jpeg` `.png` |
| Web-Formate | `.webp` `.gif` `.bmp` `.avif` |
| HEIC (iPhone), TIFF | `.heic` `.heif` `.tif` `.tiff` |
| Kamera-RAW | `.dng` `.cr2` `.cr3` `.nef` `.arw` `.raf` `.orf` `.rw2` `.pef` `.srw` |

Was die App nicht selbst lesen kann, wandelt das macOS-Werkzeug `sips` beim ersten Anzeigen
in eine Kopie unter `…/photo-tags/converted/` um. Welche RAW-Dateien gehen, hängt deshalb von der
macOS-Version ab; nicht lesbare Dateien erscheinen als „Nicht lesbar“. Liegt ein Foto als RAW und
JPEG vor, erscheinen beide. Das Aufnahmedatum wird bei WebP, GIF, BMP und einigen RAW-Formaten nicht gelesen.

Die Oberfläche lädt Bilder über das eigene Protokoll `photo://full/<id>` bzw. `photo://thumb/<id>`.
Es liefert nur Fotos aus, die in der Datenbank stehen, also keine beliebigen Dateien.

## Bedienung

- Klick wählt ein Foto, Shift-Klick einen Bereich, Cmd-Klick fügt hinzu oder entfernt, Cmd+A wählt alle, Esc hebt die Auswahl auf
- Doppelklick oder Enter öffnet die Großansicht; ← → blättern, Esc schließt
- Der Regler „Größe“ ändert die Vorschaugröße

### Tags

- In der Seitenleiste legt ＋ ein Tag an, ＋ an einem Tag ein Unter-Tag. ✎ oder ein Doppelklick benennt um, 🗑 löscht (samt Unter-Tags und Zuweisungen, nach Rückfrage)
- Tags per Drag & Drop auf ein anderes Tag ziehen, um sie zu verschieben, oder auf die Überschrift „Tags“, um sie auf die oberste Ebene zu holen
- Sind Fotos ausgewählt, steht vor jedem Tag ein Häkchen: ☑ = alle ausgewählten Fotos haben das Tag, ▬ = nur einige. Ein Klick setzt das Tag für alle bzw. entfernt es von allen
- Ausgewählte Fotos lassen sich auch auf ein Tag ziehen. Ein neues Tag, das bei bestehender Auswahl angelegt wird, wird den ausgewählten Fotos gleich zugewiesen
- „Ohne Tags“ zeigt alle noch ungetaggten Fotos

### Filtern und Sortieren

Ein Tag passt immer auch auf seine Unter-Tags („Urlaub“ findet auch „Urlaub › Italien“).

- Klick auf ein Tag: nur Fotos mit diesem Tag (zweiter Klick: wieder alle)
- ⌘-Klick: Tag zum Filter hinzufügen bzw. wieder entfernen
- ⌥-Klick: Tag ausschließen (NICHT), durchgestrichen dargestellt
- In der Filterleiste über dem Raster lassen sich Tags ebenfalls hinzufügen und ausschließen. Bei mehreren Tags wählst du zwischen „allen“ (UND) und „einem von“ (ODER)
- Sortieren nach Ordner, Dateiname (natürlich: „Bild 9“ vor „Bild 10“), Aufnahmedatum oder Tag, auf- oder absteigend. Fotos ohne Datum bzw. ohne Tag stehen immer am Ende. Beim Sortieren nach Tag zählt der alphabetisch erste Tag-Pfad eines Fotos. Die Sortierung bleibt über Neustarts erhalten

### Größe ändern

- Fotos auswählen, dann „Größe ändern …“ in der Werkzeugleiste. Im Popup eine oder mehrere Breiten ankreuzen (2048, 1024, 768, 512, 256, 128, 64, 32) und „Submit“ klicken
- Die Breite ist führend, die Höhe wird proportional berechnet (bei hochkant gespeicherten Fotos so, wie das Foto angezeigt wird)
- Die Kopien landen im selben Ordner als `name_<Breite>.jpg` (z. B. `rom_1024.jpg`), aufrecht gedreht, JPEG-Qualität 90, auch wenn das Original ein anderes Format hat; Transparenz wird weiß. Das Original bleibt unverändert
- Jede Kopie wird gleich in die Bibliothek aufgenommen und bekommt das Tag „Größe › <Breite>“ (wird bei Bedarf angelegt) und alle übrigen Tags des Originals. Größen-Tags des Originals werden nicht übernommen
- Bestehende Dateien werden nie überschrieben, und Fotos werden nicht hochskaliert. Beides wird nach dem Umrechnen als „übersprungen“ aufgelistet
- Die Kopien enthalten keine EXIF-Daten (also auch kein Aufnahmedatum)

### Dateien löschen, umbenennen, verschieben

Die App beobachtet den Fotoordner und gleicht Änderungen aus dem Finder nach etwa einer Sekunde ab,
außerdem bei jedem Start und über „Neu einlesen“.

- Umbenannte oder innerhalb des Ordners verschobene Fotos behalten ihre Tags. Erkannt werden sie am Inhalt; wird ein Foto bei geschlossener App umbenannt *und* bearbeitet, gilt es als neu
- Gelöschte oder aus dem Ordner herausbewegte Fotos werden samt Tag-Zuweisungen aus der Datenbank entfernt. Kommt die Datei später zurück, muss sie neu getaggt werden
- Ist der Ordner nicht erreichbar (z. B. Laufwerk getrennt), bleibt die Datenbank unverändert. Ist er plötzlich ganz leer, werden die Einträge erst nach Klick auf „Einträge entfernen“ gelöscht
- Wurde der Fotoordner selbst umbenannt, über „Ordner wählen …“ den neuen Ordner öffnen; die Tags ziehen mit um
- Einträge eines früher geöffneten Ordners werden erst abgeglichen, wenn er wieder geöffnet wird

### Einstellungen

- Über das Zahnrad rechts in der Werkzeugleiste oder ⌘, öffnen
- Darstellung: „System“ (Standard, folgt hell/dunkel von macOS, auch beim automatischen Wechsel), „Hell“ oder „Dunkel“. Die Wahl gilt sofort und bleibt über Neustarts erhalten (gespeichert in der Tabelle `settings`)

## Datenmodell

- `photos`: ein Eintrag pro Foto (Pfad, relativer Pfad, Größe, Änderungszeit, EXIF-Aufnahmedatum, `missing`-Flag)
- `tags`: hierarchisch über `parent_id`; Namen sind unter Geschwistern eindeutig (ohne Groß-/Kleinschreibung)
- `photo_tags`: n:m-Zuordnung

Ein erneuter Scan liest nur geänderte Dateien neu ein und gleicht die Datenbank mit dem Ordner ab
(siehe „Dateien löschen, umbenennen, verschieben“). `photos.content_hash` (SHA-256 des Inhalts)
dient dazu, umbenannte und verschobene Fotos wiederzuerkennen.
