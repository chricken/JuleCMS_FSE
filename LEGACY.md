# LEGACY.md – Analyse des bestehenden Projekts in `/legacy`

> Erstellt am 2026-11-20. Diese Datei dokumentiert den IST-Zustand des alten JuleCMS im Ordner `legacy/`, als Grundlage für den kompletten Neubau mit Full Site Editing (Gutenberg-Style).

---

## 1. Projekt auf einen Blick

| Aspekt | Detail |
|--------|--------|
| Was | Dateibasiertes CMS ohne Datenbank, gebaut für eine Illustratorin (Fokus Bildverarbeitung/Wasserzeichen) |
| Autor | C. Heisch |
| Stack | Node.js + Express 5 (ES Modules, `"type": "module"`), Vanilla JS + Vanilla CSS, kein Framework, keine Build-Tools |
| Server | `cmsServer.js` – startet HTTP/HTTPS, Express static für `public/`, SPA-Fallback, öffnet Browser auf `/backend` |
| Port | Default 8654 (HTTP) bzw. 8443 (HTTPS), konfigurierbar in `settings.json` |
| Admin-UI | `public/backend/` – komponentenbasiertes Vanilla JS mit zentralem `dom.create()`-Helper |
| Frontend | Theme-basiert: `themes/<theme>/` wird nach `public/theme/` kopiert; zweistufiger Boot (`/cms/js` theme-unabhängig + `/theme/assets/js` theme-spezifisch) |
| Datenspeicher | Reine JSON-Dateien unter `contents/` – beim Serverstart in RAM geladen (`manageContents.init()`) |
| Dependencies | `express@^5`, `formidable@^3` (Upload), `jimp@^1` (Bild-Resize/Wasserzeichen), `better-opn@^3`, `nodemailer@^10` (Mail) |
| Auth | JWT (HS256) im Bearer-Header, Secret in `credentials.json`, Passwort als PBKDF2-SHA256 (100k Iterationen), gültig `loginValidityDays` (3 Tage), `tokenVersion` für globales Logout |
| LLM | `llm.js` – 5 Anbieter (Mistral, OpenAI, Langdock, Claude, Gemini); Übersetzung de→en/nl/fr + Rechtschreibkorrektur |
| API | 71 Express-Endpunkte unter `/api/*` in `router.js` (1840 Zeilen) |

---

## 2. Einstiegs- und Datenfluss

```
cmsServer.js
  → settings.init()          (lädt settings.json oder legt sie interaktiv an)
  → manageContents.init()    (lädt structure.json, watermarks.json, newsletters.json in RAM)
  → themes.init()            (kopiert themes/<theme>/* → public/theme/*)
  → startServers()           (HTTP/HTTPS + optional Redirect + Browser öffnen auf /backend)

Express-Routen:
  /            → public/theme/index.html   (Frontend SPA)
  /backend/*   → public/backend/           (Admin, statisch)
  /api/*       → router.js                 (71 Endpunkte, JWT-geschützt außer öffentlich gelistete)
  /*           → SPA-Fallback → public/theme/index.html

Backend-Boot (public/backend/index.html → assets/js/index.js):
  ajax.checkAuth() → JWT prüfen
    → authenticated? → init(): /api/pages laden → dom.mapping → viewTopNav → viewPages
    → nicht auth?    → viewLogin (Login-Formular)

Frontend-Boot (public/theme/index.html):
  1. /cms/js/index.js lädt /api/structure → window.jule.structure → feuert 'jule:structure'
  2. /theme/assets/js/index.js wartet auf Event → rendert Header, Navigation, Footer → router.init()
  3. router.js → findPage(location.pathname) → Navigation + PageView + Breadcrumb
```

---

## 3. Projektstruktur (Dateibaum)

