'use strict';

// Modal: Wasserzeichen-Verwaltung – gleiches Look & Feel wie das Medien-Modal.
// Layout: oben Toolbar (Upload-Button + Suche + Zähler), darunter Karten-Grid über die volle
// Modal-Breite (5 Spalten). Upload: Datei(en) wählen → Upload-Modal mit Options-Karte pro
// Datei (Titel, Größe, Deckkraft, Position, Blending, Tiling) → Speichern mit Progress.
// Karten: Thumbnail + Badges + Overlay-Actions (Bearbeiten / Löschen). Drag & Drop nicht nötig.

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {openFileSelect} from '../upload.js';
import {iconButton, textButton} from '../icons.js';
import {shortFilename, makeClearable, makeSwitch, setBtnSaving} from '../helpers.js';

// ---------- Konstanten ----------
const WM_POSITIONS = [
    ['bottom-right', 'wmBottomRight'],
    ['bottom-left', 'wmBottomLeft'],
    ['top-right', 'wmTopRight'],
    ['top-left', 'wmTopLeft'],
    ['center', 'wmCenter'],
];
const WM_BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten'];

const debounce = (fn, ms) => {
    let t = null;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};

// ---------- Thumbnail-Hintergrund (global, gilt für alle wm-thumbs im Editor) ----------
const THUMB_BG_KEY = 'juleThumbBg';
export const applyThumbBg = (bg) => {
    // bg: 'checker' | 'black' | 'white'
    if (bg === 'checker') delete document.body.dataset.thumbBg;
    else document.body.dataset.thumbBg = bg;
    localStorage.setItem(THUMB_BG_KEY, bg);
};
export const getThumbBg = () => localStorage.getItem(THUMB_BG_KEY) || 'checker';

// Select für die Toolbar: Schwarz / Weiß / Schachbrett
const createThumbBgSelect = (parent) => {
    const sel = dom.create({parent, tagName: 'select', cssClassName: 'input media-picker-filter wm-bg-select', attr: {title: lang.t('thumbBg')}});
    dom.create({parent: sel, tagName: 'option', attr: {value: 'checker'}, text: lang.t('thumbBgChecker')});
    dom.create({parent: sel, tagName: 'option', attr: {value: 'black'}, text: lang.t('thumbBgBlack')});
    dom.create({parent: sel, tagName: 'option', attr: {value: 'white'}, text: lang.t('thumbBgWhite')});
    sel.value = getThumbBg();
    sel.addEventListener('change', () => applyThumbBg(sel.value));
    return sel;
};

// ---------- Gemeinsames Options-Formular (für Upload-Karte und Edit-Modal) ----------
// Gibt die Input-Elemente zurück, damit der Aufrufer die Werte auslesen kann.
const buildWmFields = ({parent, values}) => {
    const field = (labelText, input, hint) => {
        const wrap = dom.create({parent, cssClassName: 'form-field'});
        const labelRow = dom.create({parent: wrap, cssClassName: 'form-label-row'});
        dom.create({parent: labelRow, tagName: 'label', cssClassName: 'form-label', text: labelText});
        if (hint) dom.create({parent: labelRow, tagName: 'span', cssClassName: 'form-hint', text: hint});
        wrap.append(input);
        return input;
    };

    const title = field(lang.t('title'), dom.create({
        tagName: 'input', type: 'text', cssClassName: 'input',
        attr: {value: values.title || '', placeholder: lang.t('title')},
    }));

    const size = field(lang.t('size'), dom.create({
        tagName: 'input', type: 'number', cssClassName: 'input',
        attr: {value: values.size ?? 10, min: '1', max: '100', step: '1'},
    }));

    const opacity = field(lang.t('opacity'), dom.create({
        tagName: 'input', type: 'number', cssClassName: 'input',
        attr: {value: values.opacity ?? 80, min: '0', max: '100', step: '1'},
    }));

    const posSelect = field(lang.t('position'), dom.create({tagName: 'select', cssClassName: 'input'}));
    WM_POSITIONS.forEach(([val, key]) => {
        dom.create({parent: posSelect, tagName: 'option', attr: {value: val, ...(val === values.position ? {selected: 'selected'} : {})}, text: lang.t(key)});
    });

    const blendSelect = field(lang.t('blendMode'), dom.create({tagName: 'select', cssClassName: 'input'}));
    WM_BLEND_MODES.forEach(b => {
        dom.create({parent: blendSelect, tagName: 'option', attr: {value: b, ...(b === values.blendMode ? {selected: 'selected'} : {})}, text: b});
    });

    const tilingWrap = dom.create({parent, cssClassName: 'form-field'});
    const tilingInput = makeSwitch(
        dom.create({parent: tilingWrap, tagName: 'input', type: 'checkbox', attr: values.tiling ? {checked: 'checked'} : {}}),
        lang.t('tiling'),
    );

    return {title, size, opacity, posSelect, blendSelect, tilingInput};
};

