'use strict';

// JuleCMS FSE – Hauptserver
// HTTPS erzwungen (auto self-signed), HTTP nur für Redirect.
// Liefert statische Seiten aus public/cache/ (SSG) oder den Live-Editor (?edit=true).

import express from 'express';
import https from 'https';
import http from 'http';
import {promises as fs} from 'fs';

import settings from './lib/settings.js';
import certs from './lib/certs.js';
import manageContents from './lib/manageContents.js';
import ssg from './lib/ssg.js';
import auth from './lib/auth.js';
import apiRouter from './lib/router.js';

const server = express();
server.disable('x-powered-by');
// Hinter Reverse Proxy (nginx/certbot) → req.ip aus X-Forwarded-For, sonst Rate-Limit pro Proxy-IP
if (settings.get('trustProxy')) server.set('trust proxy', true);

// Security-Header für alle Antworten
server.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // script-src 'unsafe-inline' nötig wegen Theme-Inline-Script (Theme-Preload im <head>);
    // XSS-Vektoren (Upload, javascript:-Links) sind separat gehärtet.
    res.setHeader('Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; " +
        "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
    next();
});

// JSON-Body für API – klein halten (DoS-Schutz; Uploads laufen über formidable/multipart)
server.use('/api', express.json({limit: '2mb'}));
// urlencoded für Formular-POSTs ohne JS (z. B. Newsletter-Float → /api/subscribe → 303 auf /subscribe)
server.use('/api', express.urlencoded({extended: true, limit: '2mb'}));

// Statische Assets aus public/ (be/admin.html, assets, favicon etc.)
// public/cache wird NICHT direkt statisch serviert – der Server entscheidet selbst
server.use(express.static('public', {
    extensions: ['html'],
    setHeaders: (res, filePath) => {
        const p = String(filePath).replace(/\\/g, '/');
        // Theme-Assets und Editor-Assets immer revalidieren
        if (p.includes('/layouts/') || p.includes('/assets/')) res.setHeader('Cache-Control', 'no-cache');
    }
}));

// Layout-Dateien dynamisch aus layouts/ servieren (kein Kopieren nötig)
// /layouts/classic/assets/css/styles.css → ./layouts/classic/assets/css/styles.css
server.use('/layouts', express.static('layouts', {
    setHeaders: (res, filePath) => {
        res.setHeader('Cache-Control', 'no-cache');
    }
}));

// API-Routen
server.use('/api', apiRouter);

// sitemap.xml: alle sichtbaren Seiten in allen Sprachen (ohne Systemseiten/404)
server.get('/sitemap.xml', (req, res) => {
    const baseURL = String(settings.get('baseURL') || '').replace(/\/+$/, '');
    const langs = settings.get('languages') || ['de'];
    const defaultLang = settings.get('defaultLanguage') || 'de';
    if (!baseURL) return res.status(404).end();
    const urls = [];
    for (const page of manageContents.pages) {
        if (!page.visible || page.system) continue;
        // Vollen Pfad aus Vorfahren-Slugs
        const chain = [];
        let cur = page;
        while (cur && cur.id !== 'root') {
            chain.unshift(cur.slug || cur.id);
            cur = manageContents.pages.find(p => (p.children || []).includes(cur.id));
        }
        const path = page.id === 'root' ? '/' : '/' + chain.join('/');
        for (const lang of langs) {
            const loc = lang === defaultLang ? `${baseURL}${path}` : `${baseURL}/${lang}${path}`;
            urls.push(`  <url><loc>${loc}</loc><lastmod>${new Date(page.chDate || page.crDate || Date.now()).toISOString().slice(0, 10)}</lastmod></url>`);
        }
    }
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
});

// 404-Fehlerseite aus dem SSG-Cache servieren (mit HTTP-Status 404)
const send404 = async (res, lang, defaultLang) => {
    const nf404 = lang === defaultLang ? 'public/cache/404.html' : `public/cache/${lang}/404.html`;
    try {
        await fs.access(nf404);
        res.status(404);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.sendFile(nf404, {root: '.'});
    } catch {
        // 404.html fehlt auch → Fallback: Layout-Shell (Editor/erste Installation)
        res.status(404);
        const layout = settings.get('layout') || 'classic';
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.sendFile(`./layouts/${layout}/index.html`, {root: '.'});
    }
};

// Slug-Pfad (z. B. ['eine-galerie','schoene-seite']) zu einer Seite in der Struktur auflösen.
// Verhindert, dass verwaiste Cache-Dateien (von verschobenen/gelöschten Seiten) serviert werden.
const findPageBySlugPath = (pages, slugPath) => {
    if (!slugPath.length) return pages.find(p => p.id === 'root') || null;
    let current = pages.find(p => p.id === 'root');
    let found = null;
    for (const seg of slugPath) {
        if (!current) return null;
        const next = (current.children || [])
            .map(id => pages.find(p => p.id === id))
            .find(p => p && (p.slug === seg || p.id === seg));
        if (!next) return null;
        found = next;
        current = next;
    }
    return found;
};

