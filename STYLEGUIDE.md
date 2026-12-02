# STYLEGUIDE – Backend (BE) UI

Gilt für die gesamte Admin-/Editor-Oberfläche (`?edit=true`, alle Modals, Floating-Toolbar,
Block-Tools). **Nicht** für das öffentliche Frontend (SSG-Seiten) – das hat eigene Klassen
(`.site-*`, `.block-*` ohne `-editor`).

Alle BE-Styles leben in `public/be/assets/css/be.css`. Klassen werden zentral dort gepflegt,
nicht pro Komponente. Theme-/Frontend-Styles siehe `THEMES.md`.

---

## 1. Design-Tokens (CSS-Variablen in `:root`)

| Token | Wert | Verwendung |
|---|---|---|
| `--color-primary` | `#4a6fa5` | Primärfarbe, Hover, aktive Zustände |
| `--color-danger` | `#c0392b` | Löschen, Fehler |
| `--color-editing` | `#e53935` | roter Rahmen beim Editieren |
| `--color-saving` | `#fdd835` | gelber Rahmen beim Speichern |
| `--color-bg` | `#ffffff` | Flächen |
| `--color-surface` | `#f7f7f7` | abgesetzte Flächen (Info-Leisten, Hints) |
| `--color-text` | `#222222` | Text |
| `--color-muted` | `#888888` | Nebeninfos, Platzhalter, Hints |
| `--color-border` | `#dddddd` | Rahmen |
| `--editor-toolbar-bg` | `rgba(0,0,0,0.75)` | dunkle Toolbars (Rahmen, Floating) |
| `--radius` | `6px` | Eckenradius überall |
| `--shadow` | `0 2px 8px rgba(0,0,0,.12)` | Modals, Popups |
| `--space-*` | `0.25 / 0.5 / 0.75 / 1rem` | Abstände |

Schrift: `system-ui`-Stack (geerbt). BE-Schriftgrößen: Label `0.85rem`, Hint `0.72–0.75rem`,
Body `0.95rem`.

---

## 2. Icons

- **Immer als SVG-Datei** in `public/be/assets/img/icons/<name>.svg`
  (24×24, `stroke="currentColor"`, `fill="none"` – Ausnahme: `drag.svg` uses fill).
  Frontend-Icons (Theme-Switcher, Lightbox) liegen in `public/assets/img/icons/`.
- Einbindung im JS **nie inline hartkodieren**, sondern über `assets/js/icons.js`:
  - `setIcon(el, 'edit')` – SVG inline in ein Element
  - `iconButton({parent, icon, title, variant, size, onClick})` – fertiger Icon-Button
  - `textButton({parent, icon, text, variant, onClick})` – Text-Button mit führendem Icon
  - `addButton({parent, title, onClick})` – runder „+"-Button
- Icon-Größen: `.icon-btn svg` 16px, `.icon-btn-sm svg` 14px, `.btn-icon svg` 14px,
  `.add-btn svg` 18px, `.frame-tool svg` 16px.

### Icon-Positionen (verbindlich)

| Position | Klasse | Einsatz |
|---|---|---|
| **Aktionen oben rechts im Bild** | Container `.overlay-actions` + Buttons `.icon-btn icon-btn-overlay` | Medien-Karte, Upload-Karte, Thumbs im Block: Edit / Duplizieren / Löschen / Close |
| **Drag-Handle oben links im Bild** | Container `.overlay-drag` + `.icon-btn icon-btn-overlay` mit `drag.svg` | Medien-Karte, Thumbs im Block |
| **Toolbar am Rahmen (Block oben rechts)** | `.frame-toolbar` + `.frame-tool` (icon-btn-ghost auf dunklem Grund) | Block-Tools: drag, gear, duplicate, trash |
| **Floating-Toolbar unten rechts** | `.floating-toolbar` + `.toolbar-btn` | Seiten-Tools (Structure, Media, …) |
| **Add-Button zwischen Blöcken** | `.add-btn` (rund, `plus.svg`, schwebend auf der Linie) | Block-Inserter |
| **Add-Button in Modals** | `textButton` mit `icon:'plus'` + `.btn .btn-primary` | „+ Neue Seite" etc. in `.modal-toolbar` |

Hover-Verhalten: Overlays (`.overlay-actions`, `.overlay-drag`, `.row-actions`) sind per
Default `opacity: 0` und erscheinen bei `:hover` des Elternelements; auf Touch-Geräten
(`@media (hover: none)`) immer sichtbar.

---

## 3. Buttons

| Klasse | Look | Einsatz |
|---|---|---|
| `.btn` | weiß, Border, Radius, `padding: .5rem 1rem` | Standard |
| `.btn-primary` | primary-Hintergrund, weißer Text | Speichern, primäre Aktion |
| `.btn-danger` | danger-Text/-Border (Hover: gefüllt) | Löschen |
| `.btn-sm` | kleinere Variante (`padding: .2rem .5rem`) | in Reihen/Listen |
| `.btn-icon` (Span in `.btn`) | führendes SVG-Icon, 14px, `margin-right: .35rem` | „+ Neu", „⬆ Upload" |
| `.icon-btn` | quadratisch 28×28, Border, SVG zentriert | Icon-only Aktionen in Reihen |
| `.icon-btn-sm` | 24×24, svg 14px | kompakte Reihen (Struktur-Baum) |
| `.icon-btn-danger` | Hover: danger gefüllt | Löschen-Icon |
| `.icon-btn-overlay` | weiß halbtransparent (auf Bildern), Hover: primary/danger | Overlays im Bild |
| `.icon-btn-ghost` | transparent auf dunklem Toolbar-Hintergrund, weißes Icon | `.frame-toolbar`, `.floating-toolbar` |
| `.add-btn` | rund 32×32, Border, `plus.svg`, Hover: primary | Block-Inserter |

