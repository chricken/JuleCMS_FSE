'use strict';

// JWT-basierte Authentifizierung + PBKDF2-Passwort.
// credentials.json enthält: passwordHash, salt, jwtSecret, tokenVersion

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
    if (!creds.jwtSecret) {
        creds.jwtSecret = crypto.randomBytes(32).toString('hex');
        await saveCreds();
    }
    jwtSecret = creds.jwtSecret;
    tokenVersion = creds.tokenVersion || 0;
};

const saveCreds = async () => {
    creds.chDate = Date.now();
    await fs.writeFile(CREDS_FILE, JSON.stringify(creds, null, 2));
};

const b64url = (buf) => Buffer.from(buf).toString('base64url');

const signJWT = (payload) => {
    const header = b64url(JSON.stringify({alg: 'HS256', typ: 'JWT'}));
    const body = b64url(JSON.stringify(payload));
    const sig = crypto.createHmac('sha256', jwtSecret).update(header + '.' + body).digest('base64url');
    return `${header}.${body}.${sig}`;
};

const verifyJWT = (token) => {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [h, p, s] = parts;
    const expected = crypto.createHmac('sha256', jwtSecret).update(h + '.' + p).digest();
    let sigBuf;
    try { sigBuf = Buffer.from(s, 'base64url'); } catch { return null; }
    if (sigBuf.length !== expected.length || !crypto.timingSafeEqual(sigBuf, expected)) return null;
    try { return JSON.parse(Buffer.from(p, 'base64url').toString('utf8')); } catch { return null; }
};

const hashPassword = (password, salt) => {
    return crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha256').toString('hex');
};

const auth = {
    async init() {
        await loadCreds();
    },

    hasPassword() {
        return !!(creds.passwordHash && creds.salt);
    },

    async setPassword(password) {
        const salt = crypto.randomBytes(16).toString('hex');
        creds.passwordHash = hashPassword(password, salt);
        creds.salt = salt;
        creds.algorithm = 'pbkdf2';
        creds.iterations = 100000;
        creds.hashAlgorithm = 'sha256';
        await saveCreds();
    },

    verifyPassword(password) {
        if (!this.hasPassword()) return false;
        const hash = hashPassword(password, creds.salt);
        return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(creds.passwordHash, 'hex'));
    },

    login(password, validityDays = 3) {
        if (!this.verifyPassword(password)) return null;
        const payload = {
            lastLogin: Date.now(),
            v: tokenVersion,
            exp: Date.now() + validityDays * 24 * 60 * 60 * 1000,
        };
        return signJWT(payload);
    },

    checkToken(token, validityDays = 3) {
        if (!token || !jwtSecret) return false;
        const payload = verifyJWT(token);
        if (!payload?.lastLogin) return false;
        if ((payload.v || 0) !== tokenVersion) return false;
        const maxAge = validityDays * 24 * 60 * 60 * 1000;
        if (Date.now() - payload.lastLogin > maxAge) return false;
        return true;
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
