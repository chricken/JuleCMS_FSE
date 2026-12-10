'use strict';

// API-Router: alle /api/* Endpunkte.
// Öffentlich: structure, content/:id, getImg, getImgMetaData, watermarkMetaData, contact, subscribe, unsubscribe, getFile, login, checkAuth, savePassword (initial), ssgStatus
// Geschützt (JWT): alles andere

import express from 'express';
import formidable from 'formidable';
import {promises as fs, existsSync, createReadStream} from 'fs';

import manageContents from './manageContents.js';
import settings from './settings.js';
import auth from './auth.js';
import ssg from './ssg.js';
import llm from './llm.js';
import newsletterMail from './newsletterMail.js';
import {BLOCK_TYPES, BLOCK_TYPE_NAMES, isContainerType} from './blocks.js';

const router = express.Router();

// ---------- Auth-Middleware ----------
const PUBLIC_PATHS = [
    '/login', '/checkAuth', '/structure', '/blockTypes',
    '/contact', '/subscribe', '/unsubscribe', '/ssgStatus',
];

router.use((req, res, next) => {
    const path = req.path;
    if (PUBLIC_PATHS.includes(path)) return next();
    if (path.startsWith('/content/')) return next();
    if (path.startsWith('/getImg/')) return next();
    if (path.startsWith('/getImgMetaData/')) return next();
    if (path.startsWith('/watermarkMetaData/')) return next();
    if (path.startsWith('/getFile/')) return next();
    if (path === '/savePassword') {
        if (!auth.hasPassword()) return next();
        if (!auth.checkToken(auth.getTokenFromRequest(req), settings.get('loginValidityDays'))) {
            return res.status(401).json({status: 'err', msg: 'Nicht eingeloggt', authenticated: false});
        }
        return next();
    }
    if (!auth.checkToken(auth.getTokenFromRequest(req), settings.get('loginValidityDays'))) {
        return res.status(401).json({status: 'err', msg: 'Nicht eingeloggt', authenticated: false});
    }
    next();
});

// ---------- Öffentliche Endpunkte ----------

// Einfaches Rate-Limiting gegen Brute-Force (pro IP, in RAM)
const loginAttempts = new Map(); // ip -> {count, resetAt}
const LOGIN_MAX = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginLimited = (ip) => {
    const now = Date.now();
    const rec = loginAttempts.get(ip);
    if (rec && rec.resetAt > now) {
        if (rec.count >= LOGIN_MAX) return true;
    } else {
        loginAttempts.set(ip, {count: 0, resetAt: now + LOGIN_WINDOW_MS});
        return false;
    }
    return false;
};
const registerAttempt = (ip) => {
    const now = Date.now();
    const rec = loginAttempts.get(ip);
    if (rec && rec.resetAt > now) rec.count++;
    else loginAttempts.set(ip, {count: 1, resetAt: now + LOGIN_WINDOW_MS});
};

router.post('/login', (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (loginLimited(ip)) {
        return res.status(429).json({status: 'err', msg: 'Zu viele Fehlversuche – bitte später erneut versuchen', authenticated: false});
    }
    const {password} = req.body || {};
    if (!auth.hasPassword()) {
        return res.status(400).json({status: 'err', msg: 'Noch kein Passwort gesetzt', passwordSet: false});
    }
    const token = auth.login(password, settings.get('loginValidityDays') || 3);
    if (!token) {
        registerAttempt(ip);
        return res.status(401).json({status: 'err', msg: 'Falsches Passwort', authenticated: false});
    }
    loginAttempts.delete(ip);
    res.json({status: 'success', token, authenticated: true});
});

router.get('/checkAuth', (req, res) => {
    const token = auth.getTokenFromRequest(req);
    const valid = auth.checkToken(token, settings.get('loginValidityDays') || 3);
    res.json({authenticated: valid, passwordSet: auth.hasPassword()});
});

router.post('/savePassword', async (req, res) => {
    const {password} = req.body || {};
    if (auth.hasPassword()) return res.status(403).json({status: 'err', msg: 'Passwort bereits gesetzt'});
    if (!password || password.length < 8) return res.status(400).json({status: 'err', msg: 'Passwort zu kurz (min. 8 Zeichen)'});
    await auth.setPassword(password);
    const token = auth.login(password, settings.get('loginValidityDays') || 3);
    res.json({status: 'success', token, authenticated: true});
});

