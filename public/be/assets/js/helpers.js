'use strict';

// Client-seitige Helper (BE + FE-Editor)

import {setIcon} from './icons.js';
import lang from './lang.js';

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

// Checkbox als Switch umwandeln: makeSwitch(input, 'Sichtbar')
// Kompakter Inline-Switch (shadcn-inspiriert): grauer Track bei "aus", primary bei "an".
export const makeSwitch = (input, labelText = '') => {
    if (!input || input.dataset.switch) return input;
    input.dataset.switch = '1';
    const box = document.createElement('div');
    box.className = 'switch-box';
    input.parentNode.insertBefore(box, input);
    if (labelText) {
        const legend = document.createElement('span');
        legend.className = 'switch-box-label';
        legend.textContent = labelText;
        box.appendChild(legend);
    }
    const label = document.createElement('label');
    label.className = 'switch';
    box.appendChild(label);
    label.appendChild(input);
    const track = document.createElement('span');
    track.className = 'switch-track';
    track.setAttribute('aria-hidden', 'true');
    label.appendChild(track);
    return input;
};

// Button während async-Save in Working-Zustand versetzen:
// disabled + .btn-saving + Spinner (refresh-Icon rotiert per CSS) + Text "Speichern…".
// Aufruf zum Wiederherstellen: setBtnSaving(btn, false, {idleIcon:'check', idleText: lang.t('save')})
export const setBtnSaving = (btn, saving, {idleIcon = null, idleText = ''} = {}) => {
    if (!btn) return;
    btn.disabled = saving;
    btn.classList.toggle('btn-saving', saving);
    let iconSpan = btn.querySelector('.btn-icon');
    const textSpan = [...btn.querySelectorAll('span')].find(s => !s.classList.contains('btn-icon'));
    if (saving) {
        if (!iconSpan) {
            iconSpan = document.createElement('span');
            iconSpan.className = 'btn-icon';
            iconSpan.setAttribute('aria-hidden', 'true');
            btn.insertBefore(iconSpan, btn.firstChild);
        }
        setIcon(iconSpan, 'refresh');
        if (textSpan) textSpan.textContent = lang.t('saving');
    } else {
        if (iconSpan && idleIcon) setIcon(iconSpan, idleIcon);
        if (textSpan && idleText) textSpan.textContent = idleText;
    }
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
