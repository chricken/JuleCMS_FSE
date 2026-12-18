'use strict';

// Zentraler Mail-Versand (Login-Link, später ggf. weitere System-Mails).
// SMTP via nodemailer (Settings → E-Mail); ohne SMTP bzw. bei Fehler → .eml-Fallback
// in contents/mails/ (damit der Link in der Dev-Umgebung trotzdem abrufbar ist).

import {promises as fs} from 'fs';
import nodemailer from 'nodemailer';
import settings from './settings.js';

const writeEmlFallback = async (to, subject, text, html) => {
    await fs.mkdir('./contents/mails', {recursive: true});
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const safeTo = String(to).replace(/[^a-z0-9]/gi, '_');
    const headers = [
        `From: ${settings.get('senderName') || 'JuleCMS'} <${settings.get('smtpUser') || settings.get('adminEmail') || 'noreply@localhost'}>`,
        `To: ${to}`,
        `Subject: ${subject}`,
        `Date: ${new Date().toUTCString()}`,
        'MIME-Version: 1.0',
    ];
    let body;
    if (html) {
        // multipart/alternative: Plaintext + HTML – damit der Link im Mail-Client klickbar ist
        const boundary = `----=_jule_${ts.replace(/[^a-z0-9]/gi, '')}`;
        headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
        body = [
            `--${boundary}`,
            'Content-Type: text/plain; charset=utf-8',
            'Content-Transfer-Encoding: 8bit',
            '',
            text,
            `--${boundary}`,
            'Content-Type: text/html; charset=utf-8',
            'Content-Transfer-Encoding: 8bit',
            '',
            html,
            `--${boundary}--`,
            '',
        ].join('\r\n');
    } else {
        headers.push('Content-Type: text/plain; charset=utf-8');
        body = text;
    }
    const eml = [...headers, '', body].join('\r\n');
    const file = `./contents/mails/system_${ts}_${safeTo}.eml`;
    await fs.writeFile(file, eml);
    return file;
};

// SMTP-Konfiguration prüfen (nur Feldnamen/Fehler, keine Werte zurückgeben!).
// → {configured: bool, missing: string[], invalid: [{field, detail}]}
const validateSmtpConfig = (s) => {
    const missing = [];
    if (!String(s.smtpHost || '').trim()) missing.push('smtpHost');
    if (!String(s.smtpUser || '').trim()) missing.push('smtpUser');
    if (!String(s.smtpPass || '').trim()) missing.push('smtpPass');
    const invalid = [];
    const host = String(s.smtpHost || '').trim();
    if (host && /[\s/@]/.test(host)) {
        invalid.push({field: 'smtpHost', detail: 'nur Hostname eintragen (z. B. smtp.example.com), ohne Protokoll/Pfad'});
    }
    if (s.smtpPort !== undefined && s.smtpPort !== null && s.smtpPort !== '') {
        const port = Number(s.smtpPort);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
            invalid.push({field: 'smtpPort', detail: `ungültiger Port (erlaubt: 1–65535)`});
        }
    }
    return {configured: missing.length === 0 && invalid.length === 0, missing, invalid};
};

// Nodemailer-Fehler lesbar aufbereiten (Code, SMTP-Antwortcode, Server-Antwort, Kommando)
const describeSmtpError = (err) => {
    const parts = [];
    if (err?.code) parts.push(String(err.code));
    if (err?.responseCode) parts.push(`SMTP ${err.responseCode}`);
    if (err?.command) parts.push(`bei ${err.command}`);
    const resp = err?.response ? String(err.response).trim().slice(0, 300) : '';
    if (resp) parts.push(resp);
    else if (!parts.length) parts.push(String(err?.message || err).slice(0, 300));
    return parts.join(' – ');
};

// sendMail({to, subject, text, html?}) →
//   {sent: true,  fallback: null, reason: null, error: null}
//   {sent: false, fallback: string|null, reason: 'not_configured'|'smtp_error', error: string|null, missing: [], invalid: []}
// "sent: false" bedeutet: Mail ging NICHT raus, liegt aber als .eml in contents/mails/ (Dev-Fallback).
const sendMail = async ({to, subject, text, html}) => {
    const s = settings.getAll();
    const from = `${s.senderName || 'JuleCMS'} <${s.replyToEmail || s.adminEmail || s.smtpUser || 'noreply@localhost'}>`;
    const v = validateSmtpConfig(s);

    if (v.configured) {
        try {
            const transporter = nodemailer.createTransport({
                host: String(s.smtpHost).trim(),
                port: Number(s.smtpPort) || 465,
                secure: s.smtpSecure !== false,
                auth: {user: s.smtpUser, pass: s.smtpPass},
            });
            await transporter.sendMail({
                from,
                to,
                subject,
                text,
                ...(html ? {html} : {}),
            });
            return {sent: true, fallback: null, reason: null, error: null, missing: [], invalid: []};
        } catch (err) {
            const error = describeSmtpError(err);
            console.error('SMTP-Versand fehlgeschlagen, .eml-Fallback:', error);
            const file = await writeEmlFallback(to, subject, text, html);
            return {sent: false, fallback: file, reason: 'smtp_error', error, missing: [], invalid: []};
        }
    }

    // SMTP unvollständig/ungültig → kein Versandversuch, direkt .eml-Fallback + konkrete Feldliste
    console.warn('SMTP nicht konfiguriert (fehlt: ' + (v.missing.join(', ') || v.invalid.map(i => i.field).join(', ')) + '), .eml-Fallback');
    const file = await writeEmlFallback(to, subject, text, html);
    return {sent: false, fallback: file, reason: 'not_configured', error: null, missing: v.missing, invalid: v.invalid};
};

export default {sendMail, validateSmtpConfig};