```
legacy/
├── AGENTS.md / readme.md / TODO.md / MEMORY.md (Root des neuen Projekts)
├── package.json              # express@5, formidable@3, jimp@1, better-opn@3, nodemailer@10
├── cmsServer.js              # Einstiegspunkt (siehe oben)
├── router.js                 # 1840 Zeilen, 71 API-Endpunkte, JWT-Middleware
├── manageContents.js         # 529 Zeilen – zentrale Datenverwaltung (Pages, Items, Media, Watermarks, Newsletters, Jimp)
├── settings.js / settings.json   # Getter/Setter um settings.json (immutable get, set schreibt Datei)
├── themes.js                 # Kopiert themes/<theme>/* nach public/theme/*
├── llm.js                    # LLM-Abstraktion (5 Provider)
├── helpers.js                # createID(): Date.now().toString(36) + '_' + counter
├── credentials.json          # jwtSecret + passwordHash/salt + tokenVersion (gitignored)
├── classes/
│   ├── Page.js               # id, title, slug, visible, menuVisible, password, content[], children[],
│   │                         #   description, previewImage, metaTitle/Description/Keywords, og*, crDate, chDate
│   │                         #   moveChild()/moveContent() sind leere Stubs – Logik liegt in manageContents.js
│   ├── Item.js               # Content-Element: id, title, type, content, images[], links[], tags[], visible
│   ├── Image.js              # id, filename, resized[], tags, watermark, altName, description, type, visible
│   └── Watermark.js          # id, filename, position, opacity, size, tiling, blendMode, resized[]
├── contents/
│   ├── structure.json        # {pages: [...]} – flaches Array aller Seiten, root-Seite id="root"
│   ├── watermarks.json       # Objekt keyed by ID (Wasserzeichen-Metadaten)
│   ├── newsletters.json      # {newsletters: [{id, title, isActive, content[], sentDate, sentTo[]}]}
│   ├── items/<id>.json       # ~30 Content-Items als Einzel-JSONs (inkl. mehrsprachige Varianten _en, _nl)
│   ├── media/                # Bilder: <id>.json + <id>_<breite>.png (160..2200) + Original + errors/404.jpg
│   ├── watermarks/           # <id>.png + <id>_<breite>.png (80..1200)
│   ├── files/                # Hochgeladene Dateien (PDFs etc.)
│   ├── mails/                # .eml-Dateien (Fallback)
│   ├── pages/                # Leer – Seiten sind in structure.json
│   └── tmp/
├── public/
│   ├── backend/              # Admin-Oberfläche
│   │   ├── index.html        # Shell: header(h1), nav, main, footer
│   │   └── assets/
│   │       ├── css/          # 10+ CSS-Dateien (styles, card, column, input, login, media, nav, page, pages, settings)
│   │       ├── img/icons/    # 11 SVG-Icons für Content-Typen (textOnly, titleOnly, gallery, slideshow, ...)
│   │       └── js/
│   │           ├── index.js      # Einstieg: checkAuth → init() oder viewLogin
│   │           ├── ajax.js       # Alle fetch()-Calls zu /api/* (Bearer-Token aus localStorage 'juleToken')
│   │           ├── data.js       # Globaler State: pages[], currentPage, drag-Variablen, newsletters[]
│   │           ├── dom.js        # dom.create({tagName, parent, content, cssClassName, listeners, ...}) – zentrales DOM-API
│   │           ├── elements.js   # Referenzen auf nav, main, pages, page
│   │           ├── helpers.js    # debouncer(), collapse()
│   │           ├── lang.js       # translations{phrase:{de,en}}, getPhrase(key)
│   │           ├── settings.js   # elementTypes: 11 Content-Typen
│   │           ├── infoBar.js    # Info-Leiste oben
│   │           ├── components/   # 21 Komponenten (NavPage, Page/Base+Contents+Meta, Content, AddContent,
│   │           │                 #   BtnSort, Checkbox, DropContent, ImageInOverview, Input, InputFile,
│   │           │                 #   InputForm, Range, Select, SetPassword, ShowFE, Tag, TopNavLink,
│   │           │                 #   TranslationButtons, UploadMedia, WatermarkInOverview)
│   │           ├── modal/        # AddImage, EditImage, EditWatermark, LinkExternal, LinkInternal, UploadImages
│   │           └── views/        # Login, Media, Newsletter, Pages, Settings, Theme, TopNav, Watermarks
│   ├── cms/                  # Theme-unabhängiger Frontend-Boot
│   │   ├── css/styles.css
│   │   └── js/
│   │       ├── index.js      # Lädt /api/structure → window.jule.structure → feuert 'jule:structure'
│   │       ├── ajax.js / dom.js / helpers.js / markdown.js
│   │       └── plugins/      # marked.esm.js (Markdown), pdf.min.js + worker (PDF-Rendering)
│   └── theme/                # Wird beim Start aus themes/<aktiv>/ kopiert (gitignored)
├── themes/
│   ├── default/              # Theme "default": index.html, assets/css/styles.css, assets/js/components/
│   │                         #   (Breadcrumb, Content, Footer, Header, Navigation), views/Page.js, router.js, index.js
│   └── juliareyelt/          # Theme "juliareyelt": gleiches Skelett + eigene Fonts (Pacifico, Quicksand) + TEMPLATE.md
└── certs/                    # TLS-Zertifikate (gitignored)
```

