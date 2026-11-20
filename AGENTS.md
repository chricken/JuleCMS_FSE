# Overview

Das Projekt im Ordner Legacy soll mit Front Side Editing wie in Gutenberg (Wordpress Editor) funktionieren. Informationen zu dem Projekt findest Du in der LEGACY.md.
Der Inhalt des legacy-Ordners darf nicht geändert werden, das neue Projekt wird im aktuellen Ordner aufgebaut.

## Kommunikation
Es wird ein Webserver benötigt, der die Inhaltselemente managt wie in der Legacy-Version.

Die Kommunikation soll über https stattfinden (eigenes Zertifikat, wird später ersetzt) und erzwungen werden.

## Frontend
Die Webseite wird im aktuellen Theme ganz normal für jeden Benutzer angezeigt.

### Rendering
Wenn der Benutzer nicht angemeldet ist, sollen die Seiten als reines HTML geladen werden. Das soll die Performance und die SEO verbessern.

Das bedeutet, dass der Server Static Site Generation betreibt und die HTML-Seiten in einem Cache-Ordner bereitstellt, aus dem sie dann geladen werden.

#### Lokalisierung 
Der Webseitenbesucher soll vollständig die Sprachen umschalten können. 

Bei der Static Site Generation muss für jede Sprache eine eigene HTML-Seite erzeugt werden.

## Backend
Im Admin-Betrieb werden die Elemente live als Komponenten gerendert. 

Sie müssen hier genauso aussehen wie im Frontend, nur mit extra Bedienelementen zum Entfernen, Duplizieren und Verschieben, die erst bei Hover zu sehen sind.

Jede Änderung (Texteingabe, Bildauswahl, Metadaten, etc) wird direkt (mit debouncing) an den Server übergeben. Während der Änderung ist das Element mit einem roten Rahmen (css outline) umrahmt. Während des Speichervorganges wird der Rahmen gelb. Nach Bestätigung der Speicherung verschwindet der Rahmen.

#### Frontend-Elemente
Vor jedem Element und am Ende aller Elemente ist ein Icon zum Hinzufügen eines neuen Elementes. Zu den Inhaltstypen schaust Du im Legacy-Projekt und überträgst die Ideen in die neue Logik. Zusätzlich möchte ich ein Element "Spalten" und ein Element "Akkordeon".
Ein Klick auf das Element öffnet eine Auswahl, welches Element erzeugt werden soll.

Jedes Inhaltselement soll per drag n drop verschoben werden können.

Das Element zum Hinzufügen Taucht erst bei Hover auf.

Text-Elemente sollen einfache md-Syntax verstehen (Hervorhebung, Links, Listen). Kein RTE.

### Seiten-Einstellungen
Ein Floating-Element trägt Icons (die Icons erzeugst Du als SVG in Dateien), die jeweils ein Modal öffnen, um die folgenden allgemeinen Einstellungen vorzunehmen:

#### Seitenstruktur
Wie im Legacy der Pages View, aber ohne die Inhalte.
Hier können Seiten angelegt, verschoben, entfernt und geöffnet werden.

#### Media
Wie im Legacy

#### Wasserzeichen
Wie im Legacy

#### Newsletter
Wie im Legacy

#### Einstellungen
Wie im Legacy

###  Login
Im Footer befindet sich ein Link ("Admin"). Ein Klick darauf öffnet die Passwort-Eingabe.

Über JWT wird der Login gespeichert, die Passworteingabe wird dann übersprungen. Der Button muss aber dennoch gedrückt werden, um die Werkzeuge zu aktivieren.

Bei korrektem Passwort (oder JWT) werden die Bearbeitungswerkzeuge angezeigt (Components per Lazy Loading)

In der settings.json auf dem Server gibt es eine Einstellung showAdminLink, über den der Link deaktiviert werden kann.

Es gibt eine versteckte Seite (be/admin.html) mit Passworteingabe, auf der das Setting showAdminLink, um den admin-Button wieder anzuzeigen. Hier kann auch das Theme gesetzt werden, falls mit dem aktiven Theme etwas nicht stimmt.