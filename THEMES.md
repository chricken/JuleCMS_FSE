# THEMES.md – Regeln für Frontend-Themes

Gilt für **jedes** Theme unter `themes/`. Diese Datei ist die verbindliche Konvention –
bevor ein neues Theme angelegt wird, hier nachschlagen und die Checkliste am Ende abarbeiten.

---

## 1. Ordnerstruktur

Jedes Theme ist ein eigener Ordner. Pflicht sind `index.html`, `assets/css/styles.css` und
`assets/js/frontend.js` – alles Weitere ist optional und theme-spezifisch:

```
themes/<name>/
├── index.html                  (Pflicht: Shell, Theme-Preload, Editor/Frontend-Switch)
└── assets/
    ├── css/
    │   └── styles.css          (Pflicht: @import base.css + theme-variants.css + Overrides)
    ├── js/
    │   └── frontend.js         (Pflicht: initThemeSwitcher, Slideshow, Nav, Lightbox, …)
    ├── fonts/                  (optional: eigene Schriften, siehe §1a)
    └── img/                    (optional: theme-eigene Bilder/Logos)
```

Der Editor liegt **theme-unabhängig** in `public/be/` und wird bei `?edit=true` geladen –
ein Theme darf den Editor nicht verändern.

### 1a. Eigene Schriften pro Theme (`assets/fonts/`)

- Schriftdateien (woff2 bevorzugt, fallback ttf/otf) nach `themes/<name>/assets/fonts/` legen.
- `@font-face` in der Theme-`styles.css` (oder einer eigenen `fonts.css`, die per `@import`
  vor base.css geladen wird) definieren:

  ```css
  @font-face {
      font-family: 'MeinTheme Sans';
      src: url('/themes/<name>/assets/fonts/mein-theme.woff2') format('woff2');
      font-weight: 400; font-style: normal; font-display: swap;
  }
  ```

- In `theme-variants.css` das Token setzen:
  `--font-body: 'MeinTheme Sans', system-ui, sans-serif;`
  `--font-heading: 'MeinTheme Serif', Georgia, serif;` (optional, default: `var(--font-body)`)
- `base.css` verwendet nur `var(--font-body, system-ui, …)` für `html, body` und
  `var(--font-heading, var(--font-body, …))` für `h1–h6, .site-title, .page-title,
  .block-title, .accordion-item-header` – nie hartkodierte Font-Namen.

## 2. Serverseitige Auswahl

| Datei | Stelle | Bedeutung |
|---|---|---|
| `settings.json` | `theme` | aktives Theme (serverseitig, für SSG-Rendering) |
| `settings.json` | `availableThemes` | Array aller Theme-Namen |
| `lib/settings.js` | `defaultSettings()` | Defaults müssen synchron zu `settings.json` bleiben |
| `server.js` | `/themes/*` static | serviert `themes/` mit `Cache-Control: no-cache` |
| `lib/router.js` | `POST /api/selectTheme` | Theme-Wechsel triggert `ssg.markDirty('__all__')` |

`lib/render.js` baut die Pfade `/themes/${theme}/assets/css/styles.css` und
`/themes/${theme}/assets/js/frontend.js` ins gerenderte HTML ein.

## 3. Gemeinsame Basis statt Duplikation

Nie die komplette Struktur pro Theme kopieren. Jedes Theme-`styles.css` beginnt mit:

```css
@import url('/assets/css/base.css');
@import url('/assets/css/theme-variants.css');
```

| Datei | Inhalt | Regel |
|---|---|---|
| `public/assets/css/base.css` | Theme-unabhängige Struktur: Layout, Header, Navigation, Blöcke, Galerie, Slideshow, Akkordeon, Formulare, Video-Player, Lightbox, Theme-Switcher | Darf **nur** `var(--color-*)` und `var(--radius)`/`var(--shadow)` verwenden – keine hartkodierten Farben |
| `public/assets/css/theme-variants.css` | Alle Farb-Tokens pro Theme als `[data-theme="<name>"]`-Selektoren; `:root` ist der Fallback | Jedes Theme definiert hier sein komplettes Token-Set (siehe §4) |

Theme-spezifische Ergänzungen (z. B. Akzent-Regeln) kommen **nach** den `@import`s
in die eigene `themes/<name>/assets/css/styles.css`.

## 4. Pflicht-Farb-Tokens pro Theme

Jedes Theme muss mindestens diese CSS-Variablen definieren:

```
--color-primary          Primärfarbe, Hover, aktive Zustände
--color-danger           Löschen, Fehler
--color-bg               Seitenhintergrund
--color-surface          abgesetzte Flächen (Code, Slideshow-Track, Switch-Box)
--color-text             Textfarbe
--color-border           Rahmen
--color-muted            Nebeninfos, Platzhalter
--color-on-primary       Textfarbe auf --color-primary-Flächen
--color-overlay-bg       halbtransparente Overlays (Slideshow-Pfeile, Video-Bar)
--color-on-overlay       Textfarbe auf Overlays
--color-lightbox-bg      Lightbox-Hintergrund
--color-editing          roter Rahmen beim Editieren (Editor)
--color-saving           gelber Rahmen beim Speichern (Editor)
--color-focus            Fokus-Hintergrund editierbarer Felder (Editor)
--editor-toolbar-bg      dunkle Toolbars (Editor)
--radius                 Eckenradius überall
--shadow                 Modals, Popups
--font-body              Schrift für Fließtext (default: system-ui-Stack)
--font-heading           Schrift für Überschriften (default: var(--font-body))
```

