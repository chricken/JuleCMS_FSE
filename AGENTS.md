# JuleCMS FSE – Projektdokumentation

Dateibasiertes CMS mit **Full Site Editing** (Gutenberg-Style) und **Static Site Generation**.
Vanilla JS/CSS, kein Framework, kein Build. Node.js + Express 5 (ES Modules).

> Diese Datei wird bei jeder strukturellen Änderung am Projekt aktualisiert.

---

## 1. Grundregeln

- Alles Vanilla JS + Vanilla CSS, ES Modules (`"type": "module"`), kein React/Vue/Build-Tool.
- Kommunikation ausschließlich über **HTTPS** (auto-generiertes self-signed Zertifikat in `certs/`, später ersetzt). HTTP leitet per 301 auf HTTPS um.
- Datenspeicherung: **reine JSON-Dateien** unter `contents/`, beim Serverstart in RAM geladen. Keine Datenbank.
- Design-Konventionen für die Editor-Oberfläche siehe `STYLEGUIDE.md`; Theme-Regeln siehe `THEMES.md`.

---

## 2. Architektur

```
Browser ──HTTPS──▶ server.js
                   ├── /api/*            → lib/router.js  (JWT-geschützt außer öffentlich)
                   ├── /slug             → public/cache/slug.html      (SSG, statisch)
                   ├── /en/slug          → public/cache/en/slug.html   (SSG, Sprache)
                   ├── /slug?edit=true   → themes/<theme>/index.html + /be/assets/js/editor.js
                   ├── /be/admin.html    → versteckte Admin-Seite (noindex)
                   ├── /themes/*         → statisch aus themes/ (Cache-Control: no-cache)
                   └── HTTP:8080 ──301──▶ HTTPS:8443
```

### Server-seitige Module (`lib/`)

| Modul | Aufgabe |
|---|---|
| `server.js` | HTTPS-Server, Routing (SSG vs. Editor), HTTP-Redirect, Zertifikat-Handling |
| `router.js` | Alle `/api/*` Endpunkte, JWT-Middleware, öffentlich/geschützt-Trennung |
| `manageContents.js` | Lädt JSON aus `contents/` in RAM, CRUD für Pages/Items/Media/Watermarks/Newsletter, triggert SSG |
| `render.js` | Serverseitiger HTML-Renderer: Markdown, Navigation, Sprachumschalter, alle Block-Typen (rekursiv für Container) |
| `ssg.js` | Debounced SSG (Default 5s), rendert dirty Seiten in allen Sprachen nach `public/cache/` |
| `blocks.js` | Zentrale Lookup-Table aller Block-Typen (serverseitig + clientseitig) |
| `auth.js` | JWT HS256 + PBKDF2-SHA256 (100k Iterationen), `credentials.json`, tokenVersion für globales Logout |
| `settings.js` | Wrapper um `settings.json` (Getter/Setter) |
| `certs.js` | Auto-generiert self-signed TLS-Zertifikat via node-forge |
| `llm.js` | 5 LLM-Provider (Mistral, OpenAI, Langdock, Claude, Gemini) für Übersetzung + Rechtschreibung |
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
| `views/Structure.js` | Seitenbaum-Modal |
| `views/Media.js` | Medien-Modal (Upload, bearbeiten, DnD-Sortierung) |
| `views/Watermarks.js` | Wasserzeichen-Modal |
| `views/Newsletter.js` | Newsletter-Modal |
| `views/Settings.js` | Settings-Modal – Tabs: Allgemein, **Grafiken**, E-Mail, KI (LLM) |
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
| `headerImage` | `<img class="site-header-img">` im Header vor dem Seitentitel |
| `footerImage` | `<img class="site-footer-img">` im Footer |

Speichern über `POST /api/saveSettings` (Key/Value) triggert `ssg.markDirty('__all__')` für diese Keys (`router.js`). Header/Footer-Bilder tragen `data-media-id` → Lightbox greift.

### Theme (`themes/`)

Mehrere Themes, serverseitig wählbar (`settings.json` → `theme`). **Verbindliche Regeln für alle Themes siehe `THEMES.md`** (Ordnerstruktur, base.css/theme-variants.css, Farb-Tokens, Theme-Switcher, Checkliste für neue Themes).

Jedes Theme ist ein eigener Ordner – Pflicht: `index.html` + `assets/css/styles.css` + `assets/js/frontend.js`, optional z. B. `assets/fonts/` für eigene Schriften.

| Theme | Beschreibung |
|---|---|
| `day` | Hell, default – aktiv per `settings.json` |
| `night` | Dunkelmodus |
| `hicontrast` | Maximaler Kontrast (schwarz/weiß/gelb), barrierefrei |
| `default` | Legacy-Fallback |