// ---------- Upload-Modal: eine Options-Karte pro Datei ----------
const openWmUploadModal = ({files, onDone}) => {
    const metas = files.map(f => ({
        file: f,
        title: f.name.replace(/\.[^.]+$/, ''),
        size: 10,
        opacity: 80,
        position: 'bottom-right',
        blendMode: 'normal',
        tiling: false,
    }));

    const {body, footer, close} = openModal({title: `${lang.t('upload')} (${files.length})`, wide: true});
    const grid = dom.create({parent: body, cssClassName: 'upload-grid'});

    const updateTitle = () => {
        const h2 = body.closest('.modal')?.querySelector('.modal-header h2');
        if (h2) h2.textContent = `${lang.t('upload')} (${metas.length})`;
    };

    metas.forEach((meta) => {
        const card = dom.create({parent: grid, cssClassName: 'upload-card wm-upload-card'});

        // X-Button oben rechts: Karte entfernen
        const cardActions = dom.create({parent: card, cssClassName: 'overlay-actions'});
        iconButton({
            parent: cardActions, icon: 'close', variant: 'overlay danger',
            title: lang.t('removeBlock'),
            onClick: () => {
                const idx = metas.indexOf(meta);
                if (idx >= 0) metas.splice(idx, 1);
                card.remove();
                updateTitle();
                if (metas.length === 0) {
                    dom.clear(grid);
                    dom.create({parent: grid, cssClassName: 'upload-empty', text: lang.t('noResults')});
                    uploadBtn.disabled = true;
                    uploadBtn.classList.add('hidden');
                }
            },
        });

        // Vorschau
        const url = URL.createObjectURL(meta.file);
        dom.create({parent: card, tagName: 'img', cssClassName: 'upload-thumb wm-upload-thumb', src: url, attr: {alt: meta.file.name}});
        dom.create({parent: card, tagName: 'span', cssClassName: 'upload-filename', text: shortFilename(meta.file.name), attr: {title: meta.file.name}});

        // Options-Felder kompakt in der Karte
        const fieldsWrap = dom.create({parent: card, cssClassName: 'wm-upload-fields'});
        const f = buildWmFields({parent: fieldsWrap, values: meta});
        f.title.addEventListener('input', () => { meta.title = f.title.value; });
        f.size.addEventListener('input', () => { meta.size = parseFloat(f.size.value) || 10; });
        f.opacity.addEventListener('input', () => { meta.opacity = parseFloat(f.opacity.value) || 80; });
        f.posSelect.addEventListener('change', () => { meta.position = f.posSelect.value; });
        f.blendSelect.addEventListener('change', () => { meta.blendMode = f.blendSelect.value; });
        f.tilingInput.addEventListener('change', () => { meta.tiling = f.tilingInput.checked; });
    });

    // Footer: Progress + Upload-Button
    const uploadFooter = dom.create({parent: footer, cssClassName: 'upload-footer'});
    const progressWrap = dom.create({parent: uploadFooter, cssClassName: 'upload-progress hidden'});
    const progressBar = dom.create({parent: progressWrap, cssClassName: 'upload-progress-bar'});
    const progressText = dom.create({parent: progressWrap, cssClassName: 'upload-progress-text', text: '0%'});
    const uploadBtn = textButton({parent: uploadFooter, icon: 'upload', text: lang.t('upload'), variant: 'primary'});

    uploadBtn.addEventListener('click', async () => {
        uploadBtn.disabled = true;
        progressWrap.classList.remove('hidden');
        try {
            const ids = await uploadWmFiles({
                metas,
                onProgress: (pct) => {
                    progressBar.style.width = pct + '%';
                    progressText.textContent = Math.round(pct) + '%';
                },
            });
            close();
            onDone?.(ids);
        } catch (err) {
            console.error('Upload-Fehler:', err);
            if (window.juleError) window.juleError('Upload: ' + err.message);
            uploadBtn.disabled = false;
        }
    });
};

