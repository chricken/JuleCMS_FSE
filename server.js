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

// Statische Assets aus public/ (be/admin.html, assets, favicon etc.)
// public/cache wird NICHT direkt statisch serviert – der Server entscheidet selbst
server.use(express.static('public', {
    extensions: ['html'],
    setHeaders: (res, filePath) => {
        const p = String(filePath).replace(/\\/g, '/');
        // Theme-Assets und Editor-Assets immer revalidieren
        if (p.includes('/themes/') || p.includes('/assets/')) res.setHeader('Cache-Control', 'no-cache');
    }
}));

// Theme-Dateien dynamisch aus themes/ servieren (kein Kopieren nötig)
// /themes/default/assets/css/styles.css → ./themes/default/assets/css/styles.css
server.use('/themes', express.static('themes', {
    setHeaders: (res, filePath) => {
        res.setHeader('Cache-Control', 'no-cache');
    }
}));

// API-Routen
server.use('/api', apiRouter);

// Haupt-Routing: entscheidet zwischen SSG-Cache und Live-Editor
const resolvePage = async (req, res, next) => {
    const url = new URL(req.originalUrl, `https://${req.headers.host || 'localhost'}`);
    const path = url.pathname;
    const isEdit = url.searchParams.get('edit') === 'true';

    // Spezialpfade nicht abfangen
    if (path.startsWith('/api/') || path.startsWith('/be/') || path.startsWith('/assets/') || path.startsWith('/favicon.')) {
        return next();
    }

    // Edit-Modus: Live-Editor (HTML-Shell aus dem aktiven Theme)
    if (isEdit) {
        const theme = settings.get('theme') || 'default';
        const editorHtml = `./themes/${theme}/index.html`;
        try {
            await fs.access(editorHtml);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.sendFile(editorHtml, {root: '.'});
        } catch {
            return res.status(500).send('Theme index.html nicht gefunden');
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

    const cacheFile = slugPath.length === 0
        ? (lang === defaultLang ? 'public/cache/index.html' : `public/cache/${lang}/index.html`)
        : (lang === defaultLang ? `public/cache/${slugPath.join('/')}.html` : `public/cache/${lang}/${slugPath.join('/')}.html`);

    try {
        await fs.access(cacheFile);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.sendFile(cacheFile, {root: '.'});
    } catch {
        // Kein Cache-Eintrag → 404-Fehlerseite aus dem SSG-Cache mit HTTP 404
        const nf404 = lang === defaultLang ? 'public/cache/404.html' : `public/cache/${lang}/404.html`;
        try {
            await fs.access(nf404);
            res.status(404);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.sendFile(nf404, {root: '.'});
        } catch {
            // 404.html fehlt auch → Fallback: Theme-Shell (Editor/erste Installation)
            res.status(404);
            const theme = settings.get('theme') || 'default';
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.sendFile(`./themes/${theme}/index.html`, {root: '.'});
        }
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
