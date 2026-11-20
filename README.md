# JuleCMS FSE – Full Site Editing CMS

Ein dateibasiertes CMS mit **Full Site Editing** im Stil von Gutenberg (WordPress) – plus **Static Site Generation** für Performance und SEO.

## Schnellstart

```bash
npm install
npm start
```

Beim ersten Start:
- wird automatisch ein **self-signed TLS-Zertifikat** in `certs/` generiert
- wird `settings.json` mit Defaults angelegt
- wird `credentials.json` angelegt (Passwort wird beim ersten Login gesetzt)

Dann erreichbar unter:
- **Frontend (statisch):** https://localhost:8443/
- **Editor:** https://localhost:8443/?edit=true (Passwort setzen beim ersten Mal)
- **Versteckte Admin-Seite:** https://localhost:8443/be/admin.html

HTTP auf Port 8080 leitet automatisch per 301 auf HTTPS um.

## Konzept

### Zwei Modi

| Modus | URL | Beschreibung |
|-------|-----|--------------|
| **Statisch (SSG)** | `/slug`, `/en/slug` | Reines HTML aus `public/cache/` – schnell + SEO-freundlich |
| **Live-Editor** | `/slug?edit=true` | Gleiche Komponenten wie Frontend + Bearbeitungswerkzeuge |

### Static Site Generation

- Jede Änderung (Speichern eines Blocks, Seiten-Änderung) markiert die betroffene Seite als "dirty"
- Nach `ssgDebounceMs` (Default 5000 ms, einstellbar in den Settings) ohne weitere Änderung wird die Seite serverseitig neu gerendert
- Nur geänderte Seiten werden neu generiert, in allen konfigurierten Sprachen
- Während des Renderns zeigt der Editor eine gelbe Statusleiste oben
- Manuell: Button "⟳" in der Toolbar rendert alle Seiten sofort

### Editor (?edit=true)

- **Blöcke** werden live gerendert – identisch zum Frontend
- **Hover** auf einen Block zeigt Toolbar: Verschieben (⠿), Duplizieren (⧉), Entfernen (✕)
- **"+"-Button** vor jedem Block und am Ende: öffnet Block-Auswahl
- **Drag & Drop** zum Verschieben der Blöcke
- **Textfelder** sind `contenteditable` mit einfacher Markdown-Syntax (`**fett**`, `_kursiv_`, `[text](url)`, `` `code` ``)
- **Speichern** debounced (800 ms): roter Rahmen beim Editieren, gelb beim Speichern, Rahmen weg nach Bestätigung
- **Floating-Toolbar** unten rechts mit SVG-Icons: Seitenstruktur, Medien, Wasserzeichen, Newsletter, Einstellungen, Render-All

### Block-Typen

| Typ | Beschreibung |
|-----|--------------|
| `text` | Text mit Markdown |
| `heading` | Überschrift (H1–H6) |
| `image` | Einzelbild |
| `textImageLeft/Right/Bottom` | Text mit Bild daneben/unten |
| `gallery` | Bildergalerie im Grid |
| `slideshow` | Slideshow mit Autoplay |
| `divider` | Trennlinie |
| `columns` | **Spalten-Container** (2–4 Spalten, jede mit eigenen Blöcken) |
| `accordion` | **Akkordeon-Container** (aufklappbare Einträge mit eigenen Blöcken) |
| `contactForm` | Kontaktformular |
| `newsletter` | Newsletter-Anmeldung |
| `fileDownload` | Datei-Download |

### Lokalisierung

- Deutsch (Default, kein Präfix): `/slug`
- Englisch: `/en/slug`
- SSG generiert separate HTML-Dateien pro Sprache: `public/cache/slug.html` und `public/cache/en/slug.html`
- Sprachumschalter im Header

### Login

- Footer-Link "Admin" hängt `?edit=true` an die URL an
- Klick öffnet Passwort-Modal (auch mit gültigem JWT zur Bestätigung)
- JWT wird in `localStorage` gespeichert (kein Cookie), gültig `loginValidityDays` (Default 3 Tage)
- `showAdminLink: false` in `settings.json` blendet den Footer-Link aus
- Versteckte Seite `/be/admin.html`: showAdminLink reaktivieren + Theme wechseln

## Projektstruktur

```
├── server.js              # HTTPS-Server, Routing (SSG vs. Editor), HTTP-Redirect
├── lib/
│   ├── settings.js        # settings.json Wrapper
│   ├── certs.js           # Auto self-signed Zertifikat (node-forge)
│   ├── auth.js            # JWT + PBKDF2 Passwort
│   ├── manageContents.js  # Datenverwaltung (Pages, Items, Media, Watermarks)
│   ├── ssg.js             # Static Site Generation mit Debouncing
│   ├── render.js          # Serverseitiger HTML-Renderer
│   ├── router.js          # API-Endpunkte (/api/*)
│   ├── blocks.js          # Block-Typ-Definitionen (14 Typen)
│   ├── llm.js             # LLM-Integration (Übersetzung, Rechtschreibung)
│   └── helpers.js         # createID, debounce, slugify
├── classes/               # Page, Item, Image, Watermark
├── contents/              # JSON-Daten (structure.json, items/, media/, watermarks/)
├── themes/default/        # Theme: index.html, CSS, Editor-JS, Blöcke, Icons
│   └── assets/js/
│       ├── editor.js      # Editor-Einstieg (?edit=true)
│       ├── frontend.js    # Statische Seiten (Slideshow, Akkordeon)
│       ├── blocks.js      # Block-Rendering mit Editor-Tools
│       ├── toolbar.js     # Floating-Toolbar
│       ├── modal.js       # Modal-System + Login
│       └── views/         # Admin-Modals (Structure, Media, Watermarks, Newsletter, Settings)
├── public/
│   ├── cache/             # SSG-Output (generiert)
│   ├── be/admin.html      # Versteckte Admin-Seite
│   └── assets/            # Favicon etc.
└── certs/                 # TLS-Zertifikate (auto-generiert)
```

## API-Übersicht

Alle `/api/*` Endpunkte außer die öffentlichen erfordern `Authorization: Bearer <JWT>`.

**Öffentlich:** `/api/structure`, `/api/content/:id`, `/api/getImg/*`, `/api/login`, `/api/checkAuth`, `/api/blockTypes`, `/api/ssgStatus`, `/api/contact`

**Geschützt:** Seiten-CRUD (`/api/savePage`, `/api/createPage`, `/api/movePage`...), Item-CRUD (`/api/saveItem`, `/api/createItem`, `/api/removeItem`, `/api/moveItem`, `/api/duplicateItem`), Medien, Wasserzeichen, Settings, Themes, Newsletter, SSG (`/api/renderAll`), LLM (`/api/translate`, `/api/spellcheck`)

## Datenhaltung

Alles in JSON-Dateien unter `contents/` – keine Datenbank:

- `structure.json` – alle Seiten als flaches Array (root hat `id: "root"`)
- `items/<id>.json` – jeder Block als eigene Datei, referenziert über ID in der Seite
- `media/<id>.json` + Bilddateien in verschiedenen Auflösungen
- `watermarks.json` + Bilder in `watermarks/`
- `newsletters.json`
