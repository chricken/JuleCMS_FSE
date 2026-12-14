'use strict';

// Serverseitiger Renderer: erzeugt statisches HTML für eine Seite in einer Sprache.
// Verwendet das aktive Layout für CSS-Pfade und Grundstruktur. Farbschemata (day/night/hicontrast) sind clientseitig umschaltbar.

import settings from './settings.js';
import manageContents from './manageContents.js';
import {BLOCK_TYPES} from './blocks.js';
import {buildCells, normalizeCells} from '../public/be/assets/js/gallery.js';
import {promises as fs, readFileSync} from 'fs';

// SVG-Icons für Farbschema-Switcher serverseitig laden (einmalig cachen)
let schemeIcons = null;
const loadSchemeIcons = async () => {
    if (schemeIcons) return schemeIcons;
    const read = async (name) => {
        try { return await fs.readFile(`./public/assets/img/icons/${name}.svg`, 'utf8'); }
        catch { return ''; }
    };
    schemeIcons = {
        day: await read('sun'),
        night: await read('moon'),
        hicontrast: await read('contrast'),
        mousefx: await read('mousefx'),
        mail: await read('mail')
    };
    return schemeIcons;
};

const escapeHTML = (str) => String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// Nur ungefährliche URL-Schemes erlauben (kein javascript:, data:, vbscript: ...)
const safeUrl = (url) => {
    const u = String(url || '').trim();
    if (/^(https?|mailto|tel):/i.test(u)) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return '#';
    return u; // relativ, #anker, /pfad
};

// Einfacher Markdown-Renderer (inline + basic blocks)
const renderMD = (text) => {
    if (!text) return '';
    let html = escapeHTML(text);
    // Code
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    // Fett
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    // Kursiv
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    html = html.replace(/_([^_]+)_/g, '<em>$1</em>');
    // Links [text](url)
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, t, u) => `<a href="${safeUrl(u)}">${t}</a>`);
    // Zeilenumbrüche
    html = html.replace(/\n/g, '<br>');
    return html;
};

const getLocalized = (obj, field, lang, defaultLang) => {
    if (lang !== defaultLang) {
        const localized = obj[`${field}_${lang}`];
        if (localized) return localized;
    }
    return obj[field] || '';
};

// Vorfahren-Kette: [root, ..., page]
const ancestorsOf = (pages, page) => {
    const chain = [page];
    let cur = page;
    while (cur && cur.id !== 'root') {
        const parent = pages.find(p => (p.children || []).includes(cur.id));
        if (!parent) break;
        chain.unshift(parent);
        cur = parent;
    }
    return chain;
};

// Vererbung: erstes nicht-leere Feld von der Seite selbst hoch bis root.
// Rückgabe: {value, fromPageID} – fromPageID = null wenn überall leer
const inherited = (pages, page, field, lang, defaultLang) => {
    const chain = ancestorsOf(pages, page);
    for (let i = chain.length - 1; i >= 0; i--) {
        const p = chain[i];
        const val = getLocalized(p, field, lang, defaultLang);
        if (val !== undefined && val !== null && String(val).trim?.() !== '' && (!Array.isArray(val) || val.length > 0)) {
            return {value: val, fromPageID: p.id, fromTitle: p.title};
        }
    }
    return {value: Array.isArray(page[field]) ? [] : '', fromPageID: null};
};

