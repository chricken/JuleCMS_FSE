'use strict';

// Serverseitiger Renderer: erzeugt statisches HTML für eine Seite in einer Sprache.
// Verwendet das aktive Theme für CSS-Pfade und Grundstruktur.

import settings from './settings.js';
import manageContents from './manageContents.js';
import {BLOCK_TYPES} from './blocks.js';
import {buildCells, normalizeCells} from '../public/be/assets/js/gallery.js';

const escapeHTML = (str) => String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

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
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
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
            // Sonst alle Bilder einzeln: bei left/right nebeneinander, bei bottom untereinander (CSS .text-image-multi).
            const useSlideshow = imageIDs.length > 1 && item.settings?.slideshow !== false;
            let mediaHTML;
            let multiCls = '';
            if (useSlideshow) {
                mediaHTML = await renderSlideshow(item, lang, true);
            } else {
                if (imageIDs.length > 1) multiCls = ' text-image-multi';
                mediaHTML = (await Promise.all(imageIDs.map(id => renderImage(id, lang)))).filter(Boolean).join('');
            }
            return `<div class="block block-text-image text-image-wrap text-image-${pos}${multiCls}">
                <div class="text-image-media">${mediaHTML}</div>
                <div class="text-image-text">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="content-md">${renderMD(content)}</div>${renderLinks(item.links)}</div>
            </div>`;
        }
        case 'image': // Legacy-Alias: als Galerie mit einem Bild
        case 'gallery': {
            return await renderGallery(item, lang, defaultLang, title);
        }
        case 'slideshow': {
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
        case 'contactForm':
            return `<div class="block block-contact">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="content-md">${renderMD(content)}</div><form class="contact-form" data-action="/api/contact"><input type="email" name="email" required placeholder="E-Mail"><textarea name="message" required placeholder="Nachricht"></textarea><button type="submit">Senden</button></form></div>`;
        case 'newsletter':
            return `<div class="block block-newsletter">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="content-md">${renderMD(content)}</div><form class="newsletter-form" data-action="/api/subscribe"><input type="email" name="email" required placeholder="E-Mail"><button type="submit">Anmelden</button></form></div>`;
        case 'fileDownload':
            return `<div class="block block-file">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="content-md">${renderMD(content)}</div></div>`;
        default:
            return `<div class="block block-default">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="content-md">${renderMD(content)}</div>${renderLinks(item.links)}</div>`;
    }
};

// Öffentliche Wrapper (async wegen rekursiver Container)
const renderBlock = (item, lang, defaultLang) => renderBlockRecursive(item, lang, defaultLang);

const renderLinks = (links) => {
    if (!links?.length) return '';
    return `<ul class="block-links">${links.map(l => `<li><a href="${escapeHTML(l.url)}"${l.target ? ` target="${escapeHTML(l.target)}"` : ''}>${escapeHTML(l.legend || l.url)}</a></li>`).join('')}</ul>`;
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

    // Bilder rendern und in Zellen packen (leere Zellen imageIndex:null überspringen)
    const cellHTML = await Promise.all(cells.filter(c => c.imageIndex !== null && c.imageIndex !== undefined).map(async (cell) => {
        const mediaID = imageIDs[cell.imageIndex];
        if (!mediaID) return '';
        const img = await renderImage(mediaID, lang, 'gallery-cell-img');
        const style = `grid-column:${cell.col + 1} / span ${cell.colSpan};grid-row:${cell.row + 1} / span ${cell.rowSpan}`;
        return `<div class="gallery-cell" style="${style}">${img}</div>`;
    }));

    const gridStyle = `grid-template-columns:repeat(${columns},1fr);grid-auto-rows:${rowHeight}px`;
    return `<div class="block block-gallery gallery-template-${escapeHTML(template)}" data-columns="${columns}" data-row-height="${rowHeight}">
    ${title ? `<h3 class="block-title">${renderMD(title)}</h3>` : ''}
    <div class="gallery-grid" style="${gridStyle}">${cellHTML.filter(Boolean).join('\n')}</div>
</div>`;
};

const renderImage = async (id, lang, cls = '') => {
    // serverseitig: <img> mit größter verfügbarer Resize-Stufe + alt-Text aus den Media-Meta
    let alt = '';
    let src = `/api/getImg/media/${escapeHTML(id)}_600.png`;
    try {
        const meta = await manageContents.getMediaMeta(id);
        alt = meta.altName || meta.title || '';
        const biggest = meta.resized?.[0]?.filename;
        if (biggest) src = `/api/getImg/media/${biggest}`;
    } catch {}
    return `<img class="${cls} block-img" data-media-id="${escapeHTML(id)}" src="${src}" alt="${escapeHTML(alt)}" loading="lazy">`;
};