router.post('/logout', async (req, res) => {
    await auth.logout();
    res.json({status: 'success'});
});

router.get('/structure', (req, res) => {
    res.json({pages: manageContents.pages});
});

router.get('/blockTypes', (req, res) => {
    res.json({types: BLOCK_TYPE_NAMES, definitions: BLOCK_TYPES});
});

router.get('/content/:id', async (req, res) => {
    try {
        const item = await manageContents.getItem(req.params.id);
        res.json({status: 'success', payload: item});
    } catch (err) {
        res.status(404).json({status: 'err', msg: String(err)});
    }
});

// Erlaubte Dateiendungen für inline-Auslieferung über /getImg (alles andere → Download)
const INLINE_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'tiff', 'mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v']);

router.get('/getImg/:folder/:filename', (req, res) => {
    // Sanitize: nur erlaubte Ordner, kein Pfad-Traversal
    const folder = String(req.params.folder || '');
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_-]+$/.test(folder) || !/^[a-zA-Z0-9_.-]+$/.test(filename) || filename.includes('..')) {
        return res.status(400).end();
    }
    const file = `./contents/${folder}/${filename}`;
    // Nicht-Bild/Video-Dateien (z. B. svg, html) nie inline ausliefern → kein XSS über eigene Origin
    const ext = filename.split('.').pop().toLowerCase();
    if (!INLINE_EXT.has(ext)) {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', 'attachment');
        return createReadStream(file).on('error', () => { if (!res.headersSent) res.status(404); res.end(); }).pipe(res);
    }
    res.sendFile(file, {root: '.'}, err => {
        if (err) {
            // Datei fehlt (z. B. tote Media-ID) → Platzhalter-Bild mit 200 statt 404,
            // damit <img> im Editor/Frontend nicht kaputt aussehen
            if (res.headersSent) return;
            const fallback = existsSync(`./contents/${folder}/errors/404.svg`)
                ? `./contents/${folder}/errors/404.svg`
                : './contents/media/errors/404.svg';
            res.setHeader('Content-Type', 'image/svg+xml');
            res.sendFile(fallback, {root: '.'}, () => res.status(404).end());
        }
    });
});

router.get('/getImgMetaData/:folder/:id', async (req, res) => {
    // Sanitize wie bei getImg: kein Pfad-Traversal (sonst Leak von credentials.json etc.)
    const folder = String(req.params.folder || '');
    const id = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_-]+$/.test(folder) || !/^[a-zA-Z0-9_-]+$/.test(id)) {
        return res.status(400).end();
    }
    try {
        const meta = JSON.parse(await fs.readFile(`./contents/${folder}/${id}.json`, 'utf8'));
        res.json({status: 'success', payload: meta});
    } catch {
        res.status(404).json({status: 'err'});
    }
});

router.get('/watermarkMetaData/:id', (req, res) => {
    const wm = manageContents.watermarks[req.params.id];
    if (wm) res.json({status: 'success', payload: wm});
    else res.status(404).json({status: 'err'});
});

router.get('/ssgStatus', (req, res) => {
    res.json(ssg.getStatus());
});