// ---------- Block-Rendering (serverseitig, rekursiv für Container) ----------
const renderBlockRecursive = async (item, lang, defaultLang, depth = 0) => {
    const type = item.type || 'text';
    const def = BLOCK_TYPES[type] || BLOCK_TYPES.text;
    const title = getLocalized(item, 'title', lang, defaultLang);
    const content = getLocalized(item, 'content', lang, defaultLang);

    switch (type) {
        case 'heading': {
            const level = Math.min(6, Math.max(1, item.settings?.level || 2));
            return `<h${level} class="block block-heading">${renderMD(title || content)}</h${level}>`;
        }
        case 'text':
            return `<div class="block block-text">${title ? `<h3 class="block-title">${renderMD(title)}</h3>` : ''}<div class="block-content content-md">${renderMD(content)}</div>${renderLinks(item.links)}</div>`;
        case 'divider':
            return `<hr class="block block-divider">`;
        case 'textImageLeft':
        case 'textImageRight':
        case 'textImageBottom': {
            const pos = type.replace('textImage', '').toLowerCase();
            const imageIDs = item.images || [];
            // Slideshow nur wenn aktiviert (default: an) UND mehr als ein Bild.
            // Sonst alle Bilder einzeln in N Spalten (default 2 bei left/right, 3 bei bottom).
            const useSlideshow = imageIDs.length > 1 && item.settings?.slideshow !== false;
            const cols = Math.max(1, Math.min(6, parseInt(item.settings?.columns, 10) || (pos === 'bottom' ? 3 : 2)));
            let mediaHTML;
            let multiCls = '';
            let mediaStyle = '';
            if (useSlideshow) {
                mediaHTML = await renderSlideshow(item, lang, true);
            } else {
                if (imageIDs.length > 1) {
                    multiCls = ' text-image-multi';
                    mediaStyle = ` style="--img-cols:${cols}"`;
                }
                // Zielbreite: left/right ~ halbe Spalte (960), bottom volle Breite / cols (1600/cols, mind. 600)
                const tw = pos === 'bottom' ? Math.max(600, Math.round(1600 / cols)) : 960;
                mediaHTML = (await Promise.all(imageIDs.map(id => renderMedia(id, lang, '', tw)))).filter(Boolean).join('');
            }
            return `<div class="block block-text-image text-image-wrap text-image-${pos}${multiCls}">
                <div class="text-image-media"${mediaStyle}>${mediaHTML}</div>
                <div class="text-image-text">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="content-md">${renderMD(content)}</div>${renderLinks(item.links)}</div>
            </div>`;
        }
        case 'image': // Legacy-Alias: als Galerie mit einem Bild
        case 'gallery': {
            return await renderGallery(item, lang, defaultLang, title);
        }
        case 'slideshow': // Fallback für bestehende Items (Block-Typ wurde entfernt; textImage* rendern bei mehreren Medien weiterhin eingebettete Slideshow)
        {
            const ss = await renderSlideshow(item, lang, false);
            return `<div class="block block-slideshow-wrap">${title ? `<h3>${renderMD(title)}</h3>` : ''}${ss}</div>`;
        }
        case 'columns': {
            const count = item.settings?.count || 2;
            // Kinder rekursiv rendern und auf Spalten verteilen
            const children = await manageContents.getItems(item.children || []);
            const cells = await Promise.all(children.map(c => renderBlockRecursive(c, lang, defaultLang, depth + 1)));
            const colsHTML = Array.from({length: count}, (_, i) => {
                const cellBlocks = cells.filter((_, idx) => idx % count === i);
                return `<div class="column-cell">${cellBlocks.join('\n')}</div>`;
            }).join('\n');
            return `<div class="block block-columns" data-cols="${count}">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="columns-row" style="--cols:${count}">${colsHTML}</div></div>`;
        }
        case 'accordion': {
            const children = await manageContents.getItems(item.children || []);
            const itemsHTML = await Promise.all(children.map(async (c, i) => {
                const inner = await renderBlockRecursive(c, lang, defaultLang, depth + 1);
                const cTitle = getLocalized(c, 'title', lang, defaultLang) || `Eintrag ${i + 1}`;
                return `<div class="accordion-item"><div class="accordion-item-header">${escapeHTML(cTitle)}</div><div class="accordion-item-body">${inner}</div></div>`;
            }));
            return `<div class="block block-accordion">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="accordion-list">${itemsHTML.join('\n')}</div></div>`;
        }
        case 'contactForm': {
            // E-Mail Pflicht (live clientseitig validiert), Name + Nachricht optional
            const phName = lang === 'en' ? 'Name (optional)' : 'Name (optional)';
            const phMail = lang === 'en' ? 'Email address *' : 'E-Mail-Adresse *';
            const phMsg  = lang === 'en' ? 'Message (optional)' : 'Nachricht (optional)';
            const btnLabel = lang === 'en' ? 'Send' : 'Senden';
            return `<div class="block block-contact">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="content-md">${renderMD(content)}</div><div class="form-msg" role="status" aria-live="polite"></div><form class="contact-form" data-action="/api/contact"><input type="text" name="name" placeholder="${phName}" autocomplete="name"><input type="email" name="email" required placeholder="${phMail}" autocomplete="email"><p class="form-error" data-error-for="email" aria-live="polite"></p><textarea name="message" rows="4" placeholder="${phMsg}"></textarea><input type="hidden" name="lang" value="${lang}"><button type="submit">${btnLabel}</button></form></div>`;
        }
        case 'fileDownload':
            return `<div class="block block-file">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="content-md">${renderMD(content)}</div></div>`;
        case 'linkCard': {
            const linkUrl = (item.linkUrl || '').trim() || '#';
            const imageIDs = item.images || [];
            // Slideshow nur wenn explizit aktiviert UND mehr als ein Bild
            const useSlideshow = imageIDs.length > 1 && item.settings?.slideshow === true;
            let mediaHTML;
            let mediaCls = 'link-card-media';
            if (useSlideshow) {
                mediaHTML = await renderSlideshow(item, lang, true);
            } else {
                mediaCls += ' link-card-media-wrap';
                mediaHTML = (await Promise.all(imageIDs.map(id => renderMedia(id, lang, '', 600)))).filter(Boolean).join('');
            }
            // Externe Links in neuem Tab öffnen
            const isExternal = /^https?:\/\//i.test(linkUrl);
            const targetAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
            return `<a class="block block-link-card" href="${safeUrl(escapeHTML(linkUrl))}"${targetAttr}>
    <div class="${mediaCls}">${mediaHTML}</div>
    ${title ? `<h3 class="link-card-title">${renderMD(title)}</h3>` : ''}
</a>`;
        }
        default:
            return `<div class="block block-default">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="content-md">${renderMD(content)}</div>${renderLinks(item.links)}</div>`;
    }
};

