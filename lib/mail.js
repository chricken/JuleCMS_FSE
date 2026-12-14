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
    const eml = [
        `From: ${settings.get('senderName') || 'JuleCMS'} <${settings.get('smtpUser') || settings.get('adminEmail') || 'noreply@localhost'}>`,
        `To: ${to}`,
        `Subject: ${subject}`,
        `Date: ${new Date().toUTCString()}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        '',
        text,
    ].join('\r\n');
    const file = `./contents/mails/system_${ts}_${safeTo}.eml`;
    await fs.writeFile(file, eml);
    return file;
};

// sendMail({to, subject, text, html?}) → {sent: bool, fallback: string|null}
const sendMail = async ({to, subject, text, html}) => {
    const s = settings.getAll();
    const from = `${s.senderName || 'JuleCMS'} <${s.replyToEmail || s.adminEmail || s.smtpUser || 'noreply@localhost'}>`;
    const smtpConfigured = !!(s.smtpHost && s.smtpUser && s.smtpPass);

    if (smtpConfigured) {
        try {
            const transporter = nodemailer.createTransport({
                host: s.smtpHost,
                port: s.smtpPort || 465,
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
            return {sent: true, fallback: null};
        } catch (err) {
            console.error('SMTP-Versand fehlgeschlagen, .eml-Fallback:', err.message);
        }
    }
    const file = await writeEmlFallback(to, subject, text, html);
    return {sent: false, fallback: file};
};

export default {sendMail};