**Theme-Umschaltung (Besucher):** Im Header rechts, im selben `.header-controls`-Container **unter** dem Sprachumschalter, 3 SVG-Icon-Buttons (`sun`/`moon`/`contrast` in `public/assets/img/icons/`). Clientseitig via `localStorage('juleTheme')` + `<html data-theme="...">`, kein Reload. Alle Farb-Tokens liegen in `public/assets/css/theme-variants.css` als `[data-theme="..."]`-Selektoren; die Struktur in `public/assets/css/base.css` (per `@import` aus jedem Theme geladen). Inline-Script im `<head>` setzt `data-theme` vor dem CSS-Paint (kein Flash).

- `index.html` – Shell, lädt dynamisch Editor oder Frontend-JS, Theme-Preload-Script
- `assets/css/styles.css` – `@import base.css + theme-variants.css` + theme-spezifische Ergänzungen
- `assets/js/frontend.js` – Slideshow, Akkordeon, Hamburger, Admin-Link, **Theme-Switcher**, Lightbox, Video-Player

**Lightbox** (`public/assets/js/lightbox.js`): Klick auf `img[data-media-id]` → Großansicht mit `_full.png`. **Prev/Next-Pfeile** (zyklisch durch alle Bilder der Seite, Pfeiltasten + ESC). Caption zeigt **Titel + Beschreibung** aus Media-Meta (Fallback: Dateiname). Theme-kompatibel via CSS-Variablen (`--color-lightbox-bg`).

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

- **JWT** (HS256) im `Authorization: Bearer <token>`-Header, gespeichert in `localStorage('juleToken')` – kein Cookie
- **Passwort**: PBKDF2-SHA256, 100.000 Iterationen, 64 Bytes Hash + 16 Bytes Salt in `credentials.json`
- Gültigkeit: `loginValidityDays` (Default 3 Tage); `tokenVersion` in credentials.json für globales Logout (alle Tokens ungültig)
- **Öffentliche API-Endpunkte** (ohne JWT): `/structure`, `/content/:id`, `/getImg/*`, `/getImgMetaData/*`, `/watermarkMetaData/*`, `/contact`, `/subscribe`, `/unsubscribe`, `/getFile/*`, `/login`, `/checkAuth`, `/savePassword` (nur initial), `/blockTypes`, `/ssgStatus`
- **Login-Flow**: Footer-Link "Admin" → hängt `?edit=true` an → checkAuth → falls nicht authenticated: Passwort-Modal (auch mit gültigem JWT zur Bestätigung)
- `showAdminLink: false` in settings.json blendet den Footer-Link aus
- Versteckte Seite `/be/admin.html` (noindex): showAdminLink reaktivieren + Theme wechseln

---

## 6. Lokalisierung

- Sprachen in `settings.json`: `languages: ["de", "en"]`, `defaultLanguage: "de"`
- URL-Schema: Deutsch ohne Präfix (`/slug`), andere Sprachen mit Präfix (`/en/slug`)
- SSG generiert separate HTML pro Sprache: `public/cache/slug.html` + `public/cache/en/slug.html`
- Sprachumschalter im Header (serverseitig gerendert)
- Mehrsprachige Felder auf Objekten: `title_en`, `content_en`, etc. (Fallback auf Default-Sprache)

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
| Theme-Wechsel kopiert Dateien nach `public/theme/` | Theme wird dynamisch aus `themes/` serviert (kein Kopieren) |

Bekannte Legacy-Pain-Points (bewusst adressiert): zwei getrennte Code-Welten (Backend/Frontend) → jetzt theme-unabhängiger Editor in `public/be/`; feste Masken → freie Blöcke; verwaiste Item-Referenzen → Container verschachteln children-IDs direkt.

---

## 9. Code-Konventionen

- **Vanilla JS/CSS**, ES Modules, kein Framework, keine Build-Tools
- Editor-UI siehe `STYLEGUIDE.md` (Design-Tokens, Icon-System via `icons.js`, Button-Klassen, Formular-Klassen, Modal-Struktur); Frontend-Themes siehe `THEMES.md`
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

## 11. Wasserzeichen & Bilder

