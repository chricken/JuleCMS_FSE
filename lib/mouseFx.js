'use strict';

// Mauseffekte: festgenagelte Standard-Effekte (Settings → Maus).
// Diese Datei ist die zentrale Registry: Sie definiert, welche Effekte es gibt und welche
// Einstellungen (inkl. Eingabe-Schema für die Settings-UI) jeder Effekt hat.
// Serverseitig genutzt von settings.js (Defaults/Migration) und router.js
// (/api/mouseFxEffects + Normalisierung beim Speichern). Das Runtime liegt in
// public/assets/js/mousefx.js, die Settings-UI baut die Eingabefelder dynamisch
// aus dem Schema, das /api/mouseFxEffects liefert.

// Feld-Typen im Settings-Schema:
//   range  {key, type:'range',  min, max, step, unit, default, label:{de,en}}
//   switch {key, type:'switch', default, label:{de,en}}
//   colors {key, type:'colors', default:[hex,...], max, label:{de,en}} – Liste von Farbwählern (add/remove)
export const EFFECTS = [
    {
        id: 'confetti',
        label: {de: 'Konfetti-Fontäne', en: 'Confetti fountain'},
        desc: {
            de: 'Bei jedem Mausklick stößt die Maus eine Fontäne aus runden Konfetti-Partikeln aus.',
            en: 'On every mouse click, a fountain of round confetti particles bursts from the cursor.',
        },
        settings: [
            {
                key: 'count', type: 'range',
                label: {de: 'Anzahl Konfetti', en: 'Confetti count'},
                min: 1, max: 200, step: 1, unit: '', default: 30,
            },
            {
                key: 'variance', type: 'range',
                label: {de: 'Varianz (±)', en: 'Variance (±)'},
                min: 0, max: 200, step: 1, unit: '', default: 10,
            },
            {
                key: 'spawnRadius', type: 'range',
                label: {de: 'Start-Radius um die Maus', en: 'Spawn radius around cursor'},
                min: 0, max: 100, step: 1, unit: ' px', default: 12,
            },
            {
                key: 'radius', type: 'range',
                label: {de: 'Partikel-Radius (einstellbar 4–50 px)', en: 'Particle radius (adjustable 4–50 px)'},
                min: 4, max: 50, step: 1, unit: ' px', default: 12,
            },
            {
                key: 'rotXMin', type: 'range',
                label: {de: 'Drehgeschwindigkeit X von', en: 'Rotation speed X from'},
                min: -720, max: 720, step: 10, unit: '°/s', default: -360,
            },
            {
                key: 'rotXMax', type: 'range',
                label: {de: 'Drehgeschwindigkeit X bis', en: 'Rotation speed X to'},
                min: -720, max: 720, step: 10, unit: '°/s', default: 360,
            },
            {
                key: 'rotZMin', type: 'range',
                label: {de: 'Drehgeschwindigkeit Z von', en: 'Rotation speed Z from'},
                min: -720, max: 720, step: 10, unit: '°/s', default: -360,
            },
            {
                key: 'rotZMax', type: 'range',
                label: {de: 'Drehgeschwindigkeit Z bis', en: 'Rotation speed Z to'},
                min: -720, max: 720, step: 10, unit: '°/s', default: 360,
            },
            {
                key: 'colors', type: 'colors',
                label: {de: 'Farben', en: 'Colors'},
                default: ['#e53935', '#43a047', '#1e88e5', '#fdd835'], // Rot, Grün, Blau, Gelb
                max: 16,
            },
        ],
    },
];

// Default-Werte eines einzelnen Effekts (nur die Settings-Keys, ohne enabled)
export const effectDefaults = (def) => {
    const out = {};
    for (const f of def.settings) out[f.key] = Array.isArray(f.default) ? f.default.slice() : f.default;
    return out;
};

// Kompletter mouseFx-Default für settings.json
export const mouseFxDefaults = () => {
    const effects = {};
    for (const def of EFFECTS) effects[def.id] = {enabled: true, ...effectDefaults(def)};
    return {enabled: false, effects};
};

// Einen einzelnen Wert gegen das Feld-Schema prüfen/begrenzen
const sanitizeField = (f, v) => {
    if (f.type === 'range') {
        let n = Number(v);
        if (!Number.isFinite(n)) n = f.default;
        n = Math.min(f.max, Math.max(f.min, n));
        // auf step runden
        return f.min + Math.round((n - f.min) / f.step) * f.step;
    }
    if (f.type === 'switch') return v === true;
    if (f.type === 'colors') {
        const list = Array.isArray(v)
            ? v.filter(c => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))
            : [];
        return (list.length ? list : f.default.slice()).slice(0, f.max || 16);
    }
    return v;
};

// Normalisiert ein rohes mouseFx-Objekt: nur bekannte Effekt-IDs, Werte ans Schema clampen,
// Unbekanntes verwerfen. Ergebnis: {enabled, effects:{<id>:{enabled, ...settings}}}
export const normalizeMouseFx = (raw) => {
    const effects = {};
    for (const def of EFFECTS) {
        const c = (raw && raw.effects && raw.effects[def.id]) || {};
        const out = {enabled: c.enabled !== false}; // Default: Effekt an
        for (const f of def.settings) {
            out[f.key] = sanitizeField(f, c[f.key] !== undefined ? c[f.key] : f.default);
        }
        effects[def.id] = out;
    }
    return {enabled: !!(raw && raw.enabled === true), effects};
};
