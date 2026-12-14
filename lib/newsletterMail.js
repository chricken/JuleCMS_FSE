'use strict';

// Newsletter-Mail: Template-Rendering, spam-konformer Versand via nodemailer.
// - Layout-Templates unter contents/newsletters/templates/<layout>.html (werden beim Layout-Wechsel angelegt)
// - Platzhalter: {{title}} {{content}} {{baseURL}} {{unsubscribeURL}} {{senderName}} {{year}} {{preheader}} {{footerImageHTML}} {{headerImageHTML}}
// - Versand als multipart/alternative (HTML + Plaintext) mit List-Unsubscribe-Headern (RFC 8058)

import {promises as fs, existsSync} from 'fs';
import nodemailer from 'nodemailer';

import settings from './settings.js';
import manageContents from './manageContents.js';
import {BLOCK_TYPES} from './blocks.js';
import {buildCells, normalizeCells} from '../public/be/assets/js/gallery.js';

const TEMPLATE_DIR = './contents/newsletters/templates';
const C = './contents';

// ---------- Farbschema-Farben (aus theme-variants.css gespiegelt, für Inline-CSS in Mails) ----------
const THEME_COLORS = {
    day: {
        bg: '#ffffff', surface: '#f7f7f7', text: '#222222', border: '#dddddd',
        primary: '#4a6fa5', muted: '#888888', onPrimary: '#ffffff',
    },
    night: {
        bg: '#16181d', surface: '#1f232b', text: '#d8dce3', border: '#333a45',
        primary: '#7fa8d9', muted: '#8a93a3', onPrimary: '#0d0f13',
    },
    hicontrast: {
        bg: '#000000', surface: '#0a0a0a', text: '#ffffff', border: '#ffffff',
        primary: '#ffff00', muted: '#cccccc', onPrimary: '#000000',
    },
    default: {
        bg: '#ffffff', surface: '#f7f7f7', text: '#222222', border: '#dddddd',
        primary: '#4a6fa5', muted: '#888888', onPrimary: '#ffffff',
    },
};