// Haupt-Routing: entscheidet zwischen SSG-Cache und Live-Editor
const resolvePage = async (req, res, next) => {
    const url = new URL(req.originalUrl, `https://${req.headers.host || 'localhost'}`);
    const path = url.pathname;
    const isEdit = url.searchParams.get('edit') === 'true';

    // Spezialpfade nicht abfangen
    if (path.startsWith('/api/') || path.startsWith('/be/') || path.startsWith('/assets/') || path.startsWith('/favicon.')) {
        return next();
    }

    // Edit-Modus: Live-Editor (HTML-Shell aus dem aktiven Layout – Backend nutzt dasselbe Layout)
    if (isEdit) {
        const layout = settings.get('layout') || 'classic';
        const editorHtml = `./layouts/${layout}/index.html`;
        try {
            await fs.access(editorHtml);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            return res.sendFile(editorHtml, {root: '.'});
        } catch {
            return res.status(500).send('Layout index.html nicht gefunden');
        }
    }

    // Statischer Modus: SSG-Cache nach Sprache auflösen
    // /en/slug → public/cache/en/slug.html ; /slug → public/cache/slug.html ; / → public/cache/index.html
    const langs = settings.get('languages') || ['de'];
    const defaultLang = settings.get('defaultLanguage') || 'de';
    const segments = path.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);

    let lang = defaultLang;
    let slugPath = segments;
    if (segments.length > 0 && langs.includes(segments[0]) && segments[0] !== defaultLang) {
        lang = segments[0];
        slugPath = segments.slice(1);
    }

    // Seite in der Struktur auflösen – existiert sie nicht, wird 404 serviert
    // (verhindert, dass verwaiste Cache-Dateien von verschobenen/gelöschten Seiten ausgeliefert werden)
    const page = findPageBySlugPath(manageContents.pages, slugPath);
    if (!page) return send404(res, lang, defaultLang);

    const cacheFile = slugPath.length === 0
        ? (lang === defaultLang ? 'public/cache/index.html' : `public/cache/${lang}/index.html`)
        : (lang === defaultLang ? `public/cache/${slugPath.join('/')}.html` : `public/cache/${lang}/${slugPath.join('/')}.html`);

    try {
        await fs.access(cacheFile);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        // SSG-Cache nie browser-seitig cachen – sonst sieht man nach SSG-Update veraltete Seiten
        res.setHeader('Cache-Control', 'no-store');
        return res.sendFile(cacheFile, {root: '.'});
    } catch {
        // Kein Cache-Eintrag → 404-Fehlerseite aus dem SSG-Cache mit HTTP 404
        return send404(res, lang, defaultLang);
    }
};

server.get('/', resolvePage);
server.get('/*splat', resolvePage);

// ---------- Server starten ----------
const startServers = async () => {
    const tlsOptions = await certs.ensureCertificates();
    const httpsPort = settings.get('httpsPort') || 8443;
    const httpPort = settings.get('httpRedirectPort') || 8080;

    https.createServer(tlsOptions, server).listen(httpsPort, () => {
        console.log(`HTTPS-Server läuft auf Port ${httpsPort}`);
    });

    // HTTP → HTTPS Redirect
    const redirector = express();
    const redirectHandler = (req, res) => {
        const host = (req.headers.host || 'localhost').split(':')[0];
        // Port nur anhängen, wenn nicht Standard-443 (Let's Encrypt hinter Reverse Proxy)
        const portSuffix = httpsPort === 443 ? '' : `:${httpsPort}`;
        res.redirect(301, `https://${host}${portSuffix}${req.originalUrl}`);
    };
    redirector.get('/', redirectHandler);
    redirector.get('/*splat', redirectHandler);
    http.createServer(redirector).listen(httpPort, () => {
        console.log(`HTTP-Redirect auf HTTPS läuft auf Port ${httpPort}`);
    });

    const base = settings.get('baseURL') || `https://localhost:${httpsPort}`;
    console.log(`JuleCMS FSE erreichbar unter: ${base}`);
    console.log(`Editor-Modus: ${base}/?edit=true`);
};

const init = () => {
    settings.init()
        .then(() => auth.init())
        .then(() => manageContents.init())
        .then(() => ssg.init())
        .then(() => ssg.renderAll())
        .then(() => startServers())
        .catch(err => console.error('Startfehler:', err));
};

init();
