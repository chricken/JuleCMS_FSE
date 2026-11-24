'use strict';

// Modal: Medien-Verwaltung
// Layout: oben Toolbar (Upload-Button + Suche + Proportionen + Tags + Zähler),
//         darunter das Bilder-Grid über die volle Modal-Breite (5 Spalten).
// - Icon-Buttons oben rechts im Bild (Bearbeiten/Duplizieren/Löschen), Drag-Handle oben links
// - Suche (Titel, Beschreibung, Alt-Text, Dateiname) + Filter (Proportionen, Tags)
// - Drag & Drop zum Sortieren → wird an /api/saveMediaOrder gespeichert

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {openFileSelect, openUploadModal} from '../upload.js';
import {iconButton, textButton} from '../icons.js';
import {shortFilename, makeClearable} from '../helpers.js';

// ---------- Proportionen ----------
const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
const ratioLabel = (w, h) => {
    if (!w || !h) return '';
    const g = gcd(w, h);
    return `${w / g}:${h / g}`;
};
const ratioCategory = (w, h) => {
    if (!w || !h) return '';
    const r = w / h;
    if (Math.abs(r - 1) < 0.05) return 'square';
    if (r >= 1.9) return 'panorama';
    return r > 1 ? 'landscape' : 'portrait';
};

// Kleiner Debounce für die Suche
const debounce = (fn, ms) => {
    let t = null;
    return (...args) => {
        clearTimeout(t);
        t = setTimeout(() => fn(...args), ms);
    };
};

