# JuleCMS FSE – Projektdokumentation

Dateibasiertes CMS mit **Full Site Editing** (Gutenberg-Style) und **Static Site Generation**.
Vanilla JS/CSS, kein Framework, kein Build. Node.js + Express 5 (ES Modules).

> Diese Datei wird bei jeder strukturellen Änderung am Projekt aktualisiert.

---

## 1. Grundregeln

- Alles Vanilla JS + Vanilla CSS, ES Modules (`"type": "module"`), kein React/Vue/Build-Tool.
- Kommunikation ausschließlich über **HTTPS** (auto-generiertes self-signed Zertifikat in `certs/`, später ersetzt). HTTP leitet per 301 auf HTTPS um.
- Datenspeicherung: **reine JSON-Dateien** unter `contents/`, beim Serverstart in RAM geladen. Keine Datenbank.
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
| `render.js` | Serverseitiger HTML-Renderer: Markdown, Navigation, Sprachumschalter, Farbschema-Switcher, alle Block-Typen (rekursiv für Container); setzt `data-layout` am `<body>` |
| `ssg.js` | Debounced SSG (Default 5s), rendert dirty Seiten in allen Sprachen nach `public/cache/` |
| `blocks.js` | Zentrale Lookup-Table aller Block-Typen (serverseitig + clientseitig) |
| `auth.js` | JWT HS256 + PBKDF2-SHA256 (100k Iterationen), `credentials.json`, tokenVersion für globales Logout |
| `settings.js` | Wrapper um `settings.json` (Getter/Setter) |
| `certs.js` | Auto-generiert self-signed TLS-Zertifikat via node-forge |
| `llm.js` | LLM für Übersetzung + Rechtschreibung; Provider-Liste zentral als `PROVIDERS` (aktuell: `none` + Mistral mit Modell-Liste), Settings-UI liest `GET /api/llmProviders` |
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
| `headerImage` | `<img class="site-header-img">` im Header vor dem Seitentitel **und** zusätzlich `<div class="site-bg site-bg-top" style="--bg-img:url(..._1600.png)">` direkt nach `<body>` – Themes können dieses Band fixed am oberen Rand mit CSS-Gradient-Fadeout zeigen (default `display:none` in base.css, z. B. Theme `sidebar`) |
| `footerImage` | `<img class="site-footer-img">` im Footer **und** `<div class="site-bg site-bg-bottom">` vor dem schließenden Script-Tag |

Speichern über `POST /api/saveSettings` (Key/Value) triggert `ssg.markDirty('__all__')` für diese Keys (`router.js`). Header/Footer-Bilder tragen `data-media-id` → Lightbox greift.

### Layouts & Farbschemata (`layouts/` + `public/assets/css/`)

Zwei Ebenen: **Layouts** (serverseitig, `settings.json` → `layout` + `availableLayouts`) bestimmen Struktur/Menü/Schriften und gelten für Frontend **und Editor** (`?edit=true` lädt `layouts/<layout>/index.html`). **Farbschemata** (clientseitig) sind reine Farbvarianten. **Verbindliche Regeln siehe `LAYOUTS.md`**.

Jedes Layout ist ein eigener Ordner – Pflicht: `index.html` + `assets/css/styles.css` + `assets/js/frontend.js` + `layout.json` (Titel, Beschreibung, createdAt, changedAt) + `screenshots/` (Admin legt hier Screenshots ab; Settings-Reiter „Layout“ zeigt Karte mit Bild/Titel/Beschreibung/Daten via `GET /api/layouts`, Wechsel via `POST /api/selectLayout`).

| Layout | Beschreibung |
|---|---|
| `classic` | Klassisch (Header oben, horizontales Menü) – default |
| `sidebar` | Menü links als Sidebar (Desktop), mobil Off-canvas-Hamburger; Kopf-/Footer-Bild als fixed Randbänder mit Gradient-Fadeout; `assets/fonts/` vorbereitet |

**Farbschema-Umschaltung (Besucher):** `.scheme-switcher` im Header (Position layout-abhängig per CSS), 3 SVG-Icon-Buttons (`sun`/`moon`/`contrast` in `public/assets/img/icons/`). Clientseitig via `localStorage('juleColorScheme')` + `<html data-color-scheme="...">`, kein Reload. Farb-Tokens in `public/assets/css/theme-variants.css` als `[data-color-scheme="..."]`; Struktur in `public/assets/css/base.css`. Inline-Script im `<head>` setzt `data-color-scheme` vor dem CSS-Paint. Layout-eigene Token-Overrides über `body[data-layout="..."]` (render.js setzt das Attribut).

