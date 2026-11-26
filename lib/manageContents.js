'use strict';

// Zentrale Datenverwaltung: lädt alle JSON-Dateien aus contents/ in den RAM,
// stellt CRUD-Operationen bereit und triggert bei Änderungen die SSG-Neugenerierung.

import {promises as fs, existsSync} from 'fs';
import {Jimp} from 'jimp';

import Item from '../classes/Item.js';
import Page from '../classes/Page.js';
import Image from '../classes/Image.js';
import Watermark from '../classes/Watermark.js';
import settings from './settings.js';
import helpers from './helpers.js';
import ssg from './ssg.js';

const C = './contents';

const manageContents = {
    pages: [],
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
        if (existsSync(structFile)) {
            const data = JSON.parse(await fs.readFile(structFile, 'utf8'));
            this.pages = data.pages || [];
        } else {
            // Initiale Struktur mit Root-Seite
            const root = new Page({id: 'root', title: 'Wurzel', slug: 'root'});
            this.pages = [root];
            await this.savePages();
        }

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
    },

    // ---------- Pages ----------
    async savePages() {
        this.pages.forEach(p => { p.chDate = Date.now(); });
        await fs.writeFile(`${C}/structure.json`, JSON.stringify({pages: this.pages}, null, 2));
        ssg.markDirty('__all__');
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
        } else {
            if (data.slug) data.slug = this.uniqueSlug(data.slug, data.id);
            this.pages.push(new Page(data));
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

    async saveItem(data) {
        data.chDate = Date.now();
        await fs.writeFile(`${C}/items/${data.id}.json`, JSON.stringify(data, null, 2));
        // SSG für alle Seiten, die dieses Item enthalten, als dirty markieren
        const pagesWithItem = this.pages.filter(p => (p.content || []).includes(data.id));
        pagesWithItem.forEach(p => ssg.markDirty(p.id));
        // Auch rekursiv für Container-Kinder
        if (data.children?.length) {
            for (const childID of data.children) {
                const childPages = this.pages.filter(p => (p.content || []).includes(childID));
                childPages.forEach(p => ssg.markDirty(p.id));
            }
        }
        return data;
    },

    async createItem({pageID, index, type = 'text', parentItemID = null}) {
        const item = new Item({type});
        await fs.writeFile(`${C}/items/${item.id}.json`, JSON.stringify(item, null, 2));

        if (parentItemID) {
            // In Container einfügen
            const parent = await this.getItem(parentItemID);
            parent.children = parent.children || [];
            parent.children.splice(index ?? parent.children.length, 0, item.id);
            await this.saveItem(parent);
        } else {
            const page = this.getPage(pageID);
            if (!page) throw new Error('Seite nicht gefunden');
            page.content = page.content || [];
            page.content.splice(index ?? page.content.length, 0, item.id);
            await this.savePages();
        }
        return item;
    },

    async removeItem(id) {
        // Aus allen Seiten und Containern entfernen
        for (const page of this.pages) {
            if (page.content?.includes(id)) {
                page.content = page.content.filter(c => c !== id);
            }
        }
        // Auch aus Container-children entfernen
        const allItems = await this.listAllItemIDs();
        for (const itemID of allItems) {
            try {
                const item = await this.getItem(itemID);
                if (item.children?.includes(id)) {
                    item.children = item.children.filter(c => c !== id);
                    await this.saveItem(item);
                }
            } catch {}
        }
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

    async moveItem({itemID, targetPageID, targetIndex, targetParentItemID = null}) {
        // Aus alter Position entfernen
        if (targetParentItemID) {
            const oldParent = await this.findParentItem(itemID);
            if (oldParent) {
                oldParent.children = oldParent.children.filter(c => c !== itemID);
                await this.saveItem(oldParent);
            }
            const newParent = await this.getItem(targetParentItemID);
            newParent.children = newParent.children || [];
            newParent.children.splice(targetIndex, 0, itemID);
            await this.saveItem(newParent);
        } else {
            for (const page of this.pages) {
                if (page.content?.includes(itemID)) {
                    page.content = page.content.filter(c => c !== itemID);
                }
            }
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
            } catch {}
        }
        return null;
    },

    async duplicateItem(id) {
        const original = await this.getItem(id);
        const copy = new Item({...original, id: null});
        delete copy.id;
        const newItem = new Item(copy);
        await fs.writeFile(`${C}/items/${newItem.id}.json`, JSON.stringify(newItem, null, 2));
        return newItem;
    },

    // ---------- Media ----------
    async saveMedia(fields, filePath) {
        const resolutions = settings.get('defaultResolutions') || [2200, 1600, 960, 600, 350, 160];
        const maxRes = settings.get('maxImageResolution') || 2800;
        const id = fields.id || helpers.createID();

        const ext = (fields.filename || filePath).split('.').pop().toLowerCase();
        const originalFilename = `${id}.${ext}`;
        const isImage = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'tiff'].includes(ext);

        let resized = [];
        let imgWidth = 0;
        let imgHeight = 0;
        if (isImage) {
            // Original einlesen und ggf. verkleinern
            const image = await Jimp.read(filePath);
            if (image.bitmap.width > maxRes) {
                image.resize({w: maxRes});
            }
            imgWidth = image.bitmap.width;
            imgHeight = image.bitmap.height;
            await image.write(`${C}/media/${originalFilename}`);
            // Resize-Stufen erzeugen
            for (const w of resolutions) {
                if (w >= image.bitmap.width) continue;
                const clone = image.clone();
                clone.resize({w});
                const fname = `${id}_${w}.png`;
                await clone.write(`${C}/media/${fname}`);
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
        data.chDate = Date.now();
        this.normalizeMedia(data);
        await fs.writeFile(`${C}/media/${data.id}.json`, JSON.stringify(data, null, 2));
        return data;
    },

    async deleteMedia(id) {
        const file = `${C}/media/${id}.json`;
        if (existsSync(file)) {
            const meta = JSON.parse(await fs.readFile(file, 'utf8'));
            await fs.unlink(file).catch(() => {});
            await fs.unlink(`${C}/media/${meta.filename}`).catch(() => {});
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

        const image = await Jimp.read(filePath);
        const ext = (fields.filename || filePath).split('.').pop().toLowerCase();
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
        return data;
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
        }
    },

    // ---------- Newsletters ----------
    async saveNewsletters() {
        await fs.writeFile(`${C}/newsletters.json`, JSON.stringify({newsletters: this.newsletters, recipients: this.recipients}, null, 2));
    },

    // ---------- Newsletter-Empfänger ----------
    getRecipients() {
        return this.recipients;
    },

    async addRecipient(email) {
        const mail = String(email || '').trim().toLowerCase();
        if (!mail || !mail.includes('@')) throw new Error('Ungültige E-Mail');
        const existing = this.recipients.find(r => r.email === mail);
        if (existing) {
            if (!existing.active) { existing.active = true; await this.saveNewsletters(); }
            return {recipient: existing, already: true};
        }
        const recipient = {email: mail, active: true, crDate: Date.now()};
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