- Beim Upload (`saveMedia`) wird das Original **ohne** WM gespeichert (`<id>.<ext>`, Archiv), dazu `<id>_full.png` (max. Auflösung, mit WM – für die Lightbox) und alle Resize-Stufen `<id>_<w>.png` **mit** gebranntem Wasserzeichen
- Position (`top-left`/`top-right`/`bottom-left`/`bottom-right`/`center`), Größe (% der Bildbreite), Opacity, BlendMode (`normal`/`multiply`/`screen`/`overlay`/`darken`/`lighten` → Jimp `srcOver`/`multiply`/...) und Tiling serverseitig via Jimp `composite()` in `lib/manageContents.js` (`applyWatermark`)
- Bei Wasserzeichen-Änderung (`updateMedia`) werden `_full.png` + alle Resize-Stufen neu aus dem Original gebrannt (`rebuildWatermarkedImages`)
- Mehrere Wasserzeichen pro Bild möglich (`watermarks: [id, ...]`), werden nacheinander angewendet
- **Lightbox**: Klick auf `img[data-media-id]` im Frontend öffnet Großansicht mit `<id>_full.png` (Fallback: größtes resized). **Mit Prev/Next-Pfeilen** (zyklisch durch alle `img[data-media-id]` der Seite, auch per Pfeiltasten), Caption mit Titel + Beschreibung (Fallback: Dateiname). Modul: `public/assets/js/lightbox.js`, CSS in `public/assets/css/base.css` (`.lightbox-overlay`, theme-kompatibel via `--color-lightbox-bg`), Init in `frontend.js`

## 12. Newsletter-Versand

Vollständiger Versand-Flow im Newsletter-Modal (Toolbar → Newsletter):

- **"Versenden"-Button** in jeder aufgeklappten Newsletter-Karte (Tab „Kommende") → öffnet Versand-Modal
- **Versand-Modal** zeigt: HTML-Vorschau der Mail (iframe mit `srcdoc`, gerendert vom Server mit Beispiel-Empfänger für den Abbestell-Link), sortier-/filterbare Empfängerliste (Suche, 6 Sortierungen, Switch pro Empfänger zum De-/Aktivieren für diesen Versand), "Jetzt absenden"-Button
- **Fortschrittsbalken** während des Versands (Polling `/api/newsletterSendStatus` alle 500ms), danach **Statistik** (✓ erfolgreich / ✗ fehlgeschlagen pro E-Mail, Datum)
- **Spam-konform**: `From` mit Name+E-Mail, `Reply-To`, `List-Unsubscribe` + `List-Unsubscribe-Post: One-Click` (RFC 8058), `Precedence: bulk`, multipart/alternative (HTML + Plaintext), Preheader, Abbestell-Link im Footer (`/api/unsubscribe?email=...`)
- **Theme-Templates**: `contents/newsletters/templates/<theme>.html` – werden beim Serverstart und Theme-Wechsel automatisch für alle Themes angelegt (Platzhalter: `{{title}}`, `{{content}}`, `{{baseURL}}`, `{{unsubscribeURL}}`, `{{senderName}}`, `{{year}}`, `{{preheader}}`, `{{headerImageHTML}}`, `{{footerImageHTML}}`). Inline-CSS mit Theme-Farben (Mail-Clients laden kein externes CSS). Bearbeitbar über `GET/POST /api/newsletterTemplate/:theme` bzw. `/api/saveNewsletterTemplate`
- **Versand**: `POST /api/sendNewsletter` startet asynchronen Job (`lib/newsletterMail.js`), pro Empfänger individuelle Mail mit persönlichem Abbestell-Link. SMTP via nodemailer (Settings → E-Mail); ohne SMTP → `.eml`-Fallback in `contents/mails/`
- **Archivierung**: nach Versand landet der Newsletter im Tab „Archiv" (sentDate + stats gesetzt), HTML-Snapshot in `contents/newsletters/archive/<id>_<ts>.html`. Button **„Zu Kommende kopieren"** (`POST /api/copyNewsletterToUpcoming`) dupliziert den Newsletter inkl. aller Blöcke (neue IDs) zurück in „Kommende"

## 13. Bekannte Einschränkungen / TODO

- Newsletter-Versand (nodemailer) – Endpunkte teilweise Stubs
- Drag & Drop im Editor – API vorhanden, UI-Handler rudimentär
- 404-Seite: beim Init wird automatisch eine CMS-Seite `page404` (`is404: true`, `visible: false`, Kind von root) angelegt. Beim SSG wird sie als `public/cache/[lang/]404.html` geschrieben (nicht als Slug-Pfad). `server.js` liefert bei fehlendem Cache-Eintrag die `404.html` mit HTTP-Status 404. Im Structure-Modal mit „404“-Badge, nicht löschbar/verschiebbar (serverseitig geschützt). Im Editor bearbeitbar über `/404?edit=true`.
- Mehrsprachige Felder (title_en etc.) im Editor noch nicht direkt bearbeitbar
- Theme-Wechsel zur Laufzeit triggert SSG, aber Editor-CSS lädt statisch
- Alte Medien (vor WM-Feature) haben kein `full`-Feld → Lightbox nutzt größtes resized