- `index.html` – Shell, lädt dynamisch Editor oder Frontend-JS, Farbschema-Preload-Script
- `assets/css/styles.css` – `@import base.css + theme-variants.css` + layout-spezifische Ergänzungen
- `assets/js/frontend.js` – Slideshow, Akkordeon, Hamburger, Admin-Link, **Farbschema-Switcher**, Lightbox, Video-Player

**Lightbox** (`public/assets/js/lightbox.js`): Klick auf `img[data-media-id]` → Großansicht mit `_full.png`. **Prev/Next-Pfeile** (zyklisch durch alle Bilder der Seite, Pfeiltasten + ESC). Caption zeigt **Titel + Beschreibung** aus Media-Meta (Fallback: Dateiname). Theme-kompatibel via CSS-Variablen (`--color-lightbox-bg`).

**Mauseffekt** (`public/assets/js/mousefx.js`): Cursor-Trail – bei Mausbewegung wird ein konfigurierbares Bild gespawnt (Settings → Tab „Maus“, `settings.json` → `mouseFx`: enabled, image, behavior, spawnDistance, drawLine, jitter*, fadeDelay, fadeDuration). Vordefinierte Motive als SVG in `public/assets/img/mousefx/` (`rainbow`, `stars`, `clouds`), eigenes Bild via `media:<id>`. Verhalten: `stand`/`fall`/`rise`/`glitter`. Serverseitig injiziert: `render.js` setzt `window.__MOUSEFX__` + Script-Tag (SSG + 404); Editor-Shell (`layouts/*/index.html`) lädt Config per `GET /api/mouseFx` (öffentlich). CSS in `base.css` (`.mousefx-layer` z-index 9000, unter Lightbox). `prefers-reduced-motion` deaktiviert den Effekt. Speichern via `POST /api/saveSettings` key `mouseFx` (serverseitig gemerged) triggert SSG `__all__`.
- **Besucher-Toggle im FE**: `render.js` rendert im `.scheme-switcher` (Header) einen Button `.mousefx-toggle` (Icon `public/assets/img/icons/mousefx.svg`) – **nur wenn `mouseFx.enabled === true`**. Zustand in `localStorage('juleMouseFx')` (`'off'` = aus, Default an); `frontend.js` (beide Layouts) verdrahtet Klick → localStorage + `CustomEvent('jule:mousefx', {detail:{on}})`; `mousefx.js` hört darauf und startet/stoppt live (Layer aus-/einblenden via `display`, `active`-Flag guarded die Listener – keine doppelten Listener beim Re-Start). `mousefx.js` respektiert `juleMouseFx==='off'` auch beim Auto-Init (gilt damit auch im Editor).