---

## 4. Datenmodell (JSON-Dateien)

### 4.1 Seiten – `contents/structure.json`
Flaches Array aller Seiten. Die Wurzelseite hat `id: "root"`. Kinder und Inhalte werden nur als ID-Referenzen gespeichert.

```json
{
  "id": "mrj8m969_0",
  "title": "Die Seite zwo",
  "slug": "die zweite seite",
  "visible": true,
  "menuVisible": true,
  "password": null,
  "content": ["mtk2osah_0", "mrj8nhr4_1"],
  "children": ["mrklky23_2", "mweph33t_1", "mrj7te8m_1"],
  "description": "",
  "previewImage": "",
  "metaTitle": "", "metaDescription": "", "metaKeywords": [],
  "ogTitle": "", "ogDescription": "", "ogImage": "",
  "crDate": 1783948065777, "chDate": 1783948065777
}
```

Mehrsprachigkeit: Felder wie `title_en`, `title_nl`, `title_en_src` liegen direkt auf dem Seiten-Objekt.

### 4.2 Inhalte – `contents/items/<id>.json`
Jedes Inhaltselement ist eine eigene JSON-Datei. Der Dateiname = ID.

```json
{
  "id": "mrj8nhr4_1",
  "title": "Das ist ein Content",
  "type": "textOnly",           // textOnly | titleOnly | textImageLeft/Right/Bottom | gallery | slideshow | contactForm | divider | newsletter | fileDownload | default
  "content": "Markdown-Text...",
  "visible": true,
  "images": ["cgewh890g7fhyyetc558nrkfg"],
  "links": [{"legend": "", "url": "https://...", "target": "_blank"}],
  "tags": ["illustration"],
  "crDate": 1783948123552, "chDate": 1783948123552
}
```

### 4.3 Medien – `contents/media/<id>.json` + Bilddateien
```json
{
  "id": "cgewh890g7fhyyetc558nrkfg",
  "title": "Sunset",
  "filename": "cgewh890g7fhyyetc558nrkfg.jpg",
  "resized": [
    {"filename": "cgewh890g7fhyyetc558nrkfg_2200.png", "width": 2200},
    {"filename": "cgewh890g7fhyyetc558nrkfg_1600.png", "width": 1600},
    {"filename": "cgewh890g7fhyyetc558nrkfg_600.png", "width": 600}
  ],
  "watermark": "mso93yp2zsj6oy6x469c4uqrh",
  "tags": [], "description": "Sonnenuntergang", "altName": "",
  "visible": true, "type": "default",
  "crDate": 1789050550898, "chDate": 1789050575947
}
```
Bilder liegen als `<id>.<ext>` (Original) + `<id>_<breite>.png` (Resize-Stufen aus `settings.defaultResolutions`).

### 4.4 Wasserzeichen – `contents/watermarks.json` + `contents/watermarks/`
```json
{
  "id": "mso93yp2zsj6oy6x469c4uqrh",
  "title": "Flächen",
  "filename": "mso93yp2zsj6oy6x469c4uqrh.png",
  "position": "bottomRight",
  "opacity": "80",
  "size": "32",                  // % der Bildbreite
  "tiling": "false",
  "blendMode": "normal",         // normal | multiply | screen | overlay | darken | lighten
  "resized": [{"filename": "..._80.png", "width": 80}, ...]
}
```

### 4.5 Newsletters – `contents/newsletters.json`
```json
{
  "newsletters": [{
    "id": "nlmwj95nnv_rxk5",
    "title": "Newsletter 16.11.2026",
    "isActive": true,
    "content": ["item-id", ...],
    "sentDate": 1794914735667,
    "sentTo": ["email@..."]
  }]
}
```

---

## 5. Backend (Admin) – Architektur & Workflow

### 5.1 Komponenten-Philosophie
Alles wird mit `dom.create()` gebaut – ein zentrales Helper-API:
```js
dom.create({
  tagName: 'div', parent: el, content: '...', cssClassName: '...',
  attr: {}, listeners: {click: fn}, styles: {}, insert: 'append'
})
```
Jede UI-Komponente lebt in einem eigenen Ordner mit `.js` + `.css` (z. B. `components/Content/Content.js`).

