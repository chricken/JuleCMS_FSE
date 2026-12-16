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
let renderJob = null;               // asynchroner Render-All Job mit Fortschritt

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
                for (const lang of langs) {
                    await this._writePageCache(page, lang);
                }
            }
            // 404-Seite pro Sprache (nur Fallback, wenn keine CMS-404-Seite existiert)
            if (!manageContents.pages.some(p => p.system === '404')) {
                for (const lang of langs) {
                    const html = await render404HTML({lang});
                    const dir = lang === defaultLang ? CACHE : `${CACHE}/${lang}`;
                    await fs.mkdir(dir, {recursive: true});
                    await fs.writeFile(`${dir}/404.html`, html);
                }
            }
            // Verwaiste Cache-Dateien löschen (Seiten, die verschoben/gelöscht wurden,
            // hinterlassen sonst ihre alte HTML-Datei im Cache – server.js serviert sonst 404 statt veraltet)
            if (pagesToRender.includes('__all__') || pagesToRender.length > 3) {
                await this._cleanOrphanedCache(langs, defaultLang).catch(() => {});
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

    // Rendert eine Seite in einer Sprache und schreibt sie in den Cache
    async _writePageCache(page, lang) {
        const defaultLang = settings.get('defaultLanguage') || 'de';
        const langPrefix = lang === defaultLang ? '' : `/${lang}`;
        const html = await renderPageHTML({page, lang});
        // 404-Fehlerseite → immer als 404.html (pro Sprache), unabhängig vom Slug
        if (page.system === '404') {
            await fs.mkdir(`${CACHE}${langPrefix}`, {recursive: true});
            await fs.writeFile(`${CACHE}${langPrefix}/404.html`, html);
            console.log(`SSG: ${CACHE}${langPrefix}/404.html (${lang})`);
            return;
        }
        // Vollen Pfad aus Vorfahren-Slugs bauen: /slug1/slug2
        const chain = [];
        let cur = page;
        while (cur && cur.id !== 'root') {
            chain.unshift(cur.slug || cur.id);
            cur = manageContents.pages.find(p => (p.children || []).includes(cur.id));
        }
        const slugPath = chain.join('/');
        const finalFile = page.id === 'root'
            ? `${CACHE}${langPrefix}/index.html`
            : `${CACHE}${langPrefix}/${slugPath}.html`;
        await fs.mkdir(`${CACHE}${langPrefix}/${chain.slice(0, -1).join('/')}`, {recursive: true});
        await fs.writeFile(finalFile, html);
        console.log(`SSG: ${finalFile} (${lang})`);
    },

    // Löscht HTML-Dateien im Cache, die keiner aktuellen Seite mehr entsprechen
    // (z. B. nach Verschieben/Löschen von Seiten). 404.html bleibt erhalten.
    async _cleanOrphanedCache(langs, defaultLang) {
        // Alle gültigen Cache-Pfade aus der Struktur berechnen
        const valid = new Set();
        const buildPaths = (page, prefix) => {
            const chain = [];
            let cur = page;
            while (cur && cur.id !== 'root') {
                chain.unshift(cur.slug || cur.id);
                cur = manageContents.pages.find(p => (p.children || []).includes(cur.id));
            }
            const slugPath = chain.join('/');
            for (const lang of langs) {
                const lp = lang === defaultLang ? '' : `${lang}/`;
                if (page.id === 'root') valid.add(`${lp}index.html`);
                else if (page.system === '404') valid.add(`${lp}404.html`);
                else valid.add(`${lp}${slugPath}.html`);
            }
        };
        manageContents.pages.forEach(p => buildPaths(p, ''));

        const walk = async (dir, rel) => {
            let entries;
            try { entries = await fs.readdir(dir, {withFileTypes: true}); } catch { return; }
            for (const e of entries) {
                const r = rel ? `${rel}/${e.name}` : e.name;
                if (e.isDirectory()) await walk(`${dir}/${e.name}`, r);
                else if (e.name.endsWith('.html') && !valid.has(r)) {
                    await fs.unlink(`${dir}/${e.name}`).catch(() => {});
                    console.log(`SSG: verwaiste Cache-Datei gelöscht: ${r}`);
                }
            }
        };
        await walk(CACHE, '');
    },

    getStatus() {
        return {
            status,
            dirtyCount: dirtyPages.size,
            rendering,
            lastRenderAt,
            renderJob: renderJob && renderJob.status === 'running' ? renderJob : (renderJob?.status === 'done' && Date.now() - (renderJob.finishedAt || 0) < 5000 ? renderJob : null),
        };
    },

    // Sofortige Neugenerierung aller Seiten (manueller Trigger, await-Variante)
    async renderAll() {
        manageContents.pages.forEach(p => dirtyPages.add(p.id));
        clearTimeout(debounceTimer);
        await this.run();
    },

    // ---------- Render-All als asynchroner Job mit Fortschritt ----------
    // POST /api/renderAll startet den Job und antwortet sofort; der Editor pollt /api/ssgStatus.
    startRenderAll() {
        if (renderJob && renderJob.status === 'running') return renderJob;
        const job = {
            jobId: helpers.createID(),
            status: 'running',
            phase: 'images',          // images → pages → done
            imagesDone: 0, imagesTotal: 0,
            pagesDone: 0, pagesTotal: 0,
            startedAt: Date.now(),
            finishedAt: null,
            error: null,
        };
        renderJob = job;
        this._runRenderAllJob(job).catch(err => {
            job.status = 'error';
            job.error = String(err?.message || err);
            job.finishedAt = Date.now();
            console.error('Render-All Job Fehler:', err);
        });
        return job;
    },

    async _runRenderAllJob(job) {
        const langs = settings.get('languages') || ['de'];
        // Phase 1: alle Wasserzeichen-Bilder neu brennen
        const mediaIDs = await manageContents.listWatermarkedMediaIDs();
        job.imagesTotal = mediaIDs.length;
        for (const id of mediaIDs) {
            await manageContents.rebuildWatermarkedImages(id);
            job.imagesDone++;
        }
        // Phase 2: alle Seiten in allen Sprachen neu rendern
        job.phase = 'pages';
        job.pagesTotal = manageContents.pages.length * langs.length;
        for (const page of manageContents.pages) {
            for (const lang of langs) {
                await this._writePageCache(page, lang);
                job.pagesDone++;
            }
        }
        // 404-Seiten (nur Fallback, wenn keine CMS-404-Seite existiert – die wird als normale Seite mitgerendert)
        if (!manageContents.pages.some(p => p.system === '404')) {
            const defaultLang = settings.get('defaultLanguage') || 'de';
            for (const lang of langs) {
                const html = await render404HTML({lang});
                const dir = lang === defaultLang ? CACHE : `${CACHE}/${lang}`;
                await fs.mkdir(dir, {recursive: true});
                await fs.writeFile(`${dir}/404.html`, html);
            }
        }
        // Verwaiste Cache-Dateien löschen (nach Render-All)
        const defaultLang = settings.get('defaultLanguage') || 'de';
        await this._cleanOrphanedCache(langs, defaultLang).catch(() => {});
        job.status = 'done';
        job.finishedAt = Date.now();
        lastRenderAt = job.finishedAt;
        status = 'done';
        setTimeout(() => { if (status === 'done') status = 'idle'; }, 3000);
    },
};

export default ssg;
