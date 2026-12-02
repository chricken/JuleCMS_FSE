'use strict';

import {promises as fs, existsSync} from 'fs';

const SETTINGS_FILE = './settings.json';

let settings = null;

// Vollständige Struktur mit Defaults – Secrets bleiben leer und werden beim ersten Start interaktiv abgefragt
const defaultSettings = () => ({
    port: 8654,
    httpsPort: 8443,
    httpRedirectPort: 8080,
    trustProxy: false,
    baseURL: '',
    theme: 'day',
    availableThemes: ['day', 'night', 'hicontrast', 'default'],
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
    maxImageResolution: 2800,
    defaultResolutions: [2200, 1600, 960, 600, 350, 160],
    watermarkResolutions: [80, 150, 300, 600, 1200],
    defaultWatermark: null,
    adminEmail: '',
    senderName: 'JuleCMS',
    replyToEmail: '',
    newsletterReplyTo: '',
    smtpHost: '',
    smtpPort: 465,
    smtpUser: '',
    smtpSecure: true,
    smtpPass: '',
    testMailMessage: '',
    llm: {
        provider: '',
        model: '',
        apiKey: '',
        autoTranslate: {en: true},
        spellcheck: false
    }
});

const storeSettings = () => fs.writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2));

const init = async () => {
    if (settings) return settings;
    if (existsSync(SETTINGS_FILE)) {
        settings = JSON.parse(await fs.readFile(SETTINGS_FILE, 'utf8'));
        console.log('settings.json geladen');
    } else {
        settings = defaultSettings();
        // verfügbare Themes ermitteln
        try {
            const themes = (await fs.readdir('./themes', {withFileTypes: true}))
                .filter(e => e.isDirectory())
                .map(e => e.name);
            if (themes.length > 0) {
                settings.availableThemes = themes;
                if (!themes.includes(settings.theme)) settings.theme = themes[0];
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
