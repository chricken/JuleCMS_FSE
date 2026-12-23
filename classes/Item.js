'use strict';

import helpers from '../lib/helpers.js';

// Item: Ein Inhaltsblock. Typen siehe BLOCK_TYPES in lib/blocks.js (Server-seitig gespiegelt).
// Verschachtelte Blöcke (columns, accordion) speichern ihre Kinder als eigene Items,
// referenziert über das Feld `children` (Array von Item-IDs).
class Item {
    constructor({
        id = null,
        title = '',
        type = 'text',
        content = '',
        linkUrl = '',          // linkCard: Ziel-URL (intern /slug oder extern https://…)
        images = [],
        links = [],
        tags = [],
        children = [],         // für Container-Typen (accordion): Item-IDs
        cols = null,           // für columns: Array von Arrays (pro Spalte eigene Kinder-IDs)
        settings = {},         // typ-spezifische Einstellungen (z.B. columns: {count: 2}, accordion: {open: 0})
        layout = '',           // z.B. Galerie-Layout
        visible = true,
        crDate = null,
        chDate = null,
    } = {}) {
        Object.assign(this, {
            title, type, content, linkUrl, links, visible,
            images, tags, children, settings, layout,
        });
        if (cols !== null) this.cols = cols;
        this.id = id || helpers.createID();
        this.crDate = crDate || Date.now();
        this.chDate = chDate || Date.now();
    }
}

export default Item;