// Slideshow mit Fadeover (CSS-Crossfade via .slide.active). Bei embedded (in textImage*) immer Autoplay.
const renderSlideshow = async (item, lang, embedded = false) => {
    const images = item.images || [];
    const slides = await Promise.all(images.map(async (id, i) =>
        `<div class="slide${i === 0 ? ' active' : ''}">${await renderImage(id, lang)}</div>`
    ));
    // Höhe des Tracks über das Seitenverhältnis des ersten Bildes (Fallback 3/2 in CSS)
    let ratioAttr = '';
    try {
        const meta = await manageContents.getMediaMeta(images[0]);
        if (meta?.width && meta?.height) ratioAttr = ` style="aspect-ratio:${meta.width}/${meta.height}"`;
    } catch {}
    const autoplay = embedded ? 'true' : String(item.settings?.autoplay || false);
    const interval = item.settings?.interval || 5000;
    return `<div class="block-slideshow slideshow-fade${embedded ? ' slideshow-embedded' : ''}" data-autoplay="${autoplay}" data-interval="${interval}">
    <div class="slideshow-track"${ratioAttr}>${slides.join('\n')}</div>
    <button type="button" class="slide-prev" aria-label="Zurück">‹</button><button type="button" class="slide-next" aria-label="Weiter">›</button>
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

// rekursiv ab Ebene 3: nested <ul>
const buildNested = (pages, parentID, currentPage, lang, defaultLang, depth) => {
    const kids = visibleChildren(pages, parentID);
    if (!kids.length) return '';
    return kids.map(p => {
        const sub = buildNested(pages, p.id, currentPage, lang, defaultLang, depth + 1);
        return `<li>${navLink(pages, p, currentPage, lang, defaultLang)}${sub ? `<ul class="nav-level-${depth + 1}">${sub}</ul>` : ''}</li>`;
    }).join('');
};

const buildNav = (pages, currentPage, lang, defaultLang) => {
    const root = pages.find(p => p.id === 'root');
    const level0 = visibleChildren(pages, 'root');
    if (!level0.length) return '';
    const level0HTML = level0.map(p => `<li>${navLink(pages, p, currentPage, lang, defaultLang)}</li>`).join('');
    // Ebene 2: Kinder der aktiven Seite – hat sie keine, die Kinder des nächsten Vorfahren mit Kindern
    const chain = currentPage ? ancestorsOf(pages, currentPage).filter(a => a.id !== 'root') : [];
    const activePage = chain.find(p => visibleChildren(pages, p.id).length) || root;
    // root aktiv → Ebene 2 weglassen (wäre identisch mit Ebene 1)
    const level1 = activePage.id === 'root' ? [] : visibleChildren(pages, activePage.id);
    const level1HTML = level1.map(p => {
        const nested = buildNested(pages, p.id, currentPage, lang, defaultLang, 2);
        return `<li>${navLink(pages, p, currentPage, lang, defaultLang)}${nested ? `<ul class="nav-level-2">${nested}</ul>` : ''}</li>`;
    }).join('');
    const burger = `<button type="button" class="nav-toggle" aria-label="Menü" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg></button>`;
    return `<nav class="main-nav">${burger}<ul class="nav-level-0">${level0HTML}</ul>${level1HTML ? `<ul class="nav-level-1">${level1HTML}</ul>` : ''}</nav>`;
};

export const renderPageHTML = async ({page, lang}) => {
    const theme = settings.get('theme') || 'default';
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

    // Sprachumschalter (mit vollem Seitenpfad)
    const fullPath = pagePath(allPages, page);
    const langSwitcher = langs.length > 1 ? `<div class="lang-switcher">${langs.map(l => {
        const href = l === defaultLang ? fullPath : `/${l}${fullPath}`;
        return `<a href="${href}"${l === lang ? ' class="active"' : ''}>${l.toUpperCase()}</a>`;
    }).join('')}</div>` : '';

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
    ${ogImage ? `<meta property="og:image" content="${baseURL}/api/getImg/media/${escapeHTML(ogImage)}_600.png">` : ''}
    ${previewImage ? `<meta name="twitter:image" content="${baseURL}/api/getImg/media/${escapeHTML(previewImage)}_600.png">` : ''}
    <link rel="stylesheet" href="/themes/${theme}/assets/css/styles.css">
    <link rel="icon" type="image/png" href="/favicon.png">
    ${baseURL ? `<link rel="canonical" href="${baseURL}${lang === defaultLang ? '' : '/' + lang}${fullPath === '/' ? '' : fullPath}">` : ''}
</head>
<body data-page-id="${escapeHTML(page.id)}" data-lang="${lang}">
<header class="site-header">
    <h1 class="site-title"><a href="${lang === defaultLang ? '/' : '/' + lang + '/'}">${escapeHTML(settings.get('senderName') || 'JuleCMS')}</a></h1>
    ${buildNav(manageContents.pages, page, lang, defaultLang)}
    ${langSwitcher}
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
    <p>&copy; ${new Date().getFullYear()} ${escapeHTML(settings.get('senderName') || 'JuleCMS')}</p>
    ${settings.get('showAdminLink') !== false ? '<p><a href="?edit=true" class="admin-link" data-admin>Admin</a></p>' : ''}
</footer>
<script src="/themes/${theme}/assets/js/frontend.js" type="module"></script>
</body>
</html>`;
};

export const render404HTML = ({lang}) => {
    const theme = settings.get('theme') || 'default';
    const defaultLang = settings.get('defaultLanguage') || 'de';
    return `<!DOCTYPE html>
<html lang="${lang}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>404 – ${lang === 'de' ? 'Seite nicht gefunden' : 'Page not found'}</title>
    <link rel="stylesheet" href="/themes/${theme}/assets/css/styles.css">
</head>
<body>
<main class="site-main">
    <h1>404</h1>
    <p>${lang === 'de' ? 'Diese Seite existiert nicht.' : 'This page does not exist.'}</p>
    <p><a href="${lang === defaultLang ? '/' : '/' + lang + '/'}">${lang === 'de' ? 'Zur Startseite' : 'To homepage'}</a></p>
</main>
</body>
</html>`;
};
