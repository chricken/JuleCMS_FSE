'use strict';

// Zentrale Datenverwaltung: lädt alle JSON-Dateien aus contents/ in den RAM,
// stellt CRUD-Operationen bereit und triggert bei Änderungen die SSG-Neugenerierung.

import {promises as fs, existsSync} from 'fs';
import Jimp, {WEBP_QUALITY} from './jimp.js';   // Jimp inkl. WebP-Support (lib/jimp.js)

import Item from '../classes/Item.js';
import Page from '../classes/Page.js';
import Image from '../classes/Image.js';
import Watermark from '../classes/Watermark.js';
import settings from './settings.js';
import helpers from './helpers.js';
import ssg from './ssg.js';
import {COLUMN_ALLOWED_TYPES} from './blocks.js';

const C = './contents';

// ---------- Wasserzeichen serverseitig auf Bilder brennen ----------
// Lookup: Position → Koordinaten-Funktion (iw/ih = Bild, ww/wh = WM, m = Rand in px)
const WM_POSITIONS = {
    'top-left':     (iw, ih, ww, wh, m) => [m, m],
    'top-right':    (iw, ih, ww, wh, m) => [iw - ww - m, m],
    'bottom-left':  (iw, ih, ww, wh, m) => [m, ih - wh - m],
    'bottom-right': (iw, ih, ww, wh, m) => [iw - ww - m, ih - wh - m],
    'center':       (iw, ih, ww, wh, m) => [(iw - ww) / 2, (ih - wh) / 2],
};

// Lookup: CSS-BlendMode-Name → Jimp composite mode
const WM_BLEND_MODES = {
    normal: 'srcOver',
    multiply: 'multiply',
    screen: 'screen',
    overlay: 'overlay',
    darken: 'darken',
    lighten: 'lighten',
};

// Passende WM-Datei wählen: kleinste Resize-Stufe >= Zielbreite, sonst Original
async function pickWatermarkFile(wm, targetWidth) {
    const sorted = [...(wm.resized || [])].sort((a, b) => a.width - b.width);
    const match = sorted.find(r => r.width >= targetWidth);
    return match ? match.filename : wm.filename;
}

// Schneidet transparente Ränder eines Jimp-Bildes ab (Alpha-Scan, in-place).
// Damit stoßen gekachelte Wasserzeichen sichtbar aneinander und Positionsangaben
// beziehen sich auf den sichtbaren Inhalt statt auf das gepaddete PNG.
// Bei komplett transparenten Bildern bleibt das Bild unverändert.
function trimTransparent(img) {
    const {width: w, height: h, data} = img.bitmap;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > 8) { // Alpha-Schwelle: Fast-Transparentes ignorieren
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < 0) return; // komplett transparent → nichts zu schneiden
    if (minX === 0 && minY === 0 && maxX === w - 1 && maxY === h - 1) return; // schon randlos
    img.crop({x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1});
}

// Brannt ein Wasserzeichen auf ein Jimp-Image (in-place). Mehrere WMs werden nacheinander angewendet.
async function applyWatermark(jimpImage, wm) {
    if (!wm?.filename) return;
    const imgW = jimpImage.bitmap.width;
    const imgH = jimpImage.bitmap.height;
    // WM-Zielbreite = size% der Bildbreite
    const wmTargetW = Math.max(1, Math.round(imgW * (wm.size || 10) / 100));
    const wmFile = await pickWatermarkFile(wm, wmTargetW);
    const wmImg = await Jimp.read(`${C}/watermarks/${wmFile}`);
    // Transparente Ränder ZUERST entfernen, damit sich size% auf den sichtbaren
    // Inhalt bezieht und gekachelte Wasserzeichen nahtlos aneinander stoßen.
    trimTransparent(wmImg);
    if (wmImg.bitmap.width !== wmTargetW) wmImg.resize({w: wmTargetW});
    const ww = wmImg.bitmap.width;
    const wh = wmImg.bitmap.height;
    if (ww < 1 || wh < 1) return; // Schutz gegen Endlosschleife bei leeren Bildern
    const margin = Math.max(1, Math.round(imgW * 0.02));
    const mode = WM_BLEND_MODES[wm.blendMode] || 'src-over';
    const opacity = Math.max(0, Math.min(1, (wm.opacity ?? 80) / 100));

    if (wm.tiling) {
        // Über die gesamte Fläche kacheln – OHNE Abstand zwischen den Kacheln,
        // damit die Wasserzeichen nahtlos aneinander stoßen.
        // Schleife bis zum Bildrand – Jimp cropped überstehende Pixel automatisch,
        // damit keine Lücke am rechten/unteren Rand bleibt.
        for (let y = 0; y < imgH; y += wh) {
            for (let x = 0; x < imgW; x += ww) {
                jimpImage.composite(wmImg, x, y, {mode, opacitySource: opacity});
            }
        }
    } else {
        const posFn = WM_POSITIONS[wm.position] || WM_POSITIONS['bottom-right'];
        const [x, y] = posFn(imgW, imgH, ww, wh, margin);
        jimpImage.composite(wmImg, Math.round(x), Math.round(y), {mode, opacitySource: opacity});
    }
}

// Brannt alle WMs eines Media-Objekts auf ein Jimp-Image
async function applyAllWatermarks(jimpImage, watermarkIDs, watermarksMap) {
    for (const wid of watermarkIDs || []) {
        const wm = watermarksMap[wid];
        if (wm) await applyWatermark(jimpImage, wm);
    }
}