export const openMediaModal = async () => {
    const {body} = openModal({title: lang.t('media'), wide: true});

    // ---------- State ----------
    let allMedia = [];          // alle Medien in Server-Reihenfolge
    let cards = [];             // {m, card, ratio:{w,h,cat,label}} pro Medium
    let searchText = '';
    let ratioFilter = '';
    let grid = null;
    let countLabel = null;
    let tagSel = null;

    // ---------- Toolbar: Upload + Suche + Proportionen + Tags + Zähler ----------
    const toolbar = dom.create({parent: body, cssClassName: 'modal-toolbar media-modal-toolbar'});

    // Upload-Button neben die Filter (nicht mehr eigene Spalte)
    textButton({
        parent: toolbar, icon: 'upload', text: lang.t('upload'), variant: 'primary',
        onClick: async () => {
            const files = await openFileSelect({accept: 'image/*,video/*', multiple: true});
            if (!files.length) return;
            openUploadModal({files, onDone: async () => { await reload(); }});
        },
    });
    dom.create({parent: toolbar, tagName: 'span', cssClassName: 'form-hint media-upload-hint', text: 'Bilder & Videos, mehrere auf einmal'});

    const searchIn = dom.create({
        parent: toolbar, tagName: 'input', type: 'search', cssClassName: 'input media-picker-search',
        attr: {placeholder: lang.t('searchMediaFields')},
    });
    makeClearable(searchIn);
    searchIn.addEventListener('input', debounce(() => { searchText = searchIn.value.trim(); applyFilters(); }, 250));

    const ratioSel = dom.create({parent: toolbar, tagName: 'select', cssClassName: 'input media-picker-filter'});
    dom.create({parent: ratioSel, tagName: 'option', attr: {value: ''}, text: `${lang.t('filterRatio')}: ${lang.t('filterAll')}`});
    dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'landscape'}, text: lang.t('filterLandscape')});
    dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'portrait'}, text: lang.t('filterPortrait')});
    dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'square'}, text: lang.t('filterSquare')});
    dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'panorama'}, text: lang.t('filterPanorama')});
    ratioSel.addEventListener('change', () => { ratioFilter = ratioSel.value; applyFilters(); });

    tagSel = dom.create({
        parent: toolbar, tagName: 'select',
        cssClassName: 'input media-picker-filter media-tags-filter',
        attr: {multiple: 'multiple', size: '3', title: lang.t('filterTags')},
    });
    tagSel.addEventListener('change', () => applyFilters());

    countLabel = dom.create({parent: toolbar, tagName: 'span', cssClassName: 'media-picker-count', text: ''});

    // ---------- Grid über die volle Modal-Breite (5 Spalten) ----------
    const scroll = dom.create({parent: body, cssClassName: 'media-grid-scroll'});
    grid = dom.create({parent: scroll, cssClassName: 'media-grid media-grid-5'});

    // ---------- Filter ----------
    const matchesFilter = (m, ratioCat) => {
        if (searchText) {
            const hay = `${m.title || ''} ${m.description || ''} ${m.altName || ''} ${m.filename || ''} ${(m.tags || []).join(' ')}`.toLowerCase();
            if (!hay.includes(searchText.toLowerCase())) return false;
        }
        if (ratioFilter && ratioCat !== ratioFilter) return false;
        return true;
    };

    const applyFilters = () => {
        const selectedTags = tagSel ? [...tagSel.selectedOptions].map(o => o.value) : [];
        let visible = 0;
        cards.forEach(({m, card, ratio}) => {
            let ok = matchesFilter(m, ratio.cat);
            if (ok && selectedTags.length) {
                const tags = m.tags || [];
                ok = tags.some(t => selectedTags.includes(t)) || (selectedTags.includes('__none__') && tags.length === 0);
            }
            card.classList.toggle('hidden', !ok);
            if (ok) visible++;
        });
        if (countLabel) countLabel.textContent = `${visible} / ${allMedia.length}`;
    };

    // ---------- Drag & Drop: Reihenfolge im DOM ändern und an den Server melden ----------
    let dragId = null;
    const saveOrder = debounce(async () => {
        if (!grid) return;
        const order = [...grid.querySelectorAll('.media-card')].map(c => c.dataset.mediaId);
        await ajax.saveMediaOrder(order);
        if (countLabel) {
            const old = countLabel.textContent;
            countLabel.textContent = lang.t('orderSaved');
            setTimeout(() => { if (countLabel) countLabel.textContent = old; }, 1500);
        }
    }, 300);

    const setupDnD = (card, m) => {
        card.draggable = true;
        card.addEventListener('dragstart', (e) => {
            dragId = m.id;
            card.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', m.id);
        });
        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            grid?.querySelectorAll('.drop-before, .drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
            dragId = null;
        });
        card.addEventListener('dragover', (e) => {
            if (!dragId || dragId === m.id) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const rect = card.getBoundingClientRect();
            const before = (e.clientX - rect.left) < rect.width / 2;
            card.classList.toggle('drop-before', before);
            card.classList.toggle('drop-after', !before);
        });
        card.addEventListener('dragleave', () => card.classList.remove('drop-before', 'drop-after'));
        card.addEventListener('drop', (e) => {
            e.preventDefault();
            if (!dragId || dragId === m.id) return;
            const dragEl = grid.querySelector(`[data-media-id="${CSS.escape(dragId)}"]`);
            if (!dragEl) return;
            const rect = card.getBoundingClientRect();
            const before = (e.clientX - rect.left) < rect.width / 2;
            if (before) grid.insertBefore(dragEl, card);
            else grid.insertBefore(dragEl, card.nextSibling);
            card.classList.remove('drop-before', 'drop-after');
            saveOrder();
        });
    };

    // ---------- Karten ins Grid ----------
    const renderCards = () => {
        dom.clear(grid);
        cards = [];
        if (!allMedia.length) {
            dom.create({parent: grid, cssClassName: 'media-empty', text: lang.t('noResults')});
            return;
        }
        allMedia.forEach(m => {
            const card = dom.create({
                parent: grid, cssClassName: 'card media-card',
                attr: {'data-media-id': m.id, title: m.filename || ''},
            });
            const ratio = {w: m.width || 0, h: m.height || 0, cat: '', label: ''};
            if (ratio.w && ratio.h) {
                ratio.cat = ratioCategory(ratio.w, ratio.h);
                ratio.label = ratioLabel(ratio.w, ratio.h);
            }

            // Thumb + Overlay (Styleguide: .card-thumb-wrap.overlay-host + .overlay-drag/.overlay-actions)
            const thumbWrap = dom.create({parent: card, cssClassName: 'card-thumb-wrap media-thumb-wrap overlay-host'});
            const isVideo = m.type === 'video';
            if (isVideo) {
                dom.create({parent: thumbWrap, cssClassName: 'media-thumb media-video-icon', text: '🎬'});
            } else {
                const thumb = m.resized?.slice(-1)[0]?.filename || m.filename;
                const img = dom.create({
                    parent: thumbWrap, tagName: 'img', cssClassName: 'media-thumb',
                    src: `/api/getImg/media/${thumb}`, attr: {alt: m.altName || m.title || '', loading: 'lazy'},
                });
                img.addEventListener('load', () => {
                    if (!ratio.w && img.naturalWidth) {
                        ratio.w = img.naturalWidth;
                        ratio.h = img.naturalHeight;
                        ratio.cat = ratioCategory(ratio.w, ratio.h);
                        ratio.label = ratioLabel(ratio.w, ratio.h);
                        const badge = card.querySelector('.badge-primary');
                        if (badge) badge.textContent = ratio.label;
                        applyFilters();
                    }
                });
            }

            // Drag-Handle oben links im Bild
            iconButton({parent: thumbWrap, icon: 'drag', title: lang.t('dragToSort'), variant: 'overlay', extraCls: 'overlay-drag'});

            // Aktions-Icons oben rechts im Bild
            const actions = dom.create({parent: thumbWrap, cssClassName: 'overlay-actions'});
            iconButton({parent: actions, icon: 'edit', title: lang.t('edit'), variant: 'overlay', onClick: () => openEditMedia(m, reload)});
            iconButton({
                parent: actions, icon: 'duplicate', title: lang.t('duplicate'), variant: 'overlay',
                onClick: async () => { await ajax.duplicateMedia(m.id); await reload(); },
            });
            iconButton({
                parent: actions, icon: 'trash', title: lang.t('delete'), variant: 'overlay danger',
                onClick: async () => {
                    if (!confirm(`${lang.t('delete')}: ${m.title || m.filename || m.id}?`)) return;
                    await ajax.deleteMedia(m.id);
                    await reload();
                },
            });

            // Meta: Titel + Badges
            const meta = dom.create({parent: card, cssClassName: 'card-meta media-meta'});
            dom.create({parent: meta, tagName: 'span', cssClassName: 'card-title media-title', text: m.title || shortFilename(m.filename || m.id), attr: {title: m.title || m.filename || m.id}});
            const badges = dom.create({parent: meta, cssClassName: 'media-badges'});
            if (isVideo) {
                dom.create({parent: badges, cssClassName: 'badge', text: lang.t('video')});
            } else if (ratio.label) {
                dom.create({parent: badges, cssClassName: 'badge badge-primary', text: ratio.label});
            } else {
                dom.create({parent: badges, cssClassName: 'badge badge-primary', text: '…'});
            }
            (m.tags || []).slice(0, 3).forEach(t => {
                dom.create({parent: badges, cssClassName: 'badge badge-soft', text: t});
            });

            setupDnD(card, m);
            cards.push({m, card, ratio});
        });
        applyFilters();
    };

    // ---------- Daten neu laden (Upload/Bearbeiten/Löschen/Duplizieren) ----------
    const reload = async () => {
        const res = await ajax.loadMedia();
        allMedia = res.payload || [];
        // Tag-Optionen aktualisieren
        if (tagSel) {
            const selected = [...tagSel.selectedOptions].map(o => o.value);
            dom.clear(tagSel);
            dom.create({parent: tagSel, tagName: 'option', attr: {value: '__none__'}, text: '∅ ' + lang.t('noTag')});
            [...new Set(allMedia.flatMap(m => m.tags || []))].sort().forEach(t => {
                const opt = dom.create({parent: tagSel, tagName: 'option', attr: {value: t}, text: t});
                if (selected.includes(t)) opt.selected = true;
            });
        }
        renderCards();
    };

    // ---------- Bearbeiten-Modal (Styleguide: .form / .form-field / .form-hint--file) ----------
    const openEditMedia = (m, onSaved) => {
        const {body: editBody, close: editClose} = openModal({title: `${lang.t('edit')}: ${m.title || m.id}`});
        const form = dom.create({parent: editBody, tagName: 'form', cssClassName: 'form media-edit-form'});

        // Dateiname: klein, monospace, gekürzt (erste 15 Zeichen + … + Suffix), voller Name als Tooltip
        dom.create({
            parent: form, tagName: 'div',
            cssClassName: 'form-hint form-hint--file',
            text: shortFilename(m.filename || m.id),
            attr: {title: m.filename || m.id},
        });

        const field = (labelText, input, hint) => {
            const wrap = dom.create({parent: form, cssClassName: 'form-field'});
            const labelRow = dom.create({parent: wrap, cssClassName: 'form-label-row'});
            dom.create({parent: labelRow, tagName: 'label', cssClassName: 'form-label', text: labelText});
            if (hint) dom.create({parent: labelRow, tagName: 'span', cssClassName: 'form-hint', text: hint});
            wrap.append(input);
            makeClearable(input);
            return input;
        };

        const title = field(lang.t('title'), dom.create({
            tagName: 'input', type: 'text', cssClassName: 'input', attr: {value: m.title || ''},
        }));
        const desc = field(lang.t('description'), dom.create({
            tagName: 'textarea', cssClassName: 'input', attr: {rows: '4', placeholder: lang.t('description') + '…'},
        }));
        desc.value = m.description || '';
        const alt = field(lang.t('altText'), dom.create({
            tagName: 'input', type: 'text', cssClassName: 'input', attr: {value: m.altName || ''},
        }));
        const tags = field(lang.t('tags'), dom.create({
            tagName: 'input', type: 'text', cssClassName: 'input', attr: {value: (m.tags || []).join(', ')},
        }), lang.t('commaSeparated'));

        const actions = dom.create({parent: form, cssClassName: 'form-actions'});
        textButton({parent: actions, text: lang.t('save'), variant: 'primary', type: 'submit'});

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            await ajax.updateMedia({
                ...m,
                title: title.value,
                description: desc.value,
                altName: alt.value,
                tags: tags.value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean),
            });
            editClose();
            onSaved?.();
        });
    };

    await reload();
};
