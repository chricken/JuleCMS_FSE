# JuleCMS FSE – Projektdokumentation

Dateibasiertes CMS mit **Full Site Editing** (Gutenberg-Style) und **Static Site Generation**.
Vanilla JS/CSS, kein Framework, kein Build. Node.js + Express 5 (ES Modules).

> Diese Datei wird bei jeder strukturellen Änderung am Projekt aktualisiert.

---

## 1. Grundregeln

- Alles Vanilla JS + Vanilla CSS, ES Modules (`"type": "module"`), kein React/Vue/Build-Tool.
- Kommunikation ausschließlich über **HTTPS** (auto-generiertes self-signed Zertifikat in `certs/`, später ersetzt). HTTP leitet per 301 auf HTTPS um.
- Datenspeicherung: **reine JSON-Dateien** unter `contents/`, beim Serverstart in RAM geladen. Keine Datenbank.
- **Settings dürfen nie verloren gehen** (Vorfall: settings.json wurde durch Partial-Write korrupt, der Korrupt-Fallback startete mit Defaults → SMTP-Zugangsdaten weg; Werte manuell aus `settings.json.broken-*` geborgen). Regeln dafür:
  - `lib/settings.js` schreibt atomar (tmp + rename) über eine `writeChain` (serielle Schreib-Warteschlange) **und** pflegt ein Rolling-Backup `settings.json.prev` (Stand vor der letzten Schreiboperation; wird beim ersten Start angelegt).
  - Korrupt-Fallback beim Start: **zuerst `settings.json.prev` laden**, nie stillschweigend Defaults. Erst wenn auch `.prev` fehlt/korrupt ist: `settings.json` nach `settings.json.broken-<ts>` verschieben und mit Defaults starten (lautes Log).
  - Struktur-Migrationen beim Laden (z. B. `mouseFx`) dürfen **nur den betroffenen Top-Level-Key** umschreiben; fehlende Keys aus den Defaults ergänzen, unbekannte Keys niemals löschen.
- Design-Konventionen für die Editor-Oberfläche siehe `STYLEGUIDE.md`; Layout-Regeln siehe `LAYOUTS.md`.

---

## 2. Architektur

```
Browser ──HTTPS──▶ server.js
                   ├── /api/*            → lib/router.js  (JWT-geschützt außer öffentlich)
                   ├── /slug             → public/cache/slug.html      (SSG, statisch)
                   ├── /en/slug          → public/cache/en/slug.html   (SSG, Sprache)
                   ├── /slug?edit=true   → layouts/<layout>/index.html + /be/assets/js/editor.js
                   ├── /be/admin.html    → versteckte Admin-Seite (noindex)
                   ├── /layouts/*        → statisch aus layouts/ (Cache-Control: no-cache)
                   └── HTTP:8080 ──301──▶ HTTPS:8443
```

### Server-seitige Module (`lib/`)

| Modul | Aufgabe |
|---|---|
| `server.js` | HTTPS-Server, Routing (SSG vs. Editor), HTTP-Redirect, Zertifikat-Handling |
| `router.js` | Alle `/api/*` Endpunkte, JWT-Middleware, öffentlich/geschützt-Trennung |
| `manageContents.js` | Lädt JSON aus `contents/` in RAM, CRUD für Pages/Items/Media/Watermarks/Newsletter, triggert SSG |
| `render.js` | Serverseitiger HTML-Renderer: Markdown, Navigation, Sprachumschalter, Farbschema-Switcher, alle Block-Typen (rekursiv für Container); setzt `data-layout` am `<body>`. **SEO:** `og:title/description` erben von `metaTitle/metaDescription` (Fallback: Titel/Description, Vererbung bis root), `og:image` Fallback ogImage→previewImage→siteIcon (als absolute URL mit baseURL, 1200px-Stufe), `og:site_name`, `og:locale`, `og:url`, `twitter:card summary_large_image`, `hreflang` (alle Sprachen + x-default, nur mit baseURL), `canonical`, `robots noindex` für Systemseiten (404/subscribe/unsubscribe), JSON-LD (`WebSite` + `BreadcrumbList`). Die Seiten-`description` wird **nicht** mehr im Body gerendert (nur `<meta name="description">`). `server.js` liefert `/sitemap.xml` (sichtbare Seiten, alle Sprachen, lastmod=chDate; nur mit baseURL) |
| `ssg.js` | Debounced SSG (Default 5s), rendert dirty Seiten in allen Sprachen nach `public/cache/` |
| `blocks.js` | Zentrale Lookup-Table aller Block-Typen (serverseitig + clientseitig) |
| `auth.js` | JWT HS256 + PBKDF2-SHA256 (100k Iterationen), `credentials.json`, tokenVersion für globales Logout |
| `settings.js` | Wrapper um `settings.json` (Getter/Setter); atomare Schreib-Warteschlange (tmp+rename) + Rolling-Backup `settings.json.prev`, Korrupt-Fallback lädt zuerst `.prev` (nie Defaults ohne Sicherung) |
| `certs.js` | Auto-generiert self-signed TLS-Zertifikat via node-forge |
| `llm.js` | LLM für Übersetzung + Rechtschreibung; Provider-Liste zentral als `PROVIDERS` (aktuell: `none` + Mistral mit Modell-Liste), Settings-UI liest `GET /api/llmProviders` |
| `mouseFx.js` | Registry der festgenagelten Mauseffekte (`EFFECTS` mit Settings-Schema: `range`/`switch`/`colors`), Defaults + `normalizeMouseFx()` (Clamping/Validierung); genutzt von settings.js, router.js (`/api/mouseFx`, `/api/mouseFxEffects`, `/api/saveSettings`) |
| `newsletterMail.js` | Newsletter-Versand: Theme-Templates rendern, spam-konforme HTML-Mails (List-Unsubscribe, multipart/alternative), SMTP via nodemailer mit .eml-Fallback, asynchroner Job mit Fortschritt, Archivierung mit Statistik |
| `helpers.js` | `createID()`, `debounce()`, `slugify()` |