// ---------- Upload aller Wasserzeichen-Dateien mit Progress (pro Datei ein XHR) ----------
const uploadWmFiles = ({metas, onProgress}) => new Promise((resolve, reject) => {
    const ids = [];
    let done = 0;
    const total = metas.length;
    const startTime = Date.now();
    const MIN_DURATION = 800;
    if (total === 0) return resolve([]);
    let failed = null;

    metas.forEach((meta) => {
        const fd = new FormData();
        fd.append('file', meta.file, meta.file.name);
        fd.append('filename', meta.file.name);
        fd.append('title', meta.title);
        fd.append('size', String(meta.size));
        fd.append('opacity', String(meta.opacity));
        fd.append('position', meta.position);
        fd.append('blendMode', meta.blendMode);
        fd.append('tiling', meta.tiling ? 'true' : 'false');

        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/saveWatermark');
        const token = ajax.getToken();
        if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);

        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) onProgress?.(((done + e.loaded / e.total) / total) * 100);
        };
        xhr.onload = () => {
            done++;
            onProgress?.((done / total) * 100);
            try {
                const res = JSON.parse(xhr.responseText);
                if (res.status === 'success' && res.payload?.id) ids.push(res.payload.id);
                else failed = res.msg || 'Upload fehlgeschlagen';
            } catch { failed = 'Ungültige Antwort'; }
            if (done === total) {
                const wait = Math.max(0, MIN_DURATION - (Date.now() - startTime));
                setTimeout(() => {
                    if (failed && ids.length === 0) reject(new Error(failed));
                    else resolve(ids);
                }, wait);
            }
        };
        xhr.onerror = () => {
            done++;
            failed = 'Netzwerkfehler';
            if (done === total) {
                const wait = Math.max(0, MIN_DURATION - (Date.now() - startTime));
                setTimeout(() => {
                    if (ids.length === 0) reject(new Error(failed));
                    else resolve(ids);
                }, wait);
            }
        };
        xhr.send(fd);
    });
});

