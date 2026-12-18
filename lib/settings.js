'use strict';

import {promises as fs, existsSync} from 'fs';
import {mouseFxDefaults, normalizeMouseFx} from './mouseFx.js';

const SETTINGS_FILE = './settings.json';
const TMP_FILE = './settings.json.tmp';
// Rolling-Backup: Stand vor der letzten Schreiboperation. Beim Korrupt-Fallback wird
// zuerst diese Datei geladen – nie stillschweigend mit Defaults starten (siehe AGENTS.md).
const PREV_FILE = './settings.json.prev';

let settings = null;
// Schreib-Warteschlange: verhindert, dass parallele set()-Aufrufe die Datei out-of-order
// überschreiben (älterer RAM-Stand landet zuletzt in der Datei → Settings "verschwinden" nach Neustart)
let writeChain = Promise.resolve();

// Vollständige Struktur mit Defaults – Secrets bleiben leer und werden beim ersten Start interaktiv abgefragt
const defaultSettings = () => ({
    port: 8654,
    httpsPort: 8443,
    httpRedirectPort: 8080,
    trustProxy: false,
    baseURL: '',
    layout: 'classic',
    availableLayouts: ['classic', 'sidebar'],
    fontBody: null,      // Fließtext/Menü/Bildunterschriften: Font-ID "fliesstext/<name>" oder null = System
    fontHeading: null,   // Überschriften/Seitentitel: Font-ID "titel/<name>" oder null = System
    fontBodyScale: 1,    // Skalierung der Fließtext-Größe (0.5–2.0, 1 = normal) → html font-size
    fontHeadingScale: 1, // Skalierung der Überschriften-Größe (0.5–2.0, 1 = normal) → Heading-Elemente
    languages: ['de', 'en'],
    defaultLanguage: 'de',
    showAdminLink: true,
    colorSchemeSwitcher: true, // Farbschema-Buttons (Hell/Dunkel/Kontrast) im Header anzeigen; false = ausblenden
    siteIcon: null,
    backgroundImage: null,
    backgroundImageEnabled: false,
    headerImage: null,
    footerImage: null,
    ssgDebounceMs: 5000,
    loginValidityDays: 3,
    loginLinkValidityMinutes: 10,
    maxImageResolution: 2800,
    defaultResolutions: [2200, 1600, 960, 600, 350, 160],
    watermarkResolutions: [80, 150, 300, 600, 1200],
    defaultWatermark: null,
    adminEmail: '',
    senderName: 'JuleCMS',
    siteTitle: null,        // Seitentitel im Header (FE + BE) – Fallback: senderName, dann 'JuleCMS'; Icon daneben = siteIcon
    replyToEmail: '',
    newsletterReplyTo: '',
    smtpHost: '',
    smtpPort: 465,
    smtpUser: '',
    smtpSecure: true,
    smtpPass: '',
    testMailMessage: '',
    llm: {
        provider: 'none',
        model: '',
        apiKey: '',
        spellcheck: false
    },
    // Mauseffekte: festgenagelte Standard-Effekte – Defaults/Schema kommen aus lib/mouseFx.js (EFFECTS)
    mouseFx: mouseFxDefaults()
});

// Atomar schreiben: erst Rolling-Backup (settings.json → .prev), dann tmp-Datei, dann rename –
// ein Crash mitten beim Schreiben hinterlässt nie eine halbe settings.json und .prev bleibt der letzte gute Stand
const storeSettings = () => {
    const snapshot = JSON.stringify(settings, null, 2);
    writeChain = writeChain
        .then(() => existsSync(SETTINGS_FILE) ? fs.copyFile(SETTINGS_FILE, PREV_FILE) : undefined)
        .then(() => fs.writeFile(TMP_FILE, snapshot, 'utf8'))
        .then(() => fs.rename(TMP_FILE, SETTINGS_FILE))
        .catch(err => console.error('settings.json konnte nicht gespeichert werden:', err));
    return writeChain;
};