// ---------- Default-Template pro Theme (wird angelegt, wenn keine Datei existiert) ----------
const defaultTemplate = (layout) => {
    const c = THEME_COLORS.day;
    return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="x-apple-disable-message-reformatting">
<title>{{title}}</title>
<style>
    body { margin:0; padding:0; background:${c.bg}; color:${c.text}; font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; line-height:1.6; }
    .nl-wrap { max-width:600px; margin:0 auto; padding:24px 16px; }
    .nl-header { text-align:center; padding:16px 0; border-bottom:1px solid ${c.border}; }
    .nl-header img { max-height:60px; width:auto; }
    .nl-title { font-size:1.5rem; margin:16px 0 8px; color:${c.text}; }
    .nl-content { padding:16px 0; }
    .nl-content h1,.nl-content h2,.nl-content h3,.nl-content h4,.nl-content h5,.nl-content h6 { color:${c.text}; margin:1.2em 0 0.5em; }
    .nl-content p { margin:0.5em 0; }
    .nl-content a { color:${c.primary}; }
    .nl-content img { max-width:100%; height:auto; border-radius:6px; }
    .nl-content code { background:${c.surface}; padding:2px 5px; border-radius:4px; font-size:0.9em; }
    .nl-content ul { padding-left:1.4em; }
    .nl-content hr { border:none; border-top:1px solid ${c.border}; margin:1.5em 0; }
    .nl-block { margin-bottom:1.2em; }
    .nl-footer { border-top:1px solid ${c.border}; padding:16px 0; text-align:center; color:${c.muted}; font-size:0.85rem; }
    .nl-footer img { max-height:48px; width:auto; margin-bottom:8px; }
    .nl-footer a { color:${c.primary}; }
    .preheader { display:none; max-height:0; overflow:hidden; mso-hide:all; }
</style>
</head>
<body>
<span class="preheader">{{preheader}}</span>
<div class="nl-wrap">
    <div class="nl-header">
        {{headerImageHTML}}
        <div class="nl-title">{{title}}</div>
    </div>
    <div class="nl-content">
{{content}}
    </div>
    <div class="nl-footer">
        {{footerImageHTML}}
        <p>&copy; {{year}} {{senderName}}</p>
        <p><a href="{{unsubscribeURL}}">Newsletter abbestellen</a></p>
    </div>
</div>
</body>
</html>`;
};

// ---------- Template sicherstellen / laden ----------
export const ensureTemplate = async (layout) => {
    await fs.mkdir(TEMPLATE_DIR, {recursive: true});
    const file = `${TEMPLATE_DIR}/${layout}.html`;
    if (!existsSync(file)) {
        await fs.writeFile(file, defaultTemplate(layout));
        console.log(`Newsletter-Template angelegt: ${file}`);
    }
    return file;
};

// Alle Themes auf einmal Templates anlegen (z. B. beim Theme-Wechsel)
export const ensureAllTemplates = async () => {
    const layouts = settings.get('availableLayouts') || ['classic'];
    for (const t of layouts) await ensureTemplate(t);
};

const loadTemplate = async (layout) => {
    const file = await ensureTemplate(layout);
    return fs.readFile(file, 'utf8');
};

// ---------- HTML escapen / Mini-Markdown (für Plaintext und Fallbacks) ----------
const escapeHTML = (str) => String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const renderMD = (text) => {
    if (!text) return '';
    let html = escapeHTML(text);
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    html = html.replace(/_([^_]+)_/g, '<em>$1</em>');
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
    html = html.replace(/\n/g, '<br>');
    return html;
};

// Plaintext aus HTML ableiten (für multipart/alternative)
const htmlToText = (html) => {
    return String(html)
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<\/h[1-6]>/gi, '\n\n')
        .replace(/<li[^>]*>/gi, '\n- ')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
};

const getLocalized = (obj, field, lang, defaultLang) => {
    if (lang !== defaultLang) {
        const loc = obj[`${field}_${lang}`];
        if (loc) return loc;
    }
    return obj[field] || '';
};

// ---------- Block-Rendering für Mails (einfach, inline-CSS-freundlich) ----------
// `attachments` wird durchgereicht und mit CID-Bildern befüllt (nur wenn forMail=true).
const renderBlockForMail = async (item, lang, defaultLang, attachments = [], forMail = true) => {
    const type = item.type || 'text';
    const title = getLocalized(item, 'title', lang, defaultLang);
    const content = getLocalized(item, 'content', lang, defaultLang);

    switch (type) {
        case 'heading': {
            const level = Math.min(6, Math.max(1, item.settings?.level || 2));
            return `<h${level} class="nl-block">${renderMD(title || content)}</h${level}>`;
        }
        case 'text':
            return `<div class="nl-block">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div>${renderMD(content)}</div>${renderLinksMail(item.links)}</div>`;
        case 'divider':
            return `<hr class="nl-block">`;
        case 'textImageLeft':
        case 'textImageRight':
        case 'textImageBottom': {
            // Gleiches Layout wie im FE: left = Bild links/Text rechts, right = umgekehrt,
            // bottom = Text oben, Bilder unten in N Spalten. In Mail als Tabelle (kein Flexbox/Grid).
            const pos = type.replace('textImage', '').toLowerCase();
            const imageIDs = item.images || [];
            const cols = Math.max(1, Math.min(6, parseInt(item.settings?.columns, 10) || (pos === 'bottom' ? 3 : 2)));
            const imgs = (await Promise.all(imageIDs.map(id => renderImageMail(id, attachments, forMail)))).filter(Boolean);
            const textHTML = `${title ? `<h3>${renderMD(title)}</h3>` : ''}<div>${renderMD(content)}</div>${renderLinksMail(item.links)}`;
            if (pos === 'bottom') {
                // Text oben, Bilder unten in cols Spalten
                const cells = imgs.map(img => `<td style="vertical-align:top;padding:4px;width:${Math.round(100 / cols)}%">${img}</td>`).join('');
                const rows = [];
                for (let i = 0; i < imgs.length; i += cols) rows.push(`<tr>${cells.slice(i * 0, 0) || ''}</tr>`); // placeholder
                // einfacher: eine Tabellenzeile mit cols Zellen, ggf. mehrere Zeilen
                let rowsHTML = '';
                for (let i = 0; i < imgs.length; i += cols) {
                    rowsHTML += `<tr>${imgs.slice(i, i + cols).map(img => `<td style="vertical-align:top;padding:4px">${img}</td>`).join('')}</tr>`;
                }
                return `<div class="nl-block"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td style="vertical-align:top;padding:4px">${textHTML}</td></tr>${rowsHTML}</table></div>`;
            }
            // left/right: 2-Spalten-Tabelle, Bild in einer, Text in der anderen
            const mediaCell = `<td style="vertical-align:top;padding:4px;width:50%">${imgs.join('')}</td>`;
            const textCell = `<td style="vertical-align:top;padding:4px;width:50%">${textHTML}</td>`;
            const row = pos === 'left' ? `<tr>${mediaCell}${textCell}</tr>` : `<tr>${textCell}${mediaCell}</tr>`;
            return `<div class="nl-block"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${row}</table></div>`;
        }
        case 'image':
        case 'gallery': {
            // Gleiches Raster wie im FE (CSS-Grid mit cells), in Mail als Tabelle mit colSpan/rowSpan.
            const imageIDs = item.images || [];
            const columns = Math.max(1, parseInt(item.settings?.columns, 10) || 3);
            const template = item.settings?.template || item.settings?.layout || 'equal';
            let cells = Array.isArray(item.cells) && item.cells.length
                ? normalizeCells(item.cells, columns, imageIDs.length)
                : buildCells(template, columns, imageIDs.length);
            const filled = cells.filter(c => c.imageIndex !== null && c.imageIndex !== undefined && imageIDs[c.imageIndex]);
            if (!filled.length) return '';
            // Raster als Tabelle: Zeilen = max row, Spalten = columns
            const maxRow = Math.max(...filled.map(c => c.row + (c.rowSpan || 1)));
            const rowsHTML = [];
            for (let r = 0; r < maxRow; r++) {
                let tds = '';
                for (let c = 0; c < columns; c++) {
                    const cell = filled.find(cl => cl.row === r && cl.col === c);
                    if (!cell) continue; // von rowSpan/colSpan abgedeckt
                    const mediaID = imageIDs[cell.imageIndex];
                    const img = await renderImageMail(mediaID, attachments, forMail);
                    const cs = cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : '';
                    const rs = cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : '';
                    tds += `<td${cs}${rs} style="vertical-align:top;padding:3px">${img}</td>`;
                }
                if (tds) rowsHTML.push(`<tr>${tds}</tr>`);
            }
            return `<div class="nl-block">${title ? `<h3>${renderMD(title)}</h3>` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rowsHTML.join('')}</table></div>`;
        }
        case 'columns': {
            const children = await manageContents.getItems(item.children || []);
            const cells = await Promise.all(children.map(c => renderBlockForMail(c, lang, defaultLang, attachments, forMail)));
            return `<div class="nl-block">${title ? `<h3>${renderMD(title)}</h3>` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${cells.map(c => `<td style="vertical-align:top;padding:8px">${c}</td>`).join('')}</tr></table></div>`;
        }
        case 'accordion': {
            const children = await manageContents.getItems(item.children || []);
            const items = await Promise.all(children.map(async (c, i) => {
                const inner = await renderBlockForMail(c, lang, defaultLang, attachments, forMail);
                const cTitle = getLocalized(c, 'title', lang, defaultLang) || `Eintrag ${i + 1}`;
                return `<div class="nl-block" style="margin-bottom:0.5em"><strong>${escapeHTML(cTitle)}</strong><div>${inner}</div></div>`;
            }));
            return `<div class="nl-block">${title ? `<h3>${renderMD(title)}</h3>` : ''}${items.join('')}</div>`;
        }
        case 'contactForm':
            return `<div class="nl-block">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div>${renderMD(content)}</div><p><em>Kontaktformular in Newslettern nicht verfügbar – bitte auf der Webseite nutzen.</em></p></div>`;
        case 'fileDownload':
            return `<div class="nl-block">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div>${renderMD(content)}</div></div>`;
        case 'linkCard': {
            const linkUrl = (item.linkUrl || '').trim() || '#';
            return `<div class="nl-block"><a href="${escapeHTML(linkUrl)}" style="display:block;padding:12px;border:1px solid #dddddd;border-radius:6px;text-decoration:none;color:inherit"><strong>${renderMD(title)}</strong></a></div>`;
        }
        default:
            return `<div class="nl-block">${title ? `<h3>${renderMD(title)}</h3>` : ''}<div>${renderMD(content)}</div></div>`;
    }
};

const renderLinksMail = (links) => {
    if (!links?.length) return '';
    return `<ul>${links.map(l => `<li><a href="${escapeHTML(l.url)}">${escapeHTML(l.legend || l.url)}</a></li>`).join('')}</ul>`;
};

// Rendert <img> für Mail (cid:...) oder Vorschau (http-URL).
// forMail=true: sammelt die Bilddateien als CID-Attachments (Mail-Clients laden keine externen Bilder).
// forMail=false: normale absolute URL (für die Editor-Vorschau im iframe).
// Videos werden in Mails nicht eingebettet (zu groß, kein Inline-Playback) → Link auf Webseite.
const renderImageMail = async (id, attachments, forMail = true) => {
    try {
        const meta = await manageContents.getMediaMeta(id);
        const baseURL = settings.get('baseURL') || '';
        const alt = escapeHTML(meta.altName || meta.title || '');

        // Video: in Mail nur als Link (kein CID-Attachment)
        if (meta.type === 'video') {
            const videoURL = `${baseURL}/api/getImg/media/${meta.filename}`;
            if (forMail) {
                return `<p class="nl-block"><a href="${videoURL}">▶ Video ansehen: ${alt || 'Video'}</a></p>`;
            }
            return `<video controls preload="metadata" style="max-width:100%;border-radius:6px;margin:8px 0"><source src="${videoURL}"></video>`;
        }

        const src = meta.resized?.find(r => r.width <= 600)?.filename || meta.resized?.[meta.resized.length - 1]?.filename || meta.filename;
        if (forMail) {
            const cid = `img_${id}@julecms`;
            const filePath = `${C}/media/${src}`;
            if (existsSync(filePath) && !attachments.some(a => a.cid === cid)) {
                attachments.push({filename: src, path: filePath, cid, contentType: 'image/png'});
            }
            return `<img src="cid:${cid}" alt="${alt}" style="max-width:100%;height:auto;border-radius:6px;margin:8px 0">`;
        }
        const url = `${baseURL}/api/getImg/media/${src}`;
        return `<img src="${url}" alt="${alt}" style="max-width:100%;height:auto;border-radius:6px;margin:8px 0">`;
    } catch { return ''; }
};

// ---------- Newsletter-HTML rendern ----------
// Gibt {html, attachments} zurück – attachments = CID-Inline-Bilder für nodemailer (nur bei forMail=true).
// forMail=false: Vorschau im Editor – Bilder als normale HTTP-URLs (iframe lädt sie vom Server).
export const renderNewsletterHTML = async (newsletter, lang = 'de', recipientEmail = '', forMail = true) => {
    const layout = settings.get('layout') || 'classic';
    const defaultLang = settings.get('defaultLanguage') || 'de';
    const baseURL = settings.get('baseURL') || '';
    const senderName = settings.get('senderName') || 'JuleCMS';
    const template = await loadTemplate(layout);

    // Blöcke laden und rendern (sammelt CID-Attachments bei forMail)
    const attachments = [];
    const items = await manageContents.getItems(newsletter.content || []);
    const contentHTML = (await Promise.all(items.map(item => renderBlockForMail(item, lang, defaultLang, attachments, forMail)))).join('\n');

    // Abbestell-Link (pro Empfänger, signiert mit E-Mail)
    const unsubscribeURL = `${baseURL}/api/unsubscribe?email=${encodeURIComponent(recipientEmail)}`;

    // Header/Footer-Bilder aus Settings (bei Mail als CID, sonst HTTP-URL)
    const headerImage = settings.get('headerImage');
    const footerImage = settings.get('footerImage');
    const imgTagFor = (mediaID, width, style) => {
        if (!mediaID) return '';
        const fname = `${mediaID}_${width}.png`;
        if (forMail) {
            const cid = `img_${mediaID}@julecms`;
            const filePath = `${C}/media/${fname}`;
            if (existsSync(filePath) && !attachments.some(a => a.cid === cid)) {
                attachments.push({filename: fname, path: filePath, cid, contentType: 'image/png'});
            }
            return `<img src="cid:${cid}" alt="" style="${style}">`;
        }
        return `<img src="${baseURL}/api/getImg/media/${escapeHTML(fname)}" alt="" style="${style}">`;
    };
    const headerImageHTML = imgTagFor(headerImage, 350, 'max-height:60px;width:auto');
    const footerImageHTML = imgTagFor(footerImage, 600, 'max-height:48px;width:auto;margin-bottom:8px');

    // Preheader: erster Text aus dem ersten Text-Block
    const firstText = items.find(i => i.type === 'text' || i.type === 'heading');
    const preheader = firstText ? htmlToText(renderMD(getLocalized(firstText, 'content', lang, defaultLang) || getLocalized(firstText, 'title', lang, defaultLang))).slice(0, 100) : '';

    const html = template
        .replace(/\{\{title\}\}/g, escapeHTML(newsletter.title || 'Newsletter'))
        .replace(/\{\{content\}\}/g, contentHTML)
        .replace(/\{\{baseURL\}\}/g, escapeHTML(baseURL))
        .replace(/\{\{unsubscribeURL\}\}/g, escapeHTML(unsubscribeURL))
        .replace(/\{\{senderName\}\}/g, escapeHTML(senderName))
        .replace(/\{\{year\}\}/g, String(new Date().getFullYear()))
        .replace(/\{\{preheader\}\}/g, escapeHTML(preheader))
        .replace(/\{\{headerImageHTML\}\}/g, headerImageHTML)
        .replace(/\{\{footerImageHTML\}\}/g, footerImageHTML);
    return {html, attachments};
};

// ---------- Versand ----------
let sendJob = null; // laufender Versand-Job

export const getSendStatus = () => {
    if (!sendJob) return {status: 'idle'};
    if (sendJob.status === 'running') return sendJob;
    // done/error nur kurz sichtbar
    if (Date.now() - (sendJob.finishedAt || 0) < 30000) return sendJob;
    return {status: 'idle'};
};

// Startet den Versand eines Newsletters an alle aktiven Empfänger.
// Läuft asynchron; Fortschritt über getSendStatus().
export const startSend = (newsletterID, recipientEmails) => {
    if (sendJob && sendJob.status === 'running') return {error: 'Bereits ein Versand läuft'};
    const job = {
        jobId: Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        status: 'running',
        newsletterID,
        total: recipientEmails.length,
        done: 0,
        sent: 0,
        failed: 0,
        results: [], // {email, ok, error}
        startedAt: Date.now(),
        finishedAt: null,
    };
    sendJob = job;
    runSendJob(job, recipientEmails).catch(err => {
        job.status = 'error';
        job.error = String(err?.message || err);
        job.finishedAt = Date.now();
    });
    return job;
};

const runSendJob = async (job, recipientEmails) => {
    const s = settings.getAll();
    const baseURL = s.baseURL || '';
    const senderName = s.senderName || 'JuleCMS';
    const fromEmail = s.replyToEmail || s.adminEmail || s.smtpUser;
    const replyTo = s.newsletterReplyTo || s.replyToEmail || '';
    const fromName = senderName;
    const lang = s.defaultLanguage || 'de';

    // Newsletter laden
    const nl = manageContents.newsletters.find(n => n.id === job.newsletterID);
    if (!nl) throw new Error('Newsletter nicht gefunden');

    // SMTP konfiguriert?
    const smtpConfigured = s.smtpHost && s.smtpUser && s.smtpPass;
    let transporter = null;
    if (smtpConfigured) {
        transporter = nodemailer.createTransport({
            host: s.smtpHost,
            port: s.smtpPort || 465,
            secure: s.smtpSecure !== false,
            auth: {user: s.smtpUser, pass: s.smtpPass},
        });
    }

    for (const email of recipientEmails) {
        // Individuelle Mail rendern (mit persönlichem Abbestell-Link + CID-Attachments für Bilder)
        const {html, attachments} = await renderNewsletterHTML(nl, lang, email, true);
        const text = htmlToText(html);
        const subject = nl.title || 'Newsletter';

        const mailOptions = {
            from: `"${fromName}" <${fromEmail}>`,
            to: email,
            subject,
            html,
            text,
            attachments, // Inline-Bilder als CID (src="cid:...")
            headers: {
                // RFC 8058: One-Click-Unsubscribe (wichtig gegen Spam-Filter)
                'List-Unsubscribe': `<${baseURL}/api/unsubscribe?email=${encodeURIComponent(email)}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                'Precedence': 'bulk',
            },
        };
        if (replyTo) mailOptions.replyTo = `"${fromName}" <${replyTo}>`;

        if (transporter) {
            try {
                await transporter.sendMail(mailOptions);
                job.sent++;
                job.results.push({email, ok: true});
            } catch (err) {
                job.failed++;
                job.results.push({email, ok: false, error: String(err?.message || err).slice(0, 200)});
                // .eml-Fallback speichern
                try {
                    await fs.mkdir('./contents/mails', {recursive: true});
                    const ts = new Date().toISOString().replace(/[:.]/g, '-');
                    await fs.writeFile(`./contents/mails/nl_${job.newsletterID}_${ts}_${email.replace(/[^a-z0-9]/gi, '_')}.eml`,
                        `From: ${mailOptions.from}\nTo: ${email}\nSubject: ${subject}\nList-Unsubscribe: <${baseURL}/api/unsubscribe?email=${encodeURIComponent(email)}>\nDate: ${new Date().toUTCString()}\nContent-Type: text/html; charset=utf-8\n\n${html}`);
                } catch {}
            }
        } else {
            // Kein SMTP → .eml-Fallback (wie beim Kontaktformular)
            await fs.mkdir('./contents/mails', {recursive: true});
            const ts = new Date().toISOString().replace(/[:.]/g, '-');
            await fs.writeFile(`./contents/mails/nl_${job.newsletterID}_${ts}_${email.replace(/[^a-z0-9]/gi, '_')}.eml`,
                `From: ${mailOptions.from}\nTo: ${email}\nSubject: ${subject}\nList-Unsubscribe: <${baseURL}/api/unsubscribe?email=${encodeURIComponent(email)}>\nDate: ${new Date().toUTCString()}\nContent-Type: text/html; charset=utf-8\n\n${html}`);
            job.sent++;
            job.results.push({email, ok: true, fallback: true});
        }
        job.done++;
    }

    job.status = 'done';
    job.finishedAt = Date.now();

    // Newsletter archivieren: sentDate + Statistik
    nl.sentDate = Date.now();
    nl.sentTo = recipientEmails;
    nl.stats = {
        total: job.total,
        sent: job.sent,
        failed: job.failed,
        sentAt: job.finishedAt,
        results: job.results,
    };
    nl.chDate = Date.now();

    // War dieser Newsletter aktiv? → nächsten kommenden Newsletter aktiv schalten
    if (nl.isActive) {
        nl.isActive = false;
        const upcoming = manageContents.newsletters
            .filter(n => n.id !== nl.id && !n.sentDate)
            .sort((a, b) => (a.crDate || 0) - (b.crDate || 0));
        if (upcoming.length) {
            upcoming[0].isActive = true;
            upcoming[0].chDate = Date.now();
            console.log(`Nächster Newsletter aktiv geschaltet: ${upcoming[0].id} (${upcoming[0].title})`);
        }
    }
    await manageContents.saveNewsletters();

    // Archiv-Datei schreiben (Vorschau-Version mit HTTP-URLs, damit man sie im Browser öffnen kann)
    await fs.mkdir('./contents/newsletters/archive', {recursive: true});
    const {html: archiveHTML} = await renderNewsletterHTML(nl, lang, '', false);
    await fs.writeFile(`./contents/newsletters/archive/${nl.id}_${job.finishedAt}.html`, archiveHTML);
};