// Öffentliche Wrapper (async wegen rekursiver Container)
const renderBlock = (item, lang, defaultLang) => renderBlockRecursive(item, lang, defaultLang);

const renderLinks = (links) => {
    if (!links?.length) return '';
    return `<ul class="block-links">${links.map(l => `<li><a href="${safeUrl(escapeHTML(l.url))}"${l.target ? ` target="${escapeHTML(l.target)}"` : ''}>${escapeHTML(l.legend || l.url)}</a></li>`).join('')}</ul>`;
};

// ---------- Galerie: CSS-Grid aus cells oder Template-Fallback ----------
const renderGallery = async (item, lang, defaultLang, title) => {
    const imageIDs = item.images || [];
    const columns = Math.max(1, parseInt(item.settings?.columns, 10) || 3);
    const rowHeight = Math.max(40, parseInt(item.settings?.rowHeight, 10) || 200);
    const template = item.settings?.template || item.settings?.layout || 'equal';

    // Zellen: gespeicherte cells normalisieren (sauberes Raster), sonst aus Template bauen
    let cells = Array.isArray(item.cells) && item.cells.length
        ? normalizeCells(item.cells, columns, imageIDs.length)
        : buildCells(template, columns, imageIDs.length);

    // Bilder rendern und in Zellen packen (leere Zellen imageIndex:null überspringen).
    // Zielbreite pro Zelle: geschätzte Zellenbreite = Container(1600) / columns * colSpan, mind. 350.
    const cellHTML = await Promise.all(cells.filter(c => c.imageIndex !== null && c.imageIndex !== undefined).map(async (cell) => {
        const mediaID = imageIDs[cell.imageIndex];
        if (!mediaID) return '';
        const targetW = Math.max(350, Math.round(1600 / columns * (cell.colSpan || 1)));
        const img = await renderMedia(mediaID, lang, 'gallery-cell-img', targetW);
        const style = `grid-column:${cell.col + 1} / span ${cell.colSpan};grid-row:${cell.row + 1} / span ${cell.rowSpan}`;
        return `<div class="gallery-cell" style="${style}">${img}</div>`;
    }));

    const gridStyle = `grid-template-columns:repeat(${columns},1fr);grid-auto-rows:${rowHeight}px`;
    return `<div class="block block-gallery gallery-template-${escapeHTML(template)}" data-columns="${columns}" data-row-height="${rowHeight}">
    ${title ? `<h3 class="block-title">${renderMD(title)}</h3>` : ''}
    <div class="gallery-grid" style="${gridStyle}">${cellHTML.filter(Boolean).join('\n')}</div>
</div>`;
};

// Wählt die kleinste Resize-Stufe >= targetWidth (nächstgrößere zur benötigten Auflösung).
// Fallback: größte verfügbare Stufe. targetWidth=0 → größte Stufe.
const pickResized = (meta, targetWidth = 0) => {
    const resized = meta?.resized || [];
    if (!resized.length) return null;
    const sorted = [...resized].sort((a, b) => a.width - b.width); // aufsteigend
    if (!targetWidth) return sorted[sorted.length - 1].filename; // größte
    const match = sorted.find(r => r.width >= targetWidth);
    return (match || sorted[sorted.length - 1]).filename;
};

const renderImage = async (id, lang, cls = '', targetWidth = 0) => {
    // serverseitig: <img> mit zur Zielbreite nächstgrößerer Resize-Stufe + alt-Text aus den Media-Meta.
    // Lightbox lädt separat die _full-Version (große Auflösung nur bei Klick).
    let alt = '';
    let src = `/api/getImg/media/${escapeHTML(id)}_600`;
    try {
        const meta = await manageContents.getMediaMeta(id);
        alt = meta.altName || meta.title || '';
        const picked = pickResized(meta, targetWidth);
        if (picked) src = `/api/getImg/media/${picked}`;
    } catch {}
    return `<img class="${cls} block-img" data-media-id="${escapeHTML(id)}" src="${src}" alt="${escapeHTML(alt)}" loading="lazy">`;
};