### 5.2 Backend-Bereiche (Views)
- **Pages** (`views/Pages.js`): Linke Spalte = Seitenbaum (DnD via `NavPage`), rechte Spalte = Detail-Editor (`components/Page/Page.js` mit Base/Contents/Meta)
- **Media** (`views/Media.js`): Upload + Übersicht der Bilder, Bearbeitung in Modals
- **Watermarks** (`views/Watermarks.js`): Wie Media, für Wasserzeichen
- **Newsletter** (`views/Newsletter.js`): Newsletter erstellen, Inhalte zuweisen, versenden
- **Theme** (`views/Theme.js`): Theme-Vorschau + Auswahl
- **Settings** (`views/Settings.js`): SMTP, LLM, Admin-Mail, Passwort, Max-Resolution, Favicon, Base-URL, Sprache
- **Login** (`views/Login.js`): Erst-Login setzt Passwort (PBKDF2), danach JWT

### 5.3 Content-Editing (der zentrale Pain-Point für FSE)
Heute: Jedes Content-Item wird in einer **festen Maske** (`components/Content/Content.js`) bearbeitet. Der Typ bestimmt über eine Lookup-Table (`typeFields`), welche Felder sichtbar sind:

```js
const typeFields = {
  titleOnly: [],
  textOnly: ['content', 'links', 'tags'],
  textImageLeft: ['content', 'images', 'links', 'tags'],
  gallery: ['images', 'layout', 'rowHeight', 'tags'],
  slideshow: ['images', 'tags'],
  // ...
};
```
- Speichern erfolgt **debounced** (1s) mit "dirty"-Marker (gelb) bis Server bestätigt
- Bilder werden per Modal ausgewählt (`modal/AddImage`), Links per Modal (`LinkInternal`/`LinkExternal`)
- Drag & Drop zum Verschieben von Inhalten innerhalb einer Seite (`moveContent`)
- Galerie-Layouts als vordefinierte Grid-Templates (`galleryLayouts` mit `build(n)`)
- Markdown in Textareas (gerendert via `marked.esm.js`)
- KI-Buttons (Übersetzung/Rechtschreibung) via `TranslationButtons`

### 5.4 Seiten-Editing
- DnD in der linken Liste: `before` / `after` / `into` mit Zirkelbezug-Prüfung (`isDescendant`)
- Rechte Spalte: 3 Tabs – **Inhalte** (Content-Liste), **Grundlagen** (Base: ID, Slug, crDate/chDate), **Metadaten** (Meta: SEO + OG)
- Neue Seite: `newPageAfter` / `newPageBefore` / `newPageIn`

---

## 6. Frontend (öffentlich) – Architektur

### 6.1 Zweistufiger Boot
1. **Theme-unabhängig** (`/cms/js/index.js`): Lädt `/api/structure` → `window.jule.structure` → feuert `jule:structure`-Event
2. **Theme-spezifisch** (`/theme/assets/js/index.js`): Wartet auf Event → rendert Header/Nav/Footer → startet Router

### 6.2 Routing (SPA)
`themes/<theme>/assets/js/router.js`:
- `findPage(pathname)`: Pfad segmentweise durch den Seitenbaum verfolgen (slug oder id)
- URL-Schema: `/{ancestor-slug}/{child-slug}/...` (verschachtelt)
- `pageURL(page)`: Baut URL aus Vorfahren-Kette
- History API (`pushState`/`popstate`)

### 6.3 Rendering
- `views/Page.js`: Rendert Breadcrumb + `<h1>` + description + alle Content-Items (per `/api/content/<id>` geladen)
- `components/Content.js`: Rendert je nach `type` – Bilder als **Canvas** mit Wasserzeichen (Position/Opacity/Blend/Tiling auf Canvas gezeichnet), Markdown via `renderMD`, Galerie-Layouts als CSS-Grid

### 6.4 Themes
- Liegen in `themes/<name>/` mit `index.html`, `assets/css/`, `assets/js/components/`, `assets/js/views/`
- Beim Start/Wechsel werden alle Dateien (außer `TEMPLATE.md`) nach `public/theme/` kopiert
- Zwei Themes existieren: `default` und `juliareyelt`
- Theme-Wechsel wirkt sofort (kein Restart), `/theme/` und `/cms/` mit `Cache-Control: no-cache`

---

## 7. API-Endpunkte (Auswahl, 71 gesamt)

