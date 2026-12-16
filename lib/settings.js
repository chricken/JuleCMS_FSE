'use strict';

import {promises as fs, existsSync} from 'fs';

const SETTINGS_FILE = './settings.json';
const TMP_FILE = './settings.json.tmp';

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
    // Mauseffekt (Cursor-Trail): Bild bei Mausbewegung spawnen
    mouseFx: {
        enabled: false,
        image: 'rainbow',        // 'rainbow' | 'stars' | 'clouds' | 'media:<mediaID>'
        behavior: 'stand',       // 'stand' | 'fall' | 'rise' | 'glitter'
        spawnDistance: 40,       // px Abstand zwischen zwei Spawns
        drawLine: false,         // Linie vom letzten zum aktuellen Spawnpunkt
        jitterPosition: 0,       // px 0..100
        jitterRotation: 0,       // Grad 0..180
        jitterOpacity: 0,        // % 0..100
        jitterSize: 0,           // % 0..100
        fadeDelay: 0,            // ms bis der Fade beginnt
        fadeDuration: 800         // ms Dauer des Fades
    }
});

// Atomar schreiben: erst tmp-Datei, dann rename – ein Crash mitten beim Schreiben
// hinterlässt nie eine halbe settings.json
const storeSettings = () => {
    const snapshot = JSON.stringify(settings, null, 2);
    writeChain = writeChain
        .then(() => fs.writeFile(TMP_FILE, snapshot, 'utf8'))
        .then(() => fs.rename(TMP_FILE, SETTINGS_FILE))
        .catch(err => console.error('settings.json konnte nicht gespeichert werden:', err));
    return writeChain;
};

const init = async () => {
    if (settings) return settings;
    if (existsSync(SETTINGS_FILE)) {
        try {
            settings = JSON.parse(await fs.readFile(SETTINGS_FILE, 'utf8'));
            // Fehlende Keys aus den Defaults ergänzen (z. B. nach Update neu hinzugefügte Settings)
            const defaults = defaultSettings();
            let added = false;
            for (const [k, v] of Object.entries(defaults)) {
                if (settings[k] === undefined) { settings[k] = v; added = true; }
            }
            if (added) await storeSettings();
        } catch (e) {
            // Korrupte Datei (z.B. Crash beim Schreiben vor dem atomaren Fix) sichern und mit Defaults neu starten
            const backup = `${SETTINGS_FILE}.broken-${Date.now()}`;
            await fs.rename(SETTINGS_FILE, backup).catch(() => {});
            console.error(`settings.json war korrupt und wurde nach ${backup} verschoben – starte mit Defaults`);
            settings = defaultSettings();
            await storeSettings();
            return settings;
        }
        console.log('settings.json geladen');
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