// Video-Player (pausiert startend, große Play-Taste, Progress, Lautstärke) – kein Wasserzeichen, keine Skalierung
const renderVideoPlayer = (meta, cls = '') => {
    const src = `/api/getImg/media/${escapeHTML(meta.filename)}`;
    const title = escapeHTML(meta.title || meta.altName || '');
    return `<div class="video-player ${cls}" data-media-id="${escapeHTML(meta.id)}">
    <video class="video-el" preload="metadata" playsinline${title ? ` aria-label="${title}"` : ''} src="${src}"></video>
    <button type="button" class="video-big-play" aria-label="Abspielen"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></button>
    <div class="video-bar">
        <button type="button" class="video-pp" aria-label="Play/Pause"></button>
        <input type="range" class="video-progress" min="0" max="1000" value="0" aria-label="Fortschritt">
        <span class="video-time">0:00 / 0:00</span>
        <input type="range" class="video-volume" min="0" max="1" step="0.05" value="1" aria-label="Lautstärke">
    </div>
</div>`;
};

// Rendert ein Medium – Bild (<img>) oder Video (Player), je nach Media-Typ
const renderMedia = async (id, lang, cls = '', targetWidth = 0) => {
    try {
        const meta = await manageContents.getMediaMeta(id);
        if (meta.type === 'video') return renderVideoPlayer(meta, cls);
    } catch {}
    return renderImage(id, lang, cls, targetWidth);
};

// Slideshow mit Fadeover (CSS-Crossfade via .slide.active). Bei embedded (in textImage*) immer Autoplay.
const renderSlideshow = async (item, lang, embedded = false) => {
    const images = item.images || [];
    const slides = await Promise.all(images.map(async (id, i) =>
        `<div class="slide${i === 0 ? ' active' : ''}">${await renderMedia(id, lang, '', 1600)}</div>`
    ));
    // Höhe des Tracks über das Seitenverhältnis des ersten Bildes (Fallback 3/2 in CSS)
    let ratioAttr = '';
    try {
        const meta = await manageContents.getMediaMeta(images[0]);
        if (meta?.width && meta?.height) ratioAttr = ` style="aspect-ratio:${meta.width}/${meta.height}"`;
    } catch {}
    // Nur bei mehr als einem Medium: Bedienelemente + Autoplay. Sonst statisches Einzelmedium.
    const multi = images.length > 1;
    const autoplay = (embedded && multi) ? 'true' : String(multi && (item.settings?.autoplay || false));
    const interval = item.settings?.interval || 5000;
    const controls = multi
        ? '<button type="button" class="slide-prev" aria-label="Zurück">‹</button><button type="button" class="slide-next" aria-label="Weiter">›</button>'
        : '';

    return `<div class="block-slideshow slideshow-fade${embedded ? ' slideshow-embedded' : ''}${multi ? '' : ' slideshow-single'}" data-autoplay="${autoplay}" data-interval="${interval}">
    <div class="slideshow-track"${ratioAttr}>${slides.join('\n')}</div>
    ${controls}
</div>`;
};

// ---------- Seiten-Rendering ----------
// Kompletter URL-Pfad einer Seite aus Vorfahren-Slugs: /slug1/slug2
const pagePath = (pages, p) => {
    const chain = ancestorsOf(pages, p).filter(x => x.id !== 'root');
    return '/' + chain.map(x => encodeURIComponent(x.slug || x.id)).join('/');
};

// ---------- Navigation ----------
// Ebene 1: Kinder von root, horizontal. Ebene 2: Kinder der aktiven Seite als eigene Zeile darunter.
// Ab Ebene 3: verschachtelt (nested) unter dem jeweiligen Ebene-2-Punkt. Mobil: Hamburger (siehe CSS/JS).
const navLink = (pages, p, currentPage, lang, defaultLang) => {
    const title = getLocalized(p, 'title', lang, defaultLang);
    const href = (lang === defaultLang ? '' : `/${lang}`) + pagePath(pages, p);
    const isActive = p.id === currentPage?.id;
    const isAncestor = currentPage && ancestorsOf(pages, currentPage).some(a => a.id === p.id && a.id !== currentPage.id);
    const cls = isActive ? 'active' : (isAncestor ? 'ancestor' : '');
    return `<a href="${href}"${cls ? ` class="${cls}"` : ''}>${escapeHTML(title)}</a>`;
};

