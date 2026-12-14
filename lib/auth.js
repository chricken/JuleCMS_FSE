'use strict';

// JWT-basierte Authentifizierung ohne Passwort (Magic-Link per E-Mail).
// credentials.json enthält nur noch: jwtSecret, tokenVersion.
// Zwei Token-Arten:
//   - Login-Link-Token: purpose 'login', kurze Gültigkeit (exp, z. B. 10 Min, aus Settings)
//   - Session-Token:    purpose 'session', Gültigkeit loginValidityDays (aus Settings)
// Der Login-Link tauscht den kurzlebigen Link-Token serverseitig gegen einen
// Session-Token um – der Link-Token landet nie dauerhaft im localStorage.

import crypto from 'crypto';
import {promises as fs, existsSync} from 'fs';

const CREDS_FILE = './credentials.json';

let jwtSecret = null;
let tokenVersion = 0;
let creds = {};

const loadCreds = async () => {
    if (existsSync(CREDS_FILE)) {
        try {
            creds = JSON.parse(await fs.readFile(CREDS_FILE, 'utf8'));
        } catch { creds = {}; }
    }
    // Veraltete Passwort-Felder aus alten Installationen entfernen
    if (creds.passwordHash || creds.salt) {
        delete creds.passwordHash;
        delete creds.salt;
        delete creds.algorithm;
        delete creds.iterations;
        delete creds.hashAlgorithm;
        await saveCreds();
    }
    if (!creds.jwtSecret) {
        creds.jwtSecret = crypto.randomBytes(32).toString('hex');
        await saveCreds();
    }
    jwtSecret = creds.jwtSecret;
    tokenVersion = creds.tokenVersion || 0;
};

const saveCreds = async () => {
    creds.chDate = Date.now();
    await fs.writeFile(CREDS_FILE, JSON.stringify(creds, null, 2), {mode: 0o600});
};

// Bereits verbrauchte Login-Link-Tokens (Single-Use) – jti -> true, in RAM
const usedLoginTokens = new Set();

const b64url = (buf) => Buffer.from(buf).toString('base64url');

const signJWT = (payload) => {
    const header = b64url(JSON.stringify({alg: 'HS256', typ: 'JWT'}));
    const body = b64url(JSON.stringify(payload));
    const sig = crypto.createHmac('sha256', jwtSecret).update(header + '.' + body).digest('base64url');
    return `${header}.${body}.${sig}`;
};

const verifyJWT = (token) => {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const [h, p, s] = parts;
    const expected = crypto.createHmac('sha256', jwtSecret).update(h + '.' + p).digest();
    let sigBuf;
    try { sigBuf = Buffer.from(s, 'base64url'); } catch { return null; }
    if (sigBuf.length !== expected.length || !crypto.timingSafeEqual(sigBuf, expected)) return null;
    try { return JSON.parse(Buffer.from(p, 'base64url').toString('utf8')); } catch { return null; }
};

const auth = {
    async init() {
        await loadCreds();
    },

    // Kurzlebiger Token für den Login-Link (wird per Mail verschickt, single-use via jti)
    createLoginLinkToken(validityMinutes = 10) {
        return signJWT({
            purpose: 'login',
            jti: crypto.randomUUID(),
            createdAt: Date.now(),
            exp: Date.now() + validityMinutes * 60 * 1000,
            v: tokenVersion,
        });
    },

    // Session-Token nach erfolgreichem Klick auf den Login-Link
    createSessionToken(validityDays = 3) {
        return signJWT({
            purpose: 'session',
            lastLogin: Date.now(),
            exp: Date.now() + validityDays * 24 * 60 * 60 * 1000,
            v: tokenVersion,
        });
    },

    // Signatur + Version prüfen, ohne auf Ablauf zu schauen
    verifyToken(token) {
        const payload = verifyJWT(token);
        if (!payload) return null;
        if ((payload.v || 0) !== tokenVersion) return null;
        return payload;
    },

    // Login-Link-Token prüfen (Signatur, Version, Zweck, Ablauf) – ohne Single-Use
    checkLoginLinkToken(token) {
        const payload = this.verifyToken(token);
        if (!payload || payload.purpose !== 'login' || !payload.jti) return null;
        if (!payload.exp || Date.now() > payload.exp) return null;
        return payload;
    },

    // Single-Use: Token beim ersten Klick verbrauchen; jeder weitere Aufruf schlägt fehl
    consumeLoginLinkToken(token) {
        const payload = this.checkLoginLinkToken(token);
        if (!payload) return null;
        if (usedLoginTokens.has(payload.jti)) return null;
        usedLoginTokens.add(payload.jti);
        return payload;
    },

    // Session-Token: zweck + Ablauf (exp, Fallback lastLogin-Regel)
    checkToken(token, validityDays = 3) {
        const payload = this.verifyToken(token);
        if (!payload || payload.purpose !== 'session') return false;
        if (payload.exp) return Date.now() <= payload.exp;
        const maxAge = validityDays * 24 * 60 * 60 * 1000;
        return payload.lastLogin && (Date.now() - payload.lastLogin <= maxAge);
    },

    async logout() {
        tokenVersion++;
        creds.tokenVersion = tokenVersion;
        await saveCreds();
    },

    getTokenFromRequest(req) {
        const header = req.headers.authorization || '';
        const match = header.match(/^Bearer (.+)$/);
        return match ? match[1] : null;
    },
};

export default auth;
