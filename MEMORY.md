# MEMORY.md – Langzeitspeicher für den Agenten

> Letzte Aktualisierung: 2026-11-16 – "Mach Dir ein Bild über das Projekt" (vollständige Re-Analyse aller Dateien)

---

## Projekt: JuleCMS auf einen Blick

| Aspekt | Detail |
|--------|--------|
| Was | Dateibasiertes CMS ohne Datenbank, für eine Illustratorin (Fokus Bildverarbeitung) |
| Autor | C. Heisch – für seine Frau Julia |
| Sprache | JavaScript ES Modules ("type": "module"), Vanilla JS + Vanilla CSS, kein Framework, keine Build-Tools |
| Backend-Server | Node.js + Express 5, Port 8654, startet Browser auf /backend |
| Admin-UI | /public/backend – komponentenbasiertes Vanilla JS mit dom.create() |
| Frontend | Theme-basiert (/themes/default/ → public/theme/), zweistufiger Boot: /cms/js (theme-unabhängig) + /theme/assets/js (theme-spezifisch) |
| Datenspeicher | JSON-Dateien unter /contents/ – beim Serverstart in RAM geladen (manageContents.init()) |
| Dependencies | express@5, formidable@3 (Upload), jimp@1 (Bild-Resize), better-opn@3, nodemailer@10 (Mail) |
| Auth | JWT in Bearer-Header (HS256), Secret in credentials.json, Passwort PBKDF2-SHA256 100k Iterationen, gültig loginValidityDays (3 Tage), tokenVersion für globales Logout |
| LLM | llm.js – 5 Anbieter (Mistral, OpenAI, Langdock, Claude, Gemini); Übersetzung de→en/nl/fr + Rechtschreibkorrektur |
| API | 61 Express-Endpunkte unter /api/* (router.js) |

---

## Einstiegs- und Datenfluss

```
cmsServer.js → manageContents.init() (lädt structure.json + watermarks.json + newsletters.json in RAM)
             → themes.init() (kopiert themes/<theme>/ → public/theme/)
             → server.listen(8654) → opn(http://localhost:8654/backend)

Express-Routen:
  /            → public/theme/index.html (Frontend SPA)
  /backend/*   → public/backend/ (Admin, statisch via express.static)
  /api/*       → router.js (61 Endpunkte, JWT-geschützt außer öffentlich)
  /*           → SPA-Fallback → public/theme/index.html

Backend index.js → ajax.checkAuth() → JWT prüfen
                → authenticated? → init(): /api/pages laden → viewTopNav → viewPages
                → nicht auth?       → viewLogin

Frontend-Boot (public/theme/index.html):
  1. /cms/js/index.js lädt /api/structure → window.jule.structure → feuert 'jule:structure'
  2. /theme/assets/js/index.js wartet auf Event → rendert Header, Navigation, Footer → router.init()
  3. router.js → findPage(pathname) → Navigation + PageView + Breadcrumb
```

---

## Projektstruktur (Dateibaum)

```
juleCMS/
├── AGENTS.md / MEMORY.md / readme.md / TODO.md
├── package.json              # express@5, formidable@3, jimp@1, better-opn@3, nodemailer@10; "type": "module"
├── cmsServer.js              # Einstieg: init() → manageContents → themes → listen(8654) → Browser öffnen
├── router.js                 # 61 Express-Endpunkte unter /api/* (JWT-Middleware schützt alle außer öffentlich)
├── manageContents.js         # Zentrale Datenverwaltung (pages, media, watermarks, items, newsletters, Jimp-Resize)
├── settings.js               # Getter/Setter-Wrapper um settings.json (immutable get, set schreibt Datei)
├── settings.json             # Port 8654, Theme "default", Auflösungen [2200,1600,960,600,350,160], SMTP, LLM-Config
├── themes.js                 # Kopiert themes/<theme>/* nach public/theme/* (beim Serverstart)
├── helpers.js                # createID(): Date.now().toString(36) + '_' + counter
├── llm.js                    # callLLM/translate/spellcheck für Mistral, OpenAI, Langdock, Claude, Gemini
├── credentials.json          # jwtSecret + passwordHash/salt + tokenVersion (wird zur Laufzeit geschrieben)
├── classes/
│   ├── Page.js               # id, title, slug, visible, menuVisible, password, content[], children[],
│   │                         #   description, previewImage, meta*, og*, crDate, chDate
│   │                         #   moveChild()/moveContent() sind leere Stubs – Logik liegt in manageContents.js
│   ├── Item.js               # Content-Element: id, title, type, content, images[], links[], tags[], visible
│   ├── Image.js              # id, filename, resized[], tags, watermark, altName, description, type, visible
│   └── Watermark.js          # id, filename, position, opacity, size, tiling, blendMode, resized[]
├── contents/
│   ├── structure.json        # {pages: [...]} flaches Array (10 Seiten), root-Seite id="root"
│   ├── watermarks.json       # Objekt keyed by ID (3 Wasserzeichen)
│   ├── media.json            # {} (leer, ungenutzt – Medien liegen als Einzel-JSONs)
│   ├── newsletters.json      # {newsletters: [{id, title, isActive, content[], crDate, chDate, sentDate, sentTo[]}]}
│   ├── newsletter_recipients.json  # {recipients: ["email@..."]}
│   ├── items/<id>.json       # ~30 Content-Items als einzelne JSON-Dateien (inkl. mehrsprachiger Varianten _en, _nl, _src)
│   ├── media/                # ~15 Bilder: <id>.json + <id>_<breite>.png (160..1344) + errors/404.jpg
│   ├── watermarks/           # <id>.png + <id>_<breite>.png (80,150,300,600,1200 + Original)
│   ├── files/                # Hochgeladene Dateien (PDFs etc.)
│   ├── mails/                # .eml-Dateien (Fallback wenn SMTP nicht geht)
│   └── pages/                # Leer – Seiten sind in structure.json
├── public/
│   ├── backend/              # Admin-Oberfläche
│   │   ├── index.html        # Shell: header(h1 "Jule CMS"), nav, main, footer
│   │   └── assets/
│   │       ├── css/          # 10+ CSS-Dateien
│   │       ├── img/icons/    # SVG-Icons für 11 Content-Typen
│   │       └── js/
│   │           ├── index.js      # Einstieg: checkAuth → init() oder viewLogin; CustomEvents jule:rerenderNav / jule:renderPage
│   │           ├── ajax.js       # Alle fetch()-Calls zu /api/* (mit Bearer-Token aus localStorage)
│   │           ├── data.js       # Globaler State: pages[], currentPage, drag-Variablen, newsletters[]
│   │           ├── dom.js        # dom.create({...}) – zentrales DOM-Helper (gleiches API wie Frontend /cms/js/dom.js)
│   │           ├── elements.js   # Referenzen auf Haupt-DOM-Elemente (nav, main, pages, page)
│   │           ├── helpers.js    # debouncer(), collapse()
│   │           ├── lang.js       # translations{phrase:{de,en}}, getPhrase(key), currentLanguage='de'
│   │           ├── settings.js   # elementTypes: 11 Content-Typen
│   │           ├── infoBar.js    # Info-Leiste oben
│   │           ├── components/   # 21 Komponenten-Ordner (NavPage, Page, Content, AddContent, BtnSort, Checkbox, ...)
│   │           ├── views/        # Login, Media, Newsletter, Pages, Settings, Theme, TopNav, Watermarks
│   │           └── modal/        # modal.js + AddImage, EditImage, EditWatermark, LinkExternal, LinkInternal, UploadImages
│   ├── cms/                  # Theme-unabhängiger Frontend-Boot (liegt fest in public/, wird NICHT vom Theme kopiert)
│   │   ├── js/index.js       # Lädt /api/structure, setzt window.jule.structure, feuert 'jule:structure' Event
│   │   ├── js/dom.js         # Gleiches dom.create API wie Backend
│   │   ├── js/ajax.js        # fetch-Wrapper (loadJSON etc.)
│   │   ├── js/helpers.js
│   │   ├── js/markdown.js    # Markdown-Renderer via marked.esm.js
│   │   └── plugins/marked.esm.js
│   └── theme/                # Vom Theme kopiert (themes/default → public/theme beim Serverstart)
│       ├── index.html        # Shell: header, nav, .layout(aside#subnav + main), footer
│       ├── assets/
│       │   ├── css/styles.css
│       │   └── js/
│       │       ├── index.js      # Wartet auf 'jule:structure' → rendert Header/Nav/Footer → router.init()
│       │       ├── router.js     # History-Router: /slug1/slug2 → findPage → PageView + Navigation + Breadcrumb
│       │       ├── components/   # Header, Footer, Navigation, Breadcrumb, Content (11 Typen)
│       │       └── views/Page.js # Rendert Seitentitel + Description + alle Content-Items
│       └── favicon.png
└── themes/
    └── default/              # Einziges Theme (identisch mit public/theme nach Kopie)
```

---

## API-Endpunkte (router.js, 61 Routen)

### Öffentlich (ohne Auth – Middleware lässt durch)
- GET /api/structure – Seitenstruktur fürs Frontend
- GET /api/content/:contentID – Content-Item laden
- GET /api/getImg/:folder/:filename – Bild ausliefern
- GET /api/getImgMetaData/:folder/:id – Bild-Metadaten
- POST /api/contact – Kontaktformular (SMTP + .eml-Fallback)
- GET /api/getFile/:id/:filename – Datei-Download (PDFs etc.)
- POST /api/login – Login (Passwort → JWT)
- GET /api/checkAuth – Auth-Status prüfen
- POST /api/savePassword – nur initial, wenn noch kein Passwort existiert

### Geschützt (JWT erforderlich)
- Seiten: GET /api/pages, GET /api/page/:id, POST /api/savePage, /api/newPageAfter, /api/newPageBefore, /api/newPageIn, /api/removePage, /api/movePage
- Content: POST /api/createContent, /api/saveContent, /api/removeContent, /api/moveContent
- Medien: POST /api/saveMedia (Upload + Jimp-Resize), /api/updateMedia, /api/deleteMedia, /api/saveMediaOrder, GET /api/loadMediaOverview
- Wasserzeichen: POST /api/saveWatermark, /api/updateWatermark, /api/deleteWatermark, GET /api/loadWatermarkOverview
- Dateien: POST /api/uploadFile
- LLM: POST /api/translate, /api/spellcheck, GET /api/llmSettings, POST /api/saveLlmSettings
- SMTP/Mail: GET/POST /api/smtpSettings, /api/sendTestMail, /api/testMailMessage, /api/saveTestMailMessage
- Settings: GET/POST /api/maxImageResolution, /api/adminEmail, /api/loginValidityDays, /api/saveLoginValidityDays
- Themes: GET /api/themes, POST /api/selectTheme
- Newsletter: GET /api/newsletters, /api/newsletterRecipients, /api/newsletterArchive, POST /api/newNewsletter, /api/saveNewsletter, /api/removeNewsletter, /api/moveNewsletterContent, /api/removeNewsletterContent, /api/createNewsletterContent, /api/copyContentToNewsletter, /api/sendNewsletter, /api/saveNewsletterRecipients
- Auth: POST /api/logout

---

## Datenmodell

### structure.json – {pages: [...]} flaches Array
- Root-Seite: id: "root", children: [mrkll3pg_3, mrkljho1_1, m20938f5923mu023, ms7jddht_0]
- Verknüpfung: children[] (Seiten-IDs) + content[] (Item-IDs)
- Mehrsprachigkeit: title_en, title_nl, title_en_src, title_nl_src auf einigen Seiten
- Bekannte Inkonsistenzen: eine Seite hat "childen" statt "children" (Typo), einige haben "slugline" statt "slug"

### Item (contents/items/<id>.json)
Felder: id, title, type, content, images[], links[], tags[], visible, crDate, chDate + mehrsprachige Varianten (title_en, content_en, links_en, tags_nl, *_src für LLM-Quelltexte)

### Media (contents/media/)
- Metadaten: <id>.json mit title, filename, resized[] (absteigend sortiert), watermark, description, altName, tags, order
- Bilder: <id>_<breite>.png in verschiedenen Auflösungen (defaultResolutions: 2200,1600,960,600,350,160)

### Watermarks (contents/watermarks.json + Ordner)
- JSON: Objekt keyed by ID mit title, filename, position (z.B. bottomRight), opacity, size, tiling, blendMode, resized[]
- Dateien: <id>.png (Original) + <id>_<breite>.png (80, 150, 300, 600, 1200)
- WICHTIG: Wasserzeichen werden gespeichert, aber NICHT tatsächlich auf Bilder gebrannt (Jimp composite fehlt)

### Newsletters (contents/newsletters.json)
- {newsletters: [{id, title, isActive, content[], crDate, chDate, sentDate, sentTo[]}]}
- Archiv: contents/newsletters/archive/<id>_<ts>.json

---

## Content-Typen (11 Typen in settings.js)

| Typ | Felder | Beschreibung |
|-----|--------|-------------|
| textOnly | content, links, tags | Reiner Text |
| titleOnly | – | Nur Titel (Störer) |
| textImageLeft | content, images, links, tags | Text mit Bild links |
| textImageRight | content, images, links, tags | Text mit Bild rechts |
| textImageBottom | content, images, links, tags | Text mit Bild unten |
| gallery | images, layout, tags | Bildergalerie mit 5 vordefinierten Layouts + GridEditor |
| slideshow | images, tags | Slideshow (Typ existiert, Slider-Verhalten fehlt) |
| contactForm | content, tags | Kontaktformular mit Consent-Checkbox |
| divider | – | Trennlinie |
| newsletter | content, tags | Newsletter-Anmeldung |
| fileDownload | file, tags | Datei-Download mit PDF-Vorschau (pdf.js CDN) |

### Galerie-Layouts (Content.js)
5 vordefinierte Templates: equal (4 Spalten gleichmäßig), center (Bild 1 mittig 2×2), left-big (Bild 1 oben links 2×2), horizontal (alle in einer Zeile), vertical (jedes 1×3). Plus GridEditor für benutzerdefinierte Zellen (Klick = markieren, SHIFT+Klick = tauschen, STRG+Klick = verbinden, X = aufteilen).

---

## Frontend-Rendering

### Boot-Sequenz (zweistufig)
1. public/cms/js/index.js lädt /api/structure → window.jule.structure → feuert CustomEvent('jule:structure')
2. public/theme/assets/js/index.js wartet auf Event → rendert Header, Navigation, Footer → router.init()

### Routing (themes/default/assets/js/router.js)
- URL-Schema: /slug1/slug2/... → segmentweise durch Baum verfolgen (matcht slug ODER id)
- findPage(path): von root ausgehend, jedes Segment matcht Kind mit passendem slug/id
- pageURL(page): baut verschachtelte URL aus Vorfahren-Slugs
- popstate wird abgefangen, navigate() macht pushState + render
- SPA-Fallback in cmsServer.js: alle nicht-API GET-Routen liefern theme/index.html

### Navigation
- Hauptmenü (nav): direkte Kinder von root (flache Liste)
- Untermenü (aside#subnav): Kinder des Top-Level-Vorfahren der aktuellen Seite

### Content-Rendering (themes/default/assets/js/components/Content.js)
- Bilder werden als größtes verfügbares resized geladen (resized[0].filename)
- Markdown wird via marked.esm.js gerendert
- PDF-Vorschau via pdf.js CDN (dynamisch geladen bei Bedarf)
- Kontaktformular mit Name/E-Mail/Nachricht/Consent-Checkbox → POST /api/contact

---

## Backend-Views & Komponenten

### Views (public/backend/assets/js/views/)
- Pages.js: Zwei-Spalten-Layout – links <pages> Seitenbaum (NavPage mit DnD), rechts <page> Page-Details. currentPage aus localStorage.
- Media.js: Medien-Übersicht mit Upload + Modal-Bearbeitung
- Watermarks.js: Wasserzeichen-Verwaltung
- Settings.js: Passwort (PBKDF2), SMTP, LLM, maxImageResolution, adminEmail, loginValidityDays
- Theme.js: Theme-Auswahl
- TopNav.js: Hauptnavigation (Pages | Media | Watermarks | Newsletter | Theme | Settings)
- Login.js: Login-Formular
- Newsletter.js: Tabs "Kommende Newsletter" / "Archiv", Liste links, Detail rechts

### Komponenten-Highlights
- NavPage: Seitenbaum mit Drag & Drop (before/after/into), Zirkelbezug-Prüfung, Collapse via localStorage (jule:collapsedPages)
- Page/: Base (ID, Slug, Dates), Contents (Content-Liste mit DnD), Meta (SEO + OG)
- Content/: Haupt-Editor mit Typ-Auswahl (SVG-Icons), GridEditor für Galerien, TranslationButtons für LLM-Übersetzung
- Modal-System: AddImage, EditImage, EditWatermark, LinkExternal, LinkInternal, UploadImages

### CustomEvents (vermeiden zirkuläre Imports)
- jule:rerenderNav – NavPage neu rendern
- jule:renderPage – Page-Details neu rendern

---

## Authentifizierung (JWT)

- Secret wird beim ersten Start generiert und in credentials.json gespeichert
- Passwort wird mit PBKDF2-SHA256 (100k Iterationen, 16-byte Salt) gehasht
- JWT: HS256, Payload enthält lastLogin + v (tokenVersion)
- Gültigkeit: loginValidityDays (default 3 Tage) seit lastLogin
- tokenVersion in credentials.json – Erhöhung loggt alle Sessions aus (globales Logout)
- Middleware blockiert alle /api/* außer: login, checkAuth, savePassword (nur initial), getImg, structure, content, getImgMetaData, contact, getFile
- Token wird als Authorization: Bearer <token> Header übertragen, im localStorage als juleToken

---

## Wichtige Erkenntnisse & Fallstricke

1. Port ist 8654 (nicht 80)
2. Windows-Pfade: read_file/write_file Tools haben Probleme mit C:... (werden zu C:c... doppelt aufgelöst). Stattdessen bash mit cat verwenden.
3. Server-Neustart nach Änderungen – Express hält Code im RAM
4. contents/media.json ist leer – Medien liegen nur als Einzel-JSONs in contents/media/
5. contents/pages/ ist leer – Seiten sind komplett in structure.json
6. themes/default → public/theme wird beim Serverstart kopiert, nicht public/assets
7. Frontend-Boot ist zweistufig: /cms/js/index.js (theme-unabhängig, lädt Struktur) + /theme/assets/js/index.js (theme-spezifisch, rendert)
8. Page.moveChild() und Page.moveContent() sind leere Stubs – Logik liegt in manageContents.js
9. Wasserzeichen werden nicht tatsächlich auf Bilder gebrannt – nur ID gespeichert, Jimp composite fehlt
10. LLM-Features: Übersetzung (de→en/nl/fr) und Rechtschreibkorrektur über /api/translate und /api/spellcheck, 5 Anbieter
11. Kontaktformular: Sendet via nodemailer (SMTP), Fallback speichert .eml in contents/mails/
12. Bild-Upload: Jimp resized auf defaultResolutions [2200,1600,960,600,350,160], max maxImageResolution 2800
13. Alte Daten-Inkonsistenzen: "childen" statt "children", "slugline" statt "slug" in structure.json
14. JWT-Token im localStorage als juleToken, currentPage als jule:currentPage, Collapse-Status als jule:collapsedPages
15. dom.create() API ist identisch in Backend und Frontend (gleiche Signatur mit named arguments)
16. Mehrsprachigkeit: Felder mit _en, _nl, _fr Suffix + _src für LLM-Quelltexte; autoTranslate in settings.json

---

## Stand der Umsetzung

### Fertig
- [x] Server mit Express 5, JWT-Auth, 61 API-Endpunkte
- [x] Backend: Seitenbaum mit DnD, Content-Editor mit 11 Typen, Medien-Upload mit Jimp-Resize, Wasserzeichen-CRUD, Settings (Passwort/SMTP/LLM), Newsletter-Verwaltung
- [x] Frontend: Zweistufiger Boot, History-Routing, Navigation (Haupt + Untermenü), Page-View, Breadcrumb, Content-Rendering für alle Typen, Markdown, Kontaktformular, PDF-Vorschau, Datei-Download
- [x] Theme-System: Kopieren nach public/theme beim Start
- [x] i18n-Grundgerüst (de/en) + LLM-Übersetzung (de→en/nl/fr) + Rechtschreibkorrektur
- [x] Login-System mit Passwort-Hashing + JWT + globalem Logout via tokenVersion
- [x] Newsletter: CRUD, Empfänger-Verwaltung, Versand (SMTP/.eml-Fallback), Archiv, Content-Kopie von Seiten

## Newsletter-Gruppen mit Karten (2026-11-16, erweitert)

### Datenmodell (newsletter_recipients.json)
- {groups: ['Kunden'], groupMeta: {Kunden: {description: '...'}}, recipients: [{email, groups: [...]}]}
- groupMeta speichert pro Gruppe eine Beschreibung

### API
- GET /api/newsletterRecipients → {payload: [{email, groups}], groups: [...], groupMeta: {...}}
- POST /api/saveNewsletterGroups {groups, groupMeta} → speichert beides, onSaved-Callback
- POST /api/saveNewsletterRecipients {recipients, groups, groupMeta} → onSaved-Callback

### Frontend (Newsletter.js)
- Linke Spalte: einklappbare Gruppen-Sektion (Collapse-Pfeil wie Seitenbaum, Status in localStorage jule:nlGroupsCollapsed)
- Pro Gruppe eine Karte (.group-card): Name (editierbar, Umbenennen aktualisiert recipients), Beschreibung (Textarea), Anzahl, Löschen-Button
- Auto-Save via debouncer (1s): .dirty-Klasse = gelber Rahmen (warning-color), nach Server-Bestätigung entfernt → dunkelblau (accent-color)
- Empfänger-Tab: Gruppen-Filter-Checkboxen über der Tabelle (leer = alle, angehakt = nur diese Gruppen)
- Neue Empfänger erben aktive Gruppen-Filter als Vorauswahl

### CSS (styles.css)
- .group-card, .group-card.dirty (gelb), .nl-groups-section/.nl-groups-body.collapsed, .recipients-group-filter

---

## Newsletter-Gruppen (2026-11-16)

### Datenmodell
- contents/newsletter_recipients.json: {groups: ['Kunden', ...], recipients: [{email, groups: [...]}]}
- Abwärtskompatibel: alte String-Einträge werden zu {email, groups: []} migriert

### API
- GET /api/newsletterRecipients → {payload: [{email, groups}], groups: [...]}
- GET /api/newsletterGroups → {payload: [...]}
- POST /api/saveNewsletterRecipients {recipients, groups}
- POST /api/saveNewsletterGroups {groups}
- POST /api/sendNewsletter {id, groups: [...]} – wenn groups leer: alle, sonst nur Empfänger in diesen Gruppen

### Frontend (Newsletter.js)
- Linke Spalte als <pages> mit .page/.page-single (wie Seitenbaum in Pages)
- Tabs (Kommende/Archiv/Empfänger) als page-Einträge oben in der linken Spalte
- Empfänger-Tab: Tabelle mit E-Mail links + Checkbox-Spalte pro Gruppe + Löschen rechts
- Gruppen-Verwaltung oben im Empfänger-Tab (anlegen/löschen mit Zählung)
- Beim Senden: Checkboxen pro Gruppe, leer = alle Empfänger

### Media.js
- Upload-Button als <pages><div class="page page-single"> (wie Seiten-Eintrag)

---

### Offen / Lücken
- [ ] Slideshow-Verhalten (Typ existiert, kein Slider)
- [ ] Wasserzeichen tatsächlich auf Bilder brennen (Jimp composite)
- [ ] Theme-Vorschau im Backend
- [ ] Base-URL in Settings konfigurierbar
- [ ] Alte Felder in structure.json bereinigen (childen→children, slugline→slug)
- [ ] README.md (Großbuchstaben) erstellen – AGENTS.md fordert /README.md
- [ ] Lookup-Tables konsequenter einsetzen
- [ ] Geplante Features aus readme.md: Blog, Bildeffekte (CSS), 404-Seite als eigene Seite, mehrere Wasserzeichen pro Bild

## Mail-Versand & Abmelden (2026-11-16)

### Settings
- senderName: Anzeigename im From-Header
- replyToEmail: Reply-To-Adresse
- baseURL: Basis-URL für Links in Mails (Bilder, Abmelden)

### API
- GET/POST /api/senderName, /api/saveSenderName
- GET/POST /api/replyToEmail, /api/saveReplyToEmail
- GET /api/unsubscribe?email=... → öffentlich, löscht Empfänger aus newsletter_recipients.json, HTML-Bestätigung

### sendNewsletter (router.js)
- Lädt Content-Items inkl. Bild-Metadaten
- Generiert HTML (Titel, Markdown->HTML, Bilder als <img src=baseURL/api/getImg/media/...>, Links) + Plaintext
- Multipart/alternative: text + html
- from: "senderName" <adminEmail>, replyTo: replyToEmail
- List-Unsubscribe Header + Footer-Link pro Empfänger individuell
- Sendet sequentiell pro Empfänger (wegen individuellem Abmelden-Link)
- .eml-Fallback: multipart/alternative mit boundary

### Frontend
- newsletter Content-Typ zeigt Spam-Hinweis unter dem Anmelde-Button
- WICHTIG: Beim Anmelden an Newsletter Hinweis, dass Mails im Spam landen können und Spam-Ordner geprüft werden soll

## Theme juliareyelt (2026-11-16)

### Design-Tokens (von juliareyelt.de analysiert)
- Farben: --primary #256672, --accent #3eabbf, --accent-light #50b4c6, --heading-accent #328998, --secondary #737373, --light #f2f2f2, --line #d1d1d1
- Schriften: Pacifico (cursive) für Logo/Headings, Quicksand (sans-serif) für Body – via Google Fonts Import in styles.css
- Layout: max-width 1100px, viel Weißraum, border-radius 6px, runde freundliche Formen

### Dateien
- themes/juliareyelt/ – komplettes Theme (Kopie von default + eigenes CSS)
- themes/juliareyelt/newsletter.html – HTML-Mail-Template mit Platzhaltern {{title}}, {{content}}, {{unsubscribeLink}}, {{year}}, {{baseURL}}
- themes/default/newsletter.html – Fallback (Kopie)
- settings.json: theme='juliareyelt', availabeThemes=['default','juliareyelt']

### sendNewsletter
- loadNewsletterTemplate() lädt themes/<aktuelles-theme>/newsletter.html
- Platzhalter werden ersetzt: title, content (Items mit Bildern/Links), unsubscribeLink (pro Empfänger), year, baseURL
- Fallback wenn kein Template: inline HTML

## TODO: Rückläufer (Bounces) (2026-11-16)

- Extra Mailbox für Bounce-Mails einrichten (z.B. bounce@domain), Rückläufer landen dort
- Mailbox regelmäßig per IMAP/POP3 checken (z.B. node-imap oder mailparser)
- Bounce-Mail parsen: Newsletter-ID + Fehlercode auslesen
- Empfänger mit harten Bounces (550 etc.) automatisch aus newsletter_recipients.json entfernen oder als "bounced" markieren
- Übersicht im Backend: welcher Newsletter, welcher Empfänger, welcher Fehlercode
- Noch nicht wichtig – nur notiert

## Versand-Modal mit Fortschrittsbalken (2026-11-16)

- Klick auf "Newsletter versenden" öffnet jetzt ein Modal (kein confirm/alert mehr im Send-Flow)
- Modal zeigt Übersicht: "Die Mail geht an X Empfänger" + ausgewählte Gruppen (oder "Alle Empfänger")
- Danach Fortschrittsbalken + Statustext (pollt alle 500 ms)
- Backend: Job-Store in router.js (`const sendJobs = {}`), POST /api/sendNewsletter antwortet sofort mit `{status:'success', jobId, total, groups}` und sendet asynchron weiter
- Neuer Route: GET /api/sendNewsletterStatus/:jobId → `{status:'success', job:{total, sent, failed, done, msg, startedAt, groups}}`
- Pro Empfänger wird sent++ bzw. failed++ gezählt; bei done=true wird "Fertig: X gesendet, Y fehlgeschlagen" angezeigt + Schließen-Button
- ajax.js: `sendNewsletter(id, groups)` + `getSendNewsletterStatus(jobId)`
- Newsletter.js: `openSendModal(nl, selectedGroups)` (Modal aus ../modal/modal.js), Polling per setInterval, onClose räumt Timer auf
- Neue lang-Phrases: sendOverviewLine ({count}), sendOverviewGroups ({groups}), sendOverviewAll, sendingProgress, sendError, closeModal
- CSS: .send-overview, .send-progress-wrap, .send-progress-bar (accent-color), .send-progress-text in public/backend/assets/css/styles.css
- Getestet lokal mit Fake-SMTP (127.0.0.1:2525): Job läuft durch, sent zählt hoch, done=true; settings.json danach wiederhergestellt, Test-Artefakte (.eml/Archiv) gelöscht
- Verbleibende alert()-Aufrufe in Newsletter.js nur noch bei Empfänger-hinzufügen (ungültige Mail / Dublette) – bewusst so gelassen

## EditImage-Modal: Auto-Save + Rahmen-Feedback (2026-11-16)

- ModalEditImage speichert Eingaben jetzt per Debounce (1s) automatisch (Titel, Beschreibung, Alt-Name, Tags, Wasserzeichen, Datei-Upload)
- Rahmen des Modals (.modal.modal-edit-image-box): rot (--secondary-color) = geändert/ungespeichert, gelb (--warning-color) = Speichern läuft, dunkelblau (--dark-color) = gespeichert
- "Speichern"-Button bleibt: speichert sofort (doSave) und schließt das Modal
- Modal hat 20px mehr padding-top (Close-Button überschneidet keine Eingabefelder mehr)
- doSave() überträgt chDate + Übersetzungsfelder (title_en etc.) in die FormData vor dem POST /api/updateMedia

## EditImage-Modal: kein Speichern-Button, Refresh nach Schließen (2026-11-16)

- Speichern-Button und validate() entfernt — Auto-Save per Debounce (1s) reicht
- Modal({onClose}) ruft beim Schließen (X/Backdrop) bei ungespeicherten Änderungen sofort doSave() auf (Flush) und dann onSaved() -> Media.js rendert Übersicht via viewMedia() neu, Änderung sofort sichtbar
- hasUnsavedChanges-Flag: true bei onChanged, false nach erfolgreichem Save; bei Fehler bleibt dirty/rot

## EditWatermark-Modal: gleiche Änderungen wie EditImage (2026-11-16)

- Auto-Save per Debounce (1s) für Titel, Beschreibung, Tiling, Größe (Range), Position (Select), Datei-Upload -> POST /api/updateWatermark
- Rahmen-Feedback am .modal.modal-edit-watermark-box: rot (dirty) = geändert, gelb (saving) = speichert, dunkelblau = gespeichert
- Kein Speichern-Button mehr; Modal({onClose}) flusht pending Save und ruft onSaved() -> WatermarkInOverview onEdited() rendert Übersicht neu
- EditWatermark.css: padding-top +20px, border-color-Transition, .dirty/.saving

## Wasserzeichen: View-Wechsel + Karten-Klick (2026-11-16)

- Watermarks.js: onEdited() wechselt nicht mehr nach viewMedia(), sondern rendert die Wasserzeichen-Übersicht neu (containerOverview.remove() + overview()); viewMedia-Import entfernt
- WatermarkInOverview.js: Klick auf die gesamte Karte toggelt 'open' (wie bei ImageInOverview); Titel/Indikator ohne eigene Listener; cursor:pointer auf .card-image in WatermarkInOverview.css

## Checkbox-Bugfix (2026-11-16)

- CompCheckbox: elChecker bekam beim Init mit value=true nicht die Klasse 'checked' -> Checkbox sah off aus, obwohl Wert true war (betraf u.a. Tiling im EditWatermark-Modal)
- Fix in Checkbox.js: cssClassName: 'checker transit' + (value ? ' checked' : '')

## Wasserzeichen-Picker im EditImage-Modal (2026-11-16)

- Statt CompSelect: aufklappbarer Bereich (renderWatermarkPicker in EditImage.js) mit Karten pro Wasserzeichen (kleinstes resized Thumb via /api/getImg/watermarks/, Titel, Position/Größe/Tiling)
- Auswahl hebt Karte hervor (.wm-card.selected), Header zeigt aktuelles Wasserzeichen bzw. "Kein Wasserzeichen"
- Button "Kein Wasserzeichen" setzt watermark='' (statt bisher 0)
- Auswahl ruft onChanged() -> Auto-Save per Debounce speichert das Bild sofort mit neuer watermark-ID
- CSS: .wm-picker-* und .wm-card* in EditImage.css; CompSelect-Import entfernt

## Wasserzeichen-Thumb in Bildkarte (2026-11-16)

- ImageInOverview.js: wenn image.watermark gesetzt, lädt die Karte per ajax.loadWatermarkOverview() das Wasserzeichen und zeigt in der aufgeklappten Karte (.visibleInOpen) ein Thumb (kleinste resized-Datei via /api/getImg/watermarks/) + "Wasserzeichen: <Titel>"
- CSS: .card-watermark-thumb (40px hoch) und .card-watermark-title in ImageInOverview.css

---

## HTTPS-Analyse (2026-11-17, nur Analyse – keine Änderungen am Code)

### Ist-Zustand
- `cmsServer.js`: reiner HTTP-Express-Server, `server.listen(settings.get('port'))` (Port 8654 aus settings.json). Kein TLS, keine Zertifikate.
- `cmsServer.js:47`: Browser wird mit `http://localhost:8654/backend` geöffnet (Zeile 46 auskommentiert).
- `settings.json`: `"baseURL": "http://localhost:8654"` – wird in `router.js` (Newsletter-Mails: Abmeldelink, Bild-URLs, `{{baseURL}}`) für absolute Links verwendet.
- Frontend + Backend-Backend rufen APIs ausschließlich über **relative** Pfade (`/api/...`) – damit bereits protokoll-agnostisch.
- Auth: JWT per `Authorization: Bearer`-Header (kein Cookie) → keine Cookie/Secure-Flags nötig.
- `ShowFE.js` öffnet Frontend über relativen Pfad – protokoll-agnostisch.
- Gemischte Inhalte: Bilder laufen über `/api/getImg/...` (relativ) → kein Mixed-Content-Problem.

### Was für HTTPS nötig ist
1. **Zertifikate besorgen**
   - Produktion (öffentliche Domain): Let's Encrypt (certbot / Caddy-Automatic / acme.sh); DNS-A-Record auf den Server, Ports 80/443 offen.
   - Lokal: `mkcert` (lokale CA, Zertifikat für `localhost` / `127.0.0.1`).
2. **Variante A (empfohlen Produktion): TLS am Reverse Proxy** – nginx/Caddy/Apache terminieren TLS und proxen auf `127.0.0.1:8654`. Dann `app.set('trust proxy', true)` in cmsServer.js und `baseURL` in settings.json auf `https://<domain>` ändern. Keine weiteren Code-Änderungen nötig, da alle App-URLs relativ sind.
3. **Variante B: TLS direkt in Node** – in settings.json z.B. `tls: {enabled, key, cert, port}` ergänzen; cmsServer.js: `https.createServer({key, cert}, server).listen(...)` statt `server.listen(...)`; `opn()`-URL auf https umstellen (Protokoll aus Settings ableiten); optional HTTP→HTTPS-Redirect auf Port 80.
4. **settings.json**: `baseURL` auf `https://...` ändern (Newsletter-Links in router.js lesen das zentral aus den Settings).
5. **cmsServer.js**: `opn('http://localhost:...')` → https, wenn TLS aktiv.
6. **Firewall/Ports**: 443 (bzw. lokaler Dev-Port wie 8443) freigeben; 443 unter Windows braucht erhöhte Rechte.
7. **Optional**: HSTS-Header, sobald stabil.

### Sicherheitshinweis
- Aktuell laufen JWT-Token und Login-Passwort im Klartext über HTTP im Netz. settings.json enthält außerdem Klartext-Secrets (SMTP-Passwort, LLM-API-Key) – HTTPS ist also dringend sinnvoll; Secrets sollten langfristig aus dem Repo/JSON ausgelagert werden (z.B. .env, gitignored).

---

## 2026-11-17 – readme.md: credentials.json dokumentiert

- Prominenter Abschnitt "WICHTIG: credentials.json anlegen" direkt nach der Einleitung in readme.md ergänzt (Struktur: passwordHash/salt/algorithm/iterations/hashAlgorithm/chDate/jwtSecret/tokenVersion; jwtSecret wird beim ersten Start auto-generiert, Passwort via POST /api/savePassword).
- User löscht das Repo komplett, trägt credentials.json in .gitignore ein, erstellt neues Repo und rotiert Keys selbst. .gitignore wurde vom Agenten NICHT geändert.

---

## 2026-11-17 – settings.json wird beim Start geprüft und ggf. interaktiv angelegt

- settings.js umgebaut: statischer JSON-Import entfernt (crashte bei fehlender Datei), dynamisches Laden via `init()`; existiert settings.json nicht, wird sie mit kompletter Default-Struktur angelegt und per readline-Prompter abgefragt (Port, baseURL, Theme aus themes/-Dir, adminEmail, senderName, replyTo, smtp*, llm.apiKey). Prompter puffert line-Events (funktioniert auch mit Pipe).
- cmsServer.js: `settings.init()` vor `manageContents.init()` in die Startkette gehängt. Alle settings.get()-Aufrufe liegen in Funktionen, kein Top-Level-Zugriff.
- .gitignore enthält jetzt credentials.json (Z.38) und settings.json (Z.39) – User hat Repo neu aufgesetzt.
- Getestet: (a) ohne settings.json -> Prompt läuft durch, Datei wird mit Eingaben geschrieben, Server startet; (b) mit settings.json -> "settings.json geladen", Datei unverändert.
- readme.md: Hinweis auf settings.json-Auto-Setup ergänzt.

---

## 2026-11-17 – Erststart: Passwort-Vergabe als Component + passwordSet in checkAuth + Login-Input-Breite

- router.js: GET /api/checkAuth liefert jetzt {authenticated, passwordSet} (über checkHasPassword()). savePassword bleibt öffentlich nur solange kein Passwort gesetzt.
- Backend-Frontend: index.js übergibt passwordSet an viewLogin; views/Login.js rendert bei passwordSet===false die neue Component components/SetPassword/SetPassword.js ( zwei Passwortfelder + Match-Anzeige + savePassword + Auto-Login danach, onSuccess startet Backend-Init). Neue Phrases setPasswordTitle/setPasswordInfo in lang.js.
- login.css: .login-container .container-input ist jetzt flex-direction:column – vorher fraß die Legend (flex-shrink:0, width:100%) die ganze Flex-Zeile, deshalb war das Passwortfeld winzig.
- Getestet per curl gegen laufendem Server: leere credentials.json-Vorlage -> checkAuth {passwordSet:false}; POST /api/savePassword ohne Auth -> success; danach checkAuth {passwordSet:true}; erneutes savePassword ohne Auth -> 401; login mit neuem Passwort -> JWT. credentials.json danach auf leere Vorlage zurückgesetzt. node --check auf allen geänderten JS-Dateien OK. Browser-UI selbst nicht headless getestet.

---

## 2026-11-17 – HTTPS/TLS direkt im Node-Server (lokal + Server)

- settings.js/settings.json: neuer Block `tls {enabled, key, cert, port, redirectPort}` + `trustProxy`. Beim interaktiven Erststart wird TLS abgefragt (j/n, Key/Cert-Pfade, HTTPS-Port, Redirect-Port, trustProxy); baseURL-Default leitet sich aus Protokoll+Port ab. Prompter reagiert auf rl 'close' (offene Fragen fallen auf Default zurück – Pipe-Test hing sonst).
- cmsServer.js: `startServers()` – bei tls.enabled: https.createServer({key,cert}) auf tls.port + optional HTTP-Redirector (301 auf https, Port aus tls.redirectPort); sonst HTTP auf port wie bisher. Browser-URL kommt aus baseURL. trustProxy -> server.set('trust proxy', true). Zertifikate nicht lesbar -> lauter Fehler, kein Silent-HTTP-Fallback.
- .gitignore: `certs/` ergänzt (Private Keys). readme.md: Abschnitt "HTTPS / TLS" (mkcert lokal, Let's Encrypt Produktion, redirectPort, trustProxy, baseURL).
- Getestet: (A) TLS an, self-signed cert in certs/, port 8443 + redirect 8080 -> https://localhost:8443/api/checkAuth OK, SPA 200, Backend 200, http://localhost:8080 -> 301 https://localhost:8443/...; (B) tls.enabled=false -> HTTP 8654 OK; (C) interaktiver Erststart mit j/8443/8080 -> settings.json mit tls.enabled=true, baseURL https://localhost:8443, Server startet sofort mit HTTPS+Redirect. settings.json/credentials.json nach Tests wiederhergestellt; Testserver beendet, Ports frei.

---

## 2026-11-17 – lokales HTTPS-Zertifikat via mkcert ausgestellt

- mkcert v1.4.4 von GitHub geladen (/tmp/mkcert.exe), `mkcert -install` -> lokale CA im Windows-Benutzer-Truststore (certutil -user Root, sichtbar via certutil -user -store Root). CA liegt in %LOCALAPPDATA%\mkcert\rootCA.pem.
- Zertifikat ausgestellt: certs/cert.pem + certs/key.pem (gitignored via certs/) für localhost, 127.0.0.1, ::1, gültig bis Feb 2029, SAN gesetzt.
- Verifiziert: Server mit tls.enabled=true auf 8443 -> openssl s_client -CAfile rootCA.pem: "Verify return code: 0 (ok)"; curl --ssl-no-revoke liefert API-JSON. Hinweis: Windows-curl (Schannel) meldet ohne --ssl-no-revoke CERT_TRUST_REVOCATION_STATUS_UNKNOWN (lokale CA ohne CRL) – Browser (Chrome/Edge) soft-failen das und vertrauen der CA. Firefox braucht die CA manuell (eigener Store).
- Nutzung: settings.json tls.enabled=true, tls.port 8443 (443 braucht Admin), redirectPort 8080, baseURL https://localhost:8443. Auf dem Server: Let's Encrypt (certbot) mit eigener Domain, dann tls.port 443, redirectPort 80, baseURL https://<domain>.
- Testserver beendet, settings.json wiederhergestellt (tls.enabled=false). Der laufende User-Server auf Port 8654 (PID 8140) wurde nicht angefasst.

---

## 2026-11-17 – Firefox vertraut mkcert-CA nicht (eigener NSS-Store)

- Ursache: Zertifikat ist NICHT selbstsigniert (issuer = mkcert development CA), Firefox nutzt aber nicht den Windows-Store, sondern eigene NSS-DB.
- Fix: user_pref("security.enterprise_roots.enabled", true) in user.js des aktiven Profils (Profiles/ckauggfb.default-release) geschrieben -> Firefox vertraut nach NEUSTART dem Windows-Store (dort liegt die mkcert-CA via certutil -user Root). Alternative ohne Pref: GUI Settings -> Privacy & Security -> Certificates -> Authorities -> Import %LOCALAPPDATA%\mkcert\rootCA.pem (wirkt sofort, ohne Neustart).
- Firefox läuft aktuell (mehrere Prozesse) – wurde nicht neu gestartet.

---

## 2026-11-17 – LLM-Warnhinweis entfernt

- Problem: ohne llm.apiKey erschien im Backend der Hinweis "Kein KI-Anbieter konfiguriert – bitte..." (Phrase llmNotConfigured in TranslationButtons.js).
- Änderung: TranslationButtons.addTranslationButtons rendert bei !llmOk jetzt gar nichts mehr (return null vor dem wrap-create, kein Hinweis, leere wrap bleibt nicht im DOM). Phrase llmNotConfigured aus lang.js entfernt (keine Referenzen mehr). .translation-hint-CSS bleibt (wird im Modal für translateHint noch genutzt).
- readme.md: neuer Abschnitt "KI-Features (Übersetzung & Rechtschreibprüfung)" – Buttons erscheinen nur mit llm.apiKey (settings.json bzw. Backend → Einstellungen → AI); ohne Key kein Hinweis.
- node --check OK; keine weiteren LLM-Warnmeldungen im Frontend gefunden (translate/spellcheck setzten bei Fehler nur den Status rot). Browser-UI nicht headless getestet.

---

## 2026-11-17 – Favicon-Upload in den Einstellungen (theme-sicher)

- Neuer Endpunkt POST /api/saveFavicon (auth-geschützt): formidable -> contents/tmp, Jimp.read -> cover({w:32,h:32}) -> write public/favicon.png, Temp-File löschen. router.js importiert jetzt {Jimp} from 'jimp'.
- Kanonischer Pfad public/favicon.png (überlebt Theme-Wechsel, da themes.load() nur public/theme leert). themes/default/index.html, themes/juliareyelt/index.html und public/backend/index.html referenzieren jetzt href="/favicon.png". Default public/favicon.png (32x32 PNG) aus public/backend/assets/img/favicon.png (256x256) generiert – die Theme-favicon.png sind leere Platzhalter.
- Frontend: Settings.js sección CMS um Favicon-Block ergänzt (InputFile-Component key='favicon', onChange -> ajax.saveFavicon, Feedback + Preview mit Cache-Busting); ajax.saveFavicon; lang.js Phrases favicon/faviconHint/faviconUpload/faviconSaved/faviconError.
- Getestet (Testserver Port 8899, Token aus jwtSecret selbst signiert – credentials.json nicht angefasst): saveFavicon ohne Auth -> 401; mit Auth 100x50-JPG -> success, public/favicon.png danach 32x32 image/png; GET /favicon.png -> 200 image/png; / und /backend/ liefern icon href="/favicon.png"; Theme-Wechsel auf default + Restart -> /favicon.png weiterhin 200, Favicon intakt. Danach settings.json byte-identisch zurück (User-Stand mit tls.enabled=true), favicon.png auf Default, public/theme wieder juliareyelt, Testserver beendet.
- User-Server läuft unberührt (zuletzt PID 15056 auf 8443/8654).

---

## 2026-11-17 – Favicon-Upload: JSON.parse-Fehler gefixt

- Ursache der Meldung "Fehler beim Speichern des Favicons. SyntaxError: JSON.parse...": der laufende Server kannte POST /api/saveFavicon noch nicht (Start vor dem Feature) – unbekannte /api-Routen fielen bisher auf HTML (SPA-Fallback/Express-404) durch, res.json() im Frontend warf. Lösung: Server neu starten.
- Härtung: router.js hat jetzt am Ende einen JSON-404-Handler für unbekannte /api-Routen ("Unbekannter API-Endpunkt: ..."). ajax.js: parseJsonSafe (res.text -> try JSON.parse -> sonst {status:'err', msg:'Ungültige Server-Antwort (HTTP ...)'}) für uploadFile + saveFavicon.
- Getestet (Testserver 8899, frische credentials zwischendurch, danach byte-identisch zurück): POST /api/gibtsnicht mit Auth -> HTTP 404 application/json; ohne Auth -> 401 JSON; saveFavicon ohne Datei -> 400 JSON; mit 100x50-jpg -> success, favicon 32x32 PNG; checkAuth ok. settings.json/credentials.json/public/favicon.png wieder auf User-Stand, Testserver beendet.

---

## 2026-11-17 – Frontend: alle Inhaltstypen + Bilder als Canvas mit Wasserzeichen

- Content.js (beide Themes identisch, public/theme synchronisiert): renderImage rendert jetzt <canvas> in Bildgröße (größte resized-Stufe), zeichnet das Bild ein und – falls dem Medium ein Wasserzeichen zugewiesen ist – das Wasserzeichen darüber: Größe = size% der Canvasbreite, Position via Lookup WM_POSITIONS (topLeft/topRight/bottomLeft/bottomRight/center, 2% Rand), Deckkraft opacity/100, BlendMode via BLEND_MODES-Lookup, tiling=true zeichnet das WM gekachelt über die ganze Canvas. Passende WM-Resize-Stufe via pickWatermarkFile (kleinste >= Zielbreite, sonst Original).
- Neu public: GET /api/watermarkMetaData/:id (aus manageContents.watermarks, 404 JSON bei unbekannt) + Middleware-Freigabe; Bilder über bestehendes /api/getImg/watermarks/<file>.
- Slideshow ist jetzt echter Slider (Stage + ‹/› + Zähler, ein Canvasbild zur Zeit). Gallery-Layout per Lookup GALLERY_LAYOUTS (equal->gallery-layout-grid-equal etc., vorher gab es keine CSS-Klasse für layout:"equal"). Titel/Content werden je Typ sauber gerendert (h2 nur wenn Titel vorhanden).
- CSS (beide Themes + public/theme): canvas.content-image (max-width 100%, height auto), Grid-Zellen mit height:auto (Seitenverhältnis bleibt), Slideshow-Styles.
- Getestet (Testserver 8899, settings danach byte-identisch zurück): watermarkMetaData public OK + 404 JSON, getImg/watermarks 200 image/png, getImgMetaData/media liefert watermark-id, getImg/media 200, /api/content/<id> OK, neue Content.js wird ausgeliefert, GET / 200. Canvas-Zeichnung selbst nur im Browser prüfbar (headless nicht testbar).

---

## 2026-11-17 – Server-Start öffnet automatisch die passende HTTPS-URL

- cmsServer.js: openBrowser() nutzt neue browserBase(): baseURL aus settings hat Vorrang, aber Protokoll wird auf das tatsächliche (tls.enabled -> https) gezwungen und bei localhost/127.0.0.1/[::1] wird der Port auf den Listen-Port (tls.port bzw. port) korrigiert. Loggt "Öffne <url>"; opn(...).catch(()=>{}) damit headless kein Crash.
- Getestet: TLS an + stale baseURL http://localhost:8654 + tls.port 8444 -> "Öffne https://localhost:8444/backend", HTTPS 200; TLS aus -> http://localhost:8899/backend; TLS an + baseURL http://example.com -> https://example.com/backend. settings.json danach byte-identisch auf User-Stand.

---

## 2026-11-17 – Routing-Bug: Seiten mit Sonderzeichen im Slug nicht erreichbar (textImage*-Elemente "unsichtbar")

- Ursache: findPage verglich location.pathname (percent-encoded, z. B. /die%20zweite%20seite) mit rohem slug ("die zweite seite") -> kein Match -> Root-Fallback. Alle textImage*-Items lagen auf solchen Seiten.
- Fix router.js (beide Themes + public/theme): pageURL kodiert Segmente mit encodeURIComponent, findPage dekodiert per decodeURIComponent (try/catch). Backend ShowFE.js (Vorschau-Link) kodiert ebenfalls.
- Verifiziert per jsdom+esbuild-Bundle gegen Testserver: /die%20zweite%20seite rendert jetzt "Die Seite zwo" mit slideshow + textImageLeft (Row mit Text/Media-Spalte); textImageRight und textImageBottom (Test-Item) rendern ebenfalls. Canvas-Prüfung: Bild wird gezeichnet, Wasserzeichen dazu – tiling:true gekachelt (25x bei 600x400/120x80), tiling:false einmalig bottomRight 120x80 (20% Breite). Ohne WM nur 1 draw.
- Test-Artefakte entfernt (structure.json + settings.json byte-identisch zurück, testbottom_0.json gelöscht, Testserver beendet).

---

## 2026-11-17 – Galerie-Zeilenhöhe + Slideshow bei textImage left/right mit mehreren Bildern

- Backend Content.js: typeFields.gallery um 'rowHeight' ergänzt; neues Nummernfeld (60–800 px, Default 160) speichert data.rowHeight. lang.js: Phrases rowHeight/rowHeightHint.
- Frontend Content.js (beide Themes + public/theme): renderCustomGallery nutzt item.rowHeight für gridAutoRows (Default 160px); equal Layout setzt gridAutoRows ebenso (renderImages returnt jetzt wrap). textImageLeft/Right: bei >1 Bild renderSlideshow in der Media-Spalte, sonst einzelnes Bild.
- Verifiziert per jsdom: Galerie mit rowHeight=300 -> gridAutoRows=300px; textImageLeft mit 4 Bildern -> .content-media enthält .slideshow (stage 1 canvas, controls). Testdaten danach byte-identisch zurück (structure.json, mwf1tlo8_0.json, settings.json), Testserver aus.

---

## 2026-11-17 – Rasterzellen: Bilder füllen die Zelle wie background-size:cover

- Content.js (beide Themes + public/theme): renderImage hat neuen cover-Modus – Canvas bekommt die Zellgröße (parent.clientWidth/Height), Bild wird mit s=max(cw/iw, ch/ih) zentriert skaliert und gecroppt gezeichnet; Neuzeichnen bei ResizeObserver/ rAF. Wasserzeichen wird relativ zur sichtbaren Zell-Canvas gezeichnet. cover=true in renderCustomGallery-Zellen und bei Galerie-Layouts mit fester Zeilenhöhe (rowHeight).
- CSS (beide Themes + public/theme): .gallery-custom-cell/.content-images position:relative; canvas.content-image.cover absolute inset:0 100%/100%.
- Verifiziert per jsdom (Zelle 300x300, Bild 600x400): canvas 300x300, drawImage(img, -75, 0, 450, 300) = Cover-Crop; Wasserzeichen bottomRight korrekt (234,254,60x40 bei size 20% + 2% Rand). structure/settings danach byte-identisch zurück, Testserver aus.

---

## 2026-11-17 – TEMPLATE.md als Theme-Vorlage (aktives Theme juliareyelt)

- themes/juliareyelt/TEMPLATE.md angelegt: Pflicht-Dateistruktur, Boot-Ablauf, index.html-Gerüst, API-Verträge (window.jule, /api/structure, /api/content/:id, getImg, getImgMetaData, watermarkMetaData), router-Exporte, Component-Signaturen, Content-Typen + Canvas/Wasserzeichen/Slideshow/Galerie-Klassen, newsletter-Platzhalter, CSS-Pflicht (:root-Variablen, Klassen-Kontrakt), [TODO]-Stellen fürs Ausfüllen und eigener Abschnitt "Immer benötigt – bitte NICHT ändern" (Script-Pfade, DOM-Skelett, /favicon.png, window.jule, API-Pfade, Exporte, Signaturen, Theme-Wechsel-Mechanismus).
- themes.js: TEMPLATE.md wird beim Kopieren nach public/theme ausgelassen (getestet: GET /theme/TEMPLATE.md -> 404, index.html da). readme.md Themes-Abschnitt verweist auf die Vorlage.

---

## 2026-11-17 – Theme-Wechsel live + responsive + keine externen Ressourcen

- router.js selectTheme: nach settings.set sofort themes.load() -> public/theme neu kopiert, kein Restart. cmsServer.js: express.static setHeaders -> Cache-Control: no-cache für /theme/ und /cms/.
- Externe Ressourcen entfernt: Font-@import (gfonts.jwwb.nl) ersetzt durch lokal gehostete woff2 (Quicksand 400/500/700, Pacifico 400 in themes/juliareyelt/assets/fonts/ + @font-face in styles.css); pdf.js 3.11.174 lokal in public/cms/plugins/ (pdf.min.js, pdf.worker.min.js), Content.js lädt '/cms/plugins/...' (beide Themes + public/theme). Verbleibende http-Strings in pdf.min.js sind nur Lizenz-Header.
- Responsive: Media-Queries (900px: Layout/ aside / content-row stapeln; 600px: Font, nav wrap, gallery rows 120px) in beiden Theme-styles.css + public/theme.
- Getestet: selectTheme default<->juliareyelt am selben Server-PID ohne Restart (GET / wechselt <title>), fonts/pdf lokal 200, Cache-Control no-cache auf /theme/assets, jsdom-Runtime-Check: EXTERNE REQUESTS keine. settings/credentials danach byte-identisch zurück, public/theme wieder juliareyelt (ohne TEMPLATE.md), Testserver aus.
- TEMPLATE.md Abschnitt 10 (Gestaltungs-Regeln: keine externen Ressourcen, responsive) + readme Themes-Hinweis ergänzt.

---

## 2026-11-20 – Neubau JuleCMS FSE (Full Site Editing) gestartet

### Was gebaut wurde
Neues Projekt im Root (legacy/ unverändert). Architektur:

- **server.js**: HTTPS erzwungen (auto self-signed via node-forge in certs/), HTTP→HTTPS Redirect auf Port 8080
- **Routing**: `GET /slug` → SSG-Cache `public/cache/slug.html`; `GET /slug?edit=true` → Editor-Shell aus Theme; `/en/...` → `public/cache/en/...`
- **SSG (lib/ssg.js)**: Debounced (ssgDebounceMs, default 5000), nur dirty Seiten, alle Sprachen, Status via `/api/ssgStatus` (Polling alle 2s im Editor → gelbe Statusleiste)
- **Datenmodell**: Wie Legacy – separate Item-Dateien in contents/items/, Seite referenziert IDs. Container-Blöcke (columns/accordion) haben `children: [itemIDs]`
- **14 Block-Typen** (lib/blocks.js): text, heading, image, textImageLeft/Right/Bottom, gallery, slideshow, divider, columns, accordion, contactForm, newsletter, fileDownload + default
- **Editor (themes/default/assets/js/)**: editor.js → checkAuth → Login-Modal → boot → renderEditorPage. Blöcke mit Hover-Toolbar (⠿⧉✕), "+"-Inserter, contenteditable mit Markdown, debounced save (rot=editing/gelb=saving/weg=saved)
- **Floating-Toolbar**: 5 SVG-Icons (structure, media, watermarks, newsletters, settings) + Render-All → Modals in views/
- **Auth**: JWT HS256 in localStorage (kein Cookie!), PBKDF2-SHA256 100k Iterationen, credentials.json, loginValidityDays=3, tokenVersion für Logout
- **Login-Flow**: Footer "Admin"-Link → `?edit=true` → checkAuth → falls nicht auth: Passwort-Modal (auch mit JWT zur Bestätigung = "zwei Schritte")
- **be/admin.html**: Versteckte Seite für showAdminLink + Theme-Wechsel (noindex)
- **Lokalisierung**: de (kein Präfix) + en (/en/-Präfix), SSG generiert separate HTML pro Sprache
- **LLM**: Aus Legacy übernommen (5 Provider)

### Getestet (alles OK)
- Server startet, self-signed Cert generiert, SSG rendert root in de+en
- savePassword → login → JWT funktioniert
- Seite anlegen → Block erstellen → Block speichern (Markdown) → SSG debounced → `/testseite` liefert statisches HTML mit gerendertem Markdown (`<strong>`, `<em>`, `<a>`)
- `/en/testseite` liefert englische Version
- `?edit=true` lädt editor.js
- Geschützte APIs ohne Token → 401, mit Token → OK
- HTTP 8080 → 301 redirect auf HTTPS 8443
- Alle JS-Dateien syntax-geprüft (node --check)

### Offene Punkte / TODO
- [ ] Wasserzeichen serverseitig in Resize-Bilder brennen (aktuell nur Metadaten)
- [ ] Newsletter-Versand (nodemailer) – Endpunkte sind Stubs
- [ ] Drag & Drop im Editor (moveItem) – API existiert, UI-Handler rudimentär
- [ ] Container-Blöcke (columns/accordion) im SSG-Renderer rendern Kinder rekursiv (aktuell nur Platzhalter)
- [ ] Mehrsprachige Inhalte (title_en etc.) im Editor bearbeiten
- [ ] Theme-Wechsel zur Laufzeit (selectTheme) triggert SSG, aber Editor lädt Theme-CSS statisch
- [ ] 404-Fallback: wenn Cache-Eintrag fehlt, wird Theme index.html geliefert (clientseitiges 404-Rendering fehlt noch)
