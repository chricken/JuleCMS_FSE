# LAYOUTS.md – Regeln für Frontend-Layouts

Gilt für **jedes Layout** unter `layouts/`. Diese Datei ist die verbindliche Konvention –
bevor ein neues Layout angelegt wird, hier nachschlagen und die Checkliste am Ende abarbeiten.

**Begriffe:**
- **Layout** = Struktur/Anordnung (Header, Menü, Blöcke), Schriften, eigene JS-Logik. Serverseitig wählbar, gilt für Frontend **und Backend (Editor)**.
- **Farbschema** = reine Farb-Varianten (`day`/`night`/`hicontrast`), clientseitig umschaltbar via `data-color-scheme` auf `<html>` + `localStorage('juleColorScheme')`. Definiert in `public/assets/css/theme-variants.css` als `[data-color-scheme="..."]`.

---

## 1. Ordnerstruktur

Jedes Layout ist ein eigener Ordner. Pflicht sind `index.html`, `assets/css/styles.css`, `assets/js/frontend.js`, `layout.json` und `screenshots/`:

```
layouts/<name>/
├── index.html                  (Pflicht: Shell, Farbschema-Preload, Editor/Frontend-Switch)
├── layout.json                 (Pflicht: {name, title, description, createdAt, changedAt})
├── screenshots/                (Pflicht-Ordner, leer ok: .gitkeep – hier legt der Admin Screenshots ab)
└── assets/
    ├── css/
    │   └── styles.css          (Pflicht: @import base.css + theme-variants.css + Layout-Overrides)
    ├── js/
    │   └── frontend.js         (Pflicht: initSchemeSwitcher, Slideshow, Nav, Lightbox, …)
    ├── fonts/                  (optional: eigene Schriften, siehe §1a)
    └── img/                    (optional: layout-eigene Bilder/Logos)
```

Der Editor liegt **layout-abhängig in der Shell**: bei `?edit=true` wird `layouts/<aktives Layout>/index.html` geladen (server.js) – das Backend verwendet also dasselbe Layout wie das Frontend. Die Editor-eigenen Assets liegen theme-unabhängig in `public/be/`.

### 1a. Eigene Schriften pro Layout (`assets/fonts/`)

- Schriftdateien (woff2 bevorzugt, fallback ttf/otf) nach `layouts/<name>/assets/fonts/` legen.
- `@font-face` in der Layout-`styles.css` definieren:

  ```css
  @font-face {
      font-family: 'MeinLayout Sans';
      src: url('/layouts/<name>/assets/fonts/mein-layout.woff2') format('woff2');
      font-weight: 400; font-style: normal; font-display: swap;
  }
  ```

- Token setzen – layout-spezifisch über `body[data-layout="<name>"]` (render.js setzt `data-layout` am `<body>`):

  ```css
  body[data-layout="<name>"] { --font-body: 'MeinLayout Sans', system-ui, sans-serif; }
  ```

- `base.css` verwendet nur `var(--font-body, system-ui, …)` für `html, body` und
  `var(--font-heading, var(--font-body, …))` für `h1–h6, .site-title, .page-title, …`.

### 1b. layout.json (Pflicht pro Layout)

```json
{
  "name": "sidebar",
  "title": "Seitenmenü",
  "description": "Menü als linke Sidebar (Desktop), mobil Off-canvas-Hamburger.",
  "createdAt": 1796880000000,
  "changedAt": 1796880000000
}
```

Wird von `GET /api/layouts` ausgeliefert und im Settings-Reiter **„Layout“** als Karte mit Screenshot (erste Datei aus `screenshots/`), Titel, Beschreibung und Daten angezeigt. `changedAt` bei jeder inhaltlichen Änderung des Layouts aktualisieren.

## 2. Serverseitige Auswahl

| Datei | Stelle | Bedeutung |
|---|---|---|
| `settings.json` | `layout` | aktives Layout (serverseitig, für SSG + Editor-Shell) |
| `settings.json` | `availableLayouts` | Array aller Layout-Namen |
| `lib/settings.js` | `defaultSettings()` | Defaults synchron zu `settings.json` halten; beim Neuanlegen werden Layouts aus `layouts/` gescannt |
| `server.js` | `/layouts/*` static | serviert `layouts/` mit `Cache-Control: no-cache`; `?edit=true` → `layouts/<layout>/index.html` |
| `lib/router.js` | `POST /api/selectLayout` | Layout-Wechsel triggert `ssg.markDirty('__all__')` + Newsletter-Templates |
| `lib/router.js` | `GET /api/layouts` | Liste aller Layouts inkl. `layout.json` + `screenshots` (für Settings-Reiter) |

`lib/render.js` baut die Pfade `/layouts/${layout}/assets/css/styles.css` und
`/layouts/${layout}/assets/js/frontend.js` ins gerenderte HTML ein und setzt
`data-layout="${layout}"` auf `<body>`.

## 3. Gemeinsame Basis statt Duplikation

Nie die komplette Struktur pro Layout kopieren. Jedes Layout-`styles.css` beginnt mit:

```css
@import url('/assets/css/base.css');
@import url('/assets/css/theme-variants.css');
```

| Datei | Inhalt | Regel |
|---|---|---|
| `public/assets/css/base.css` | layout-unabhängige Struktur: Header, Navigation, Blöcke, Galerie, Slideshow, Akkordeon, Formulare, Video-Player, Lightbox, Farbschema-Switcher | Darf **nur** `var(--color-*)` und `var(--radius)`/`var(--shadow)` verwenden – keine hartkodierten Farben |
| `public/assets/css/theme-variants.css` | alle Farbschemata als `[data-color-scheme="..."]`; `:root` ist der Fallback (day) | Jedes Farbschema definiert hier sein komplettes Token-Set (siehe §4) |

