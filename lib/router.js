'use strict';

// API-Router: alle /api/* Endpunkte.
// Öffentlich: structure, content/:id, getImg, getImgMetaData, watermarkMetaData, contact, subscribe, unsubscribe, getFile, checkAuth, requestLoginLink, magicLogin, mailStatus, ssgStatus, mouseFx, mouseFxEffects
// Geschützt (JWT): alles andere

import express from 'express';
import formidable from 'formidable';
import {promises as fs, existsSync, createReadStream, readFileSync} from 'fs';

import manageContents from './manageContents.js';
import settings from './settings.js';
import auth from './auth.js';
import ssg from './ssg.js';
import llm from './llm.js';
import newsletterMail from './newsletterMail.js';
import mail from './mail.js';
import {listFonts, resolveFont} from './fonts.js';
import {BLOCK_TYPES, BLOCK_TYPE_NAMES, isContainerType, COLUMN_ALLOWED_TYPES} from './blocks.js';
import {EFFECTS, normalizeMouseFx} from './mouseFx.js';

const router = express.Router();

// ---------- Auth-Middleware ----------
const PUBLIC_PATHS = [
    '/checkAuth', '/requestLoginLink', '/magicLogin', '/mailStatus', '/structure', '/blockTypes',
    '/contact', '/subscribe', '/unsubscribe', '/ssgStatus', '/mouseFx', '/mouseFxEffects',
];

router.use((req, res, next) => {
    const path = req.path;
    if (PUBLIC_PATHS.includes(path)) return next();
    if (path.startsWith('/content/')) return next();
    if (path.startsWith('/getImg/')) return next();
    if (path.startsWith('/getImgMetaData/')) return next();
    if (path.startsWith('/watermarkMetaData/')) return next();
    if (path.startsWith('/getFile/')) return next();
    if (!auth.checkToken(auth.getTokenFromRequest(req), settings.get('loginValidityDays'))) {
        return res.status(401).json({status: 'err', msg: 'Nicht eingeloggt', authenticated: false});
    }
    next();
});

// ---------- Rate-Limiting (Login-Link-Anfragen, pro IP, in RAM) ----------
const rlAttempts = new Map(); // ip -> {count, resetAt}
const RL_MAX = 3;
const RL_WINDOW_MS = 15 * 60 * 1000;
const rlLimited = (ip) => {
    const now = Date.now();
    const rec = rlAttempts.get(ip);
    return !!(rec && rec.resetAt > now && rec.count >= RL_MAX);
};
const rlRegister = (ip) => {
    const now = Date.now();
    // Map bounded halten: abgelaufene Einträge verwerfen
    if (rlAttempts.size > 5000) {
        for (const [k, v] of rlAttempts) if (v.resetAt <= now) rlAttempts.delete(k);
    }
    const rec = rlAttempts.get(ip);
    if (rec && rec.resetAt > now) rec.count++;
    else rlAttempts.set(ip, {count: 1, resetAt: now + RL_WINDOW_MS});
};

// ---------- Öffentliche Endpunkte ----------