const visibleChildren = (pages, parentID) => {
    const parent = pages.find(p => p.id === parentID);
    return (parent?.children || [])
        .map(id => pages.find(p => p.id === id))
        .filter(p => p && p.visible && p.menuVisible !== false);
};

// rekursiv: Kinder werden als verschachtelte <ul> direkt unter dem Elternelement eingebaut.
// Unterseiten werden nur gerendert, wenn die Elternseite die aktive Seite oder ein Vorfahr ist
// ("geöffnete" Seite) – sonst bleibt der Zweig zugeklappt.
const buildNavTree = (pages, parentID, currentPage, lang, defaultLang, depth) => {
    // root ist immer offen; alle anderen nur wenn in der Vorfahren-Kette der aktiven Seite
    const chainIDs = currentPage ? ancestorsOf(pages, currentPage).map(p => p.id) : [];
    if (parentID !== 'root' && !chainIDs.includes(parentID)) return '';
    const kids = visibleChildren(pages, parentID);
    if (!kids.length) return '';
    const items = kids.map(p => {
        const sub = buildNavTree(pages, p.id, currentPage, lang, defaultLang, depth + 1);
        return `<li>${navLink(pages, p, currentPage, lang, defaultLang)}${sub ? `<ul class="nav-level-${depth + 1}">${sub}</ul>` : ''}</li>`;
    }).join('');
    return items;
};

const buildNav = (pages, currentPage, lang, defaultLang) => {
    const level0HTML = buildNavTree(pages, 'root', currentPage, lang, defaultLang, 0);
    if (!level0HTML) return '';
    const burger = `<button type="button" class="nav-toggle" aria-label="Menü" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg></button>`;
    return `<nav class="main-nav">${burger}<ul class="nav-level-0">${level0HTML}</ul></nav>`;
};