// Fehlende Keys aus den Defaults ergänzen + Struktur-Migrationen (aktuell: mouseFx normalisieren).
// WICHTIG: nur den betroffenen Key anfassen, unbekannte Keys nie löschen – sonst gehen
// konfigurierte Werte bei Code-Änderungen verloren. Liefert true, wenn etwas ergänzt wurde.
const mergeDefaults = (s) => {
    const defaults = defaultSettings();
    let added = false;
    for (const [k, v] of Object.entries(defaults)) {
        if (s[k] === undefined) { s[k] = v; added = true; }
    }
    // Mauseffekte migrieren/normalisieren (alte Trail-Config → EFFECTS-Registry, Werte ans Schema clampen)
    const mfNorm = normalizeMouseFx(s.mouseFx);
    if (JSON.stringify(mfNorm) !== JSON.stringify(s.mouseFx)) {
        s.mouseFx = mfNorm;
        added = true;
    }
    return added;
};

const init = async () => {
    if (settings) return settings;
    if (existsSync(SETTINGS_FILE)) {
        try {
            settings = JSON.parse(await fs.readFile(SETTINGS_FILE, 'utf8'));
            console.log('settings.json geladen');
        } catch (e) {
            // Korrupte settings.json: zuerst Rolling-Backup settings.json.prev versuchen.
            // Nie stillschweigend mit Defaults starten – dabei gingen schon einmal alle
            // konfigurierten Werte verloren (SMTP-Zugangsdaten, siehe settings.json.broken-*).
            settings = null;
            if (existsSync(PREV_FILE)) {
                try {
                    settings = JSON.parse(await fs.readFile(PREV_FILE, 'utf8'));
                    console.error('settings.json war korrupt – settings.json.prev (letzter bekannter guter Stand) geladen');
                } catch (e2) {
                    console.error('settings.json.prev ist ebenfalls nicht lesbar:', e2.message);
                }
            }
            const backup = `${SETTINGS_FILE}.broken-${Date.now()}`;
            await fs.rename(SETTINGS_FILE, backup).catch(() => {});
            if (!settings) {
                console.error(`settings.json (und .prev) korrupt – ${backup} gesichert, starte mit Defaults`);
                settings = defaultSettings();
            } else {
                console.error(`korrupte settings.json wurde nach ${backup} verschoben`);
            }
            mergeDefaults(settings);
            await storeSettings(); // schreibt den wiederhergestellten Stand atomar zurück
            return settings;
        }
        const added = mergeDefaults(settings);
        if (added) await storeSettings();
        else if (!existsSync(PREV_FILE)) await fs.copyFile(SETTINGS_FILE, PREV_FILE).catch(() => {}); // .prev beim ersten Start anlegen
    } else {
        settings = defaultSettings();
        // verfügbare Layouts ermitteln
        try {
            const layouts = (await fs.readdir('./layouts', {withFileTypes: true}))
                .filter(e => e.isDirectory())
                .map(e => e.name);
            if (layouts.length > 0) {
                settings.availableLayouts = layouts;
                if (!layouts.includes(settings.layout)) settings.layout = layouts[0];
            }
        } catch (e) {}
        settings.baseURL = `https://localhost:${settings.httpsPort}`;
        await storeSettings();
        console.log('settings.json mit Defaults angelegt');
    }
    return settings;
};

export default {
    init,
    get(key) {
        if (!settings) return undefined;
        const val = settings[key];
        if (val === undefined) return undefined;
        return JSON.parse(JSON.stringify(val));
    },
    getAll() {
        if (!settings) return {};
        return JSON.parse(JSON.stringify(settings));
    },
    set(key, value) {
        settings[key] = JSON.parse(JSON.stringify(value));
        return storeSettings().then(() => console.log(`Setting "${key}" gespeichert`));
    },
};