// ---------- Haupt-Modal ----------
export const openWatermarksModal = async () => {
    applyThumbBg(getThumbBg());   // gespeicherten Thumbnail-Hintergrund anwenden
    const {body} = openModal({title: lang.t('watermarks'), wide: true});

    // ---------- State ----------
    let allWms = [];
    let grid = null;
    let countLabel = null;
    let searchText = '';

    // ---------- Toolbar: Upload + Suche + Zähler ----------
    const toolbar = dom.create({parent: body, cssClassName: 'modal-toolbar media-modal-toolbar'});

    textButton({
        parent: toolbar, icon: 'upload', text: lang.t('upload'), variant: 'primary',
        onClick: async () => {
            const files = await openFileSelect({accept: 'image/*', multiple: true});
            if (!files.length) return;
            openWmUploadModal({files, onDone: async () => { await reload(); }});
        },
    });
    dom.create({parent: toolbar, tagName: 'span', cssClassName: 'form-hint media-upload-hint', text: lang.t('imagesHint')});

    // Thumbnail-Hintergrund: Schwarz / Weiß / Schachbrett (global)
    createThumbBgSelect(toolbar);

    const searchIn = dom.create({
        parent: toolbar, tagName: 'input', type: 'search', cssClassName: 'input media-picker-search',
        attr: {placeholder: lang.t('searchMediaFields')},
    });
    makeClearable(searchIn);
    searchIn.addEventListener('input', debounce(() => { searchText = searchIn.value.trim(); applyFilters(); }, 250));

    countLabel = dom.create({parent: toolbar, tagName: 'span', cssClassName: 'media-picker-count', text: ''});

    // ---------- Grid über die volle Modal-Breite (5 Spalten) ----------
    const scroll = dom.create({parent: body, cssClassName: 'media-grid-scroll'});
    grid = dom.create({parent: scroll, cssClassName: 'media-grid media-grid-5'});

    // ---------- Filter ----------
    const applyFilters = () => {
        let visible = 0;
        allWms.forEach((wm) => {
            const card = grid.querySelector(`[data-wm-id="${CSS.escape(wm.id)}"]`);
            if (!card) return;
            let ok = true;
            if (searchText) {
                const hay = `${wm.title || ''} ${wm.filename || ''} ${wm.position || ''} ${wm.blendMode || ''}`.toLowerCase();
                ok = hay.includes(searchText.toLowerCase());
            }
            card.classList.toggle('hidden', !ok);
            if (ok) visible++;
        });
        if (countLabel) countLabel.textContent = `${visible} / ${allWms.length}`;
    };

    // ---------- Karten ins Grid ----------
    const renderCards = () => {
        dom.clear(grid);
        if (!allWms.length) {
            dom.create({parent: grid, cssClassName: 'media-empty', text: lang.t('noResults')});
            return;
        }
        allWms.forEach(wm => {
            const card = dom.create({
                parent: grid, cssClassName: 'card media-card',
                attr: {'data-wm-id': wm.id, title: wm.filename || ''},
            });

            // Thumb + Overlay
            const thumbWrap = dom.create({parent: card, cssClassName: 'card-thumb-wrap media-thumb-wrap overlay-host'});
            // Größte verfügbare Resize-Stufe, sonst Original
            const thumbFile = wm.resized?.[0]?.filename || wm.filename;
            dom.create({
                parent: thumbWrap, tagName: 'img', cssClassName: 'media-thumb wm-thumb',
                src: `/api/getImg/watermarks/${thumbFile}`, attr: {alt: wm.title || ''},
            });

            // Aktions-Icons oben rechts im Bild
            const actions = dom.create({parent: thumbWrap, cssClassName: 'overlay-actions'});
            iconButton({parent: actions, icon: 'edit', title: lang.t('edit'), variant: 'overlay', onClick: () => openEditWatermark(wm)});
            iconButton({
                parent: actions, icon: 'trash', title: lang.t('delete'), variant: 'overlay danger',
                onClick: async () => {
                    if (!confirm(`${lang.t('delete')}: ${wm.title || wm.filename || wm.id}?`)) return;
                    await ajax.deleteWatermark(wm.id);
                    await reload();
                },
            });

            // Meta: Titel + Badges (Position, Größe, Deckkraft)
            const meta = dom.create({parent: card, cssClassName: 'card-meta media-meta'});
            dom.create({parent: meta, tagName: 'span', cssClassName: 'card-title media-title', text: wm.title || shortFilename(wm.filename || wm.id), attr: {title: wm.title || wm.filename || wm.id}});
            const badges = dom.create({parent: meta, cssClassName: 'media-badges'});
            const posKey = WM_POSITIONS.find(([v]) => v === wm.position)?.[1];
            dom.create({parent: badges, cssClassName: 'badge badge-primary', text: posKey ? lang.t(posKey) : (wm.position || '')});
            dom.create({parent: badges, cssClassName: 'badge badge-soft', text: `${wm.size ?? 10}%`});
            dom.create({parent: badges, cssClassName: 'badge badge-soft', text: `${wm.opacity ?? 80}%`});
            if (wm.tiling) dom.create({parent: badges, cssClassName: 'badge badge-soft', text: lang.t('tiling')});
        });
        applyFilters();
    };

    // ---------- Daten neu laden ----------
    const reload = async () => {
        const res = await ajax.loadWatermarks();
        allWms = res.payload || [];
        renderCards();
    };

    // ---------- Bearbeiten-Modal (Optionen + Vorschau) ----------
    const openEditWatermark = (wm) => {
        const {body: editBody, footer: editFooter, close: editClose} = openModal({title: lang.t('watermarks')});
        const form = dom.create({parent: editBody, tagName: 'form', cssClassName: 'form media-edit-form'});

        dom.create({
            parent: form, tagName: 'div', cssClassName: 'form-hint form-hint--file',
            text: shortFilename(wm.filename || wm.id), attr: {title: wm.filename || wm.id},
        });

        const f = buildWmFields({parent: form, values: wm});

        const actions = dom.create({parent: editFooter, cssClassName: 'form-actions'});
        const saveBtn = textButton({
            parent: actions, icon: 'check', text: lang.t('save'), variant: 'primary', type: 'button',
            onClick: () => form.requestSubmit(),
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            setBtnSaving(saveBtn, true);
            try {
                await ajax.updateWatermark({
                    ...wm,
                    title: f.title.value,
                    size: parseFloat(f.size.value) || 10,
                    opacity: parseFloat(f.opacity.value) || 80,
                    position: f.posSelect.value,
                    blendMode: f.blendSelect.value,
                    tiling: f.tilingInput.checked,
                });
                editClose();
                await reload();
            } catch (err) {
                setBtnSaving(saveBtn, false, {idleIcon: 'check', idleText: lang.t('save')});
                if (window.juleError) window.juleError('Speichern fehlgeschlagen: ' + (err.message || err));
            }
        });

        // Vorschau volle Breite
        const thumbFile = wm.resized?.find(r => r.width <= 600)?.filename || wm.resized?.[0]?.filename || wm.filename;
        dom.create({
            parent: editBody, tagName: 'img', cssClassName: 'media-edit-preview',
            src: `/api/getImg/watermarks/${thumbFile}`, attr: {alt: wm.title || ''},
        });
    };

    await reload();
};