| Bereich | Endpunkte |
|---------|-----------|
| Auth | `POST /login`, `POST /logout`, `GET /checkAuth`, `POST /savePassword`, `GET /loginValidityDays`, `POST /saveLoginValidityDays` |
| Seiten | `GET /pages`, `GET /page/:id`, `POST /savePage`, `POST /movePage`, `POST /newPageAfter`, `POST /newPageBefore`, `POST /newPageIn`, `POST /removePage`, `GET /structure` |
| Inhalte | `GET /content/:id`, `POST /saveContent`, `POST /moveContent`, `POST /createContent`, `POST /removeContent` |
| Medien | `POST /saveMedia` (formidable Upload + Jimp-Resize), `POST /updateMedia`, `POST /deleteMedia`, `GET /loadMediaOverview`, `GET /getImg/:folder/:filename`, `GET /getImgMetaData/:folder/:id`, `POST /saveMediaOrder` |
| Wasserzeichen | `POST /saveWatermark`, `POST /updateWatermark`, `POST /deleteWatermark`, `GET /loadWatermarkOverview`, `GET /watermarkMetaData/:id` |
| Themes | `GET /themes`, `POST /selectTheme` |
| Settings | `GET/POST` für smtpSettings, adminEmail, senderName, replyToEmail, maxImageResolution, testMailMessage, llmSettings, favicon (`POST /saveFavicon`) |
| Newsletter | `GET /newsletters`, `POST /newNewsletter`, `POST /saveNewsletter`, `POST /removeNewsletter`, `POST /sendNewsletter`, `GET /newsletterRecipients`, `POST /saveNewsletterRecipients`, `GET /unsubscribe`, `GET /sendNewsletterStatus/:jobId`, Archiv, Content-Management |
| LLM | `POST /translate`, `POST /spellcheck` |
| Sonstiges | `POST /contact` (Kontaktformular), `GET /getFile/:id/:filename` (Download), `POST /uploadFile`, `POST /sendTestMail` |

**Öffentliche Endpunkte** (ohne JWT): `/structure`, `/content/*`, `/getImg/*`, `/getImgMetaData/*`, `/watermarkMetaData/*`, `/contact`, `/unsubscribe`, `/getFile/*`, `/login`, `/checkAuth`, `/savePassword` (nur initial).

---

## 8. Authentifizierung

- **JWT** (HS256) im `Authorization: Bearer <token>`-Header, gespeichert in `localStorage('juleToken')`
- Secret in `credentials.json` (`jwtSecret`, 32 random bytes hex)
- Passwort: PBKDF2-SHA256, 100.000 Iterationen, 64 Bytes Hash + 16 Bytes Salt, ebenfalls in `credentials.json`
- Gültigkeit: `loginValidityDays` (Default 3 Tage) seit `lastLogin` im JWT-Payload
- `tokenVersion` in credentials.json wird bei Logout erhöht → invalidiert alle Tokens
- Middleware prüft: Token vorhanden + gültig + Version match + nicht abgelaufen

---

## 9. Bildverarbeitung (Kernfeature für die Illustratorin)

- **Upload**: `formidable` empfängt Datei → `Jimp` liest Original → resized auf `settings.defaultResolutions` (2200/1600/960/600/350/160) → speichert als PNG → schreibt `<id>.json`
- **Wasserzeichen auf Canvas** (clientseitig im Frontend!): Bild wird in `<canvas>` gezeichnet, Wasserzeichen darüber mit `globalAlpha` (opacity), `globalCompositeOperation` (blendMode), Position per Lookup-Table (`WM_POSITIONS`), optional Tiling
- **Galerie-Layouts**: Vordefinierte Grid-Templates (equal, center-big, left-big, horizontal, vertical) mit festem Spaltenraster; `GridEditor` im Backend erlaubt Zell-Manipulation (swap/merge/split)
- **Bildeffekte** (CSS): Runder Rahmen, Schatten, Weichzeichnung, Graustufen, Rotation, Spiegelung

---

## 10. Newsletter

- Eigener Bereich im Backend mit Liste, Editor (gleiche Content-Items wie Seiten), Empfänger-Verwaltung (`newsletter_recipients.json`), Gruppen
- Versand über `nodemailer` (SMTP aus settings), Status-Tracking via `jobId`, Archiv in `contents/newsletters/archive/`
- Abmeldung über öffentlichen `/unsubscribe`-Link
- Mails landen als `.eml` in `contents/mails/` wenn SMTP nicht konfiguriert

---

## 11. Mehrsprachigkeit