### Klassen (`classes/`)

`Page`, `Item`, `Image`, `Watermark` – reine Daten-Objekte mit JSON-Serialisierung.

### Editor (`public/be/assets/js/`)

Theme-unabhängiger Editor, wird bei `?edit=true` geladen:

| Datei | Aufgabe |
|---|---|
| `editor.js` | Einstieg: checkAuth → Login-Modal → Struktur laden → Seite rendern → Toolbar |
| `blocks.js` | Kern des Editors: Blöcke live rendern, Hover-Toolbar, "+"-Inserter, contenteditable + Markdown, debounced save |
| `toolbar.js` | Floating-Toolbar (SVG-Icons: Structure, Media, Watermarks, Newsletter, Settings, Render-All) |
| `modal.js` | Modal-System + Login-Modal |
| `ajax.js` | fetch-Wrapper mit Bearer-Token aus localStorage |
| `views/Structure.js` | Seitenbaum-Modal + Abschnitt „Funktionsseiten“ (Systemseiten – nicht im Baum, nur anklickbar zum Bearbeiten) |
| `views/Media.js` | Medien-Modal (Upload, bearbeiten, DnD-Sortierung) |
| `views/Watermarks.js` | Wasserzeichen-Modal |
| `views/Newsletter.js` | Newsletter-Modal |
| `views/Settings.js` | Settings-Modal – Tabs: Allgemein, Layout, Sprachen, **Grafiken**, E-Mail, Newsletter, KI (LLM), **Maus** |
| `views/PageSettings.js` | Seiten-Einstellungen-Modal |
| `gallery.js` | Galerie-Zellen-Editor |
| `dom.js`, `helpers.js`, `icons.js`, `lang.js`, `upload.js` | Hilfs-Module |

- Icons liegen als einzelne SVG-Dateien in `public/be/assets/img/icons/` (Editor) bzw. `public/assets/img/icons/` (Frontend: sun, moon, contrast, chevron-left, chevron-right)

### Globale Grafiken (Settings → Tab „Grafiken")

Vier optionale Bilder in `settings.json`, wählbar im Settings-Modal per Media-Picker (Thumb + Auswählen/Entfernen). Kein Theme muss sie verwenden; alle werden serverseitig in `render.js` ins HTML eingebaut:

| Setting | Verwendung |
|---|---|
| `siteIcon` | **automatisch als Favicon** (`<link rel="icon" href="/api/getImg/media/<id>_160.png">`), Fallback `/favicon.png` |
| `backgroundImage` + `backgroundImageEnabled` (Switch) | `<body class="has-custom-bg" style="--site-bg-image:url(..._1600.png)">` – überschreibt Theme-`--color-bg` via `base.css` (mit 0.82-Overlay für Lesbarkeit) |
| `headerImage` | `<img class="site-header-img">` im Header vor dem Seitentitel **und** zusätzlich `<div class="site-bg site-bg-top" style="--bg-img:url(..._1600.png)">` direkt nach `<body>` – beide Layouts (`classic`, `sidebar`) zeigen die Bänder als absolute Randbänder am Dokumentrand (Titelgrafik oben am Dokumentanfang, Footer-Grafik unten am Dokumentende, alle Viewports; `body{position:relative; background:transparent}`, `z-index:-1`, CSS-Gradient-Fadeout in `--color-bg`; Header/Footer transparent, Inline-Bilder `.site-header-img`/`.site-footer-img` ausgeblendet; default `display:none` in base.css). **Wichtig:** `body` muss transparent bleiben (Canvas-Farbe kommt von `html` in base.css) – ein Body-Hintergrund würde die `z-index:-1`-Bänder übermalen |
| `footerImage` | `<img class="site-footer-img">` im Footer **und** `<div class="site-bg site-bg-bottom">` vor dem schließenden Script-Tag |

Speichern über `POST /api/saveSettings` (Key/Value) triggert `ssg.markDirty('__all__')` für diese Keys (`router.js`). Header/Footer-Bilder tragen `data-media-id` → Lightbox greift.