Regel: **Aktionen mit Icon-only → `.icon-btn`**, mit Text → `.btn` (+ `.btn-icon` Span).
Nie gemischte Text-Emoji-Buttons (⬆ ✕ ⤵ …) mehr – immer SVG-Datei.

---

## 4. Formulare & Eingaben

Kanonischer Aufbau pro Feld:

```html
<div class="form-field">
  <div class="form-label-row">
    <label class="form-label">Titel</label>
    <span class="form-hint">optional – vererbt von „Parent"</span>
  </div>
  <input class="input" type="text">
</div>
```

| Klasse | Zweck |
|---|---|
| `.form` | Form-Container (`display:flex; flex-direction:column; gap:.75rem`) |
| `.form-field` | ein Feld (Label + Control), Abstand via gap |
| `.form-label` | Label über dem Input, `0.85rem`, muted |
| `.form-label-row` | Label + rechtsbündiger Hint (z. B. Vererbung) |
| `.form-hint` | klein (`0.72rem`), muted; `.form-hint--file` für Dateinamen: `monospace`, `word-break: break-all` |
| `.input` | alle Eingaben: text, email, password, number, search, textarea, select – `padding:.5rem`, Border, Radius, `font-size:.95rem` |
| `.input-sm` | kompakte Variante (Upload-Karten) |
| `.checkbox-label` | Checkbox + Text in einer Zeile |
| `.switch-box` | gerahmter Container für **alle** Checkboxen – via `makeSwitch(input, label)` aus `helpers.js`: Legende (`.switch-box-label`) links, Switch rechts in einer Zeile; Hintergrund rot (`--color-danger`) bei „aus“, grün (`--color-success`) bei „an“ via `:has(input:checked)`; im Track (`.switch-track`) steht „an“/„aus“ via `::before` + `attr(data-on/data-off)` (lokalisiert aus `lang.t('on'/'off')`), Knopf gleitet per `::after` |
| `.form-actions` | Footer: rechtsbündige Buttons, `border-top`, padding-top |
| `.info-bar` | graue Info-Leiste oben im Modal (ID, Datum …), monospace, klein |

Regeln:
- **Nie rohe `<input>` ohne `.input`** in BE-Formularen.
- Lange technische Werte (Dateiname, ID) immer klein + umbrechbar
  (`.form-hint--file` mit `word-break: break-all`).
- Keine `margin-bottom` auf Inputs selbst – Abstand kommt vom `.form`-gap.
- An/aus-Zustände (Sichtbar, Menü, Admin-Link …) immer als Switch via
  `makeSwitch(checkbox, labelText)` – nie als rohe Checkbox.

---

## 5. Editierbare Inhalte (contenteditable im Editor)

| Klasse | Einsatz |
|---|---|
| `.editable` | Basis: `outline:none`, Radius, Padding, Fokus-Hintergrund `--color-focus` (`#fffde7`) |
| `.editable-title` | Block-Titel (fett, größere Schrift) |
| `.editable-heading` | Überschrift im Block |
| `.editable-text` | Fließtext mit Markdown |

Platzhalter: `[contenteditable="true"]:empty::before { content: attr(data-placeholder) }`.
Status-Rahmen beim Speichern liegen auf dem Block-Container (`.editing` rot / `.saving` gelb),
nicht auf dem Feld.

---

## 6. Modals

| Klasse | Zweck |
|---|---|
| `.modal-overlay` | Abdunklung |
| `.modal` / `.modal-wide` | Box (max 600px / 900px), Header + Body |
| `.modal-header` | Titel links, Close rechts |
| `.modal-title` | `h2` im Header |
| `.modal-close` | `.icon-btn icon-btn-ghost`-Look mit `close.svg` |
| `.modal-body` | scrollbarer Inhalt |
| `.modal-toolbar` | Aktions-Leiste oben im Body (z. B. „+ Neue Seite"), `margin-bottom` + Border-bottom |
| `.modal-footer` / `.form-actions` | Buttons unten rechts |

---

## 7. Karten, Reihen, Badges

| Klasse | Zweck |
|---|---|
| `.card` | Medien-/Upload-Karte: Border, Radius, overflow hidden, `cursor:grab` |
| `.card-thumb-wrap` | Bild-Container mit `position:relative` für Overlays |
| `.card-meta` | Bereich unter dem Bild (Titel + Badges), Padding klein |
| `.card-title` | Titel, `0.75rem`, ellipsis |
| `.row` + `.row-actions` | Listen-Zeile (Struktur, Newsletter); Actions rechts, Hover-reveal |
| `.badge` | klein, gerundet, grau |
| `.badge-primary` | primary-Hintergrund (z. B. Proportionen) |
| `.badge-soft` | helle Primär-Fläche (z. B. Tags) |
| `.dragging` / `.drop-before` / `.drop-after` | Drag&Drop-Zustände (Opacity, seitliche Linie) |

---

## 8. Benennung & Vorgehen

- BE-Klassen sind generisch (`btn`, `icon-btn`, `form-field`, `card`, `row`, `overlay-*`),
  nicht nach Feature benannt (`media-*`, `structure-*`), wo wiederverwendbar.
- Feature-spezifische Layouts (`.media-layout`, `.structure-tree`) bleiben erlaubt.
- Neue BE-Komponente? Erst in STYLEGUIDE.md und styles.css zentral definieren, dann nutzen.
- Alte Klassen werden in styles.css als Aliase auf die kanonischen gemappt
  (siehe Ende des BE-Abschnitts), bis alle Stellen umgestellt sind.