router.post('/contact', async (req, res) => {
    const lang = req.body?.lang === 'en' ? 'en' : 'de';
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    const message = String(req.body?.message || '').trim();
    // Serverseitige Pflichtfeld-Validierung (gleiches Regex wie clientseitig)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        return res.status(400).json({
            status: 'err',
            msg: lang === 'en' ? 'Please enter a valid email address.' : 'Bitte eine gültige E-Mail-Adresse eingeben.',
        });
    }
    try {
        // E-Mail in die Empfängerliste eintragen – addRecipient prüft Dupletten (case-insensitive)
        const {already} = await manageContents.addRecipient(email, name, message);
        // Nachricht als .eml-Fallback speichern (SMTP aktuell nicht konfiguriert)
        if (message) {
            await fs.mkdir('./contents/mails', {recursive: true});
            const ts = new Date().toISOString().replace(/[:.]/g, '-');
            const eml = [
                `From: ${name ? `${name} <${email}>` : email}`,
                `To: ${settings.get('adminEmail') || 'admin@localhost'}`,
                `Subject: ${lang === 'en' ? 'Contact form message' : 'Kontaktformular-Nachricht'} (${email})`,
                `Date: ${new Date().toUTCString()}`,
                'Content-Type: text/plain; charset=utf-8',
                '',
                message,
            ].join('\r\n');
            await fs.writeFile(`./contents/mails/contact_${ts}.eml`, eml);
        }
        res.json({
            status: 'success',
            already,
            msg: already
                ? (lang === 'en' ? 'This email address is already registered.' : 'Diese E-Mail-Adresse ist bereits registriert.')
                : (lang === 'en' ? 'Thank you! Your email address has been added.' : 'Danke! Ihre E-Mail-Adresse wurde eingetragen.'),
        });
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err.message || err)});
    }
});

router.post('/subscribe', async (req, res) => {
    try {
        const {recipient, already} = await manageContents.addRecipient(req.body.email, req.body.name);
        res.json({
            status: 'success',
            payload: recipient,
            already,
            msg: already
                ? (req.body.lang === 'en' ? 'This email is already registered.' : 'Diese E-Mail-Adresse ist bereits registriert.')
                : (req.body.lang === 'en' ? 'Successfully subscribed!' : 'Erfolgreich angemeldet!'),
        });
    } catch (err) {
        res.status(400).json({status: 'err', msg: String(err.message || err)});
    }
});

router.get('/unsubscribe', async (req, res) => {
    const email = req.query.email || '';
    const ok = await manageContents.setRecipientActive(email, false);
    res.json({status: ok ? 'success' : 'err', msg: ok ? 'Abgemeldet' : 'Nicht gefunden'});
});

router.get('/getFile/:id/:filename', (req, res) => {
    // Sanitize: kein Pfad-Traversal (Dateiname darf keine Pfadbestandteile enthalten)
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_.-]+$/.test(filename) || filename.includes('..')) {
        return res.status(400).end();
    }
    res.sendFile(`./contents/files/${filename}`, {root: './contents/files'}, err => {
        if (err) res.status(404).end();
    });
});

// ---------- Geschützte Endpunkte: Seiten ----------
router.get('/pages', (req, res) => res.json(manageContents.pages));

