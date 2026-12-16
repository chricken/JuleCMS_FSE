'use strict';

// Schriften-Verwaltung: scannt public/assets/fonts/<kategorie>/<schrift>/ und löst
// Font-IDs (z. B. "fliesstext/Nunito") zur Hauptdatei auf.
// Kategorien: fliesstext (Body/Menü/Bildunterschriften), titel (Überschriften/Seitentitel).

import {promises as fs} from 'fs';

const BASE = './public/assets/fonts';
export const FONT_CATEGORIES = ['fliesstext', 'titel'];
const FONT_EXT = /\.(woff2?|ttf|otf)$/i;

const cache = new Map(); // category -> [{id, title, file, category}]

// Dateiname → lesbarer Titel: "roboto-condensed" → "Roboto Condensed"
const prettify = (name) => String(name)
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim();

// Hauptdatei eines Schrift-Ordners: bevorzugt VariableFont (nicht Italic), sonst erste Font-Datei
const pickMainFile = (files) => {
    const fonts = files.filter(f => FONT_EXT.test(f));
    const variable = fonts.find(f => /variablefont/i.test(f) && !/italic/i.test(f));
    return variable || fonts[0] || null;
};

const FORMAT_BY_EXT = {woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype'};

// Listet alle Schriften pro Kategorie (ein Eintrag pro Unterordner)
export const listFonts = async () => {
    const result = {};
    for (const cat of FONT_CATEGORIES) {
        if (cache.has(cat)) { result[cat] = cache.get(cat); continue; }
        const list = [];
        try {
            const dirs = (await fs.readdir(`${BASE}/${cat}`, {withFileTypes: true}))
                .filter(e => e.isDirectory())
                .map(e => e.name)
                .sort((a, b) => a.localeCompare(b, 'de'));
            for (const dir of dirs) {
                try {
                    const files = await fs.readdir(`${BASE}/${cat}/${dir}`);
                    const main = pickMainFile(files);
                    if (!main) continue;
                    list.push({
                        id: `${cat}/${dir}`,
                        title: prettify(dir),
                        file: `/assets/fonts/${cat}/${dir}/${main}`,
                        category: cat,
                    });
                } catch {}
            }
        } catch {}
        cache.set(cat, list);
        result[cat] = list;
    }
    return result;
};

export const clearFontCache = () => cache.clear();

// Löst eine Font-ID ("fliesstext/Nunito") zur Hauptdatei auf → {url, format} oder null
export const resolveFont = async (id) => {
    if (!id || typeof id !== 'string') return null;
    const m = /^([a-z]+)\/([^/]+)$/.exec(id);
    if (!m || !FONT_CATEGORIES.includes(m[1])) return null;
    try {
        const files = await fs.readdir(`${BASE}/${id}`);
        const main = pickMainFile(files);
        if (!main) return null;
        const ext = main.split('.').pop().toLowerCase();
        return {url: `/assets/fonts/${id}/${main}`, format: FORMAT_BY_EXT[ext] || 'truetype'};
    } catch {
        return null;
    }
};
