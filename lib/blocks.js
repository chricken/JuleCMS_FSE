'use strict';

// Zentrale Definition aller Block-Typen – wird serverseitig (SSG) und clientseitig (Editor) verwendet.
// Lookup-Table: type → {label, icon, isContainer, defaultSettings, fields}

export const BLOCK_TYPES = {
    text: {
        label: {de: 'Text', en: 'Text'},
        icon: 'text',
        isContainer: false,
        fields: ['title', 'content', 'links', 'tags'],
        defaultSettings: {},
    },
    heading: {
        label: {de: 'Überschrift', en: 'Heading'},
        icon: 'heading',
        isContainer: false,
        fields: ['title', 'content'],
        defaultSettings: {level: 2},
    },
    textImageLeft: {
        label: {de: 'Text mit Bild links', en: 'Text with image left'},
        icon: 'textImageLeft',
        isContainer: false,
        fields: ['title', 'content', 'images', 'links', 'tags'],
        defaultSettings: {slideshow: true, columns: 2},
    },
    textImageRight: {
        label: {de: 'Text mit Bild rechts', en: 'Text with image right'},
        icon: 'textImageRight',
        isContainer: false,
        fields: ['title', 'content', 'images', 'links', 'tags'],
        defaultSettings: {slideshow: true, columns: 2},
    },
    textImageBottom: {
        label: {de: 'Text mit Bild unten', en: 'Text with image bottom'},
        icon: 'textImageBottom',
        isContainer: false,
        fields: ['title', 'content', 'images', 'links', 'tags'],
        defaultSettings: {slideshow: true, columns: 3},
    },
    gallery: {
        label: {de: 'Galerie', en: 'Gallery'},
        icon: 'gallery',
        isContainer: false,
        fields: ['title', 'images', 'template', 'columns', 'rowHeight', 'cells', 'tags'],
        defaultSettings: {template: 'equal', columns: 3, rowHeight: 200},
    },
    divider: {
        label: {de: 'Trennlinie', en: 'Divider'},
        icon: 'divider',
        isContainer: false,
        fields: ['title'],
        defaultSettings: {style: 'line'},
    },
    columns: {
        label: {de: 'Spalten', en: 'Columns'},
        icon: 'columns',
        isContainer: true,
        fields: ['title', 'children'],
        defaultSettings: {count: 2, gap: 16},
    },
    accordion: {
        label: {de: 'Akkordeon', en: 'Accordion'},
        icon: 'accordion',
        isContainer: true,
        fields: ['title', 'children'],
        defaultSettings: {allowMultiple: false},
    },
    contactForm: {
        label: {de: 'Kontaktformular', en: 'Contact form'},
        icon: 'contactForm',
        isContainer: false,
        fields: ['title', 'content'],
        defaultSettings: {},
    },
    fileDownload: {
        label: {de: 'Datei-Download', en: 'File download'},
        icon: 'fileDownload',
        isContainer: false,
        fields: ['title', 'content', 'file'],
        defaultSettings: {},
    },
    linkCard: {
        label: {de: 'Link-Karte', en: 'Link card'},
        icon: 'linkCard',
        isContainer: false,
        fields: ['title', 'linkUrl', 'images', 'tags'],
        defaultSettings: {slideshow: false},
    },
};

export const BLOCK_TYPE_NAMES = Object.keys(BLOCK_TYPES);

export const isContainerType = (type) => !!(BLOCK_TYPES[type]?.isContainer);

// Erlaubte Kind-Block-Typen innerhalb von Spalten (columns).
// Serverseitig in manageContents.createItem/moveItem geprüft, clientseitig im Inserter gefiltert.
export const COLUMN_ALLOWED_TYPES = ['text', 'heading', 'textImageBottom', 'contactForm', 'fileDownload', 'linkCard'];

export const getBlockLabel = (type, lang = 'de') => BLOCK_TYPES[type]?.label?.[lang] || BLOCK_TYPES[type]?.label?.de || type;