router.post('/savePage', async (req, res) => {
    try {
        const page = await manageContents.savePage(req.body);
        res.json({status: 'success', payload: page});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/createPage', async (req, res) => {
    try {
        const page = await manageContents.createPage(req.body);
        res.json({status: 'success', payload: page});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/removePage', async (req, res) => {
    try {
        await manageContents.removePage(req.body.id);
        res.json({status: 'success'});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/movePage', async (req, res) => {
    try {
        const pages = await manageContents.movePage(req.body);
        res.json({status: 'success', payload: pages});
    } catch (err) {
        res.status(400).json({status: 'err', msg: String(err)});
    }
});

// ---------- Geschützte Endpunkte: Items (Blöcke) ----------
router.post('/saveItem', async (req, res) => {
    try {
        const item = await manageContents.saveItem(req.body);
        res.json({status: 'success', payload: item});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/createItem', async (req, res) => {
    try {
        const item = await manageContents.createItem(req.body);
        res.json({status: 'success', payload: item});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/removeItem', async (req, res) => {
    try {
        await manageContents.removeItem(req.body.id);
        res.json({status: 'success'});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/moveItem', async (req, res) => {
    try {
        await manageContents.moveItem(req.body);
        res.json({status: 'success'});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/duplicateItem', async (req, res) => {
    try {
        const item = await manageContents.duplicateItem(req.body.id);
        res.json({status: 'success', payload: item});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

// ---------- Geschützte Endpunkte: Media ----------
router.post('/saveMedia', (req, res) => {
    const form = formidable({multiples: false, uploadDir: './contents/tmp', keepExtensions: true});
    form.parse(req, async (err, fields, files) => {
        if (err) return res.status(500).json({status: 'err', msg: String(err)});
        try {
            const flatFields = {};
            Object.entries(fields).forEach(([k, v]) => {
                // watermark kann mehrfach vorkommen (mehrere Wasserzeichen) → Array behalten
                if (k === 'watermark') { flatFields[k] = Array.isArray(v) ? v : [v]; return; }
                flatFields[k] = Array.isArray(v) ? v[0] : v;
            });
            const fileArr = Object.values(files).flat();
            const file = fileArr[0];
            flatFields.filename = file.originalFilename || file.newFilename;
            flatFields.tags = (flatFields.tags || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
            const media = await manageContents.saveMedia(flatFields, file.filepath || file.path);
            res.json({status: 'success', payload: media});
        } catch (e) {
            res.status(500).json({status: 'err', msg: String(e)});
        }
    });
});

router.post('/updateMedia', async (req, res) => {
    try {
        const media = await manageContents.updateMedia(req.body);
        res.json({status: 'success', payload: media});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/deleteMedia', async (req, res) => {
    try {
        await manageContents.deleteMedia(req.body.id);
        res.json({status: 'success'});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/duplicateMedia', async (req, res) => {
    try {
        const copy = await manageContents.duplicateMedia(req.body.id);
        res.json({status: 'success', payload: copy});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.get('/loadMediaOverview', async (req, res) => {
    res.json({status: 'success', payload: await manageContents.getMediaOverview()});
});

router.post('/saveMediaOrder', async (req, res) => {
    manageContents.mediaOrder = req.body.order || [];
    await fs.writeFile('./contents/mediaOrder.json', JSON.stringify(manageContents.mediaOrder, null, 2));
    res.json({status: 'success'});
});

// ---------- Geschützte Endpunkte: Wasserzeichen ----------
router.post('/saveWatermark', (req, res) => {
    const form = formidable({multiples: false, uploadDir: './contents/tmp', keepExtensions: true});
    form.parse(req, async (err, fields, files) => {
        if (err) return res.status(500).json({status: 'err', msg: String(err)});
        try {
            const flatFields = {};
            Object.entries(fields).forEach(([k, v]) => { flatFields[k] = Array.isArray(v) ? v[0] : v; });
            const fileArr = Object.values(files).flat();
            const file = fileArr[0];
            flatFields.filename = file.originalFilename || file.newFilename;
            const wm = await manageContents.saveWatermark(flatFields, file.filepath || file.path);
            res.json({status: 'success', payload: wm});
        } catch (e) {
            res.status(500).json({status: 'err', msg: String(e)});
        }
    });
});

router.post('/updateWatermark', async (req, res) => {
    try {
        const wm = await manageContents.updateWatermark(req.body);
        res.json({status: 'success', payload: wm});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/deleteWatermark', async (req, res) => {
    try {
        await manageContents.deleteWatermark(req.body.id);
        res.json({status: 'success'});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.get('/loadWatermarkOverview', (req, res) => {
    res.json({status: 'success', payload: Object.values(manageContents.watermarks)});
});

// ---------- Geschützte Endpunkte: Settings ----------
router.get('/settings', (req, res) => {
    const s = settings.getAll();
    // Secrets nicht ausliefern
    if (s.smtpPass) s.smtpPass = '***';
    if (s.llm?.apiKey) s.llm.apiKey = '***';
    res.json({status: 'success', payload: s});
});

router.post('/saveSettings', async (req, res) => {
    const {key, value} = req.body;
    if (!key) return res.status(400).json({status: 'err', msg: 'Key fehlt'});
    await settings.set(key, value);
    // Bei settings die das Frontend betreffen → SSG neu rendern
    if (['showAdminLink', 'senderName', 'baseURL', 'defaultLanguage', 'languages',
         'siteIcon', 'backgroundImage', 'backgroundImageEnabled', 'headerImage', 'footerImage'].includes(key)) {
        ssg.markDirty('__all__');
    }
    res.json({status: 'success'});
});

router.post('/selectTheme', async (req, res) => {
    const {theme} = req.body;
    const available = settings.get('availableThemes') || [];
    if (!available.includes(theme)) return res.status(400).json({status: 'err', msg: 'Theme nicht verfügbar'});
    await settings.set('theme', theme);
    // Beim Theme-Wechsel Mail-Templates für alle Themes anlegen (falls noch nicht vorhanden)
    await newsletterMail.ensureAllTemplates().catch(err => console.error('Newsletter-Templates:', err));
    ssg.markDirty('__all__');
    res.json({status: 'success', theme});
});

router.get('/themes', async (req, res) => {
    const {promises: fsPromises} = await import('fs');
    try {
        const themes = (await fsPromises.readdir('./themes', {withFileTypes: true}))
            .filter(e => e.isDirectory()).map(e => e.name);
        res.json({status: 'success', payload: themes, active: settings.get('theme')});
    } catch {
        res.json({status: 'success', payload: [], active: settings.get('theme')});
    }
});

// ---------- Geschützte Endpunkte: SSG ----------
router.post('/renderAll', (req, res) => {
    // Startet asynchronen Job (Bilder neu brennen + alle Seiten rendern) mit Fortschritt.
    // Editor pollt /api/ssgStatus → renderJob mit Zählern (Bilder: n/39, Seiten: n/10).
    const job = ssg.startRenderAll();
    res.json({status: 'success', job});
});

// ---------- Geschützte Endpunkte: LLM ----------
router.post('/translate', async (req, res) => {
    try {
        const result = await llm.translate(req.body.text, req.body.targetLang || 'en');
        res.json({status: 'success', payload: result});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

router.post('/spellcheck', async (req, res) => {
    try {
        const result = await llm.spellcheck(req.body.text);
        res.json({status: 'success', payload: result});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

// ---------- Geschützte Endpunkte: Newsletters (Basis) ----------
router.get('/newsletters', (req, res) => {
    res.json({status: 'success', payload: manageContents.newsletters});
});

// Newsletter-Empfänger (geschützt)
router.get('/newsletterRecipients', (req, res) => {
    res.json({status: 'success', payload: manageContents.getRecipients()});
});

router.post('/addNewsletterRecipient', async (req, res) => {
    try {
        const {recipient, already} = await manageContents.addRecipient(req.body.email);
        res.json({status: 'success', payload: recipient, already});
    } catch (err) {
        res.status(400).json({status: 'err', msg: String(err.message || err)});
    }
});

router.post('/removeNewsletterRecipient', async (req, res) => {
    const removed = await manageContents.removeRecipient(req.body.email);
    res.json({status: removed ? 'success' : 'err'});
});

router.post('/toggleNewsletterRecipient', async (req, res) => {
    const ok = await manageContents.setRecipientActive(req.body.email, req.body.active);
    res.json({status: ok ? 'success' : 'err'});
});

router.post('/saveNewsletter', async (req, res) => {
    try {
        await manageContents.saveNewsletter(req.body);
        res.json({status: 'success', payload: manageContents.newsletters});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
    }
});

// Block (Kopie) in den aktiven Newsletter übertragen
router.post('/copyItemToActiveNewsletter', async (req, res) => {
    try {
        const result = await manageContents.copyItemToActiveNewsletter(req.body.itemID);
        res.json({status: 'success', payload: result});
    } catch (err) {
        res.status(400).json({status: 'err', msg: String(err.message || err)});
    }
});

router.post('/removeNewsletter', async (req, res) => {
    manageContents.newsletters = manageContents.newsletters.filter(n => n.id !== req.body.id);
    await manageContents.saveNewsletters();
    res.json({status: 'success'});
});

// ---------- Geschützte Endpunkte: Newsletter-Versand ----------

// HTML-Vorschau eines Newsletters (wie die Mail aussehen wird, mit Beispiel-Empfänger für Abbestell-Link)
router.post('/newsletterPreview', async (req, res) => {
    try {
        const nl = manageContents.newsletters.find(n => n.id === req.body.id);
        if (!nl) return res.status(404).json({status: 'err', msg: 'Newsletter nicht gefunden'});
        const lang = settings.get('defaultLanguage') || 'de';
        // forMail=false → Vorschau mit HTTP-Bild-URLs (Editor-iframe lädt sie vom Server)
        const {html} = await newsletterMail.renderNewsletterHTML(nl, lang, req.body.email || 'beispiel@example.com', false);
        res.json({status: 'success', payload: {html, title: nl.title}});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err.message || err)});
    }
});

// Versand starten (asynchroner Job, Fortschritt über /api/newsletterSendStatus)
router.post('/sendNewsletter', async (req, res) => {
    try {
        const nl = manageContents.newsletters.find(n => n.id === req.body.id);
        if (!nl) return res.status(404).json({status: 'err', msg: 'Newsletter nicht gefunden'});
        if (nl.sentDate) return res.status(400).json({status: 'err', msg: 'Newsletter wurde bereits versendet'});
        // Nur aktive Empfänger, deren E-Mail in der übergebenen Liste ist
        const requested = Array.isArray(req.body.recipients) ? req.body.recipients : null;
        const recipients = manageContents.getRecipients()
            .filter(r => r.active && (!requested || requested.includes(r.email)))
            .map(r => r.email);
        if (!recipients.length) return res.status(400).json({status: 'err', msg: 'Keine aktiven Empfänger ausgewählt'});
        const job = newsletterMail.startSend(nl.id, recipients);
        if (job.error) return res.status(409).json({status: 'err', msg: job.error});
        res.json({status: 'success', job});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err.message || err)});
    }
});

// Fortschritt des laufenden Versand-Jobs
router.get('/newsletterSendStatus', (req, res) => {
    res.json(newsletterMail.getSendStatus());
});

// Archiv-Newsletter zurück zu "Kommende" kopieren
router.post('/copyNewsletterToUpcoming', async (req, res) => {
    try {
        const copy = await newsletterMail.copyToUpcoming(req.body.id);
        res.json({status: 'success', payload: copy});
    } catch (err) {
        res.status(400).json({status: 'err', msg: String(err.message || err)});
    }
});

// Mail-Template eines Themes laden/bearbeiten
router.get('/newsletterTemplate/:theme', async (req, res) => {
    try {
        const theme = String(req.params.theme || '');
        if (!/^[a-zA-Z0-9_-]+$/.test(theme)) return res.status(400).json({status: 'err', msg: 'Ungültiger Theme-Name'});
        await newsletterMail.ensureTemplate(theme);
        const {promises: fsPromises} = await import('fs');
        const html = await fsPromises.readFile(`./contents/newsletters/templates/${theme}.html`, 'utf8');
        res.json({status: 'success', payload: {theme, html}});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err.message || err)});
    }
});

// Mail-Template speichern
router.post('/saveNewsletterTemplate', async (req, res) => {
    try {
        const {theme, html} = req.body || {};
        if (!theme || !/^[a-zA-Z0-9_-]+$/.test(String(theme))) return res.status(400).json({status: 'err', msg: 'Ungültiger Theme-Name'});
        const {promises: fsPromises} = await import('fs');
        await fsPromises.mkdir('./contents/newsletters/templates', {recursive: true});
        await fsPromises.writeFile(`./contents/newsletters/templates/${theme}.html`, String(html || ''));
        res.json({status: 'success'});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err.message || err)});
    }
});

// Test-Mail an Admin-E-Mail senden + Spam-Konformitäts-Analyse
router.post('/sendTestMail', async (req, res) => {
    try {
        const result = await newsletterMail.sendTestMail();
        res.json({status: result.sent ? 'success' : 'err', payload: result});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err.message || err)});
    }
});

// ---------- Favicon ----------
router.post('/saveFavicon', (req, res) => {
    const form = formidable({multiples: false, uploadDir: './contents/tmp', keepExtensions: true});
    form.parse(req, async (err, fields, files) => {
        if (err) return res.status(500).json({status: 'err'});
        try {
            const {Jimp} = await import('jimp');
            const fileArr = Object.values(files).flat();
            const img = await Jimp.read(fileArr[0].filepath || fileArr[0].path);
            img.resize({w: 32, h: 32}).write('./public/favicon.png');
            await fs.unlink(fileArr[0].filepath || fileArr[0].path).catch(() => {});
            res.json({status: 'success'});
        } catch (e) {
            res.status(500).json({status: 'err', msg: String(e)});
        }
    });
});

export default router;
