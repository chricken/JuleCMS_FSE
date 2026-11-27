# JuleCMS FSE – Projektdokumentation

Dateibasiertes CMS mit **Full Site Editing** (Gutenberg-Style) und **Static Site Generation**.
Vanilla JS/CSS, kein Framework, kein Build. Node.js + Express 5 (ES Modules).

> Diese Datei wird bei jeder strukturellen Änderung am Projekt aktualisiert.

---

## 1. Grundregeln

- Alles Vanilla JS + Vanilla CSS, ES Modules (`"type": "module"`), kein React/Vue/Build-Tool.
- Kommunikation ausschließlich über **HTTPS** (auto-generiertes self-signed Zertifikat in `certs/`, später ersetzt). HTTP leitet per 301 auf HTTPS um.
- Datenspeicherung: **reine JSON-Dateien** unter `contents/`, beim Serverstart in RAM geladen. Keine Datenbank.
- Design-Konventionen für die Editor-Oberfläche siehe `STYLEGUIDE.md`.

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
| `views/Settings.js` | Settings-Modal |
| `views/PageSettings.js` | Seiten-Einstellungen-Modal |
| `gallery.js` | Galerie-Zellen-Editor |
| `dom.js`, `helpers.js`, `icons.js`, `lang.js`, `upload.js` | Hilfs-Module |

Icons liegen als einzelne SVG-Dateien in `public/be/assets/img/icons/`.

### Theme (`themes/default/`)

Schlank gehalten – der Editor liegt theme-unabhängig in `public/be/`:
- `index.html` – Shell, lädt dynamisch Editor oder Frontend-JS
- `assets/css/styles.css` – Theme-Styles + Backend-Styles (zentral, siehe STYLEGUIDE.md)
- `assets/js/frontend.js` – Slideshow, Akkordeon, Hamburger-Menü, Admin-Link (für statische Seiten)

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

## 4. Block-System (13 Typen)

Zentrale Definition in `lib/blocks.js` (Lookup-Table, wird serverseitig und clientseitig verwendet):

| Typ | Container | Felder |
|---|---|---|
| `text` | nein | title, content, links, tags |
| `heading` | nein | title, content (level H1–H6) |
| `image` / `gallery` | nein | title, images, template, columns, rowHeight, cells, tags |
| `textImageLeft/Right/Bottom` | nein | title, content, images, links, tags |
| `slideshow` | nein | title, images, autoplay, interval |
| `divider` | nein | title, style |
| **`columns`** | **ja** | title, children (2–4 Spalten) |
| **`accordion`** | **ja** | title, children (aufklappbare Einträge) |
| `contactForm` | nein | title, content |
| `newsletter` | nein | title, content |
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
- Editor-UI siehe `STYLEGUIDE.md` (Design-Tokens, Icon-System via `icons.js`, Button-Klassen, Formular-Klassen, Modal-Struktur)
- Icons immer als SVG-Datei in `public/be/assets/img/icons/`, nie inline hartkodiert
- Zentrale Lookup-Tables statt if/else-Ketten (siehe `lib/blocks.js`)
- `dom.create({tagName, parent, content, cssClassName, attr, listeners, styles})` für DOM-Erzeugung im Editor
- CustomEvents für entkoppelte Kommunikation (z.B. `jule:rerenderNav`)
- Promises/async-await, keine Callbacks
- Deutsche Kommentare und Variablennamen im Server-Code, englische in reinen Frontend-Modulen wo sinnvoll

---

## 10. Wasserzeichen & Bilder

- Beim Upload (`saveMedia`) wird das Original **ohne** WM gespeichert (`<id>.<ext>`, Archiv), dazu `<id>_full.png` (max. Auflösung, mit WM – für die Lightbox) und alle Resize-Stufen `<id>_<w>.png` **mit** gebranntem Wasserzeichen
- Position (`top-left`/`top-right`/`bottom-left`/`bottom-right`/`center`), Größe (% der Bildbreite), Opacity, BlendMode (`normal`/`multiply`/`screen`/`overlay`/`darken`/`lighten` → Jimp `srcOver`/`multiply`/...) und Tiling serverseitig via Jimp `composite()` in `lib/manageContents.js` (`applyWatermark`)
- Bei Wasserzeichen-Änderung (`updateMedia`) werden `_full.png` + alle Resize-Stufen neu aus dem Original gebrannt (`rebuildWatermarkedImages`)
- Mehrere Wasserzeichen pro Bild möglich (`watermarks: [id, ...]`), werden nacheinander angewendet
- **Lightbox**: Klick auf `img[data-media-id]` im Frontend öffnet Großansicht mit `<id>_full.png` (Fallback: größtes resized). Modul: `public/assets/js/lightbox.js`, CSS in Theme-`styles.css` (`.lightbox-overlay`), Init in `frontend.js`

## 11. Bekannte Einschränkungen / TODO

- Newsletter-Versand (nodemailer) – Endpunkte teilweise Stubs
- Drag & Drop im Editor – API vorhanden, UI-Handler rudimentär
- 404-Seite: beim Init wird automatisch eine CMS-Seite `page404` (`is404: true`, `visible: false`, Kind von root) angelegt. Beim SSG wird sie als `public/cache/[lang/]404.html` geschrieben (nicht als Slug-Pfad). `server.js` liefert bei fehlendem Cache-Eintrag die `404.html` mit HTTP-Status 404. Im Structure-Modal mit „404“-Badge, nicht löschbar/verschiebbar (serverseitig geschützt). Im Editor bearbeitbar über `/404?edit=true`.
- Mehrsprachige Felder (title_en etc.) im Editor noch nicht direkt bearbeitbar
- Theme-Wechsel zur Laufzeit triggert SSG, aber Editor-CSS lädt statisch
- Alte Medien (vor WM-Feature) haben kein `full`-Feld → Lightbox nutzt größtes resized
