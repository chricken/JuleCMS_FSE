'use strict';

// Serverseitiger Renderer: erzeugt statisches HTML für eine Seite in einer Sprache.
// Verwendet das aktive Theme für CSS-Pfade und Grundstruktur.

import settings from './settings.js';
import manageContents from './manageContents.js';
import {BLOCK_TYPES} from './blocks.js';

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
            const imgs = (item.images || []).map(id => renderImage(id, lang)).filter(Boolean).join('');
            return `<div class="block block-text-image block-text-image-${pos}">
                <div class="text-image-media">${imgs}</div>
                <div class="text-image-text">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="content-md">${renderMD(content)}</div>${renderLinks(item.links)}</div>
            </div>`;
        }
        case 'image': // Legacy-Alias: als Galerie mit einem Bild
        case 'gallery': {
            const layout = item.settings?.layout || item.layout || 'equal';
            const imgs = (item.images || []).map(id => renderImage(id, lang, `gallery-item gallery-layout-${layout}`)).filter(Boolean).join('');
            return `<div class="block block-gallery gallery-layout-${layout}">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="gallery-grid">${imgs}</div></div>`;
        }
        case 'slideshow': {
            const imgs = (item.images || []).map((id, i) => `<div class="slide${i === 0 ? ' active' : ''}">${renderImage(id, lang)}</div>`).join('');
            return `<div class="block block-slideshow" data-autoplay="${item.settings?.autoplay || false}" data-interval="${item.settings?.interval || 5000}">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div class="slideshow-track">${imgs}</div><button class="slide-prev">‹</button><button class="slide-next">›</button></div>`;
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

const renderImage = (id, lang, cls = '') => {
    // serverseitig: nur <img> mit src auf die größte Resize-Stufe – Wasserzeichen serverseitig nicht auf Canvas,
    // da statisches HTML. Wasserzeichen wird über CSS-Overlay oder serverseitig per Jimp eingebrannt.
    // Hier: einfaches <img>, Wasserzeichen später serverseitig via Jimp in die Resize-Dateien brennen.
    return `<img class="${cls} block-img" data-media-id="${escapeHTML(id)}" src="/api/getImg/media/${escapeHTML(id)}_600.png" alt="" loading="lazy">`;
};

// ---------- Seiten-Rendering ----------
// Kompletter URL-Pfad einer Seite aus Vorfahren-Slugs: /slug1/slug2
const pagePath = (pages, p) => {
    const chain = ancestorsOf(pages, p).filter(x => x.id !== 'root');
    return '/' + chain.map(x => encodeURIComponent(x.slug || x.id)).join('/');
};

const buildNavItems = (pages, parentID, currentPage, lang, defaultLang, depth) => {
    const parent = pages.find(p => p.id === parentID);
    if (!parent?.children?.length) return '';
    const items = parent.children
        .map(id => pages.find(p => p.id === id))
        .filter(p => p && p.visible && p.menuVisible !== false)
        .map(p => {
            const title = getLocalized(p, 'title', lang, defaultLang);
            const href = (lang === defaultLang ? '' : `/${lang}`) + pagePath(pages, p);
            // Aktiv wenn die Seite selbst oder ein Vorfahr die aktuelle Seite ist
            const isActive = p.id === currentPage?.id;
            const isAncestor = currentPage && ancestorsOf(pages, currentPage).some(a => a.id === p.id && a.id !== currentPage.id);
            const cls = isActive ? ' class="active"' : (isAncestor ? ' class="ancestor"' : '');
            const sub = buildNavItems(pages, p.id, currentPage, lang, defaultLang, depth + 1);
            return `<li${cls}><a href="${href}">${escapeHTML(title)}</a>${sub ? `<ul class="nav-sub nav-level-${depth + 1}">${sub}</ul>` : ''}</li>`;
        }).join('');
    return items;
};

const buildNav = (pages, currentPage, lang, defaultLang) => {
    const root = pages.find(p => p.id === 'root');
    if (!root?.children?.length) return '';
    return `<nav class="main-nav"><ul class="nav-level-0">${buildNavItems(pages, 'root', currentPage, lang, defaultLang, 0)}</ul></nav>`;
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