// Login-Link an die Admin-Mail senden (Magic-Link, kein Passwort mehr)
router.post('/requestLoginLink', async (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (rlLimited(ip)) {
        return res.status(429).json({status: 'err', msg: 'Zu viele Anfragen – bitte später erneut versuchen'});
    }
    const adminEmail = String(settings.get('adminEmail') || '').trim();
    if (!adminEmail) {
        return res.status(400).json({
            status: 'err',
            needAdminEmail: true,
            msg: 'Es ist keine Admin-E-Mail-Adresse hinterlegt. Bitte in den Einstellungen (settings.json bzw. Settings → Allgemein) eine Admin-E-Mail eintragen und erneut versuchen.',
        });
    }
    rlRegister(ip);
    const validityMinutes = settings.get('loginLinkValidityMinutes') || 10;
    const token = auth.createLoginLinkToken(validityMinutes);
    // Nie den Host-Header verwenden (Host-Header-Poisoning des Login-Links) – baseURL muss in den Settings stehen
    const baseURL = String(settings.get('baseURL') || '').trim().replace(/\/+$/, '');
    if (!baseURL) {
        return res.status(400).json({
            status: 'err',
            needBaseURL: true,
            msg: 'baseURL ist nicht gesetzt. Bitte in den Einstellungen (settings.json bzw. Settings → Allgemein) die öffentliche URL eintragen.',
        });
    }
    const link = `${baseURL}/api/magicLogin?token=${encodeURIComponent(token)}`;
    // Klickbarer Link in der Mail: ohne Schema (https://…) erkennt kein Mail-Client die URL
    const href = /^https?:\/\//i.test(link) ? link : `https://${link}`;
    const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const sender = settings.get('senderName') || 'JuleCMS';
    const subject = `${sender} – Login-Link`;
    const text = [
        `Hallo,`,
        ``,
        `hier ist dein Login-Link für ${sender}:`,
        ``,
        href,
        ``,
        `Der Link ist ${validityMinutes} Minuten gültig und kann nur einmal verwendet werden (Session wird serverseitig gegen einen frischen Token getauscht).`,
        ``,
        `Falls du den Link nicht angefordert hast, ignoriere diese Mail.`,
    ].join('\n');
    // HTML-Part (multipart/alternative): anklickbarer Button + Link als Fallback zum Kopieren
    const html = `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><title>${escHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
  <div style="max-width:32rem;margin:0 auto;background:#ffffff;border-radius:12px;padding:24px;">
    <h1 style="font-size:1.25rem;margin:0 0 16px;">Login-Link für ${escHtml(sender)}</h1>
    <p>Hier ist dein Login-Link. Er ist ${validityMinutes} Minuten gültig und kann nur einmal verwendet werden:</p>
    <p style="margin:24px 0;">
      <a href="${escHtml(href)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600;">Jetzt einloggen</a>
    </p>
    <p style="color:#52525b;font-size:0.875rem;word-break:break-all;">Falls der Button nicht funktioniert, diesen Link kopieren:<br><a href="${escHtml(href)}" style="color:#2563eb;">${escHtml(href)}</a></p>
    <p style="color:#a1a1aa;font-size:0.8rem;margin-top:24px;">Falls du den Link nicht angefordert hast, ignoriere diese Mail.</p>
  </div>
</body></html>`;
    try {
        const result = await mail.sendMail({to: adminEmail, subject, text, html});
        if (result.sent) {
            return res.json({
                status: 'success',
                msg: `Login-Link wurde an ${adminEmail} gesendet (gültig ${validityMinutes} Min).`,
                validityMinutes,
                mail: {sent: true},
                devFallback: null,
            });
        }
        // Mail ging NICHT raus – Grund und .eml-Fallback konkret melden (sonst "gesendet" ohne Mail)
        const fields = [...(result.missing || []), ...(result.invalid || []).map(i => i.field)];
        const reasonText = result.reason === 'not_configured'
            ? `SMTP unvollständig konfiguriert (fehlt/ungültig: ${fields.join(', ') || 'unbekannt'} – Settings → E-Mail)`
            : `SMTP-Versand fehlgeschlagen: ${result.error || 'unbekannter Fehler'}`;
        res.json({
            status: 'warning',
            msg: `Login-Link wurde erstellt, die Mail konnte aber NICHT an ${adminEmail} versendet werden – ${reasonText}.` +
                (result.fallback ? ` Sie wurde stattdessen als .eml-Datei abgelegt: ${result.fallback}` : ''),
            validityMinutes,
            mail: {
                sent: false,
                reason: result.reason,
                error: result.error,
                missing: result.missing || [],
                invalid: result.invalid || [],
                fallback: result.fallback || null,
            },
            devFallback: result.fallback, // nur lokal ohne SMTP: .eml-Datei
        });
    } catch (err) {
        res.status(500).json({status: 'err', msg: `Mailversand fehlgeschlagen: ${String(err.message || err)}`});
    }
});

