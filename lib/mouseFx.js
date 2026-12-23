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
//   color  {key, type:'color',  default:'#rrggbb', label:{de,en}} – einzelner Farbwähler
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
    {
        id: 'rainbow',
        label: {de: 'Regenbogen-Spur', en: 'Rainbow trail'},
        desc: {
            de: 'Beim Bewegen der Maus wird eine Regenbogen-Spur gezeichnet. Zwischen zwei Stützpunkten wird eine Linie gelegt, die das volle Farbspektrum in Bewegungsrichtung zeigt.',
            en: 'Moving the mouse draws a rainbow trail. A line is drawn between two support points, showing the full color spectrum in the direction of movement.',
        },
        settings: [
            {
                key: 'width', type: 'range',
                label: {de: 'Linienbreite', en: 'Line width'},
                min: 2, max: 40, step: 1, unit: ' px', default: 8,
            },
            {
                key: 'minDistance', type: 'range',
                label: {de: 'Mindestabstand der Stützpunkte', en: 'Minimum point spacing'},
                min: 1, max: 50, step: 1, unit: ' px', default: 3,
            },
            {
                key: 'fadeDelay', type: 'range',
                label: {de: 'Fadeout-Verzögerung', en: 'Fadeout delay'},
                min: 0, max: 5000, step: 100, unit: ' ms', default: 800,
            },
            {
                key: 'fadeDuration', type: 'range',
                label: {de: 'Fadeout-Dauer', en: 'Fadeout duration'},
                min: 100, max: 3000, step: 100, unit: ' ms', default: 600,
            },
            {
                key: 'opacity', type: 'range',
                label: {de: 'Deckkraft', en: 'Opacity'},
                min: 0, max: 100, step: 5, unit: ' %', default: 100,
            },
            {
                key: 'drift', type: 'range',
                label: {de: 'Aufstieg (Rauch-Effekt)', en: 'Rise (smoke effect)'},
                min: 0, max: 200, step: 5, unit: ' px/s', default: 0,
            },
            {
                key: 'grow', type: 'range',
                label: {de: 'Aufblähen beim Auflösen', en: 'Expand while dissolving'},
                min: 0, max: 200, step: 10, unit: ' %', default: 0,
            },
            {
                key: 'smoothing', type: 'range',
                label: {de: 'Kurven-Glättung (Bezier-Spannung)', en: 'Curve smoothing (Bezier tension)'},
                min: 0, max: 100, step: 5, unit: ' %', default: 50,
            },
            {
                key: 'sensitivity', type: 'range',
                label: {de: 'Empfindlichkeit (Mindestbewegung pro Event)', en: 'Sensitivity (min movement per event)'},
                min: 1, max: 50, step: 1, unit: ' px', default: 1,
            },
            {
                key: 'speedWidth', type: 'range',
                label: {de: 'Breite nach Geschwindigkeit', en: 'Width by speed'},
                min: 0, max: 100, step: 5, unit: ' %', default: 0,
            },
        ],
    },
    {
        id: 'hearts',
        label: {de: 'Aufsteigende Herzen', en: 'Rising hearts'},
        desc: {
            de: 'Beim Bewegen der Maus steigen Herzen auf. Die Anzahl hängt von der Mausgeschwindigkeit ab – schnelle Bewegungen erzeugen mehr Herzen.',
            en: 'Hearts rise from the mouse as it moves. The count depends on mouse speed – faster movements produce more hearts.',
        },
        settings: [
            {
                key: 'count', type: 'range',
                label: {de: 'Herzen pro Spawn (Basis)', en: 'Hearts per spawn (base)'},
                min: 1, max: 10, step: 1, unit: '', default: 2,
            },
            {
                key: 'speedCount', type: 'range',
                label: {de: 'Anzahl nach Mausgeschwindigkeit', en: 'Count by mouse speed'},
                min: 0, max: 100, step: 5, unit: ' %', default: 50,
            },
            {
                key: 'size', type: 'range',
                label: {de: 'Herzgröße', en: 'Heart size'},
                min: 8, max: 64, step: 1, unit: ' px', default: 20,
            },
            {
                key: 'sizeVariance', type: 'range',
                label: {de: 'Größenvariation (±)', en: 'Size variance (±)'},
                min: 0, max: 32, step: 1, unit: ' px', default: 6,
            },
            {
                key: 'colors', type: 'colors',
                label: {de: 'Füllfarben', en: 'Fill colors'},
                default: ['#e53935', '#ec407a', '#ab47bc', '#ff4081'], // Rot, Pink, Lila, Pink
                max: 16,
            },
            {
                key: 'strokeWidth', type: 'range',
                label: {de: 'Linienbreite (Umriss, % der Herzgröße)', en: 'Stroke width (outline, % of heart size)'},
                min: 0, max: 20, step: 1, unit: ' %', default: 0,
            },
            {
                key: 'strokeColor', type: 'color',
                label: {de: 'Linienfarbe (Umriss)', en: 'Stroke color (outline)'},
                default: '#ffffff',
            },
            {
                key: 'spread', type: 'range',
                label: {de: 'Verteilungsgeschwindigkeit (zufällige Richtung)', en: 'Spread speed (random direction)'},
                min: 0, max: 500, step: 10, unit: ' px/s', default: 120,
            },
            {
                key: 'riseSpeed', type: 'range',
                label: {de: 'Aufstiegsgeschwindigkeit', en: 'Rise speed'},
                min: 0, max: 300, step: 10, unit: ' px/s', default: 80,
            },
            {
                key: 'spawnRadius', type: 'range',
                label: {de: 'Max. Abstand von der Maus beim Spawnen', en: 'Max spawn distance from cursor'},
                min: 0, max: 100, step: 1, unit: ' px', default: 20,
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
    if (f.type === 'color') {
        return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v : f.default;
    }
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
