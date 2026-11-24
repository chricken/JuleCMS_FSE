'use strict';

// Zentraler Icon-Helper fürs Backend (BE).
// Icons liegen theme-unabhängig als SVG-Dateien in /be/assets/img/icons/ und werden
// gecacht per fetch geladen + inline eingefügt, damit `currentColor` im CSS greift.
// Vgl. STYLEGUIDE.md – Abschnitt "Icons".

import dom from './dom.js';

const ICON_BASE = '/be/assets/img/icons/';
const cache = {};

// Lädt den SVG-Quelltext eines Icons (gecacht)
export const loadIcon = (name) => {
    if (!cache[name]) {
        cache[name] = fetch(`${ICON_BASE}${name}.svg`)
            .then(r => (r.ok ? r.text() : ''))
            .catch(() => '');
    }
    return cache[name];
};

// Inline-SVG in ein bestehendes Element einfügen
export const setIcon = (el, name) => {
    loadIcon(name).then(svg => { if (svg) el.innerHTML = svg; });
    return el;
};

// Icon-Button nach Styleguide: .icon-btn (+ Modifikatoren)
// iconButton({parent, icon:'edit', title:'Bearbeiten', variant:'overlay'|'danger'|'ghost', size:'sm', onClick})
export const iconButton = ({parent, icon, title = '', variant = '', size = '', onClick = null, tagName = 'button', attr = {}, extraCls = ''}) => {
    const classes = ['icon-btn'];
    String(variant).split(' ').filter(Boolean).forEach(v => classes.push(`icon-btn-${v}`));
    String(size).split(' ').filter(Boolean).forEach(s => classes.push(`icon-btn-${s}`));
    if (extraCls) classes.push(extraCls);
    const btn = dom.create({
        parent, tagName, type: 'button',
        cssClassName: classes.join(' '),
        attr: {title, ...attr},
    });
    setIcon(btn, icon);
    if (onClick) btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(e); });
    return btn;
};

// Text-Button mit führendem Icon: .btn (+ .btn-primary etc.), Icon als inline SVG
// textButton({parent, icon:'plus', text:'Neu', variant:'primary', onClick})
export const textButton = ({parent, icon = null, text = '', variant = '', size = '', onClick = null, type = 'button', attr = {}, extraCls = ''}) => {
    const cls = ['btn'];
    if (variant) cls.push(`btn-${variant}`);
    if (size) cls.push(`btn-${size}`);
    if (extraCls) cls.push(extraCls);
    const btn = dom.create({
        parent, tagName: 'button', type,
        cssClassName: cls.join(' '),
        attr: {title: attr.title || text, ...attr},
    });
    if (icon) {
        const span = dom.create({parent: btn, cssClassName: 'btn-icon', attr: {'aria-hidden': 'true'}});
        setIcon(span, icon);
    }
    if (text) dom.create({parent: btn, tagName: 'span', text});
    if (onClick) btn.addEventListener('click', (e) => { e.preventDefault(); onClick(e); });
    return btn;
};

// Add-Button (rund, Plus-Icon) – z. B. Block-Inserter zwischen Blöcken
export const addButton = ({parent, title = '', onClick = null, cls = ''}) => {
    const btn = dom.create({
        parent, tagName: 'button', type: 'button',
        cssClassName: `add-btn ${cls}`,
        attr: {title},
    });
    setIcon(btn, 'plus');
    if (onClick) btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(e); });
    return btn;
};