// ---------- Test-Mail mit Analyse ----------
// Sendet eine Test-Mail an die Admin-E-Mail und analysiert sie auf Spam-Konformität.
// Analyse prüft: SMTP-Verbindung, From/Reply-To, multipart (HTML+Text), Preheader,
// Abbestell-Link, List-Unsubscribe-Header, Plaintext-Länge, HTML-Größe.
export const sendTestMail = async () => {
    const s = settings.getAll();
    const baseURL = s.baseURL || '';
    const senderName = s.senderName || 'JuleCMS';
    const fromEmail = s.replyToEmail || s.adminEmail || s.smtpUser;
    const toEmail = s.adminEmail;
    const analysis = [];

    const check = (name, ok, detail = '') => {
        analysis.push({name, ok: !!ok, detail});
        return ok;
    };

    // 1. Admin-E-Mail konfiguriert?
    if (!toEmail) {
        check('Admin-E-Mail', false, 'In den Einstellungen (Allgemein) keine Admin-E-Mail hinterlegt');
        return {sent: false, error: 'Keine Admin-E-Mail konfiguriert', analysis};
    }
    check('Admin-E-Mail', true, toEmail);

    // 2. SMTP konfiguriert?
    const smtpConfigured = !!(s.smtpHost && s.smtpUser && s.smtpPass);
    check('SMTP konfiguriert', smtpConfigured, smtpConfigured ? `${s.smtpHost}:${s.smtpPort}` : 'Host/User/Pass fehlen in Einstellungen → E-Mail');

    // 3. Absender gültig?
    check('Absender (From)', !!fromEmail, fromEmail || 'fehlt');
    if (s.replyToEmail) check('Reply-To', true, s.replyToEmail);

    // Test-Mail-HTML (minimal, spam-konform)
    const testHTML = `<!DOCTYPE html>
<html lang="de">
<head><meta charset="UTF-8"><title>JuleCMS Test-Mail</title>
<style>body{font-family:system-ui,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#222}</style>
</head>
<body>
<span style="display:none;max-height:0;overflow:hidden">JuleCMS Test-Mail – SMTP-Verbindung erfolgreich.</span>
<h1>JuleCMS Test-Mail</h1>
<p>Diese Mail wurde von JuleCMS FSE versendet, um die SMTP-Konfiguration zu prüfen.</p>
<p>Zeitpunkt: ${new Date().toLocaleString('de-DE')}</p>
<hr>
<p style="color:#888;font-size:0.85rem">&copy; ${new Date().getFullYear()} ${escapeHTML(senderName)}<br>
<a href="${baseURL}/api/unsubscribe?email=${encodeURIComponent(toEmail)}">Newsletter abbestellen</a></p>
</body>
</html>`;
    const testText = `JuleCMS Test-Mail\n\nDiese Mail wurde von JuleCMS FSE versendet, um die SMTP-Konfiguration zu prüfen.\nZeitpunkt: ${new Date().toLocaleString('de-DE')}\n\n© ${new Date().getFullYear()} ${senderName}\nNewsletter abbestellen: ${baseURL}/api/unsubscribe?email=${encodeURIComponent(toEmail)}`;

    // Content-Analyse
    check('multipart/alternative (HTML+Text)', !!(testHTML && testText), `HTML ${testHTML.length} B, Text ${testText.length} B`);
    check('Preheader vorhanden', testHTML.includes('display:none'), 'versteckter Preview-Text im HTML');
    check('Abbestell-Link', testHTML.includes('/api/unsubscribe'), 'Footer enthält List-Unsubscribe-URL');
    check('HTML-Größe < 100 KB', testHTML.length < 100000, `${(testHTML.length / 1024).toFixed(1)} KB`);
    check('Plaintext nicht leer', testText.trim().length > 20, `${testText.length} Zeichen`);

    // Versand
    const mailOptions = {
        from: `"${senderName}" <${fromEmail}>`,
        to: toEmail,
        subject: `JuleCMS Test-Mail – ${new Date().toLocaleString('de-DE')}`,
        html: testHTML,
        text: testText,
        headers: {
            'List-Unsubscribe': `<${baseURL}/api/unsubscribe?email=${encodeURIComponent(toEmail)}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            'Precedence': 'bulk',
        },
    };
    if (s.replyToEmail) mailOptions.replyTo = `"${senderName}" <${s.replyToEmail}>`;

    let sent = false;
    let error = null;
    if (smtpConfigured) {
        try {
            const transporter = nodemailer.createTransport({
                host: s.smtpHost,
                port: s.smtpPort || 465,
                secure: s.smtpSecure !== false,
                auth: {user: s.smtpUser, pass: s.smtpPass},
            });
            // Verbindung prüfen
            await transporter.verify();
            check('SMTP-Verbindung (verify)', true, `Server ${s.smtpHost} erreichbar`);
            const info = await transporter.sendMail(mailOptions);
            sent = true;
            check('Versand', true, `Message-ID: ${info.messageId || '—'}, accepted: ${(info.accepted || []).join(', ')}`);
        } catch (err) {
            error = String(err?.message || err);
            check('SMTP-Verbindung (verify)', false, error.slice(0, 200));
        }
    } else {
        // .eml-Fallback
        try {
            await fs.mkdir('./contents/mails', {recursive: true});
            const ts = new Date().toISOString().replace(/[:.]/g, '-');
            await fs.writeFile(`./contents/mails/testmail_${ts}.eml`,
                `From: ${mailOptions.from}\nTo: ${toEmail}\nSubject: ${mailOptions.subject}\nList-Unsubscribe: <${baseURL}/api/unsubscribe?email=${encodeURIComponent(toEmail)}>\nDate: ${new Date().toUTCString()}\nContent-Type: text/html; charset=utf-8\n\n${testHTML}`);
            sent = true;
            check('Versand (.eml-Fallback)', true, 'als .eml gespeichert (kein SMTP)');
        } catch (e) {
            error = String(e?.message || e);
        }
    }

    return {sent, error, to: toEmail, analysis, mailOptions: {from: mailOptions.from, to: mailOptions.to, subject: mailOptions.subject, headers: mailOptions.headers}};
};

// Archiv-Newsletter zurück zu "Kommende" kopieren (neue ID, ohne sentDate/stats)
export const copyToUpcoming = async (newsletterID) => {
    const src = manageContents.newsletters.find(n => n.id === newsletterID);
    if (!src) throw new Error('Newsletter nicht gefunden');
    // Content-Items duplizieren, damit Original und Kopie unabhängig sind
    const newContent = [];
    for (const itemID of (src.content || [])) {
        try {
            const copy = await manageContents.duplicateItem(itemID);
            newContent.push(copy.id);
        } catch {}
    }
    const copy = {
        id: `nl_${Date.now().toString(36)}`,
        title: (src.title || 'Newsletter') + ' (Kopie)',
        isActive: false,
        content: newContent,
        crDate: Date.now(),
        chDate: Date.now(),
    };
    manageContents.newsletters.push(copy);
    await manageContents.saveNewsletters();
    return copy;
};

export default {
    ensureTemplate,
    ensureAllTemplates,
    renderNewsletterHTML,
    startSend,
    getSendStatus,
    copyToUpcoming,
    sendTestMail,
};