**Newsletter-Float** (Floating-Anmeldung auf allen Seiten): Globaler Switch in Settings → Allgemein (`settings.json` → `newsletterFloat.enabled`, gespeichert als `newsletterFloat`-Objekt, triggert SSG `__all__`); pro Seite deaktivierbar über Seiteneinstellungen → „Newsletter-Float auf dieser Seite deaktivieren“ (`page.newsletterFloatDisabled: true` in structure.json). `render.js` rendert `<aside class="newsletter-float">` + `newsletterFloat.js` auf jeder Seite (inkl. 404), wenn global an UND nicht seitenweise aus. Formular postet an `/api/subscribe` – ohne JS als urlencoded-POST (303 → `/subscribe`), mit JS per fetch (JSON + Inline-Meldung). Close = `sessionStorage('juleNlFloatClosed')`, nach erfolgreicher Anmeldung dauerhaft `localStorage('juleNlFloatDone')`. **Weggeklickt bleibt ein Bubble-Icon** (`<button class="nl-float-bubble" id="nlFloatBubble">`, Mail-Icon `public/assets/img/icons/mail.svg` inline) – Klick blendet das Float wieder ein, Close blendet es aus (pro Session via sessionStorage). CSS in `base.css` (z-index 8000). `server.js` parst `/api` zusätzlich als urlencoded.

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
| **`columns`** | **ja** | title, children (2–4 Spalten) |
| **`accordion`** | **ja** | title, children (aufklappbare Einträge) |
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
- Mail-Versand: `lib/mail.js` (`sendMail`) – SMTP via nodemailer (Settings → E-Mail), ohne SMTP/bei Fehler `.eml`-Fallback in `contents/mails/`
- **Rate-Limiting**: `POST /api/requestLoginLink` max. 3 Anfragen / 15 Min pro IP (in RAM)
- **Security-Header** (server.js): CSP (`object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `script-src 'self' 'unsafe-inline'` wegen Theme-Preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`; `X-Powered-By` deaktiviert. JSON-Body-Limit 2 MB. `/api/getImg` liefert Nicht-Bild/Video nur als `application/octet-stream` + `Content-Disposition: attachment`; Upload-Whitelist in `saveMedia`/`saveWatermark` (nur echte Bild-/Video-Formate); Pfad-Parameter in `getImg`/`getImgMetaData`/`getFile` per Regex sanitizt; `safeUrl()` in `render.js` blockt `javascript:`-Links
- **Öffentliche API-Endpunkte** (ohne JWT): `/structure`, `/content/:id`, `/getImg/*`, `/getImgMetaData/*`, `/watermarkMetaData/*`, `/contact`, `/subscribe`, `/unsubscribe`, `/getFile/*`, `/checkAuth`, `/requestLoginLink`, `/magicLogin`, `/blockTypes`, `/ssgStatus`, `/mouseFx`
- `showAdminLink: false` in settings.json blendet den Footer-Link aus
- **Funktionsseiten (Systemseiten)**: Seiten mit `system: '404' | 'subscribe' | 'unsubscribe'` in `structure.json` (feste IDs `page404`/`pageSubscribe`/`pageUnsubscribe`, Kinder von root, `visible:false`, `menuVisible:false`). Werden beim Start automatisch angelegt (Default-Text als text-Item); `is404` wird beim Laden zu `system:'404'` migriert. Nicht löschbar/verschiebbar (`removePage`/`movePage`), Slug/Sichtbarkeit fix (`savePage` erzwingt serverseitig, PageSettings deaktiviert das Slug-Feld). SSG rendert sie als normale Seiten (`/subscribe`, `/unsubscribe` aus Cache) bzw. die 404 als `404.html`. BE: eigener Abschnitt „Funktionsseiten“ in der Struktur-Ansicht, im Editor (`/<slug>?edit=true`) mit Hinweis-Banner. `POST /api/subscribe` und `GET /api/unsubscribe` redirecten bei Browser-Requests (Accept: text/html) per 303 auf `/subscribe` bzw. `/unsubscribe`, bei AJAX (fetch) antworten sie JSON wie bisher.
- Versteckte Seite `/be/admin.html` (noindex): Login per Loginlink-Button, showAdminLink reaktivieren + Theme wechseln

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
| `structure.json` | `{pages: [...]}` – flache Seitenliste, root hat `id: "root"`, `children[]` + `content[]` als ID-Referenzen |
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
- **Endungslose Auslieferung**: `/api/getImg/media/<id>_600` (ohne Endung) – `router.js` löst auf: Datei existiert → direkt; sonst `.webp` vor `.png` (gleicher Stamm). Alte `.png`-URLs (z. B. aus noch nicht neu gerendertem SSG-Cache) finden so nahtlos das WebP. `INLINE_EXT` enthält bereits `webp`/`avif` → `Content-Type: image/webp` automatisch. Videos/Originale mit Endung unverändert.
- **Client-Code**: alle ehemaligen `_N.png`-URLs sind endungslos (`render.js`, `lightbox.js` `_full`, `mousefx.js`, `blocks.js`, `PageSettings.js`); Thumbs aus Metadaten (`resized[].filename`, `meta.full`) tragen nach Migration `.webp`.
- **Migration**: `manageContents.migrateMediaToWebP()` läuft beim Start als Hintergrund-Task (idempotent): konvertiert vorhandene `_N.png`/`_full.png` nach `.webp`, löscht die PNGs, aktualisiert die Media-Metas, triggert `ssg.markDirty('__all__')`. Bis dahin liefern alte URLs das PNG. Spart bei ~330 Stufen ca. 90 % Platz (732 MB → ~75 MB).

## 12. Wasserzeichen & Bilder (Details)

- Beim Upload (`saveMedia`) wird das Original **ohne** WM gespeichert (`<id>.<ext>`, Archiv), dazu `<id>_full.png` (max. Auflösung, mit WM – für die Lightbox) und alle Resize-Stufen `<id>_<w>.png` **mit** gebranntem Wasserzeichen
- Position (`top-left`/`top-right`/`bottom-left`/`bottom-right`/`center`), Größe (% der Bildbreite), Opacity, BlendMode (`normal`/`multiply`/`screen`/`overlay`/`darken`/`lighten` → Jimp `srcOver`/`multiply`/...) und Tiling serverseitig via Jimp `composite()` in `lib/manageContents.js` (`applyWatermark`)
- Bei Wasserzeichen-Änderung (`updateMedia`) werden `_full.png` + alle Resize-Stufen neu aus dem Original gebrannt (`rebuildWatermarkedImages`)
- Mehrere Wasserzeichen pro Bild möglich (`watermarks: [id, ...]`), werden nacheinander angewendet
- **Lightbox**: Klick auf `img[data-media-id]` im Frontend öffnet Großansicht mit `<id>_full.png` (Fallback: größtes resized). **Mit Prev/Next-Pfeilen** (zyklisch durch alle `img[data-media-id]` der Seite, auch per Pfeiltasten), Caption mit Titel + Beschreibung (Fallback: Dateiname). Modul: `public/assets/js/lightbox.js`, CSS in `public/assets/css/base.css` (`.lightbox-overlay`, theme-kompatibel via `--color-lightbox-bg`), Init in `frontend.js`

## 13. Newsletter-Versand

Vollständiger Versand-Flow im Newsletter-Modal (Toolbar → Newsletter):

- **"Versenden"-Button** in jeder aufgeklappten Newsletter-Karte (Tab „Kommende") → öffnet Versand-Modal
- **Versand-Modal** zeigt: HTML-Vorschau der Mail (iframe mit `srcdoc`, gerendert vom Server mit Beispiel-Empfänger für den Abbestell-Link), sortier-/filterbare Empfängerliste (Suche, 6 Sortierungen, Switch pro Empfänger zum De-/Aktivieren für diesen Versand), "Jetzt absenden"-Button
- **Fortschrittsbalken** während des Versands (Polling `/api/newsletterSendStatus` alle 500ms), danach **Statistik** (✓ erfolgreich / ✗ fehlgeschlagen pro E-Mail, Datum)
- **Spam-konform**: `From` mit Name+E-Mail, `Reply-To`, `List-Unsubscribe` + `List-Unsubscribe-Post: One-Click` (RFC 8058), `Precedence: bulk`, multipart/alternative (HTML + Plaintext), Preheader, Abbestell-Link im Footer (`/api/unsubscribe?email=...`)
- **Layout-Templates**: `contents/newsletters/templates/<layout>.html` – werden beim Layout-Wechsel (`POST /api/selectLayout`) automatisch für alle Layouts angelegt (Platzhalter: `{{title}}`, `{{content}}`, `{{baseURL}}`, `{{unsubscribeURL}}`, `{{senderName}}`, `{{year}}`, `{{preheader}}`, `{{headerImageHTML}}`, `{{footerImageHTML}}`). Inline-CSS mit Theme-Farben (Mail-Clients laden kein externes CSS). Bearbeitbar über `GET/POST /api/newsletterTemplate/:theme` bzw. `/api/saveNewsletterTemplate`
- **Versand**: `POST /api/sendNewsletter` startet asynchronen Job (`lib/newsletterMail.js`), pro Empfänger individuelle Mail mit persönlichem Abbestell-Link. SMTP via nodemailer (Settings → E-Mail); ohne SMTP → `.eml`-Fallback in `contents/mails/`
- **Archivierung**: nach Versand landet der Newsletter im Tab „Archiv" (sentDate + stats gesetzt), HTML-Snapshot in `contents/newsletters/archive/<id>_<ts>.html`. Button **„Zu Kommende kopieren"** (`POST /api/copyNewsletterToUpcoming`) dupliziert den Newsletter inkl. aller Blöcke (neue IDs) zurück in „Kommende"


