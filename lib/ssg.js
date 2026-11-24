'use strict';

// Static Site Generation: rendert Seiten serverseitig zu statischem HTML in public/cache/.
// Debounced: nach ssgDebounceMs ohne Änderung wird neu generiert. Nur dirty Seiten.
// Status über /api/ssgStatus (Polling durch den Editor).

import {promises as fs} from 'fs';
import settings from './settings.js';
import manageContents from './manageContents.js';
import helpers from './helpers.js';
import {renderPageHTML, render404HTML} from './render.js';

const CACHE = './public/cache';

const dirtyPages = new Set();       // pageIDs die neu gerendert werden müssen
let rendering = false;              // läuft gerade ein Rendervorgang?
let debounceTimer = null;
let status = 'idle';                // idle | pending | rendering | done
let lastRenderAt = null;

const ssg = {
    init() {
        return fs.mkdir(CACHE, {recursive: true}).then(() => {
            console.log('SSG initialisiert, Cache:', CACHE);
        });
    },

    // Markiert eine Seite (oder '__all__') als dirty und startet den Debouncer
    markDirty(pageID) {
        if (pageID === '__all__') {
            manageContents.pages.forEach(p => dirtyPages.add(p.id));
        } else {
            dirtyPages.add(pageID);
        }
        this.schedule();
    },

    schedule() {
        clearTimeout(debounceTimer);
        const ms = settings.get('ssgDebounceMs') || 5000;
        status = 'pending';
        debounceTimer = setTimeout(() => this.run(), ms);
    },

    async run() {
        if (rendering) {
            // Läuft schon → nach Ende neu planen
            this.schedule();
            return;
        }
        if (dirtyPages.size === 0) {
            status = 'idle';
            return;
        }
        rendering = true;
        status = 'rendering';
        const pagesToRender = [...dirtyPages];
        dirtyPages.clear();

        const langs = settings.get('languages') || ['de'];
        const defaultLang = settings.get('defaultLanguage') || 'de';

        try {
            for (const pageID of pagesToRender) {
                const page = manageContents.getPage(pageID);
                if (!page) continue;
                // Vollen Pfad aus Vorfahren-Slugs bauen: /slug1/slug2
                const chain = [];
                let cur = page;
                while (cur && cur.id !== 'root') {
                    chain.unshift(cur.slug || cur.id);
                    cur = manageContents.pages.find(p => (p.children || []).includes(cur.id));
                }
                const slugPath = chain.join('/');
                for (const lang of langs) {
                    const html = await renderPageHTML({page, lang});
                    const langPrefix = lang === defaultLang ? '' : `/${lang}`;
                    const finalFile = page.id === 'root'
                        ? `${CACHE}${langPrefix}/index.html`
                        : `${CACHE}${langPrefix}/${slugPath}.html`;
                    await fs.mkdir(`${CACHE}${langPrefix}/${chain.slice(0, -1).join('/')}`, {recursive: true});
                    await fs.writeFile(finalFile, html);
                    console.log(`SSG: ${finalFile} (${lang})`);
                }
            }
            // 404-Seite pro Sprache
            for (const lang of langs) {
                const html = render404HTML({lang});
                const dir = lang === defaultLang ? CACHE : `${CACHE}/${lang}`;
                await fs.mkdir(dir, {recursive: true});
                await fs.writeFile(`${dir}/404.html`, html);
            }
            lastRenderAt = Date.now();
            status = 'done';
            // Kurz "done" anzeigen, dann idle
            setTimeout(() => { if (status === 'done') status = 'idle'; }, 3000);
        } catch (err) {
            console.error('SSG Fehler:', err);
            status = 'idle';
        } finally {
            rendering = false;
            // Falls während des Renderns neue dirty pages dazugekommen sind → neu planen
            if (dirtyPages.size > 0) this.schedule();
        }
    },

    getStatus() {
        return {
            status,
            dirtyCount: dirtyPages.size,
            rendering,
            lastRenderAt,
        };
    },

    // Sofortige Neugenerierung aller Seiten (manueller Trigger)
    async renderAll() {
        manageContents.pages.forEach(p => dirtyPages.add(p.id));
        clearTimeout(debounceTimer);
        await this.run();
    },
};

export default ssg;
