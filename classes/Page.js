'use strict';

import helpers from '../lib/helpers.js';

// Page: Eine Seite mit Metadaten, Kindern und Block-Referenzen (IDs)
class Page {
    constructor({
        id = null,
        title = '',
        slug = '',
        visible = true,
        menuVisible = true,
        password = null,
        content = [],          // Array von Item-IDs (flache Liste, wie Legacy)
        children = [],         // Array von Page-IDs
        description = '',
        previewImage = '',
        metaTitle = '',
        metaDescription = '',
        metaKeywords = [],
        ogTitle = '',
        ogDescription = '',
        ogImage = '',
        system = null,          // Funktionsseite: '404' | 'subscribe' | 'unsubscribe' (feste Route, nicht im Menü)
        footer = false,         // Footer-Seite: erscheint im Footer-Menü (Reihenfolge siehe structure.json → footerPages)
        crDate = null,
        chDate = null,
    } = {}) {
        Object.assign(this, {
            title, slug, visible, menuVisible, password,
            content, children, description, previewImage,
            metaTitle, metaDescription, metaKeywords,
            ogTitle, ogDescription, ogImage, footer,
        });
        if (system) this.system = system;
        this.id = id || helpers.createID();
        this.crDate = crDate || Date.now();
        this.chDate = chDate || Date.now();
    }
}

export default Page;