## 5. Besucher-Theme-Umschaltung (clientseitig, ohne Reload)

Der Theme-Switcher sitzt im Header rechts, im selben `.header-controls`-Container
**unter** dem `.lang-switcher` (bessere responsive Positionierung).

- Ein Button pro Theme, serverseitig gerendert in `lib/render.js`:
  `<button type="button" data-theme="<name>" title="..." aria-label="...">` mit **inline SVG**.
- Die SVGs liegen in `public/assets/img/icons/<name>.svg` (24×24, `stroke="currentColor"`,
  `fill="none"`) und werden serverseitig von `loadThemeIcons()` in `render.js` gelesen.
- Klick → `localStorage.setItem('juleTheme', <name>)` +
  `document.documentElement.setAttribute('data-theme', <name>)` +
  `.active`-Klasse auf dem Button. Kein Seiten-Reload.
- **Inline-Script im `<head>` vor dem CSS-Link**, damit `data-theme` vor dem ersten
  Paint gesetzt ist (kein Flash):

  ```html
  <script>try{var t=localStorage.getItem('juleTheme')||'day';document.documentElement.setAttribute('data-theme',t);}catch(e){}</script>
  ```

- `frontend.js` jedes Themes enthält `initThemeSwitcher()` mit dem Array
  `THEMES = ['day', 'night', 'hicontrast']` – neue Themes dort eintragen.

## 6. index.html pro Theme

- `<link rel="stylesheet" href="/themes/<name>/assets/css/styles.css">`
- Theme-Preload-Script im `<head>` (siehe §5)
- Body-Script entscheidet: `?edit=true` → `/be/assets/css/be.css` + `/be/assets/js/editor.js`;
  sonst → `/themes/<name>/assets/js/frontend.js`

## 7. frontend.js pro Theme

Jedes Theme-`frontend.js` initialisiert immer:

```js
import {initLightbox} from '/assets/js/lightbox.js';
import {initVideoPlayers, observeVideoPlayers} from '/assets/js/videoplayer.js';

initThemeSwitcher();   // Theme aus localStorage + Klick-Handler
initSlideshows();
initNav();             // Hamburger-Menü
initAccordions();
initAdminLink();
initLightbox();
initVideoPlayers();
observeVideoPlayers();
```

Theme-eigene JS-Logik kommt hinten dran.

## 8. Icons

| Zweck | Ordner | Beispiele |
|---|---|---|
| Frontend (Theme-Switcher, Lightbox) | `public/assets/img/icons/` | `sun.svg`, `moon.svg`, `contrast.svg`, `chevron-left.svg`, `chevron-right.svg` |
| Editor / Backend | `public/be/assets/img/icons/` | `edit.svg`, `trash.svg`, `plus.svg`, … |

Nie hartkodierte inline-SVGs im JS. Serverseitig (render.js) werden Frontend-Icons
aus den Dateien gelesen und inline ins HTML eingebettet; clientseitig über `icons.js` (BE).

## 9. Lightbox (theme-kompatibel)

- Modul: `public/assets/js/lightbox.js` (theme-unabhängig, global)
- CSS: in `base.css` (`.lightbox-overlay`, `.lightbox-prev`, `.lightbox-next`,
  `.lightbox-caption`, `.lightbox-title`, `.lightbox-desc`), Hintergrund via `--color-lightbox-bg`
- Prev/Next blättern zyklisch durch alle `img[data-media-id]` der Seite (Pfeiltasten + ESC)
- Caption: Titel + Beschreibung aus den Media-Metadaten, Fallback: Dateiname
- Videos in der Lightbox blenden die Pfeile aus

## 10. Checkliste: neues Theme anlegen

1. Ordner `themes/<name>/` anlegen – Pflicht: `index.html`, `assets/css/styles.css`
   (beginnt mit den zwei `@import`s), `assets/js/frontend.js` (siehe §7);
   optional: `assets/fonts/`, `assets/img/`
2. `settings.json` → `availableThemes` ergänzen; ggf. `theme` auf `<name>` setzen
3. `lib/settings.js` → `defaultSettings().availableThemes` synchron halten
4. `themes/*/assets/js/frontend.js` (alle Themes) → `THEMES`-Array in `initThemeSwitcher()` ergänzen
5. `lib/render.js` → `visitorThemes` ergänzen
6. Icon `public/assets/img/icons/<name>.svg` anlegen (24×24, stroke currentColor)
7. Farb-Set + `--font-body`/`--font-heading` in `public/assets/css/theme-variants.css`
   als `[data-theme="<name>"]` definieren (alle Tokens aus §4)
8. Theme-spezifische Overrides + `@font-face` in `themes/<name>/assets/css/styles.css`
9. SSG neu rendern (Server-Neustart oder `POST /api/renderAll`)

---

## Bestehende Themes

| Theme | Beschreibung | Besonderheit |
|---|---|---|
| `day` | Hell, default | – |
| `night` | Dunkelmodus | Bilder leicht abgedunkelt (`filter: brightness(0.92)`) |
| `hicontrast` | Maximaler Kontrast, barrierefrei | Gelbe Primärfarbe auf schwarz, harte Kanten (`--radius: 2px`), 2px-Rahmen |
| `default` | Legacy-Fallback | wie `day`, bleibt für Abwärtskompatibilität |
