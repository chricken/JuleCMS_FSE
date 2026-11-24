'use strict';

// Client-seitige Helper (BE + FE-Editor)

import {setIcon} from './icons.js';

// Macht ein Eingabefeld "clearable": kleiner X-Icon-Button rechts im Feld.
// Klick → Feld leeren, input/change-Event feuern (damit Listener reagieren), Fokus setzen.
// Ignoriert select/file/checkbox/radio.
export const makeClearable = (input) => {
    if (!input || input.dataset.clearable) return input;
    const tag = input.tagName;
    const type = (input.getAttribute('type') || '').toLowerCase();
    if (tag === 'SELECT' || ['file', 'checkbox', 'radio', 'submit', 'button', 'range'].includes(type)) return input;
    input.dataset.clearable = '1';

    const wrap = document.createElement('div');
    wrap.className = 'input-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn icon-btn-sm input-clear-btn';
    btn.title = 'Leeren';
    setIcon(btn, 'close');
    wrap.appendChild(btn);

    const sync = () => btn.classList.toggle('is-empty', !input.value);
    btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        input.value = '';
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
        input.focus();
        sync();
    });
    input.addEventListener('input', sync);
    sync();
    return input;
};

// Dateinamen gekürzt anzeigen: erste `max` Zeichen + "…" + Suffix (Endung).
// Voller Name bleibt per title-Attribut als Tooltip verfügbar.
// Beispiel: "mwtnxmg6_1_2200.png" -> "mwtnxmg6_1_2200….png" (max=15)
export const shortFilename = (name, max = 15) => {
    if (!name) return '';
    const str = String(name);
    const dot = str.lastIndexOf('.');
    const ext = dot > 0 ? str.slice(dot) : '';       // ".png"
    const base = dot > 0 ? str.slice(0, dot) : str;   // "mwtnxmg6_1_2200"
    if (base.length <= max) return str;
    return base.slice(0, max) + '…' + ext;
};