export const renderPageHTML = async ({page, lang}) => {
    const layout = settings.get('layout') || 'classic';
    const langs = settings.get('languages') || ['de'];
    const defaultLang = settings.get('defaultLanguage') || 'de';
    const baseURL = settings.get('baseURL') || '';
    const allPages = manageContents.pages;

    const title = getLocalized(page, 'title', lang, defaultLang);
    // Vererbte Felder: leer auf der Seite → Wert von Parent (bis root)
    const description = inherited(allPages, page, 'description', lang, defaultLang).value;
    const metaTitle = inherited(allPages, page, 'metaTitle', lang, defaultLang).value || title;
    const metaDescription = inherited(allPages, page, 'metaDescription', lang, defaultLang).value || description;
    const metaKeywords = inherited(allPages, page, 'metaKeywords', lang, defaultLang).value;
    const ogTitle = inherited(allPages, page, 'ogTitle', lang, defaultLang).value || metaTitle;
    const ogDescription = inherited(allPages, page, 'ogDescription', lang, defaultLang).value || metaDescription;
    const ogImage = inherited(allPages, page, 'ogImage', lang, defaultLang).value;
    const previewImage = inherited(allPages, page, 'previewImage', lang, defaultLang).value;

    // Blöcke laden und rendern (async wegen rekursiver Container)
    const blockIDs = page.content || [];
    const items = await manageContents.getItems(blockIDs);
    const blocksHTML = (await Promise.all(items.map(item => renderBlockRecursive(item, lang, defaultLang)))).join('\n');

    // Kontaktformular-JS nur laden, wenn die Seite (inkl. Container-Kinder) einen contactForm-Block enthält
    const pageHasContactForm = async (list) => {
        for (const it of list) {
            if (it.type === 'contactForm') return true;
            if (Array.isArray(it.children) && it.children.length) {
                const kids = await manageContents.getItems(it.children);
                if (await pageHasContactForm(kids)) return true;
            }
        }
        return false;
    };
    const contactFormScript = (await pageHasContactForm(items))
        ? '<script type="module" src="/assets/js/contactForm.js"></script>'
        : '';

    // Newsletter-Float: global in Settings -> Allgemein aktiv und nicht pro Seite deaktiviert
    // (Seiteneinstellungen -> "Newsletter-Float auf dieser Seite deaktivieren").
    // Ohne JS funktioniert das Formular als normaler POST -> 303 auf /subscribe (Bestätigungsseite).
    const nlFloat = settings.get('newsletterFloat');
    const nlFloatOn = nlFloat && nlFloat.enabled === true && page.newsletterFloatDisabled !== true;
    const nlT = {
        text: lang === 'en' ? 'Subscribe to our newsletter:' : 'Melden Sie sich für unseren Newsletter an:',
        emailPh: lang === 'en' ? 'Email address *' : 'E-Mail-Adresse *',
        namePh: lang === 'en' ? 'Name (optional)' : 'Name (optional)',
        submit: lang === 'en' ? 'Subscribe' : 'Anmelden',
        close: lang === 'en' ? 'Close' : 'Schließen',
        bubble: lang === 'en' ? 'Open newsletter signup' : 'Newsletter-Anmeldung öffnen',
    };
    const nlIcons = await loadSchemeIcons();   // für das Bubble-Icon (mail.svg)
    const nlFloatHTML = nlFloatOn ? `<aside class="newsletter-float" id="newsletterFloat" role="complementary" aria-label="Newsletter">
    <button type="button" class="nl-float-close" aria-label="${escapeHTML(nlT.close)}" title="${escapeHTML(nlT.close)}">&times;</button>
    <h2 class="nl-float-title">Newsletter</h2>
    <p class="nl-float-text">${escapeHTML(nlT.text)}</p>
    <form class="nl-float-form" action="/api/subscribe" method="post">
        <input type="email" name="email" required placeholder="${escapeHTML(nlT.emailPh)}" aria-label="${escapeHTML(nlT.emailPh)}">
        <input type="text" name="name" placeholder="${escapeHTML(nlT.namePh)}" aria-label="${escapeHTML(nlT.namePh)}">
        <input type="hidden" name="lang" value="${escapeHTML(lang)}">
        <button type="submit" class="nl-float-submit">${escapeHTML(nlT.submit)}</button>
        <p class="nl-float-msg" hidden></p>
    </form>
</aside>
<button type="button" class="nl-float-bubble" id="nlFloatBubble" hidden aria-label="${escapeHTML(nlT.bubble)}" title="${escapeHTML(nlT.bubble)}">${nlIcons.mail || ''}</button>` : '';
    const nlFloatScript = nlFloatOn ? '<script type="module" src="/assets/js/newsletterFloat.js"></script>' : '';

    // Sprachumschalter (mit vollem Seitenpfad)
    const fullPath = pagePath(allPages, page);
    const langSwitcher = langs.length > 1 ? `<div class="lang-switcher">${langs.map(l => {
        const href = l === defaultLang ? fullPath : `/${l}${fullPath}`;
        return `<a href="${href}"${l === lang ? ' class="active"' : ''}>${l.toUpperCase()}</a>`;
    }).join('')}</div>` : '';

    // Farbschema-Switcher: 3 Icon-Buttons (day/night/hicontrast) – Position im Header ist layout-abhängig (CSS)
    const icons = await loadSchemeIcons();
    const schemes = ['day', 'night', 'hicontrast'];
    const schemeLabels = {day: 'Hell', night: 'Dunkel', hicontrast: 'Kontrast'};
    // Mauseffekt-Toggle nur rendern, wenn in den Settings überhaupt aktiviert (Zustand selbst clientseitig via localStorage)
    const mouseFxCfg = settings.get('mouseFx');
    const mouseFxToggle = mouseFxCfg && mouseFxCfg.enabled === true
        ? `<button type="button" class="mousefx-toggle" data-mousefx-toggle aria-pressed="true" title="${lang === 'en' ? 'Toggle mouse effects' : 'Mauseffekte an/aus'}" aria-label="${lang === 'en' ? 'Toggle mouse effects' : 'Mauseffekte an/aus'}">${icons.mousefx || ''}</button>`
        : '';
    const schemeSwitcher = `<div class="scheme-switcher">${schemes.map(t => {
        const icon = icons[t] || '';
        const label = schemeLabels[t] || t;
        return `<button type="button" data-color-scheme="${t}" title="${label}" aria-label="Farbschema ${label}">${icon}</button>`;
    }).join('')}${mouseFxToggle}</div>`;

    // Theme vor dem CSS-Paint setzen (aus localStorage, clientseitig)
    const schemePreload = `<script>try{var t=localStorage.getItem('juleColorScheme')||'day';document.documentElement.setAttribute('data-color-scheme',t);}catch(e){}</script>`;

    // Globale Grafiken aus den Settings (alle optional)
    const siteIcon = settings.get('siteIcon');
    const headerImage = settings.get('headerImage');
    const footerImage = settings.get('footerImage');
    const bgImage = settings.get('backgroundImage');
    const bgEnabled = settings.get('backgroundImageEnabled') === true && bgImage;
    // Favicon: siteIcon automatisch als Favicon (160px-Stufe), Fallback /favicon.png
    const faviconHref = siteIcon
        ? `/api/getImg/media/${escapeHTML(siteIcon)}_160`
        : '/favicon.png';
    // Hintergrundbild als CSS-Variable auf <body> (überschreibt Layout-Default via .has-custom-bg)
    const bodyClass = bgEnabled ? 'has-custom-bg' : '';
    const bodyStyle = bgEnabled ? ` style="--site-bg-image:url('/api/getImg/media/${escapeHTML(bgImage)}_1600')"` : '';
    // Header-Grafik (Titel-Grafik neben dem Seitentitel)
    const headerImgHTML = headerImage
        ? `<img class="site-header-img" src="/api/getImg/media/${escapeHTML(headerImage)}_350" alt="" data-media-id="${escapeHTML(headerImage)}">`
        : '';
    // Footer-Grafik
    const footerImgHTML = footerImage
        ? `<img class="site-footer-img" src="/api/getImg/media/${escapeHTML(footerImage)}_600" alt="" data-media-id="${escapeHTML(footerImage)}">`
        : '';
    // Zusätzliche DOM-Elemente für Layouts, die Kopf-/Footer-Bild als fixed Randband
    // mit Fadeout (CSS-Gradient) zeigen wollen (z. B. Layout "sidebar").
    // Default in base.css: display:none – andere Layouts bleiben unverändert.
    const siteBgTop = headerImage
        ? `<div class="site-bg site-bg-top" style="--bg-img:url('/api/getImg/media/${escapeHTML(headerImage)}_1600')" aria-hidden="true"></div>`
        : '';
    const siteBgBottom = footerImage
        ? `<div class="site-bg site-bg-bottom" style="--bg-img:url('/api/getImg/media/${escapeHTML(footerImage)}_1600')" aria-hidden="true"></div>`
        : '';

    // Mauseffekt (Settings → Maus): Config inline injizieren + Engine laden
    const mouseFx = settings.get('mouseFx');
    const mouseFxScript = mouseFx && mouseFx.enabled === true
        ? `<script>window.__MOUSEFX__=${JSON.stringify(mouseFx).replace(/</g, '\\u003c')};</script>\n<script type="module" src="/assets/js/mousefx.js"></script>`
        : '';

    return `<!DOCTYPE html>
<html lang="${lang}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHTML(metaTitle)}</title>
    <meta name="description" content="${escapeHTML(metaDescription)}">
    ${metaKeywords?.length ? `<meta name="keywords" content="${escapeHTML(metaKeywords.join(', '))}">` : ''}
    <meta property="og:title" content="${escapeHTML(ogTitle)}">
    <meta property="og:description" content="${escapeHTML(ogDescription)}">
    <meta property="og:type" content="website">
    ${ogImage ? `<meta property="og:image" content="${baseURL}/api/getImg/media/${escapeHTML(ogImage)}_600">` : ''}
    ${previewImage ? `<meta name="twitter:image" content="${baseURL}/api/getImg/media/${escapeHTML(previewImage)}_600">` : ''}
    ${schemePreload}
    <link rel="stylesheet" href="/layouts/${layout}/assets/css/styles.css">
    <link rel="icon" type="image/png" href="${faviconHref}">
    ${baseURL ? `<link rel="canonical" href="${baseURL}${lang === defaultLang ? '' : '/' + lang}${fullPath === '/' ? '' : fullPath}">` : ''}
</head>
<body data-page-id="${escapeHTML(page.id)}" data-lang="${lang}" data-layout="${escapeHTML(layout)}"${bodyClass ? ` class="${bodyClass}"` : ''}${bodyStyle}>
${siteBgTop}
<header class="site-header">
    ${headerImgHTML}
    <h1 class="site-title"><a href="${lang === defaultLang ? '/' : '/' + lang + '/'}">${escapeHTML(settings.get('senderName') || 'JuleCMS')}</a></h1>
    ${buildNav(manageContents.pages, page, lang, defaultLang)}
    <div class="header-controls">
        ${langSwitcher}
        ${schemeSwitcher}
    </div>
</header>
<main class="site-main">
    <article class="page" data-page-id="${escapeHTML(page.id)}">
        <h1 class="page-title">${escapeHTML(title)}</h1>
        ${description ? `<div class="page-description content-md">${renderMD(description)}</div>` : ''}
        <div class="page-blocks">
${blocksHTML}
        </div>
    </article>
</main>
<footer class="site-footer">
    ${footerImgHTML}
    <p>&copy; ${new Date().getFullYear()} ${escapeHTML(settings.get('senderName') || 'JuleCMS')}</p>
    ${settings.get('showAdminLink') !== false ? '<p><a href="?edit=true" class="admin-link" data-admin>Admin</a></p>' : ''}
</footer>
${siteBgBottom}
<script src="/layouts/${layout}/assets/js/frontend.js" type="module"></script>
${contactFormScript}
${nlFloatHTML}
${nlFloatScript}
${mouseFxScript}
</body>
</html>`;
};

