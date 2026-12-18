Bekannte Einschränkungen / TODO

- Link-Element, um Seitenübersicht mit Seitenbildern zu erstellen
- Theming raus
- Social-Media (Instagram, Linkedin)
- Besucher-Log
- Spalte rechts wird nicht gefüllt.
- Keine Spalten, Galerie oder Akkordeon als Kind-Elemente
- Akkordeon überarbeiten
- Impressum, Datenschutz
- Newsletter-Versand (nodemailer) – Endpunkte teilweise Stubs
- Drag & Drop im Editor – API vorhanden, UI-Handler rudimentär
- 404-Seite: beim Init wird automatisch eine CMS-Seite `page404` (`is404: true`, `visible: false`, Kind von root) angelegt. Beim SSG wird sie als `public/cache/[lang/]404.html` geschrieben (nicht als Slug-Pfad). `server.js` liefert bei fehlendem Cache-Eintrag die `404.html` mit HTTP-Status 404. Im Structure-Modal mit „404“-Badge, nicht löschbar/verschiebbar (serverseitig geschützt). Im Editor bearbeitbar über `/404?edit=true`.
- Mehrsprachige Felder (title_en etc.) im Editor noch nicht direkt bearbeitbar
- Layout-Wechsel zur Laufzeit triggert SSG; Editor-Shell lädt das aktive Layout (`layouts/<layout>/index.html`)
- Alte Medien (vor WM-Feature) haben kein `full`-Feld → Lightbox nutzt größtes resized