- Backend-Sprache: `lang.js` mit `translations: {phrase: {de: '...', en: '...'}}` und `getPhrase(key)`
- Content/Seiten: Zusätzliche Felder `title_en`, `title_nl`, `title_en_src`, `metaKeywords_en`, etc. direkt auf dem JSON-Objekt
- LLM-Auto-Translate für en/nl/fr konfigurierbar (`llm.autoTranslate`)

---

## 12. Was beim Neubau (Full Site Editing) anders werden soll

Der Benutzer möchte den Workflow komplett auf **Full Site Editing im Stil von Gutenberg (WordPress)** umstellen. Das bedeutet:

| Alt (legacy) | Neu (FSE-Ziel) |
|---|---|
| Backend bearbeitet Seiten in getrennten Spalten (Liste links, Editor rechts) | Direkte Bearbeitung im Frontend – WYSIWYG, Blöcke inline editierbar |
| Content-Items sind separate JSON-Dateien, referenziert über IDs in der Seite | Blöcke leben direkt in der Seite (verschachteltes JSON), keine separate Referenzierung |
| Feste Maske pro Content-Typ mit ein-/ausblendbaren Feldern | Freie Blöcke (Absatz, Bild, Galerie, Überschrift, etc.) die per Drag & Drop angeordnet werden |
| Speichern debounced pro Feld | Speichern als Ganzes (Seite = Dokument), evtl. autosave |
| Theme-Wechsel kopiert Dateien nach `public/theme/` | Theme bleibt serverseitig wählbar, FSE-Editor ist theme-unabhängig |
| Getrenntes Backend (`/backend`) und Frontend (`/`) | Editor ist Teil des Frontends – man bearbeitet die Seite direkt so, wie sie aussieht |

---

## 13. Was aus legacy übernommen werden kann

- **Datenmodell-Grundgerüst**: JSON-Dateien unter `contents/`, flaches Array für Seiten, ID-Schema (`Date.now().toString(36) + '_' + counter`)
- **Auth-Mechanismus**: JWT + PBKDF2 + credentials.json ist solide und wiederverwendbar
- **Bildverarbeitung**: Jimp-Resize + Canvas-Wasserzeichen im Frontend funktioniert gut
- **Theme-System**: Kopieren nach `public/theme/` mit no-cache ist praktikabel
- **LLM-Integration**: `llm.js` mit 5 Providern ist direkt übernehmbar
- **Newsletter**: SMTP + nodemailer + .eml-Fallback
- **Sicherheitskonzept**: Öffentlich vs. geschützt in der Middleware sauber getrennt
- **Coding Guidelines**: Vanilla JS/CSS, ES Modules, `dom.create()`, Named Arguments, Lookup-Tables, Promises/then-chaining

---

## 14. Pain Points / Schwächen des legacy-Ansatzes

1. **Zwei getrennte Welten**: Backend (`/backend`) und Frontend (`/`) teilen kaum Code – doppelte dom.js/ajax.js, divergierende Entwicklungen
2. **Content-Referenzierung über IDs**: Inhalte liegen separat in `items/`, Seiten referenzieren nur IDs – umständlich, fehleranfällig (verwaiste Items)
3. **Feste Bearbeitungsmaske**: Der Typ bestimmt, welche Felder sichtbar sind – unflexibel, nicht intuitiv
4. **DnD im Backend ist rudimentär**: HTML5 Drag & Drop mit custom Indizes, keine echte Vorschau
5. **Router.js ist monolithisch**: 1840 Zeilen, 71 Endpunkte in einer Datei
6. **Kein echtes Block-Konzept**: "Content-Typen" sind starre Kategorien statt flexibler Blöcke
7. **Seiten-Editor ist formularlastig**: Viele Felder, wenig visuelle Rückmeldung
8. **Theme-Wechsel erfordert Kopieren**: Nicht elegant, kein Live-Preview im Editor

---

## 15. Offene Fragen für den Neubau

- Soll das Datenmodell komplett auf verschachtelte Blöcke in der Seite umgestellt werden, oder bleiben separate Item-Dateien?
- Soll der Editor als Overlay über dem Frontend laufen oder das Frontend komplett ersetzen?
- Wie werden Templates (Page Templates) abgebildet – als vordefinierte Block-Strukturen?
- Soll es weiterhin separate "Seiten" und "Newsletter" geben, oder alles als "Dokumente"?
- Theme-System: Bleibt der Kopier-Mechanismus oder wird das Theme dynamisch geladen?
- Soll der Server weiterhin Express sein oder einen anderen Ansatz bekommen?