Layout-spezifische Ergänzungen kommen **nach** den `@import`s in die eigene
`layouts/<name>/assets/css/styles.css` (ggf. über `body[data-layout="<name>"]` begrenzt).

## 4. Pflicht-Farb-Tokens pro Farbschema

Jedes Farbschema muss mindestens diese CSS-Variablen definieren:

```
--color-primary, --color-danger, --color-bg, --color-surface, --color-text,
--color-border, --color-muted, --color-on-primary, --color-overlay-bg,
--color-on-overlay, --color-lightbox-bg, --color-editing, --color-saving,
--color-focus, --editor-toolbar-bg, --radius, --shadow, --font-body, --font-heading
```

## 5. Farbschema-Umschaltung (clientseitig, ohne Reload)

Der Farbschema-Switcher sitzt im Header, **Position ist layout-abhängig** (jedes Layout kann `.scheme-switcher` per CSS anders platzieren, z. B. in der Sidebar unten):

- Ein Icon-Button pro Farbschema, serverseitig gerendert in `lib/render.js`:
  `<button type="button" data-color-scheme="day" …>` mit inline SVG aus `public/assets/img/icons/{sun,moon,contrast}.svg`.
- Klick → `localStorage.setItem('juleColorScheme', …)` + `document.documentElement.setAttribute('data-color-scheme', …)` + `.active`-Klasse. Kein Reload.
- Inline-Script im `<head>` vor dem CSS-Link (kein Flash):

  ```html
  <script>try{var t=localStorage.getItem('juleColorScheme')||'day';document.documentElement.setAttribute('data-color-scheme',t);}catch(e){}</script>
  ```

- `frontend.js` jedes Layouts enthält `initSchemeSwitcher()` mit `SCHEMES = ['day', 'night', 'hicontrast']` – neue Farbschemata dort + in `render.js` + als Icon-Datei eintragen.

## 6. index.html pro Layout

- `<link rel="stylesheet" href="/layouts/<name>/assets/css/styles.css">`
- Farbschema-Preload-Script im `<head>` (siehe §5)
- Body-Script entscheidet: `?edit=true` → `/be/assets/css/be.css` + `/be/assets/js/editor.js`; sonst → `/layouts/<name>/assets/js/frontend.js`

## 7. frontend.js pro Layout

Jedes Layout-`frontend.js` initialisiert immer:

```js
import {initLightbox} from '/assets/js/lightbox.js';
import {initVideoPlayers, observeVideoPlayers} from '/assets/js/videoplayer.js';

initSchemeSwitcher();   // Farbschema aus localStorage + Klick-Handler
initSlideshows();
initNav();              // Hamburger-Menü
initAccordions();
initAdminLink();
initLightbox();
initVideoPlayers();
observeVideoPlayers();
```

Layout-eigene JS-Logik kommt hinten dran.

## 8. Icons

| Zweck | Ordner | Beispiele |
|---|---|---|
| Farbschema-Switcher, Lightbox | `public/assets/img/icons/` | `sun.svg`, `moon.svg`, `contrast.svg`, `chevron-left.svg`, `chevron-right.svg` |
| Editor / Backend | `public/be/assets/img/icons/` | `edit.svg`, `trash.svg`, `plus.svg`, … |

Nie hartkodierte inline-SVGs im JS.

## 9. Lightbox (layout-kompatibel)

- Modul: `public/assets/js/lightbox.js` (global), CSS in `base.css` (`.lightbox-overlay` etc.), Hintergrund via `--color-lightbox-bg`.
- Prev/Next blättern zyklisch durch alle `img[data-media-id]` der Seite (Pfeiltasten + ESC); Caption mit Titel + Beschreibung aus Media-Meta.

## 10. Checkliste: neues Layout anlegen

1. Ordner `layouts/<name>/` anlegen – Pflicht: `index.html`, `assets/css/styles.css` (beginnt mit den zwei `@import`s), `assets/js/frontend.js` (siehe §7), `layout.json` (siehe §1b), `screenshots/` (mit `.gitkeep`); optional `assets/fonts/`, `assets/img/`
2. `settings.json` → `availableLayouts` ergänzen; ggf. `layout` auf `<name>` setzen
3. `lib/settings.js` → `defaultSettings().availableLayouts` synchron halten
4. `layouts/*/assets/js/frontend.js` (alle Layouts) → `SCHEMES`-Array nur bei neuem **Farbschema** ergänzen
5. `lib/render.js` → Farbschema-Switcher nur bei neuem Farbschema ergänzen (Layouts erscheinen dort nicht)
6. Layout-Wechsel im Settings-Reiter „Layout“ testen; Screenshots nach `layouts/<name>/screenshots/` legen
7. Newsletter-Template `contents/newsletters/templates/<name>.html` wird bei `POST /api/selectLayout` automatisch angelegt
8. SSG neu rendern (Server-Neustart oder `POST /api/renderAll`)

---

## Bestehende Layouts

| Layout | Beschreibung | Besonderheit |
|---|---|---|
| `classic` | Klassisch (früheres „day“): Header oben, horizontales Menü | Default |
| `sidebar` | Menü als linke Sidebar (Desktop ≥900px), mobil Off-canvas-Hamburger (88vw); Kopf-/Footer-Bild (Settings) als fixed Randbänder mit CSS-Gradient-Fadeout (`site-bg-top`/`-bottom`) | `assets/fonts/` vorbereitet |

## Farbschemata (unabhängig vom Layout)

| Farbschema | Icon | Beschreibung |
|---|---|---|
| `day` | sun.svg | Hell, default (`:root`) |
| `night` | moon.svg | Dunkelmodus |
| `hicontrast` | contrast.svg | Maximaler Kontrast, barrierefrei |