// Öffentlicher Mail-Status (nur Feldnamen, keine Werte): damit das Login-Modal schon
// vor dem Klick warnen kann, wenn SMTP unvollständig ist oder baseURL fehlt.
router.get('/mailStatus', (req, res) => {
    const s = settings.getAll();
    res.json({
        status: 'success',
        adminEmailSet: !!String(s.adminEmail || '').trim(),
        baseURLSet: !!String(s.baseURL || '').trim(),
        smtp: mail.validateSmtpConfig(s),
    });
});

// Login-Link aufrufen: kurzlebigen Link-Token gegen Session-Token tauschen
// und eine Mini-Seite ausliefern, die den Session-Token ins localStorage schreibt.
router.get('/magicLogin', (req, res) => {
    // Single-Use: Token wird beim ersten Klick verbraucht
    const payload = auth.consumeLoginLinkToken(req.query.token);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (!payload) {
        res.status(401);
        return res.send(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Login-Link ungültig</title></head>
<body style="font-family:sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem">
<h1>Login-Link ungültig oder abgelaufen</h1>
<p>Bitte fordere auf der Login-Seite einen neuen Link an.</p>
<p><a href="/?edit=true">Zurück zum Login</a></p>
</body></html>`);
    }
    const sessionToken = auth.createSessionToken(settings.get('loginValidityDays') || 3);
    res.send(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Einloggen…</title></head>
<body style="font-family:sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem">
<p>Du wirst eingeloggt…</p>
<script>
localStorage.setItem('juleToken', ${JSON.stringify(sessionToken)});
location.replace('/?edit=true');
</script>
</body></html>`);
});

router.get('/checkAuth', (req, res) => {
    const token = auth.getTokenFromRequest(req);
    const valid = auth.checkToken(token, settings.get('loginValidityDays') || 3);
    res.json({authenticated: valid, adminEmailSet: !!String(settings.get('adminEmail') || '').trim()});
});

router.post('/logout', async (req, res) => {
    await auth.logout();
    res.json({status: 'success'});
});

router.get('/structure', (req, res) => {
    res.json({pages: manageContents.pages, footerPages: manageContents.footerPages});
});

router.get('/blockTypes', (req, res) => {
    res.json({types: BLOCK_TYPE_NAMES, definitions: BLOCK_TYPES, columnAllowedTypes: COLUMN_ALLOWED_TYPES});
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
    // Endungslose Auflösung: <id>_600 (ohne Endung) oder alte <id>_600.png-URLs nach der WebP-Migration
    // → .webp bevorzugt, sonst .png (Datei existiert)
    let file = `./contents/${folder}/${filename}`;
    if (!existsSync(file)) {
        const stem = filename.replace(/\.[a-z0-9]+$/i, '');
        const webp = `./contents/${folder}/${stem}.webp`;
        if (existsSync(webp)) file = webp;
        else {
            // Resize-Stufe <id>_<w> existiert nicht (z. B. Quellbild kleiner als die Stufe –
            // Favicon _160 bei einem 130px-Logo) → über die Media-Meta die beste vorhandene
            // Datei auflösen: kleinste Stufe >= w, sonst größte Stufe, sonst _full, sonst Original
            const m = /^([A-Za-z0-9_-]+)_(\d+)$/.exec(stem);
            if (m && folder === 'media') {
                try {
                    const meta = JSON.parse(readFileSync(`./contents/media/${m[1]}.json`, 'utf8'));
                    const w = parseInt(m[2], 10);
                    const resized = (meta.resized || []).slice().sort((a, b) => a.width - b.width);
                    const stage = resized.find(r => r.width >= w) || resized[resized.length - 1];
                    const pick = (stage && stage.filename) || meta.full || meta.filename;
                    if (pick && existsSync(`./contents/media/${pick}`)) file = `./contents/media/${pick}`;
                } catch {}
            }
        }
    }
    // Nicht-Bild/Video-Dateien (z. B. svg, html) nie inline ausliefern → kein XSS über eigene Origin
    const ext = file.split('.').pop().toLowerCase();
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

// Mauseffekt-Konfiguration öffentlich (Editor-Shell lädt sie per fetch; keine Secrets enthalten)
router.get('/mouseFx', (req, res) => {
    res.json({status: 'success', payload: normalizeMouseFx(settings.get('mouseFx'))});
});

// Schema der festgenagelten Mauseffekte (Settings-UI baut daraus die Eingabefelder dynamisch)
router.get('/mouseFxEffects', (req, res) => {
    res.json({status: 'success', payload: EFFECTS});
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

// Browser-Request (Accept: text/html) vs. AJAX (fetch ohne Accept) – steuert Redirect auf HTML-Seite
const wantsHTML = (req) => String(req.headers.accept || '').includes('text/html');
// Sprach-Präfix wie in den Seiten-URLs: Default-Sprache ohne Präfix
const langPrefixOf = (lang) => {
    const defaultLang = settings.get('defaultLanguage') || 'de';
    return lang && lang !== defaultLang ? `/${lang}` : '';
};

router.post('/subscribe', async (req, res) => {
    try {
        const {recipient, already} = await manageContents.addRecipient(req.body.email, req.body.name);
        // Browser-Formular (ohne JS) → Bestätigungsseite /subscribe ausliefern
        if (wantsHTML(req)) return res.redirect(303, `${langPrefixOf(req.body.lang)}/subscribe`);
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
    // Abmeldelink in der Mail (Browser) → Bestätigungsseite /unsubscribe ausliefern
    if (wantsHTML(req)) return res.redirect(303, `${langPrefixOf(req.query.lang)}/unsubscribe`);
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

// Footer-Menü: geordnete Liste der Seiten-IDs, die im Footer aller Seiten verlinkt werden
router.post('/saveFooterPages', async (req, res) => {
    try {
        const footerPages = await manageContents.saveFooterPages(req.body.footerPages);
        res.json({status: 'success', payload: footerPages});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err)});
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
    // Maskierte Secrets ('***' aus GET /settings) nie als echten Wert übernehmen
    if (value === '***') return res.json({status: 'success'});
    if (key === 'llm') {
        // llm-Objekt mergen statt ersetzen: Felder, die der Client nicht mitschickt
        // (z.B. apiKey bei leerem Passwortfeld), bleiben erhalten
        const cur = settings.get('llm') || {};
        const merged = {...cur, ...(value || {})};
        if (!value || value.apiKey === undefined || value.apiKey === '***' || value.apiKey === '') merged.apiKey = cur.apiKey;
        await settings.set('llm', merged);
    } else if (key === 'mouseFx') {
        // mouseFx tief mergen (pro Effekt), dann gegen das EFFECTS-Schema normalisieren:
        // nur bekannte Effekt-IDs, numerische Werte ans Schema clampen, Farben validieren
        const cur = normalizeMouseFx(settings.get('mouseFx'));
        const raw = {...cur, ...(value || {})};
        if (value && value.effects) {
            // eine Ebene tiefer mergen: pro Effekt-ID, damit partielle Effekt-Updates nichts verlieren
            raw.effects = {...cur.effects};
            for (const [eid, ecfg] of Object.entries(value.effects)) {
                raw.effects[eid] = {...(cur.effects[eid] || {}), ...(ecfg || {})};
            }
        }
        await settings.set('mouseFx', normalizeMouseFx(raw));
    } else if (key === 'newsletterFloat') {
        // newsletterFloat mergen (wie mouseFx)
        const cur = settings.get('newsletterFloat') || {};
        await settings.set('newsletterFloat', {...cur, ...(value || {})});
    } else {
        await settings.set(key, value);
    }
    // Bei settings die das Frontend betreffen → SSG neu rendern
    if (['showAdminLink', 'colorSchemeSwitcher', 'senderName', 'siteTitle', 'baseURL', 'defaultLanguage', 'languages', 'layout',
         'siteIcon', 'backgroundImage', 'backgroundImageEnabled', 'headerImage', 'footerImage', 'mouseFx', 'newsletterFloat',
         'fontBody', 'fontHeading', 'fontBodyScale', 'fontHeadingScale'].includes(key)) {
        ssg.markDirty('__all__');
    }
    res.json({status: 'success'});
});

// Layout wechseln (serverseitig, inkl. Backend – Editor-Shell lädt dasselbe Layout)
router.post('/selectLayout', async (req, res) => {
    const {layout} = req.body;
    const available = settings.get('availableLayouts') || [];
    if (!available.includes(layout)) return res.status(400).json({status: 'err', msg: 'Layout nicht verfügbar'});
    await settings.set('layout', layout);
    // Newsletter-Templates sind von Webseiten-Layouts entkoppelt – ensureAllTemplates
    // legt nur noch das eigenständige "default"-Template an (falls fehlend).
    await newsletterMail.ensureAllTemplates().catch(err => console.error('Newsletter-Templates:', err));
    ssg.markDirty('__all__');
    res.json({status: 'success', layout});
});

// Schriften auflisten (public/assets/fonts/fliesstext|titel/<schrift>/) – für Settings → Layout → Schriften.
// Mit ?resolve=<id> (z. B. "fliesstext/Nunito") wird stattdessen die Hauptdatei aufgelöst.
router.get('/fonts', async (req, res) => {
    if (req.query.resolve) {
        const font = await resolveFont(String(req.query.resolve));
        return res.json({status: font ? 'success' : 'err', payload: font});
    }
    res.json({status: 'success', payload: await listFonts()});
});

// Alle Layouts mit Metadaten (layout.json) und Screenshots auflisten – für den Settings-Reiter "Layout"
router.get('/layouts', async (req, res) => {
    const {promises: fsPromises} = await import('fs');
    try {
        const dirs = (await fsPromises.readdir('./layouts', {withFileTypes: true}))
            .filter(e => e.isDirectory()).map(e => e.name);
        const layouts = [];
        for (const name of dirs) {
            let meta = {name, title: name, description: '', createdAt: null, changedAt: null};
            try {
                meta = {...meta, ...JSON.parse(await fsPromises.readFile(`./layouts/${name}/layout.json`, 'utf8'))};
            } catch {}
            let screenshots = [];
            try {
                screenshots = (await fsPromises.readdir(`./layouts/${name}/screenshots`))
                    .filter(f => /\.(png|jpe?g|webp|avif|svg)$/i.test(f));
            } catch {}
            layouts.push({...meta, screenshots: screenshots.map(f => `/layouts/${name}/screenshots/${f}`)});
        }
        res.json({status: 'success', payload: layouts, active: settings.get('layout')});
    } catch {
        res.json({status: 'success', payload: [], active: settings.get('layout')});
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
// Provider + Modelle für das Settings-UI (zentrale Liste aus lib/llm.js)
router.get('/llmProviders', (req, res) => {
    res.json({status: 'success', payload: llm.PROVIDERS});
});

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
router.get('/newsletterTemplate/:layout', async (req, res) => {
    try {
        const layout = String(req.params.layout || '');
        if (!/^[a-zA-Z0-9_-]+$/.test(layout)) return res.status(400).json({status: 'err', msg: 'Ungültiger Layout-Name'});
        await newsletterMail.ensureTemplate(layout);
        const {promises: fsPromises} = await import('fs');
        const html = await fsPromises.readFile(`./contents/newsletters/templates/${layout}.html`, 'utf8');
        res.json({status: 'success', payload: {layout, html}});
    } catch (err) {
        res.status(500).json({status: 'err', msg: String(err.message || err)});
    }
});

// Mail-Template speichern
router.post('/saveNewsletterTemplate', async (req, res) => {
    try {
        const {layout, html} = req.body || {};
        if (!layout || !/^[a-zA-Z0-9_-]+$/.test(String(layout))) return res.status(400).json({status: 'err', msg: 'Ungültiger Layout-Name'});
        const {promises: fsPromises} = await import('fs');
        await fsPromises.mkdir('./contents/newsletters/templates', {recursive: true});
        await fsPromises.writeFile(`./contents/newsletters/templates/${layout}.html`, String(html || ''));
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
            const {default: Jimp} = await import('./jimp.js');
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