**Seitentitel im Header (FE + BE):** Setting `siteTitle` (Settings → Allgemein, Eingabe „Seitentitel“; Fallback: `senderName`, dann „JuleCMS"). `render.js` rendert `<h1 class="site-title"><img class="site-title-icon" …><a>…</a></h1>` – das Icon (`siteIcon`, `_160`-Stufe) neben dem Titel, falls gesetzt (eigene Klasse, wird NICHT von den Layout-Band-Regeln für `.site-header-img` ausgeblendet). Editor: `blocks.js` baut denselben Header (Link auf `/?edit=true`), `applyGlobalGraphics()` aktualisiert Icon + Titel live nach dem Speichern. CSS: `.site-title`/`.site-title-icon` in `base.css`. **Auch im Editor sichtbar**: `editor.js` lädt die Settings (`window.jule.settings`), `blocks.js` `applyGlobalGraphics()` spiegelt Header-Bild (`.site-header-img` im Editor-Header), Footer-Bild (`.site-footer-img` im Editor-Footer), Favicon (inkl. `type`-Attribut-Entfernung, da WebP geliefert wird), Hintergrund (`body.has-custom-bg` + `--site-bg-image`) und die `site-bg-top/-bottom`-Bänder ins Editor-DOM – beim Rendern (`renderEditorPage`) und live nach dem Speichern im Settings-Modal (damit die Auswahl sofort sichtbar ist, ohne Reload). **Wichtig:** `be.css` setzt `body { background: transparent }` – der Editor lädt be.css NACH dem Layout-CSS, und ein opaque Body-Hintergrund würde die `z-index:-1`-Bänder übermalen (im FE genügt das `body{background:transparent}` im Layout-CSS, weil dort be.css nicht geladen wird).

### Layouts & Farbschemata (`layouts/` + `public/assets/css/`)

Zwei Ebenen: **Layouts** (serverseitig, `settings.json` → `layout` + `availableLayouts`) bestimmen Struktur/Menü/Schriften und gelten für Frontend **und Editor** (`?edit=true` lädt `layouts/<layout>/index.html`). **Farbschemata** (clientseitig) sind reine Farbvarianten. **Verbindliche Regeln siehe `LAYOUTS.md`**.

Jedes Layout ist ein eigener Ordner – Pflicht: `index.html` + `assets/css/styles.css` + `assets/js/frontend.js` + `layout.json` (Titel, Beschreibung, createdAt, changedAt) + `screenshots/` (Admin legt hier Screenshots ab; Settings-Reiter „Layout“ zeigt Karte mit Bild/Titel/Beschreibung/Daten via `GET /api/layouts`, Wechsel via `POST /api/selectLayout`). Die Shell-`index.html` trägt `<body data-layout="<name>">` (wie im FE via render.js) – ohne das Attribut greifen layout-eigene `body[data-layout="…"]`-Regeln (z. B. Schriften wie Flavors/Lato in `sidebar`) nicht im Editor.

| Layout | Beschreibung |
|---|---|
| `classic` | Klassisch (Header oben, horizontales Menü) – default |
| `sidebar` | Menü links als Sidebar (Desktop), mobil Off-canvas-Hamburger; Kopf-/Footer-Bild als Randbänder am Dokumentrand (oben/unten) mit Gradient-Fadeout; `assets/fonts/` vorbereitet |

**Schriften (Settings → Tab „Layout“):** `settings.json` → `fontBody` (Fließtext: `fliesstext/<name>`) + `fontHeading` (Titel: `titel/<name>`), null = Systemstandard. Zusätzlich **Schriftgrößen-Skalierung**: `fontBodyScale` + `fontHeadingScale` (0.5–2.0, default 1) – Range-Regler pro Schrift im Settings-Modal. `render.js` baut `<style id="jule-font-faces">` mit `@font-face` (JuleFontBody/JuleFontHeading) **und** `html:root{--font-body:…;--font-heading:…;--font-body-scale:…;--font-heading-scale:…}` – das style-Tag wird **nach** dem Layout-Stylesheet platziert und nutzt `html:root` (Spezifität 0,1,1), damit es die `:root`-Variablen aus `theme-variants.css` überschreibt; zusätzlich inline auf `<body>`. `base.css`: `html{font-size:calc(16px * var(--font-body-scale,1))}` skaliert alle rem-Werte; Heading-Elemente (h1–h6, .site-title, .page-title, .block-title, .link-card-title, .accordion-item-header) nutzen `calc(<base> * var(--font-heading-scale,1))`. Editor spiegelt dasselbe live via `applyFonts()` in `blocks.js`. `POST /api/saveSettings` mit Key `fontBody`/`fontHeading`/`fontBodyScale`/`fontHeadingScale` triggert SSG `__all__`.

**Farbschema-Umschaltung (Besucher):** `.scheme-switcher` im Header (Position layout-abhängig per CSS), 3 SVG-Icon-Buttons (`sun`/`moon`/`contrast` in `public/assets/img/icons/`). Über Settings → Allgemein → `colorSchemeSwitcher` (default `true`) abschaltbar: bei `false` werden die 3 Buttons nicht gerendert (der Mauseffekt-Toggle bleibt davon unabhängig; bei beidem aus entfällt der ganze `.scheme-switcher`-Container), `POST /api/saveSettings` key `colorSchemeSwitcher` triggert SSG `__all__`. Clientseitig via `localStorage('juleColorScheme')` + `<html data-color-scheme="...">`, kein Reload. Farb-Tokens in `public/assets/css/theme-variants.css` als `[data-color-scheme="..."]`; Struktur in `public/assets/css/base.css`. Inline-Script im `<head>` setzt `data-color-scheme` vor dem CSS-Paint. Layout-eigene Token-Overrides über `body[data-layout="..."]` (render.js setzt das Attribut).

- `index.html` – Shell, lädt dynamisch Editor oder Frontend-JS, Farbschema-Preload-Script
- `assets/css/styles.css` – `@import base.css + theme-variants.css` + layout-spezifische Ergänzungen
- `assets/js/frontend.js` – Slideshow, Akkordeon, Hamburger, Admin-Link, **Farbschema-Switcher**, Lightbox, Video-Player

**Lightbox** (`public/assets/js/lightbox.js`): Klick auf `img[data-media-id]` → Großansicht mit `_full.png`. **Prev/Next-Pfeile** (zyklisch durch alle Bilder der Seite, Pfeiltasten + ESC). Caption zeigt **Titel + Beschreibung** aus Media-Meta (Fallback: Dateiname). Theme-kompatibel via CSS-Variablen (`--color-lightbox-bg`).

**Mauseffekte** (`public/assets/js/mousefx.js`): **festgenagelte Standard-Effekte** – die Effektliste liegt serverseitig zentral in **`lib/mouseFx.js`** (`EFFECTS`: id, label/desc de+en, Settings-Schema pro Effekt). Jeder Effekt hat ein Settings-Schema mit Feld-Typen `range` (min/max/step/unit), `switch`, `colors` (Farbwähler-Liste mit add/remove); die Eingabefelder im Settings-Tab „Maus" werden **dynamisch aus diesem Schema** erzeugt (`GET /api/mouseFxEffects`, öffentlich). `settings.json` → `mouseFx`: `{enabled, effects: {<id>: {enabled, ...settings}}}`; Defaults + Migration/Clamping via `normalizeMouseFx()` (settings.js beim Laden, router.js beim Speichern – nur bekannte Effekt-IDs, Zahlen ans Schema clampen, Farben auf `#rrggbb` validieren). `POST /api/saveSettings` key `mouseFx` merged **tief pro Effekt** und triggert SSG `__all__`. Runtime: `mousefx.js` hält pro Effekt-ID ein `RUNTIMES`-Eintrag (DOM-Event + Handler) und einen gemeinsamen rAF-Loop über eine Partikel-Liste (`{el, update(dt, now) → keep}`); Layer `.mousefx-layer` (fixed, z-index 9000, `perspective: 800px` für echte 3D-Rotation). Config: `render.js` injiziert `window.__MOUSEFX__` + Script-Tag (SSG + 404) bei `mouseFx.enabled`; Editor-Shell (`layouts/*/index.html`) lädt per `GET /api/mouseFx` (öffentlich). `prefers-reduced-motion` deaktiviert die Effekte. **Aktueller Effekt `confetti` (Konfetti-Fontäne)**: bei jedem Klick (`click`) stößt die Maus eine Fontäne aus **runden** Konfetti-Partikeln (`border-radius:50%`, Ø = 2·Radius) aus – Anzahl einstellbar: `count` (1–200) ± `variance` (0–200), z. B. 50 ± 20 → 30..70 Partikel, auf 1..200 begrenzt. Startpunkt je Partikel innerhalb `spawnRadius` (0–100 px) um die Maus, Partikel-Radius zufällig 4..`radius` (einstellbar 4–50 px), Rotation um X- und Z-Achse mit je einstellbarer von-bis-Geschwindigkeit (`rotXMin/Max`, `rotZMin/Max`, °/s) via `translate3d + rotateX + rotateZ`, Farben aus der einstellbaren `colors`-Liste (Default Rot/Grün/Blau/Gelb `#e53935/#43a047/#1e88e5/#fdd835`, max 16, letzte Farbe nicht löschbar). Physik fest verdrahtet: Schwerkraft 1500 px/s², Anfangsgeschwindigkeit −550..−950 px/s nach oben, Streuung ±280 px/s, Drag, Lebenszeit 6 s mit 0,7 s Fade-out. **Settings-UI**: pro Effekt klappt der Block `.mousefx-effect-settings` zu (`hidden`), sobald der Effekt-Schalter aus ist – deaktivierter Effekt zeigt nur noch Karte + Schalter. Besucher-Toggle im Header (`juleMouseFx='off'`) schaltet die Engine komplett stumm – AUS-Zustand via `opacity:.45` sichtbar gemacht. CSS: `base.css` (`.mousefx-layer`, `.mousefx-particle`, `.confetti-particle`), Settings-UI-Styles in `be.css` (`.mousefx-effect-card`, `.color-list/.color-row/.input-color`).
- **Besucher-Toggle im FE**: `render.js` rendert im `.scheme-switcher` (Header) einen Button `.mousefx-toggle` (Icon `public/assets/img/icons/mousefx.svg`) – **nur wenn `mouseFx.enabled === true`**. Zustand in `localStorage('juleMouseFx')` (`'off'` = aus, Default an); `frontend.js` (beide Layouts) verdrahtet Klick → localStorage + `CustomEvent('jule:mousefx', {detail:{on}})`; `mousefx.js` hört darauf und startet/stoppt live (Layer aus-/einblenden via `display`, `active`-Flag guarded die Listener – keine doppelten Listener beim Re-Start). `mousefx.js` respektiert `juleMouseFx==='off'` auch beim Auto-Init (gilt damit auch im Editor).

**Newsletter-Float** (Floating-Anmeldung auf allen Seiten): Globaler Switch in Settings → Allgemein (`settings.json` → `newsletterFloat.enabled`, gespeichert als `newsletterFloat`-Objekt, triggert SSG `__all__`); pro Seite deaktivierbar über Seiteneinstellungen → „Newsletter-Float auf dieser Seite deaktivieren“ (`page.newsletterFloatDisabled: true` in structure.json). `render.js` rendert `<aside class="newsletter-float">` + `newsletterFloat.js` auf jeder Seite (inkl. 404), wenn global an UND nicht seitenweise aus. Formular postet an `/api/subscribe` – ohne JS als urlencoded-POST (303 → `/subscribe`), mit JS per fetch (JSON + Inline-Meldung). Close = `sessionStorage('juleNlFloatClosed')`; nach erfolgreicher Anmeldung wird der Float nur zugeklappt (`showFloat(false)`, wie weggeklickt) – **kein Storage-Flag**, nächster Seitenaufruf zeigt ihn wieder (z. B. für eine andere E-Mail). **Weggeklickt bleibt ein Bubble-Icon** (`<button class="nl-float-bubble" id="nlFloatBubble">`, Mail-Icon `public/assets/img/icons/mail.svg` inline) – Klick blendet das Float wieder ein, Close blendet es aus (pro Session via sessionStorage). CSS in `base.css` (z-index 8000). `server.js` parst `/api` zusätzlich als urlencoded.

---

## 3. Zwei Modi

| Modus | URL | Beschreibung |
|---|---|---|
| **Statisch (SSG)** | `/slug`, `/en/slug` | Reines HTML aus `public/cache/` – schnell, SEO-freundlich |
| **Live-Editor** | `/slug?edit=true` | Gleiche Blöcke wie Frontend + Bearbeitungswerkzeuge |

### SSG-Ablauf
1. Änderung (Block speichern, Seite ändern) → `ssg.markDirty(pageID)`
2. Nach `ssgDebounceMs` (Default 5000ms, in settings.json) ohne weitere Änderung → serverseitiges Neu-Rendern
3. Nur betroffene Seite, in **allen** konfigurierten Sprachen
4. Status über `/api/ssgStatus` (Editor pollt → gelbe Statusleiste oben; bei laufendem Job alle 500ms)
5. Manuell: "⟳" in der Toolbar → `POST /api/renderAll` startet asynchronen Job (`ssg.startRenderAll()`): Phase 1 brennt alle WM-Bilder neu (`Bilder: n/39`), Phase 2 rendert alle Seiten (`Seiten: n/10`). Fortschritt im `renderJob`-Feld von `/api/ssgStatus`, Button spinnernd bis `status: done`

---

## 4. Block-System (12 Typen)

Zentrale Definition in `lib/blocks.js` (Lookup-Table, wird serverseitig und clientseitig verwendet):

| Typ | Container | Felder |
|---|---|---|
| `text` | nein | title, content, links, tags |
| `heading` | nein | title, content (level H1–H6) |
| `image` / `gallery` | nein | title, images, template, columns, rowHeight, cells, tags |
| `textImageLeft/Right/Bottom` | nein | title, content, images, links, tags |
| `slideshow` | – | **entfernt** (bestehende Items rendern als Fallback weiter; bei textImage* mit mehreren Medien läuft weiterhin eine eingebettete Slideshow) |
| `divider` | nein | title, style |
| **`columns`** | **ja** | title, **cols** (Array von Arrays: pro Spalte eigene Kinderliste; Legacy: flache `children` werden beim Start round-robin migriert), settings.count (2–4), settings.gap |
| **`accordion`** | **ja** | title, children (flache Liste, aufklappbare Einträge) |

**Container im Editor:** Spalten zeigen pro Spalte eine eigene Kinderliste mit Mindesthöhe (`min-height:140px`), Plus-Button am Spaltenende (fügt beliebigen Block in DIESE Spalte ein, `createItem` mit `colIndex`) und sind Drop-Zone (`drop-into` → `moveItem` mit `targetColIndex`, hineinziehen ans Spaltenende; Kind-Blöcke regeln vor/hinter sich selbst). Akkordeon: Plus-Button vor dem ersten und nach jedem Eintrag (`children` flach). DnD hinein/heraus/zwischen Spalten via `moveItem` (`targetParentItemID` + `targetColIndex`, raus auf Seite mit `targetParentItemID:null`). Kinder haben die normale Block-Toolbar (Anfasser/DnD, Einstellungen, Duplizieren, Löschen). FE-Render (`render.js`): columns rendert `cols[i]` pro `.column-cell` (Legacy-fallback: `children` round-robin). `manageContents.childIDsOf()` liefert flache Kinderliste (children + cols.flat()).
| `contactForm` | nein | title, content + Formular: E-Mail (Pflicht, live clientseitig validiert mit Fehler-`<p class="form-error">`), Name + Nachricht (optional); Submit → `POST /api/contact` trägt E-Mail in die Empfängerliste ein (Duplikat-Check in `addRecipient`), Nachricht als `.eml` in `contents/mails/`; Client-JS: `public/assets/js/contactForm.js` (wird von `render.js` nur auf Seiten mit contactForm eingebunden) |
| `fileDownload` | nein | title, content, file |

### Editor-Verhalten pro Block
- **Hover** zeigt Toolbar: Verschieben (⠿), Duplizieren (⧉), Entfernen (✕)
- **"+"-Button** vor jedem Block und am Ende → öffnet Block-Auswahl
- **Drag & Drop** zum Verschieben
- **contenteditable** mit einfacher Markdown-Syntax (`**fett**`, `_kursiv_`, `[text](url)`, `` `code` ``) – kein RTE
- **Debounced save** (800ms): roter Rahmen = editing, gelb = saving, Rahmen weg = saved

---

## 5. Auth & Sicherheit

- **JWT** (HS256) im `Authorization: Bearer <token>`-Header, gespeichert in `localStorage('juleToken')` – kein Cookie, **kein Passwort mehr** (Magic-Link per E-Mail)
- **Login-Flow**: Footer-Link "Admin" → `?edit=true` → checkAuth → falls nicht authenticated: Login-Modal mit Button **„Loginlink senden“** → `POST /api/requestLoginLink` schickt eine Mail an `adminEmail` (Settings) mit Link `${baseURL}/api/magicLogin?token=...` → Klick tauscht den kurzlebigen Link-Token serverseitig gegen einen **Session-Token** (`localStorage` + Redirect auf `/?edit=true`)
- Zwei Token-Arten in `lib/auth.js`: `purpose:'login'` (Link-Token, Gültigkeit `loginLinkValidityMinutes`, Default 10 Min, im Settings-Modal Allgemein änderbar) und `purpose:'session'` (Gültigkeit `loginValidityDays`, Default 3 Tage). `tokenVersion` in `credentials.json` für globales Logout (alle Tokens ungültig)
- **Ohne `adminEmail` in settings.json**: Login-Modal und `/be/admin.html` zeigen nur einen Hinweis (keine Eingabemaske); `/api/requestLoginLink` antwortet `400 {needAdminEmail:true}`. Eintragen manuell in `settings.json` oder Settings → Allgemein
- `credentials.json` enthält nur noch `jwtSecret` + `tokenVersion` (Dateimodus 600; alte Passwort-Felder werden beim Start entfernt)
- Mail-Versand: `lib/mail.js` (`sendMail`) – SMTP via nodemailer (Settings → E-Mail), ohne SMTP/bei Fehler `.eml`-Fallback in `contents/mails/`. **Fehler werden nicht verschluckt:** `sendMail` liefert `{sent, reason: 'not_configured'|'smtp_error', error, missing, invalid, fallback}` (`validateSmtpConfig()` prüft fehlende/ungültige Felder, `describeSmtpError()` bereitet nodemailer-Fehler mit Code/SMTP-Antwort auf). `/api/requestLoginLink` antwortet dann `status:'warning'` mit `mail:{...}` statt „gesendet“; `GET /api/mailStatus` (öffentlich, nur Feldnamen keine Werte) liefert `{adminEmailSet, baseURLSet, smtp:{configured, missing, invalid}}`, damit Login-Modal und Settings-Tab E-Mail vorab warnen
- **Rate-Limiting**: `POST /api/requestLoginLink` max. 3 Anfragen / 15 Min pro IP (in RAM)
- **Security-Header** (server.js): CSP (`object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `script-src 'self' 'unsafe-inline'` wegen Theme-Preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`; `X-Powered-By` deaktiviert. JSON-Body-Limit 2 MB. `/api/getImg` liefert Nicht-Bild/Video nur als `application/octet-stream` + `Content-Disposition: attachment`; Upload-Whitelist in `saveMedia`/`saveWatermark` (nur echte Bild-/Video-Formate); Pfad-Parameter in `getImg`/`getImgMetaData`/`getFile` per Regex sanitizt; `safeUrl()` in `render.js` blockt `javascript:`-Links
- **Öffentliche API-Endpunkte** (ohne JWT): `/structure`, `/content/:id`, `/getImg/*`, `/getImgMetaData/*`, `/watermarkMetaData/*`, `/contact`, `/subscribe`, `/unsubscribe`, `/getFile/*`, `/checkAuth`, `/requestLoginLink`, `/magicLogin`, `/mailStatus`, `/blockTypes`, `/ssgStatus`, `/mouseFx`, `/mouseFxEffects`
- `showAdminLink: false` in settings.json blendet den Footer-Link aus
- **Funktionsseiten (Systemseiten)**: Seiten mit `system: '404' | 'subscribe' | 'unsubscribe'` in `structure.json` (feste IDs `page404`/`pageSubscribe`/`pageUnsubscribe`, Kinder von root, `visible:false`, `menuVisible:false`). Werden beim Start automatisch angelegt (Default-Text als text-Item); `is404` wird beim Laden zu `system:'404'` migriert. Nicht löschbar/verschiebbar (`removePage`/`movePage`), Slug/Sichtbarkeit fix (`savePage` erzwingt serverseitig, PageSettings deaktiviert das Slug-Feld). SSG rendert sie als normale Seiten (`/subscribe`, `/unsubscribe` aus Cache) bzw. die 404 als `404.html`. BE: eigener Abschnitt „Funktionsseiten“ in der Struktur-Ansicht, im Editor (`/<slug>?edit=true`) mit Hinweis-Banner. `POST /api/subscribe` und `GET /api/unsubscribe` redirecten bei Browser-Requests (Accept: text/html) per 303 auf `/subscribe` bzw. `/unsubscribe`, bei AJAX (fetch) antworten sie JSON wie bisher.
- Versteckte Seite `/be/admin.html` (noindex): Login per Loginlink-Button, showAdminLink reaktivieren + Theme wechseln
- **Footer-Menü (Legal-Seiten)**: Jede Seite hat das Flag `footer: true/false` (Page-Klasse, in `structure.json` pro Seite gespeichert). `structure.json` hat neben `pages` den Schlüssel `footerPages` – die **geordnete Liste** der Footer-Seiten-IDs (Reihenfolge im Menü). Flag und Liste werden serverseitig synchron gehalten (`manageContents`: `savePage` bei gesetztem `footer`, `saveFooterPages`, Init-Sync). Beim ersten Start ohne `footerPages`-Schlüssel werden `Impressum` (`pageImpressum`, Slug `impressum`) und `Datenschutz` (`pageDatenschutz`, Slug `datenschutz`) als unsichtbare root-Kinder mit `footer:true` und leerem Inhalt angelegt. Die Seiten sind normale, routbare Seiten (SSG rendert sie, Editor unter `/<slug>?edit=true`). `render.js` (`footerPagesOrdered` + `buildFooterNav`) rendert `<nav class="footer-nav">` im `.site-footer` (FE, alle Sprachen, Flag = Mitgliedschaft, `footerPages` = Reihenfolge), der Editor (`blocks.js` `renderEditorPage`) spiegelt dasselbe Menü mit `?edit=true`-Links. **Auswahl**: (1) pro Seite per Switch „Im Footer-Menü anzeigen“ in den Seiteneinstellungen (`PageSettings.js` → `savePage`), (2) in der **Seitenstruktur** (`Structure.js`): Footer-Seiten stehen abgesetzt unter dem Baum unter der Überschrift „Footer“ (`footerHeading`), per Drag & Drop dort sortierbar; normale Seiten aus dem Baum in die Footer-Sektion ziehen = Footer-Seite, Footer-Seite auf den Baum ziehen = wieder normale Seite; „✕“ entfernt aus dem Footer. `POST /api/saveFooterPages` (geschützt) setzt die Liste (filtert root/Systemseiten/tote IDs, setzt alle `footer`-Flags, triggert SSG `__all__`); `GET /api/structure` liefert `{pages, footerPages}`. `removePage` räumt die ID aus `footerPages` auf. CSS: `.footer-nav` in `base.css`, `.structure-footer-*` in `be.css`

---

## 6. Lokalisierung

- Sprachen in `settings.json`: `languages: ["de", "en", ...]`, `defaultLanguage: "de"`. Gewählt im Settings-Reiter **„Sprachen“** (Switches für en/nl/fr/es + Autokorrektur); Sprachumschalter im Frontend zeigt alle aktivierten Sprachen.
- URL-Schema: Default-Sprache ohne Präfix (`/slug`), andere mit Präfix (`/en/slug`)
- SSG generiert separate HTML pro Sprache: `public/cache/slug.html` + `public/cache/en/slug.html`
- Mehrsprachige Felder auf Objekten: `title_en`, `content_en`, `content_nl`, … (Fallback auf Default-Sprache via `getLocalized` in render.js)
- **Editor:** jedes Textfeld (contenteditable) hat oben rechts einen Translate-Button + pro aktiver Sprache ein Badge (grün = Übersetzung existiert, rot = fehlt; Klick öffnet Modal). Modal (`openLangModal` in modal.js): Autokorrektur-Button (nur wenn `llm.spellcheck` + Provider konfiguriert), je ein Übersetzen-Button pro aktiver Sprache (`POST /api/translate`, Prompt weist an, Fremdsprachen-Anteile im Text mitzuübersetzen), Textarea mit debounced Autosave (800 ms) direkt ins Item-Feld `<field>_<lang>` – auch manuell ohne KI editierbar
- LLM: `lib/llm.js` `PROVIDERS` (none + Mistral), `/api/llmProviders`, `/api/translate`, `/api/spellcheck`

---

## 7. Datenhaltung (`contents/`)

| Datei/Ordner | Inhalt |
|---|---|
| `structure.json` | `{pages: [...], footerPages: [...]}` – flache Seitenliste, root hat `id: "root"`, `children[]` + `content[]` als ID-Referenzen; `footerPages` = geordnete Liste von Page-IDs für das Footer-Menü |
| `items/<id>.json` | Jeder Block als eigene JSON-Datei (id, title, type, content, images[], links[], tags[], settings, children[] für Container) |
| `media/<id>.json` + Bilder | Metadaten + Original + resized PNGs (2200/1600/960/600/350/160px) |
| `watermarks.json` + `watermarks/` | Wasserzeichen-Metadaten + PNGs (80–1200px) |
| `newsletters.json` | Newsletter + Empfänger |
| `files/` | Hochgeladene Dateien (PDFs etc.) |
| `mails/` | .eml-Fallback wenn SMTP nicht konfiguriert |
| `public/cache/` | Generierte SSG-Seiten (gitignored) |

ID-Schema: `Date.now().toString(36) + '_' + counter` (z.B. `mrj8nhr4_1`).

---

## 8. Legacy-Erkenntnisse (Referenz)

Das alte Projekt (Ordner `legacy/`) war ein dateibasiertes CMS mit getrenntem Backend (`/backend`) und Frontend (SPA). Daraus übernommen:

- **Datenmodell-Grundgerüst**: JSON-Dateien, flaches Seiten-Array, ID-Schema
- **Auth-Mechanismus**: JWT + PBKDF2 + credentials.json + tokenVersion
- **Bildverarbeitung**: Jimp-Resize auf feste Stufen, Canvas-Wasserzeichen clientseitig (Position/Opacity/Blend/Tiling)
- **LLM-Integration**: 5 Provider, Übersetzung de→en/nl/fr + Rechtschreibkorrektur
- **Newsletter**: SMTP via nodemailer + .eml-Fallback, Abmeldelink
- **Sicherheitskonzept**: saubere Trennung öffentlich/geschützt in der Middleware

Was beim Neubau **anders** ist (Full Site Editing):

| Alt (Legacy) | Neu (FSE) |
|---|---|
| Getrenntes Backend (`/backend`) + Frontend | Editor direkt im Frontend (`?edit=true`) |
| Feste Bearbeitungsmaske pro Content-Typ | Freie Blöcke, inline editierbar, Drag & Drop |
| Content-Items als separate Dateien, referenziert über IDs | Gleiche Struktur (Items als Einzel-JSONs), aber Blöcke leben verschachtelt in Seiten/Containern |
| Debounced save pro Feld | Debounced save pro Block (rot/gelb/weg Rahmen) |
| Theme-Wechsel kopiert Dateien nach `public/theme/` | Layout wird dynamisch aus `layouts/` serviert (kein Kopieren) |

Bekannte Legacy-Pain-Points (bewusst adressiert): zwei getrennte Code-Welten (Backend/Frontend) → jetzt theme-unabhängiger Editor in `public/be/`; feste Masken → freie Blöcke; verwaiste Item-Referenzen → Container verschachteln children-IDs direkt.

---

## 9. Code-Konventionen

- **Vanilla JS/CSS**, ES Modules, kein Framework, keine Build-Tools
- Editor-UI siehe `STYLEGUIDE.md` (Design-Tokens, Icon-System via `icons.js`, Button-Klassen, Formular-Klassen, Modal-Struktur); Frontend-Layouts siehe `LAYOUTS.md`
- Icons immer als SVG-Datei in `public/be/assets/img/icons/`, nie inline hartkodiert
- Zentrale Lookup-Tables statt if/else-Ketten (siehe `lib/blocks.js`)
- `dom.create({tagName, parent, content, cssClassName, attr, listeners, styles})` für DOM-Erzeugung im Editor
- CustomEvents für entkoppelte Kommunikation (z.B. `jule:rerenderNav`)
- Promises/async-await, keine Callbacks
- Deutsche Kommentare und Variablennamen im Server-Code, englische in reinen Frontend-Modulen wo sinnvoll

---

## 10. Videos

- Upload akzeptiert `image/*,video/*`; Videos werden als Original gespeichert (`type: 'video'`), **keine** Resize-Stufen, **kein** Wasserzeichen, kein `_full`
- Serverseitig rendert `renderMedia()` in `lib/render.js` je nach Medientyp: Bild → `<img>`, Video → `.video-player` (pausiert startend via `preload="metadata"`, große zentrierte Play-Taste, Leiste mit Play/Pause, Progress, Zeit, Lautstärke). Gilt für alle Medien-Blöcke (textImage*, gallery)
- Player-JS: `public/assets/js/videoplayer.js` (`initVideoPlayers` + `observeVideoPlayers` per MutationObserver) – wird in `frontend.js` und im Editor (`editor.js`) geladen
- Lightbox zeigt Videos mit `<video controls>`
- Editor: `public/be/assets/js/mediaThumb.js` (`mediaThumb` = Video-Frame als Thumb + Play-Badge, `videoPlayerEl` = voller Player im Edit-Modal). Media-Meta-Cache in `blocks.js` (`primeMediaMeta`/`invalidateMediaMeta` nach Upload). Video-Thumbs in Block-Thumbs, Galerie-Editor, Medien-Picker und Media-Übersicht

## 11. Wasserzeichen & Bilder (WebP)

- **WebP-Pipeline (ab Option A)**: `lib/jimp.js` erstellt eine zentrale Jimp-Instanz (`createJimp` mit `@jimp/wasm-webp`, Qualität `WEBP_QUALITY = 80`). Alle serverseitigen Bild-Operationen importieren Jimp von dort (`manageContents.js`, `router.js` Favicon). Jimp 1.x API: `image.write(path, {quality})`, `image.getBuffer('image/webp', {quality})`.
- **Upload (`saveMedia`)**: Original ohne WM bleibt `<id>.<ext>` (Archiv, JPG/PNG/…), `_full.webp` + alle Resize-Stufen `<id>_<w>.webp` werden **mit** Wasserzeichen als WebP q80 geschrieben; `resized[].filename` in der Media-Meta zeigt auf die `.webp`-Dateien. Wasserzeichen-Bilder selbst (`contents/watermarks/`) bleiben PNG (Alpha).
- **Endungslose Auslieferung**: `/api/getImg/media/<id>_600` (ohne Endung) – `router.js` löst auf: Datei existiert → direkt; sonst `.webp` vor `.png` (gleicher Stamm). Existiert die Stufe `<id>_<w>` gar nicht (Quellbild kleiner als die Stufe, z. B. Favicon `_160` bei 130px-Logo), löst `getImg` über die Media-Meta `contents/media/<id>.json` die beste vorhandene Datei auf: kleinste Stufe ≥ w, sonst größte Stufe, sonst `_full`, sonst Original. Alte `.png`-URLs (z. B. aus noch nicht neu gerendertem SSG-Cache) finden so nahtlos das WebP. `INLINE_EXT` enthält bereits `webp`/`avif` → `Content-Type: image/webp` automatisch. Videos/Originale mit Endung unverändert.
- **Client-Code**: alle ehemaligen `_N.png`-URLs sind endungslos (`render.js`, `lightbox.js` `_full`, `blocks.js`, `PageSettings.js`); Thumbs aus Metadaten (`resized[].filename`, `meta.full`) tragen nach Migration `.webp`.
- **Migration**: `manageContents.migrateMediaToWebP()` läuft beim Start als Hintergrund-Task (idempotent): konvertiert vorhandene `_N.png`/`_full.png` nach `.webp`, löscht die PNGs, aktualisiert die Media-Metas, triggert `ssg.markDirty('__all__')`. Bis dahin liefern alte URLs das PNG. Spart bei ~330 Stufen ca. 90 % Platz (732 MB → ~75 MB).

## 12. Wasserzeichen & Bilder (Details)

- Beim Upload (`saveMedia`) wird das Original **ohne** WM gespeichert (`<id>.<ext>`, Archiv), dazu `<id>_full.png` (max. Auflösung, mit WM – für die Lightbox) und alle Resize-Stufen `<id>_<w>.png` **mit** gebranntem Wasserzeichen
- Position (`top-left`/`top-right`/`bottom-left`/`bottom-right`/`center`), Größe (% der Bildbreite), Opacity, BlendMode (`normal`/`multiply`/`screen`/`overlay`/`darken`/`lighten` → Jimp `srcOver`/`multiply`/...) und Tiling serverseitig via Jimp `composite()` in `lib/manageContents.js` (`applyWatermark`)
- Bei Wasserzeichen-Änderung (`updateMedia`) werden `_full.png` + alle Resize-Stufen neu aus dem Original gebrannt (`rebuildWatermarkedImages`)
- Mehrere Wasserzeichen pro Bild möglich (`watermarks: [id, ...]`), werden nacheinander angewendet
- **Lightbox**: Klick auf `img[data-media-id]` im Frontend öffnet Großansicht mit `<id>_full.png` (Fallback: größtes resized). **Mit Prev/Next-Pfeilen** (zyklisch durch alle `img[data-media-id]` der Seite, auch per Pfeiltasten), Caption mit Titel + Beschreibung (Fallback: Dateiname). Modul: `public/assets/js/lightbox.js`, CSS in `public/assets/css/base.css` (`.lightbox-overlay`, theme-kompatibel via `--color-lightbox-bg`), Init in `frontend.js`

## 13. Newsletter-Versand

Vollständiger Versand-Flow im Newsletter-Modal (Toolbar → Newsletter) – Tabs: **Kommende / Archiv / Empfänger / Einstellungen**:

- **Tab „Einstellungen"**: Antwortadresse (Reply-To) für Newsletter (`settings.json` → `newsletterReplyTo`, gespeichert via `POST /api/saveSettings` key `newsletterReplyTo`) – wurde aus dem Settings-Tab „Newsletter" hierher verschoben
- **"Versenden"-Button** in jeder aufgeklappten Newsletter-Karte (Tab „Kommende") → öffnet Versand-Modal
- **Versand-Modal** zeigt: HTML-Vorschau der Mail (iframe mit `srcdoc`, gerendert vom Server mit Beispiel-Empfänger für den Abbestell-Link), sortier-/filterbare Empfängerliste (Suche, 6 Sortierungen, Switch pro Empfänger zum De-/Aktivieren für diesen Versand), "Jetzt absenden"-Button
- **Fortschrittsbalken** während des Versands (Polling `/api/newsletterSendStatus` alle 500ms), danach **Statistik** (✓ erfolgreich / ✗ fehlgeschlagen pro E-Mail, Datum)
- **Spam-konform**: `From` mit Name+E-Mail, `Reply-To`, `List-Unsubscribe` + `List-Unsubscribe-Post: One-Click` (RFC 8058), `Precedence: bulk`, multipart/alternative (HTML + Plaintext), Preheader, Abbestell-Link im Footer (`/api/unsubscribe?email=...`)
- **Layout-Templates**: `contents/newsletters/templates/<layout>.html` – werden beim Layout-Wechsel (`POST /api/selectLayout`) automatisch für alle Layouts angelegt (Platzhalter: `{{title}}`, `{{content}}`, `{{baseURL}}`, `{{unsubscribeURL}}`, `{{senderName}}`, `{{year}}`, `{{preheader}}`, `{{headerImageHTML}}`, `{{footerImageHTML}}`). Inline-CSS mit Theme-Farben (Mail-Clients laden kein externes CSS). Bearbeitbar über `GET/POST /api/newsletterTemplate/:theme` bzw. `/api/saveNewsletterTemplate`
- **Versand**: `POST /api/sendNewsletter` startet asynchronen Job (`lib/newsletterMail.js`), pro Empfänger individuelle Mail mit persönlichem Abbestell-Link. SMTP via nodemailer (Settings → E-Mail); ohne SMTP → `.eml`-Fallback in `contents/mails/`
- **Archivierung**: nach Versand landet der Newsletter im Tab „Archiv" (sentDate + stats gesetzt), HTML-Snapshot in `contents/newsletters/archive/<id>_<ts>.html`. Button **„Zu Kommende kopieren"** (`POST /api/copyNewsletterToUpcoming`) dupliziert den Newsletter inkl. aller Blöcke (neue IDs) zurück in „Kommende"