export const render404HTML = ({lang}) => {
    const layout = settings.get('layout') || 'classic';
    const defaultLang = settings.get('defaultLanguage') || 'de';
    const schemePreload = `<script>try{var t=localStorage.getItem('juleColorScheme')||'day';document.documentElement.setAttribute('data-color-scheme',t);}catch(e){}</script>`;
    const siteIcon = settings.get('siteIcon');
    const faviconHref = siteIcon ? `/api/getImg/media/${escapeHTML(siteIcon)}_160` : '/favicon.png';
    const bgImage = settings.get('backgroundImage');
    const bgEnabled = settings.get('backgroundImageEnabled') === true && bgImage;
    const bodyClass = bgEnabled ? 'has-custom-bg' : '';
    const bodyStyle = bgEnabled ? ` style="--site-bg-image:url('/api/getImg/media/${escapeHTML(bgImage)}_1600')"` : '';
    const mouseFx = settings.get('mouseFx');
    const mouseFxScript = mouseFx && mouseFx.enabled === true
        ? `<script>window.__MOUSEFX__=${JSON.stringify(mouseFx).replace(/</g, '\\u003c')};</script>\n<script type="module" src="/assets/js/mousefx.js"></script>`
        : '';

    // Newsletter-Float (Fallback-404, global-only – die CMS-404-Seite rendert ueber renderPageHTML)
    const nlFloat404 = settings.get('newsletterFloat');
    const nlFloat404On = nlFloat404 && nlFloat404.enabled === true;
    let mailIcon404 = '';
    try { mailIcon404 = readFileSync('./public/assets/img/icons/mail.svg', 'utf8'); } catch {}
    const nlBubble404 = lang === 'en' ? 'Open newsletter signup' : 'Newsletter-Anmeldung öffnen';
    const nl404Script = nlFloat404On ? '<script type="module" src="/assets/js/newsletterFloat.js"></script>' : '';
    const nl404HTML = nlFloat404On ? `<aside class="newsletter-float" id="newsletterFloat" role="complementary" aria-label="Newsletter">
    <button type="button" class="nl-float-close" aria-label="${lang === 'en' ? 'Close' : 'Schließen'}">&times;</button>
    <h2 class="nl-float-title">Newsletter</h2>
    <p class="nl-float-text">${lang === 'en' ? 'Subscribe to our newsletter:' : 'Melden Sie sich für unseren Newsletter an:'}</p>
    <form class="nl-float-form" action="/api/subscribe" method="post">
        <input type="email" name="email" required placeholder="${lang === 'en' ? 'Email address *' : 'E-Mail-Adresse *'}">
        <input type="text" name="name" placeholder="${lang === 'en' ? 'Name (optional)' : 'Name (optional)'}">
        <input type="hidden" name="lang" value="${escapeHTML(lang)}">
        <button type="submit" class="nl-float-submit">${lang === 'en' ? 'Subscribe' : 'Anmelden'}</button>
        <p class="nl-float-msg" hidden></p>
    </form>
</aside>
<button type="button" class="nl-float-bubble" id="nlFloatBubble" hidden aria-label="${escapeHTML(nlBubble404)}" title="${escapeHTML(nlBubble404)}">${mailIcon404}</button>` : '';
    return `<!DOCTYPE html>
<html lang="${lang}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>404 – ${lang === 'de' ? 'Seite nicht gefunden' : 'Page not found'}</title>
    ${schemePreload}
    <link rel="stylesheet" href="/layouts/${layout}/assets/css/styles.css">
    <link rel="icon" type="image/png" href="${faviconHref}">
</head>
<body data-layout="${escapeHTML(layout)}"${bodyClass ? ` class="${bodyClass}"` : ''}${bodyStyle}>
<main class="site-main">
    <h1>404</h1>
    <p>${lang === 'de' ? 'Diese Seite existiert nicht.' : 'This page does not exist.'}</p>
    <p><a href="${lang === defaultLang ? '/' : '/' + lang + '/'}">${lang === 'de' ? 'Zur Startseite' : 'To homepage'}</a></p>
</main>
<script src="/layouts/${layout}/assets/js/frontend.js" type="module"></script>
${nl404HTML}
${nl404Script}
${mouseFxScript}
</body>
</html>`;
};
