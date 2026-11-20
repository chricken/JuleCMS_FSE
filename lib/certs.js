'use strict';

// Generiert beim ersten Start ein self-signed TLS-Zertifikat (localhost + 127.0.0.1)
// und legt es in certs/key.pem + certs/cert.pem ab.

import {promises as fs, existsSync} from 'fs';
import forge from 'node-forge';

const CERT_DIR = './certs';
const KEY_FILE = `${CERT_DIR}/key.pem`;
const CERT_FILE = `${CERT_DIR}/cert.pem`;

const generateSelfSigned = async () => {
    await fs.mkdir(CERT_DIR, {recursive: true});

    const keys = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = String(Date.now());
    cert.validity.notBefore = new Date();
    cert.validity.notAfter = new Date();
    cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + 10);

    const attrs = [
        {name: 'commonName', value: 'localhost'},
        {name: 'countryName', value: 'DE'},
        {name: 'localityName', value: 'Local'},
        {name: 'organizationName', value: 'JuleCMS Dev'},
    ];
    cert.setSubject(attrs);
    cert.setIssuer(attrs);
    cert.setExtensions([
        {name: 'basicConstraints', cA: true},
        {name: 'subjectAltName', altNames: [
            {type: 2, value: 'localhost'},
            {type: 7, ip: '127.0.0.1'},
            {type: 7, ip: '::1'},
        ]},
        {name: 'keyUsage', keyCertSign: true, digitalSignature: true, keyEncipherment: true},
        {name: 'extKeyUsage', serverAuth: true},
    ]);

    cert.sign(keys.privateKey, forge.md.sha256.create());

    const pemKey = forge.pki.privateKeyToPem(keys.privateKey);
    const pemCert = forge.pki.certificateToPem(cert);

    await fs.writeFile(KEY_FILE, pemKey);
    await fs.writeFile(CERT_FILE, pemCert);
    console.log('Self-signed Zertifikat generiert: certs/key.pem + certs/cert.pem');
};

// Stellt sicher, dass Key/Cert existieren – generiert sie sonst automatisch
const ensureCertificates = async () => {
    if (existsSync(KEY_FILE) && existsSync(CERT_FILE)) {
        return {key: await fs.readFile(KEY_FILE), cert: await fs.readFile(CERT_FILE)};
    }
    await generateSelfSigned();
    return {key: await fs.readFile(KEY_FILE), cert: await fs.readFile(CERT_FILE)};
};

export default {ensureCertificates, generateSelfSigned};