const manageContents = {
    pages: [],
    footerPages: [],       // geordnete Liste von Page-IDs, die im Footer-Menü verlinkt werden (structure.json: Schlüssel neben "pages")
    watermarks: {},
    newsletters: [],
    recipients: [],
    mediaOrder: [],

    async init() {
        // Ordner sicherstellen
        const folders = ['items', 'pages', 'media', 'watermarks', 'files', 'mails', 'newsletters', 'newsletters/archive', 'tmp'];
        await Promise.all(folders.map(f => fs.mkdir(`${C}/${f}`, {recursive: true})));

        // structure.json laden oder anlegen
        const structFile = `${C}/structure.json`;
        let hasFooterKey = false;   // Bestand schon ein footerPages-Schlüssel? (sonst Default-Footer-Seiten anlegen)
        if (existsSync(structFile)) {
            const data = JSON.parse(await fs.readFile(structFile, 'utf8'));
            this.pages = data.pages || [];
            hasFooterKey = Object.prototype.hasOwnProperty.call(data, 'footerPages');
            this.footerPages = Array.isArray(data.footerPages) ? data.footerPages : [];
        } else {
            // Initiale Struktur mit Root-Seite
            const root = new Page({id: 'root', title: 'Wurzel', slug: 'root'});
            this.pages = [root];
            await this.savePages();
        }

        // Legacy-Migration: is404 → system: '404'
        let migrated = false;
        for (const p of this.pages) {
            if (p.is404 && !p.system) {
                p.system = '404';
                delete p.is404;
                migrated = true;
            }
        }

        // Funktions-/Systemseiten sicherstellen (feste IDs + Slugs, als Kind von root,
        // nicht sichtbar, nicht im Menü, nicht löschbar/verschiebbar – siehe savePage/removePage/movePage)
        const ensureSystemPage = async ({id, slug, system, title, content, content_en}) => {
            if (this.pages.some(p => p.system === system || p.id === id)) return;
            const item = new Item({type: 'text', title: '', content, content_en});
            await fs.writeFile(`${C}/items/${item.id}.json`, JSON.stringify(item, null, 2));
            const page = new Page({id, title, slug, visible: false, menuVisible: false, system, content: [item.id]});
            this.pages.push(page);
            const root = this.getPage('root');
            if (root && !root.children.includes(id)) root.children.push(id);
            migrated = true;
            console.log(`Funktionsseite angelegt: ${system} (${id})`);
        };
        await ensureSystemPage({
            id: 'page404', slug: '404', system: '404', title: '404 – Seite nicht gefunden',
            content: '**Diese Seite wurde nicht gefunden.**\n\nZurück zur [Startseite](/).',
            content_en: '**This page was not found.**\n\nBack to the [homepage](/).',
        });
        await ensureSystemPage({
            id: 'pageSubscribe', slug: 'subscribe', system: 'subscribe', title: 'Newsletter-Anmeldung bestätigt',
            content: '**Danke für Ihre Anmeldung!** Sie erhalten ab sofort unseren Newsletter.',
            content_en: '**Thank you for subscribing!** You will now receive our newsletter.',
        });
        await ensureSystemPage({
            id: 'pageUnsubscribe', slug: 'unsubscribe', system: 'unsubscribe', title: 'Newsletter-Abmeldung bestätigt',
            content: '**Sie wurden abgemeldet.** Sie erhalten keine weiteren Newsletter von uns.',
            content_en: '**You have been unsubscribed.** You will not receive any more newsletters from us.',
        });
        if (migrated) await this.savePages();

        // Footer-Seiten (Legal): beim ersten Start ohne footerPages-Schlüssel werden
        // "Impressum" und "Datenschutz" als unsichtbare Kinder von root angelegt (ohne Inhalt)
        // und landen geordnet im Footer-Menü. Danach bleiben sie normale Seiten – löschbar,
        // im Funktionsseiten-Dialog ab-/auswählbar (POST /api/saveFooterPages).
        if (!hasFooterKey) {
            const ensureFooterPage = ({id, slug, title, title_en}) => {
                let page = this.pages.find(p => p.id === id || p.slug === slug);
                if (!page) {
                    page = new Page({id, title, slug, visible: false, menuVisible: false, content: [], footer: true});
                    if (title_en) page[`title_${'en'}`] = title_en;
                    this.pages.push(page);
                    const root = this.getPage('root');
                    if (root && !root.children.includes(id)) root.children.push(id);
                    console.log(`Footer-Seite angelegt: ${title} (${id})`);
                }
                if (!this.footerPages.includes(page.id)) this.footerPages.push(page.id);
            };
            ensureFooterPage({id: 'pageImpressum', slug: 'impressum', title: 'Impressum', title_en: 'Legal notice'});
            ensureFooterPage({id: 'pageDatenschutz', slug: 'datenschutz', title: 'Datenschutz', title_en: 'Privacy policy'});
            await this.savePages();
        }
        // Footer-Flag (Page.footer) und footerPages-Liste synchronisieren:
        // das Flag ist die eigentliche Seiten-Eigenschaft, die Liste legt die Reihenfolge im Footer-Menü fest
        let footerSynced = false;
        this.footerPages = this.footerPages.filter(id => {
            const p = this.getPage(id);
            return p && id !== 'root' && !p.system;
        });
        // Flag true, aber nicht in der Liste → in die Liste aufnehmen (root/Systemseiten nie im Footer)
        for (const p of this.pages) {
            if (p.footer === true && !this.footerPages.includes(p.id)) {
                if (p.id !== 'root' && !p.system) { this.footerPages.push(p.id); footerSynced = true; }
                else { p.footer = false; footerSynced = true; }
            }
        }
        // In der Liste, aber Flag nicht gesetzt → Flag nachziehen
        for (const p of this.pages) {
            const inList = this.footerPages.includes(p.id);
            if (p.footer !== inList) { p.footer = inList; footerSynced = true; }
        }
        if (footerSynced) await this.savePages();

        // watermarks.json
        const wmFile = `${C}/watermarks.json`;
        if (existsSync(wmFile)) {
            this.watermarks = JSON.parse(await fs.readFile(wmFile, 'utf8'));
        } else {
            this.watermarks = {};
            await fs.writeFile(wmFile, JSON.stringify(this.watermarks, null, 2));
        }

        // newsletters.json
        const nlFile = `${C}/newsletters.json`;
        if (existsSync(nlFile)) {
            const data = JSON.parse(await fs.readFile(nlFile, 'utf8'));
            this.newsletters = data.newsletters || [];
            this.recipients = data.recipients || [];
        } else {
            this.newsletters = [];
            this.recipients = [];
            await fs.writeFile(nlFile, JSON.stringify({newsletters: [], recipients: []}, null, 2));
        }

        // mediaOrder.json
        const moFile = `${C}/mediaOrder.json`;
        if (existsSync(moFile)) {
            this.mediaOrder = JSON.parse(await fs.readFile(moFile, 'utf8'));
        } else {
            this.mediaOrder = [];
            await fs.writeFile(moFile, JSON.stringify([], null, 2));
        }

        console.log(`Contents geladen: ${this.pages.length} Seiten, ${Object.keys(this.watermarks).length} Wasserzeichen, ${this.newsletters.length} Newsletter`);

        // columns-Items mit flacher children-Liste auf cols (pro Spalte) migrieren
        this.migrateColumnItems().catch(e => console.error('columns-Migration fehlgeschlagen:', e.message));

        // Bestehende PNG-Bildstufen/_full im Hintergrund nach WebP migrieren (idempotent).
        // Bis dahin liefern alte .png-URLs nahtlos das PNG – getImg löst endungslos auf (.webp vor .png).
        this.migrateMediaToWebP().catch(e => console.error('WebP-Migration fehlgeschlagen:', e.message));

        // Newsletter-Mail-Templates für alle Themes anlegen (falls noch nicht vorhanden)
        try {
            const {default: newsletterMail} = await import('./newsletterMail.js');
            await newsletterMail.ensureAllTemplates();
        } catch (e) {
            console.error('Newsletter-Templates konnten nicht angelegt werden:', e.message);
        }
    },

    // ---------- Pages ----------
    async savePages() {
        this.pages.forEach(p => { p.chDate = Date.now(); });
        await fs.writeFile(`${C}/structure.json`, JSON.stringify({pages: this.pages, footerPages: this.footerPages}, null, 2));
        ssg.markDirty('__all__');
    },

    // Footer-Menü: geordnete Liste der Seiten-IDs, die im Footer aller Seiten verlinkt werden.
    // Nur existierende Seiten (nicht root/Systemseiten), Duplikate entfernt.
    // Sync: Page.footer wird für alle Seiten auf die Listen-Mitgliedschaft gesetzt.
    // savePages triggert SSG __all__ (Footer steht auf jeder Seite).
    async saveFooterPages(ids) {
        const list = Array.isArray(ids) ? ids : [];
        this.footerPages = [...new Set(list)].filter(id => {
            const p = this.getPage(id);
            return p && id !== 'root' && !p.system;
        });
        for (const p of this.pages) p.footer = this.footerPages.includes(p.id);
        await this.savePages();
        return this.footerPages;
    },

    getPage(id) {
        return this.pages.find(p => p.id === id) || null;
    },

    // Prüft ob ein Slug bereits von einer anderen Seite verwendet wird
    slugExists(slug, excludePageID = null) {
        return this.pages.some(p => p.id !== excludePageID && p.slug === slug);
    },

    // Generiert einen eindeutigen Slug: bei Kollision wird -2, -3, ... angehängt
    uniqueSlug(baseSlug, excludePageID = null) {
        const base = helpers.slugify(baseSlug) || 'seite';
        if (!this.slugExists(base, excludePageID)) return base;
        let n = 2;
        while (this.slugExists(`${base}-${n}`, excludePageID)) n++;
        return `${base}-${n}`;
    },

    async savePage(data) {
        const idx = this.pages.findIndex(p => p.id === data.id);
        if (idx >= 0) {
            const old = this.pages[idx];
            // System-/Funktionsseiten: Slug (feste Route) und Sichtbarkeit sind fix
            if (old.system) {
                data.slug = old.slug;
                data.visible = false;
                data.menuVisible = false;
            }
            data.chDate = Date.now();
            // Auto-Slug: Titel wurde geändert und Slug entspricht noch dem alten Titel (oder ist leer)
            // → Slug aus dem neuen Titel generieren
            if (data.id !== 'root' && data.title && data.title !== old.title) {
                const oldSlugFromTitle = helpers.slugify(old.title || '');
                if (!data.slug || data.slug === old.slug || data.slug === oldSlugFromTitle) {
                    data.slug = helpers.slugify(data.title);
                }
            }
            // Slug eindeutig machen (außer root und eigene Seite)
            if (data.id !== 'root' && data.slug) {
                data.slug = this.uniqueSlug(data.slug, data.id);
            }
            this.pages[idx] = {...this.pages[idx], ...data};
            // Footer-Flag explizit gesetzt (z. B. Switch in den Seiteneinstellungen) → footerPages-Liste syncen
            if (data.footer !== undefined && data.id !== 'root' && !this.pages[idx].system) {
                if (data.footer && !this.footerPages.includes(data.id)) this.footerPages.push(data.id);
                if (!data.footer) this.footerPages = this.footerPages.filter(f => f !== data.id);
                this.pages[idx].footer = this.footerPages.includes(data.id);
            }
        } else {
            if (data.slug) data.slug = this.uniqueSlug(data.slug, data.id);
            const page = new Page(data);
            if (page.footer && page.id !== 'root' && !page.system && !this.footerPages.includes(page.id)) {
                this.footerPages.push(page.id);
            }
            this.pages.push(page);
        }
        await this.savePages();
        return this.getPage(data.id);
    },

    async createPage({title, slug, parentID}) {
        const rawSlug = slug || helpers.slugify(title || 'neue-seite');
        const page = new Page({title: title || 'Neue Seite', slug: this.uniqueSlug(rawSlug)});
        this.pages.push(page);
        if (parentID) {
            const parent = this.getPage(parentID);
            if (parent) parent.children.push(page.id);
        } else {
            const root = this.getPage('root');
            if (root) root.children.push(page.id);
        }
        await this.savePages();
        return page;
    },

    async removePage(id) {
        if (id === 'root') throw new Error('Root kann nicht gelöscht werden');
        if (this.getPage(id)?.system) throw new Error('Funktionsseiten können nicht gelöscht werden');
        // Aus allen children-Listen entfernen
        this.pages.forEach(p => { p.children = (p.children || []).filter(c => c !== id); });
        // Content-Items der Seite löschen
        const page = this.getPage(id);
        if (page?.content) {
            for (const itemID of page.content) {
                await fs.unlink(`${C}/items/${itemID}.json`).catch(() => {});
            }
        }
        this.pages = this.pages.filter(p => p.id !== id);
        // Auch aus dem Footer-Menü entfernen
        this.footerPages = this.footerPages.filter(f => f !== id);
        await this.savePages();
    },

    isDescendant(ancestorID, descendantID) {
        const ancestor = this.getPage(ancestorID);
        if (!ancestor?.children) return false;
        if (ancestor.children.includes(descendantID)) return true;
        return ancestor.children.some(c => this.isDescendant(c, descendantID));
    },

    async movePage({dragID, targetID, position}) {
        if (dragID === targetID) throw new Error('Seite kann nicht auf sich selbst verschoben werden');
        if (dragID === 'root') throw new Error('Root kann nicht verschoben werden');
        const dragPage = this.getPage(dragID);
        if (dragPage?.system) throw new Error('Funktionsseiten können nicht verschoben werden');
        if (position === 'into' && this.isDescendant(dragID, targetID)) throw new Error('Zirkelbezug nicht erlaubt');

        this.pages.forEach(p => { p.children = (p.children || []).filter(c => c !== dragID); });

        if (position === 'into') {
            this.getPage(targetID).children.push(dragID);
        } else {
            let parent = this.pages.find(p => (p.children || []).includes(targetID));
            if (!parent) parent = this.getPage('root');
            const ti = parent.children.indexOf(targetID);
            parent.children.splice(position === 'before' ? ti : ti + 1, 0, dragID);
        }
        await this.savePages();
        return this.pages;
    },

    // ---------- Items (Blöcke) ----------
    async getItem(id) {
        const file = `${C}/items/${id}.json`;
        if (!existsSync(file)) throw new Error(`Item ${id} nicht gefunden`);
        return JSON.parse(await fs.readFile(file, 'utf8'));
    },

    async getItems(ids) {
        const items = await Promise.allSettled(ids.map(id => this.getItem(id)));
        return items.filter(r => r.status === 'fulfilled').map(r => r.value);
    },

    // Flache Liste aller Kind-IDs eines Containers (columns: cols verschachtelt, accordion: children flach)
    childIDsOf(item) {
        if (!item) return [];
        if (item.type === 'columns' && Array.isArray(item.cols)) return item.cols.flat();
        return item.children || [];
    },

    async saveItem(data) {
        data.chDate = Date.now();
        await fs.writeFile(`${C}/items/${data.id}.json`, JSON.stringify(data, null, 2));
        // SSG für alle Seiten, die dieses Item enthalten, als dirty markieren
        const pagesWithItem = this.pages.filter(p => (p.content || []).includes(data.id));
        pagesWithItem.forEach(p => ssg.markDirty(p.id));
        // Auch rekursiv für Container-Kinder (children + cols flach)
        for (const childID of this.childIDsOf(data)) {
            const childPages = this.pages.filter(p => (p.content || []).includes(childID));
            childPages.forEach(p => ssg.markDirty(p.id));
        }
        return data;
    },

    async createItem({pageID = null, index, type = 'text', parentItemID = null, colIndex = null}) {
        // Spalten (columns): nur erlaubte Kind-Typen zulassen – vor dem Anlegen prüfen
        if (parentItemID) {
            const parent = await this.getItem(parentItemID);
            if (parent.type === 'columns' && !COLUMN_ALLOWED_TYPES.includes(type)) {
                throw new Error(`In Spalten sind nur diese Block-Typen erlaubt: ${COLUMN_ALLOWED_TYPES.join(', ')}`);
            }
        }
        const item = new Item({type});
        await fs.writeFile(`${C}/items/${item.id}.json`, JSON.stringify(item, null, 2));

        if (parentItemID) {
            // In Container einfügen (columns: Ziel-Spalte colIndex, sonst flache children-Liste)
            const parent = await this.getItem(parentItemID);
            if (parent.type === 'columns') {
                parent.cols = Array.isArray(parent.cols) ? parent.cols : [];
                const count = 2;
                while (parent.cols.length < count) parent.cols.push([]);
                const ci = Math.max(0, Math.min(parent.cols.length - 1, colIndex ?? parent.cols.length - 1));
                parent.cols[ci].splice(index ?? parent.cols[ci].length, 0, item.id);
            } else {
                parent.children = parent.children || [];
                parent.children.splice(index ?? parent.children.length, 0, item.id);
            }
            await this.saveItem(parent);
        } else if (pageID) {
            const page = this.getPage(pageID);
            if (!page) throw new Error('Seite nicht gefunden');
            page.content = page.content || [];
            page.content.splice(index ?? page.content.length, 0, item.id);
            await this.savePages();
        }
        // ohne pageID/parentItemID: Item nur anlegen, nicht anhängen (z. B. Newsletter-Modal)
        return item;
    },

    async removeItem(id) {
        // Aus allen Seiten und Containern entfernen
        for (const page of this.pages) {
            if (page.content?.includes(id)) {
                page.content = page.content.filter(c => c !== id);
            }
        }
        // Auch aus Container-children/cols entfernen
        const allItems = await this.listAllItemIDs();
        for (const itemID of allItems) {
            try {
                const item = await this.getItem(itemID);
                let changed = false;
                if (item.children?.includes(id)) {
                    item.children = item.children.filter(c => c !== id);
                    changed = true;
                }
                if (Array.isArray(item.cols) && item.cols.some(c => (c || []).includes(id))) {
                    item.cols = item.cols.map(c => (c || []).filter(x => x !== id));
                    changed = true;
                }
                if (changed) await this.saveItem(item);
            } catch {}
        }
        // Auch aus Newslettern entfernen
        let nlChanged = false;
        for (const nl of this.newsletters) {
            if (nl.content?.includes(id)) {
                nl.content = nl.content.filter(c => c !== id);
                nlChanged = true;
            }
        }
        if (nlChanged) await this.saveNewsletters();
        await fs.unlink(`${C}/items/${id}.json`).catch(() => {});
        await this.savePages();
    },

    async listAllItemIDs() {
        try {
            const files = await fs.readdir(`${C}/items`);
            return files.filter(f => f.endsWith('.json')).map(f => f.replace('.json', ''));
        } catch {
            return [];
        }
    },

    async moveItem({itemID, targetPageID, targetIndex, targetParentItemID = null, targetColIndex = null}) {
        // Ziel-Parent columns: nur erlaubte Kind-Typen zulassen
        if (targetParentItemID) {
            const newParent = await this.getItem(targetParentItemID);
            if (newParent.type === 'columns') {
                const moved = await this.getItem(itemID);
                if (!COLUMN_ALLOWED_TYPES.includes(moved.type)) {
                    throw new Error(`In Spalten sind nur diese Block-Typen erlaubt: ${COLUMN_ALLOWED_TYPES.join(', ')}`);
                }
            }
        }
        // Aus alter Position entfernen (children oder cols flach)
        const oldParent = await this.findParentItem(itemID);
        if (oldParent) {
            if (Array.isArray(oldParent.cols)) oldParent.cols = oldParent.cols.map(c => (c || []).filter(x => x !== itemID));
            if (oldParent.children?.includes(itemID)) oldParent.children = oldParent.children.filter(c => c !== itemID);
            await this.saveItem(oldParent);
        } else {
            for (const page of this.pages) {
                if (page.content?.includes(itemID)) page.content = page.content.filter(c => c !== itemID);
            }
        }
        if (targetParentItemID) {
            const newParent = await this.getItem(targetParentItemID);
            if (newParent.type === 'columns') {
                newParent.cols = Array.isArray(newParent.cols) ? newParent.cols : [];
                const count = 2;
                while (newParent.cols.length < count) newParent.cols.push([]);
                const ci = Math.max(0, Math.min(newParent.cols.length - 1, targetColIndex ?? newParent.cols.length - 1));
                newParent.cols[ci].splice(targetIndex, 0, itemID);
            } else {
                newParent.children = newParent.children || [];
                newParent.children.splice(targetIndex, 0, itemID);
            }
            await this.saveItem(newParent);
        } else {
            const page = this.getPage(targetPageID);
            page.content = page.content || [];
            page.content.splice(targetIndex, 0, itemID);
            await this.savePages();
        }
    },

    async findParentItem(itemID) {
        const allIDs = await this.listAllItemIDs();
        for (const id of allIDs) {
            try {
                const item = await this.getItem(id);
                if (item.children?.includes(itemID)) return item;
                if (Array.isArray(item.cols) && item.cols.some(c => (c || []).includes(itemID))) return item;
            } catch {}
        }
        return null;
    },

    async duplicateItem(id) {
        const original = await this.getItem(id);
        const copy = new Item({...original, id: null});
        delete copy.id;

        // Kinder rekursiv duplizieren (neue IDs), damit Original und Kopie unabhängig sind.
        // Betrifft columns (cols) und accordion (children).
        if (Array.isArray(copy.cols)) {
            copy.cols = await Promise.all(copy.cols.map(async (colIds) => {
                const newIds = [];
                for (const childId of (colIds || [])) {
                    try {
                        const childCopy = await this.duplicateItem(childId);
                        newIds.push(childCopy.id);
                    } catch {}
                }
                return newIds;
            }));
        }
        if (Array.isArray(copy.children) && copy.children.length) {
            const newChildren = [];
            for (const childId of copy.children) {
                try {
                    const childCopy = await this.duplicateItem(childId);
                    newChildren.push(childCopy.id);
                } catch {}
            }
            copy.children = newChildren;
        }

        const newItem = new Item(copy);
        await fs.writeFile(`${C}/items/${newItem.id}.json`, JSON.stringify(newItem, null, 2));
        return newItem;
    },

    // Migration: columns mit flacher children-Liste → cols (pro Spalte, round-robin wie bisheriges FE-Rendering)
    async migrateColumnItems() {
        const ids = await this.listAllItemIDs();
        let n = 0;
        for (const id of ids) {
            try {
                const it = await this.getItem(id);
                if (it.type === 'columns' && Array.isArray(it.children) && it.children.length && !Array.isArray(it.children[0])) {
                    const count = 2;   // fest zwei Spalten
                    const cols = Array.from({length: count}, () => []);
                    it.children.forEach((cid, i) => cols[i % count].push(cid));
                    it.cols = cols;
                    it.children = [];
                    await this.saveItem(it);
                    n++;
                }
            } catch {}
        }
        if (n) console.log(`Migration: ${n} columns-Item(s) auf cols-Struktur umgestellt`);
    },

    // ---------- Media ----------
    async saveMedia(fields, filePath) {
        const resolutions = settings.get('defaultResolutions') || [2200, 1600, 960, 600, 350, 160];
        const maxRes = settings.get('maxImageResolution') || 2800;
        const id = fields.id || helpers.createID();

        const ext = (fields.filename || filePath).split('.').pop().toLowerCase();
        // Whitelist: nur echte Bild-/Video-Formate – kein svg/html/js (XSS über eigene Origin)
        const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'tiff'];
        const VIDEO_EXT = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'];
        const isImage = IMAGE_EXT.includes(ext);
        const isVideo = VIDEO_EXT.includes(ext);
        if (!isImage && !isVideo) {
            await fs.unlink(filePath).catch(() => {});
            throw new Error(`Dateityp .${ext} nicht erlaubt (nur Bilder: ${IMAGE_EXT.join(', ')}; Videos: ${VIDEO_EXT.join(', ')})`);
        }
        const originalFilename = `${id}.${ext}`;

        let resized = [];
        let imgWidth = 0;
        let imgHeight = 0;
        let fullFilename = '';
        if (isImage) {
            // Original einlesen und ggf. auf maxRes verkleinern
            const image = await Jimp.read(filePath);
            if (image.bitmap.width > maxRes) {
                image.resize({w: maxRes});
            }
            imgWidth = image.bitmap.width;
            imgHeight = image.bitmap.height;
            // Original OHNE Wasserzeichen speichern (Archiv für Neuberechnung)
            await image.write(`${C}/media/${originalFilename}`);

            // Wasserzeichen-IDs aus Feldern bestimmen (noch vor Media-Objekt)
            const wmIDs = (() => {
                const w = fields.watermark;
                if (Array.isArray(w)) return w.filter(Boolean);
                if (w) return [w];
                const def = settings.get('defaultWatermark');
                return def ? [def] : [];
            })();

            // Full-Version (max Auflösung) MIT Wasserzeichen → für Lightbox (WebP q80)
            fullFilename = `${id}_full.webp`;
            const fullImg = image.clone();
            await applyAllWatermarks(fullImg, wmIDs, this.watermarks);
            await fullImg.write(`${C}/media/${fullFilename}`, {quality: WEBP_QUALITY});

            // Resize-Stufen MIT Wasserzeichen (WebP q80)
            for (const w of resolutions) {
                if (w >= image.bitmap.width) continue;
                const clone = image.clone();
                clone.resize({w});
                await applyAllWatermarks(clone, wmIDs, this.watermarks);
                const fname = `${id}_${w}.webp`;
                await clone.write(`${C}/media/${fname}`, {quality: WEBP_QUALITY});
                resized.push({filename: fname, width: w});
            }
            resized.sort((a, b) => b.width - a.width);
        } else {
            // Video / andere Datei: nur Original speichern, keine Resize-Stufen
            await fs.copyFile(filePath, `${C}/media/${originalFilename}`);
        }

        const media = new Image({
            id,
            title: fields.title || '',
            filename: originalFilename,
            full: fullFilename || undefined,
            tags: fields.tags || [],
            resized,
            description: fields.description || '',
            altName: fields.altName || '',
            watermarks: (() => {
                // fields.watermark kann Array (mehrere) oder string (einzeln/legacy) sein
                const w = fields.watermark;
                if (Array.isArray(w)) return w.filter(Boolean);
                if (w) return [w];
                const def = settings.get('defaultWatermark');
                return def ? [def] : [];
            })(),
            visible: true,
            type: isImage ? 'default' : 'video',
            width: imgWidth,
            height: imgHeight,
        });

        await fs.writeFile(`${C}/media/${id}.json`, JSON.stringify(media, null, 2));
        if (!this.mediaOrder.includes(id)) this.mediaOrder.push(id);
        await fs.writeFile(`${C}/mediaOrder.json`, JSON.stringify(this.mediaOrder, null, 2));

        // Temporäre Upload-Datei löschen
        await fs.unlink(filePath).catch(() => {});

        return media;
    },

    async updateMedia(data) {
        // Alten Stand laden um WM-Änderung zu erkennen
        let oldWms = null;
        try {
            const old = JSON.parse(await fs.readFile(`${C}/media/${data.id}.json`, 'utf8'));
            this.normalizeMedia(old);
            oldWms = JSON.stringify(old.watermarks || []);
        } catch {}
        data.chDate = Date.now();
        this.normalizeMedia(data);
        await fs.writeFile(`${C}/media/${data.id}.json`, JSON.stringify(data, null, 2));
        // Wasserzeichen geändert → full + resized neu brennen
        const newWms = JSON.stringify(data.watermarks || []);
        if (oldWms !== null && oldWms !== newWms) {
            await this.rebuildWatermarkedImages(data.id);
        }
        return data;
    },

    // Generiert _full.webp und alle Resize-Stufen MIT Wasserzeichen neu (aus dem WM-freien Original)
    async rebuildWatermarkedImages(id) {
        const meta = await this.getMediaMeta(id);
        if (!meta.filename || !existsSync(`${C}/media/${meta.filename}`)) return;
        const isImageExt = ['jpg','jpeg','png','gif','webp','avif','bmp','tiff'].includes((meta.filename.split('.').pop() || '').toLowerCase());
        if (!isImageExt) return;

        const maxRes = settings.get('maxImageResolution') || 2800;
        const resolutions = settings.get('defaultResolutions') || [2200, 1600, 960, 600, 350, 160];
        const image = await Jimp.read(`${C}/media/${meta.filename}`);
        if (image.bitmap.width > maxRes) image.resize({w: maxRes});

        const wmIDs = meta.watermarks || [];

        // Full-Version (WebP); Legacy-PNG gleichen Stamms entfernen
        const fullFilename = `${id}_full.webp`;
        const fullImg = image.clone();
        await applyAllWatermarks(fullImg, wmIDs, this.watermarks);
        await fullImg.write(`${C}/media/${fullFilename}`, {quality: WEBP_QUALITY});
        await fs.unlink(`${C}/media/${id}_full.png`).catch(() => {});

        // Resize-Stufen (nur die, die im Meta existieren) – Dateiname ggf. auf .webp heben
        for (const r of meta.resized || []) {
            if (r.width >= image.bitmap.width) continue;
            const clone = image.clone();
            clone.resize({w: r.width});
            await applyAllWatermarks(clone, wmIDs, this.watermarks);
            if (!r.filename.endsWith('.webp')) {
                await fs.unlink(`${C}/media/${r.filename}`).catch(() => {});
                r.filename = r.filename.replace(/\.png$/i, '.webp');
            }
            await clone.write(`${C}/media/${r.filename}`, {quality: WEBP_QUALITY});
        }

        meta.full = fullFilename;
        meta.width = image.bitmap.width;
        meta.height = image.bitmap.height;
        await fs.writeFile(`${C}/media/${id}.json`, JSON.stringify(meta, null, 2));
    },

    // Einmalige Migration: bestehende PNG-Stufen/_full nach WebP (q80) konvertieren, PNGs entfernen.
    // Läuft als Hintergrund-Task nach dem Start – bis dahin liefern alte .png-URLs nahtlos das PNG
    // (getImg löst endungslos auf: .webp vor .png). Idempotent: konvertierte Dateien werden übersprungen.
    async migrateMediaToWebP() {
        let count = 0;
        let savedBytes = 0;
        for (const id of this.mediaOrder) {
            try {
                const metaFile = `${C}/media/${id}.json`;
                if (!existsSync(metaFile)) continue;
                const meta = this.normalizeMedia(JSON.parse(await fs.readFile(metaFile, 'utf8')));
                let changed = false;
                const convert = async (pngName) => {
                    const webpName = pngName.replace(/\.png$/i, '.webp');
                    const src = `${C}/media/${pngName}`;
                    if (!existsSync(src)) return pngName;
                    const before = (await fs.stat(src)).size;
                    const img = await Jimp.read(src);
                    await img.write(`${C}/media/${webpName}`, {quality: WEBP_QUALITY});
                    await fs.unlink(src);
                    savedBytes += before - (await fs.stat(`${C}/media/${webpName}`)).size;
                    count++;
                    return webpName;
                };
                if (meta.full && meta.full.endsWith('.png')) {
                    const nf = await convert(meta.full);
                    if (nf !== meta.full) { meta.full = nf; changed = true; }
                }
                for (const r of meta.resized || []) {
                    if (r.filename.endsWith('.png')) {
                        const nf = await convert(r.filename);
                        if (nf !== r.filename) { r.filename = nf; changed = true; }
                    }
                }
                if (changed) await fs.writeFile(metaFile, JSON.stringify(meta, null, 2));
            } catch (e) {
                console.error(`WebP-Migration ${id}:`, e.message);
            }
        }
        console.log(`WebP-Migration fertig: ${count} Bilddateien konvertiert, ${(savedBytes / 1e6).toFixed(1)} MB gespart`);
        ssg.markDirty('__all__');
    },

    async deleteMedia(id) {
        const file = `${C}/media/${id}.json`;
        if (existsSync(file)) {
            const meta = JSON.parse(await fs.readFile(file, 'utf8'));
            await fs.unlink(file).catch(() => {});
            await fs.unlink(`${C}/media/${meta.filename}`).catch(() => {});
            if (meta.full) await fs.unlink(`${C}/media/${meta.full}`).catch(() => {});
            for (const r of meta.resized || []) {
                await fs.unlink(`${C}/media/${r.filename}`).catch(() => {});
            }
        }
        this.mediaOrder = this.mediaOrder.filter(m => m !== id);
        await fs.writeFile(`${C}/mediaOrder.json`, JSON.stringify(this.mediaOrder, null, 2));
    },

    // Medium inkl. aller Bilddateien duplizieren – landet direkt nach dem Original in mediaOrder
    async duplicateMedia(id) {
        const meta = await this.getMediaMeta(id);
        const newId = helpers.createID();
        const now = Date.now();
        const copySuffix = (settings.get('defaultLanguage') === 'en') ? ' (copy)' : ' (Kopie)';

        const copy = {
            ...meta,
            id: newId,
            title: (meta.title || meta.filename || newId) + copySuffix,
            crDate: now,
            chDate: now,
        };

        // Originaldatei kopieren: <id>.<ext> → <newId>.<ext>
        const ext = (meta.filename || '').split('.').pop();
        copy.filename = `${newId}.${ext}`;
        await fs.copyFile(`${C}/media/${meta.filename}`, `${C}/media/${copy.filename}`);

        // Resize-Stufen kopieren: Dateinamen beginnen mit der alten ID
        copy.resized = (meta.resized || []).map(r => ({
            ...r,
            filename: newId + String(r.filename).slice(id.length),
        }));
        await Promise.all((meta.resized || []).map(async (r, i) => {
            await fs.copyFile(`${C}/media/${r.filename}`, `${C}/media/${copy.resized[i].filename}`);
        }));

        // Full-Version kopieren (mit gebranntem Wasserzeichen)
        if (meta.full) {
            copy.full = newId + String(meta.full).slice(id.length);
            await fs.copyFile(`${C}/media/${meta.full}`, `${C}/media/${copy.full}`);
        }

        await fs.writeFile(`${C}/media/${newId}.json`, JSON.stringify(copy, null, 2));

        const idx = this.mediaOrder.indexOf(id);
        this.mediaOrder.splice(idx >= 0 ? idx + 1 : this.mediaOrder.length, 0, newId);
        await fs.writeFile(`${C}/mediaOrder.json`, JSON.stringify(this.mediaOrder, null, 2));

        return copy;
    },

    // Normalisiert ein Media-Objekt: Legacy-Feld watermark (string) → watermarks (Array)
    normalizeMedia(meta) {
        if (meta && !Array.isArray(meta.watermarks)) {
            meta.watermarks = meta.watermark ? [meta.watermark] : [];
            delete meta.watermark;
        }
        return meta;
    },

    async getMediaOverview() {
        const metas = await Promise.all(
            this.mediaOrder.map(async id => {
                try {
                    return this.normalizeMedia(JSON.parse(await fs.readFile(`${C}/media/${id}.json`, 'utf8')));
                } catch { return null; }
            })
        );
        return metas.filter(Boolean);
    },

    async getMediaMeta(id) {
        const file = `${C}/media/${id}.json`;
        if (!existsSync(file)) throw new Error('Medium nicht gefunden');
        return this.normalizeMedia(JSON.parse(await fs.readFile(file, 'utf8')));
    },

    // ---------- Watermarks ----------
    async saveWatermark(fields, filePath) {
        const resolutions = settings.get('watermarkResolutions') || [80, 150, 300, 600, 1200];
        const id = fields.id || helpers.createID();

        const ext = (fields.filename || filePath).split('.').pop().toLowerCase();
        // Whitelist: Wasserzeichen müssen echte Rasterbilder sein (Jimp liest kein svg/html)
        if (!['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff', 'avif'].includes(ext)) {
            await fs.unlink(filePath).catch(() => {});
            throw new Error(`Dateityp .${ext} nicht erlaubt (Wasserzeichen: png, jpg, jpeg, webp, gif, bmp, tiff, avif)`);
        }
        const image = await Jimp.read(filePath);
        const originalFilename = `${id}.${ext}`;
        await image.write(`${C}/watermarks/${originalFilename}`);

        const resized = [];
        for (const w of resolutions) {
            if (w >= image.bitmap.width) continue;
            const clone = image.clone();
            clone.resize({w});
            const fname = `${id}_${w}.png`;
            await clone.write(`${C}/watermarks/${fname}`);
            resized.push({filename: fname, width: w});
        }
        resized.sort((a, b) => b.width - a.width);

        const wm = new Watermark({
            id,
            title: fields.title || '',
            filename: originalFilename,
            description: fields.description || '',
            resized,
            tiling: fields.tiling === 'true' || fields.tiling === true,
            size: parseFloat(fields.size) || 10,
            position: fields.position || 'bottom-right',
            opacity: parseFloat(fields.opacity) || 80,
            blendMode: fields.blendMode || 'normal',
        });

        this.watermarks[id] = wm;
        await fs.writeFile(`${C}/watermarks.json`, JSON.stringify(this.watermarks, null, 2));
        await fs.unlink(filePath).catch(() => {});
        return wm;
    },

    async updateWatermark(data) {
        data.chDate = Date.now();
        this.watermarks[data.id] = data;
        await fs.writeFile(`${C}/watermarks.json`, JSON.stringify(this.watermarks, null, 2));
        // Alle Medien, die dieses Wasserzeichen verwenden, neu brennen
        await this.rebuildMediaForWatermark(data.id);
        return data;
    },

    // Alle Medien mit diesem WM neu brennen (bei WM-Änderung)
    async rebuildMediaForWatermark(wmID) {
        for (const id of this.mediaOrder) {
            try {
                const meta = await this.getMediaMeta(id);
                if ((meta.watermarks || []).includes(wmID)) {
                    await this.rebuildWatermarkedImages(id);
                }
            } catch {}
        }
    },

    // Alle Medien mit mindestens einem WM neu brennen (für renderAll)
    async rebuildAllWatermarkedImages() {
        const ids = await this.listWatermarkedMediaIDs();
        for (const id of ids) {
            await this.rebuildWatermarkedImages(id);
        }
        console.log(`WM-Rebuild: ${ids.length} Medien neu gebrannt`);
        return ids.length;
    },

    // IDs aller Medien, die mindestens ein Wasserzeichen haben
    async listWatermarkedMediaIDs() {
        const ids = [];
        for (const id of this.mediaOrder) {
            try {
                const meta = await this.getMediaMeta(id);
                if ((meta.watermarks || []).length) ids.push(id);
            } catch {}
        }
        return ids;
    },

    async deleteWatermark(id) {
        const wm = this.watermarks[id];
        if (wm) {
            await fs.unlink(`${C}/watermarks/${wm.filename}`).catch(() => {});
            for (const r of wm.resized || []) {
                await fs.unlink(`${C}/watermarks/${r.filename}`).catch(() => {});
            }
            delete this.watermarks[id];
            await fs.writeFile(`${C}/watermarks.json`, JSON.stringify(this.watermarks, null, 2));
            // Medien, die dieses WM verwendeten: WM entfernen und neu brennen
            for (const mid of this.mediaOrder) {
                try {
                    const meta = await this.getMediaMeta(mid);
                    if ((meta.watermarks || []).includes(id)) {
                        meta.watermarks = meta.watermarks.filter(w => w !== id);
                        await fs.writeFile(`${C}/media/${mid}.json`, JSON.stringify(meta, null, 2));
                        await this.rebuildWatermarkedImages(mid);
                    }
                } catch {}
            }
        }
    },

    // ---------- Newsletters ----------
    async saveNewsletters() {
        await fs.writeFile(`${C}/newsletters.json`, JSON.stringify({newsletters: this.newsletters, recipients: this.recipients}, null, 2));
    },

    // Speichert einen Newsletter; isActive=true deaktiviert alle anderen (genau einer aktiv)
    async saveNewsletter(nl) {
        if (nl.isActive) {
            for (const other of this.newsletters) {
                if (other.id !== nl.id && other.isActive) other.isActive = false;
            }
        }
        const idx = this.newsletters.findIndex(n => n.id === nl.id);
        if (idx >= 0) this.newsletters[idx] = {...this.newsletters[idx], ...nl, chDate: Date.now()};
        else this.newsletters.push({...nl, crDate: Date.now(), chDate: Date.now()});
        await this.saveNewsletters();
        return this.newsletters.find(n => n.id === nl.id);
    },

    getActiveNewsletter() {
        return this.newsletters.find(n => n.isActive) || null;
    },

    // Block (Kopie) in den aktiven Newsletter übertragen
    async copyItemToActiveNewsletter(itemID) {
        const nl = this.getActiveNewsletter();
        if (!nl) throw new Error('Kein aktiver Newsletter vorhanden');
        const copy = await this.duplicateItem(itemID);
        nl.content = nl.content || [];
        nl.content.push(copy.id);
        nl.chDate = Date.now();
        await this.saveNewsletters();
        return {newsletter: nl, item: copy};
    },

    // ---------- Newsletter-Empfänger ----------
    getRecipients() {
        return this.recipients;
    },

    async addRecipient(email, name = '', message = '') {
        const mail = String(email || '').trim().toLowerCase();
        if (!mail || !mail.includes('@')) throw new Error('Ungültige E-Mail');
        const cleanName = String(name || '').trim();
        const cleanMessage = String(message || '').trim();
        const existing = this.recipients.find(r => r.email === mail);
        if (existing) {
            if (!existing.active) { existing.active = true; existing.chDate = Date.now(); }
            // Name/Nachricht nachtragen, falls neu übergeben und noch nicht gesetzt
            if (cleanName && !existing.name) { existing.name = cleanName; existing.chDate = Date.now(); }
            if (cleanMessage && !existing.message) { existing.message = cleanMessage; existing.chDate = Date.now(); }
            await this.saveNewsletters();
            return {recipient: existing, already: true};
        }
        const recipient = {email: mail, name: cleanName, message: cleanMessage, active: true, crDate: Date.now()};
        this.recipients.push(recipient);
        await this.saveNewsletters();
        return {recipient, already: false};
    },

    async removeRecipient(email) {
        const mail = String(email || '').trim().toLowerCase();
        const before = this.recipients.length;
        this.recipients = this.recipients.filter(r => r.email !== mail);
        await this.saveNewsletters();
        return before !== this.recipients.length;
    },

    async setRecipientActive(email, active) {
        const mail = String(email || '').trim().toLowerCase();
        const r = this.recipients.find(x => x.email === mail);
        if (!r) return false;
        r.active = !!active;
        r.chDate = Date.now();
        await this.saveNewsletters();
        return true;
    },
};

export default manageContents;
