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
import {openFileSelect, openUploadModal, WatermarkPicker} from '../upload.js';
import {iconButton, textButton} from '../icons.js';
import {shortFilename, makeClearable, setBtnSaving} from '../helpers.js';
import {mediaThumb, videoPlayerEl} from '../mediaThumb.js';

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
    const selectedTags = new Set();   // aktuell ausgewählte Tag-Filter (Tags als Karten, nicht Liste)
    let tagFilterWrap = null;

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

    // Proportionen + Tags in gemeinsamer Gruppe nebeneinander –
    // klappt der Tag-Filter auf, wächst die Gruppe und verdrängt das Grid darunter
    const filterGroup = dom.create({parent: toolbar, cssClassName: 'media-filter-group'});
    const ratioSel = dom.create({parent: filterGroup, tagName: 'select', cssClassName: 'input media-picker-filter'});
    dom.create({parent: ratioSel, tagName: 'option', attr: {value: ''}, text: `${lang.t('filterRatio')}: ${lang.t('filterAll')}`});
    dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'landscape'}, text: lang.t('filterLandscape')});
    dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'portrait'}, text: lang.t('filterPortrait')});
    dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'square'}, text: lang.t('filterSquare')});
    dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'panorama'}, text: lang.t('filterPanorama')});
    ratioSel.addEventListener('change', () => { ratioFilter = ratioSel.value; applyFilters(); });

    // ---------- Tag-Filter: Karten in zusammenklappbarem Container ----------
    const TAG_FILTER_OPEN_KEY = 'juleMediaTagFilterOpen';
    const updateTagHeader = () => {
        if (tagFilterHeader) tagFilterHeader.textContent = `${lang.t('filterTags')}${selectedTags.size ? ` (${selectedTags.size})` : ''}`;
    };
    let tagFilterHeader = null;
    tagFilterWrap = dom.create({parent: filterGroup, cssClassName: 'tag-filter-collapse' + (localStorage.getItem(TAG_FILTER_OPEN_KEY) === '1' ? ' open' : '')});
    tagFilterHeader = dom.create({
        parent: tagFilterWrap, tagName: 'button', type: 'button',
        cssClassName: 'tag-filter-header', attr: {title: lang.t('filterTags')},
    });
    updateTagHeader();
    tagFilterHeader.addEventListener('click', () => {
        const open = tagFilterWrap.classList.toggle('open');
        localStorage.setItem(TAG_FILTER_OPEN_KEY, open ? '1' : '');
    });
    const tagFilterBody = dom.create({parent: tagFilterWrap, cssClassName: 'tag-filter-body'});
    const renderTagCards = () => {
        dom.clear(tagFilterBody);
        const allTags = [...new Set(allMedia.flatMap(m => m.tags || []))].sort();
        const mkCard = (tag, label) => {
            const card = dom.create({
                parent: tagFilterBody, tagName: 'button', type: 'button',
                cssClassName: 'tag-card' + (selectedTags.has(tag) ? ' selected' : ''),
                text: label, attr: {'data-tag': tag},
            });
            card.addEventListener('click', () => {
                if (selectedTags.has(tag)) selectedTags.delete(tag);
                else selectedTags.add(tag);
                card.classList.toggle('selected');
                updateTagHeader();
                applyFilters();
            });
        };
        mkCard('__none__', '∅ ' + lang.t('noTag'));
        allTags.forEach(t => mkCard(t, t));
    };

    countLabel = dom.create({parent: toolbar, tagName: 'span', cssClassName: 'media-picker-count', text: ''});

    // ---------- Grid über die volle Modal-Breite (5 Spalten) ----------
    const scroll = dom.create({parent: body, cssClassName: 'media-grid-scroll'});
    grid = dom.create({parent: scroll, cssClassName: 'media-grid media-grid-5'});
    setupGridDrop();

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
        const selTags = [...selectedTags];
        let visible = 0;
        cards.forEach(({m, card, ratio}) => {
            let ok = matchesFilter(m, ratio.cat);
            if (ok && selTags.length) {
                const tags = m.tags || [];
                ok = tags.some(t => selTags.includes(t)) || (selTags.includes('__none__') && tags.length === 0);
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

    const clearDropMarks = () => {
        grid?.querySelectorAll('.drop-before, .drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
        grid?.classList.remove('drag-active');
    };

    const setupDnD = (card, m) => {
        card.draggable = true;
        card.addEventListener('dragstart', (e) => {
            dragId = m.id;
            card.classList.add('dragging');
            grid?.classList.add('drag-active');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', m.id);
        });
        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            clearDropMarks();
            dragId = null;
        });
        card.addEventListener('dragover', (e) => {
            if (!dragId || dragId === m.id) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            grid?.classList.add('drag-active');
            const rect = card.getBoundingClientRect();
            const before = (e.clientX - rect.left) < rect.width / 2;
            clearDropMarks();
            card.classList.add(before ? 'drop-before' : 'drop-after');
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
            clearDropMarks();
            saveOrder();
        });
    };

    // Findet die Einfügeposition im Grid anhand der Mauskoordinaten – auch in den Gaps zwischen
    // Karten (reihenbasiert, damit es im Mehrspalten-Grid korrekt ist).
    // Rückgabe: {el, before} – vor/nach diesem Element einfügen, oder null wenn Grid leer.
    const findDropTarget = (x, y) => {
        const cards = [...grid.querySelectorAll('.media-card:not(.dragging):not(.hidden)')];
        if (!cards.length) return null;
        // Karten nach visuellen Reihen gruppieren (gleiche Oberkante)
        const rows = [];
        for (const card of cards) {
            const r = card.getBoundingClientRect();
            let row = rows.find(row => Math.abs(row.top - r.top) < r.height / 2);
            if (!row) { row = {top: r.top, cards: []}; rows.push(row); }
            row.cards.push({el: card, rect: r});
        }
        rows.sort((a, b) => a.top - b.top);
        // Zielreihe: erste Reihe deren Unterkante unterhalb der Maus liegt, sonst letzte Reihe
        const targetRow = rows.find(row => y < row.cards[0].rect.bottom) || rows[rows.length - 1];
        // Innerhalb der Reihe: erste Karte deren horizontale Mitte rechts der Maus liegt → davor
        for (const {el, rect} of targetRow.cards) {
            if (x < rect.left + rect.width / 2) return {el, before: true};
        }
        // Maus rechts aller Karten dieser Reihe → vor erste Karte der nächsten Reihe, sonst ans Ende
        const rowIdx = rows.indexOf(targetRow);
        if (rowIdx < rows.length - 1) return {el: rows[rowIdx + 1].cards[0].el, before: true};
        const last = targetRow.cards[targetRow.cards.length - 1];
        return {el: last.el, before: false};
    };

    // Grid selbst ist Drop-Bereich: auch zwischen den Karten (Gap) an exakter Position droppen
    // Als function-Deklaration (hoisted), damit der Aufruf oben vor der Deklaration funktioniert.
    function setupGridDrop() {
        if (!grid || grid.dataset.dnd) return;
        grid.dataset.dnd = '1';
        grid.addEventListener('dragover', (e) => {
            if (!dragId) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            grid.classList.add('drag-active');
            if (!e.target.closest('.media-card')) {
                // Maus im Gap/leeren Bereich → exakte Position per Koordinaten bestimmen
                clearDropMarks();
                const target = findDropTarget(e.clientX, e.clientY);
                if (target) target.el.classList.add(target.before ? 'drop-before' : 'drop-after');
            }
        });
        grid.addEventListener('dragleave', (e) => {
            if (!grid.contains(e.relatedTarget)) clearDropMarks();
        });
        grid.addEventListener('drop', (e) => {
            if (!dragId) return;
            e.preventDefault();
            const dragEl = grid.querySelector(`[data-media-id="${CSS.escape(dragId)}"]`);
            const card = e.target.closest('.media-card');
            if (dragEl && card && card !== dragEl) {
                // Direkt auf einer Karte → links/rechts der Hälfte
                const rect = card.getBoundingClientRect();
                const before = (e.clientX - rect.left) < rect.width / 2;
                if (before) grid.insertBefore(dragEl, card);
                else grid.insertBefore(dragEl, card.nextSibling);
            } else if (dragEl) {
                // Im Gap/leeren Bereich → exakte Position per findDropTarget
                const target = findDropTarget(e.clientX, e.clientY);
                if (target) {
                    if (target.before) grid.insertBefore(dragEl, target.el);
                    else grid.insertBefore(dragEl, target.el.nextSibling);
                } else {
                    grid.appendChild(dragEl);
                }
            }
            clearDropMarks();
            saveOrder();
        });
    }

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
            const thumbEl = mediaThumb({parent: thumbWrap, m, imgCls: 'media-thumb'});
            if (thumbEl.tagName === 'IMG') {
                thumbEl.addEventListener('load', () => {
                    if (!ratio.w && thumbEl.naturalWidth) {
                        ratio.w = thumbEl.naturalWidth;
                        ratio.h = thumbEl.naturalHeight;
                        ratio.cat = ratioCategory(ratio.w, ratio.h);
                        ratio.label = ratioLabel(ratio.w, ratio.h);
                        const badge = card.querySelector('.badge-primary');
                        if (badge) badge.textContent = ratio.label;
                        applyFilters();
                    }
                });
            } else {
                const v = thumbEl.querySelector('video');
                v?.addEventListener('loadedmetadata', () => {
                    if (!ratio.w && v.videoWidth) {
                        ratio.w = v.videoWidth; ratio.h = v.videoHeight;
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
            if (m.type === 'video') {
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
        // Tag-Karten neu aufbauen (Auswahl bleibt erhalten)
        renderTagCards();
        renderCards();
    };

    // ---------- Bearbeiten-Modal (Styleguide: .form / .form-field / .form-hint--file) ----------
    const openEditMedia = (m, onSaved) => {
        // Kein Modal-Titel – der Dateiname steht im Formular (Header bleibt wegen Close-Button)
        const {body: editBody, footer: editFooter, close: editClose} = openModal({title: ''});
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

        // Wasserzeichen-Auswahl (aufklappbar, Multi-Select mit Thumbnails + Titel)
        let selectedWatermarks = Array.isArray(m.watermarks) ? m.watermarks : (m.watermark ? [m.watermark] : []);
        const wmWrap = dom.create({parent: form, cssClassName: 'form-field'});
        dom.create({parent: wmWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('watermarks')});
        const wmPicker = WatermarkPicker({
            selected: selectedWatermarks,
            onChange: (ids) => { selectedWatermarks = ids; },
        });
        wmWrap.append(wmPicker);

        const actions = dom.create({parent: editFooter, cssClassName: 'form-actions'});
        const saveBtn = textButton({
            parent: actions, icon: 'check', text: lang.t('save'), variant: 'primary', type: 'button',
            onClick: () => form.requestSubmit(),
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            setBtnSaving(saveBtn, true);
            try {
                await ajax.updateMedia({
                    ...m,
                    title: title.value,
                    description: desc.value,
                    altName: alt.value,
                    tags: tags.value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean),
                    watermarks: selectedWatermarks,
                });
                editClose();
                onSaved?.();
            } catch (err) {
                setBtnSaving(saveBtn, false, {idleIcon: 'check', idleText: lang.t('save')});
                if (window.juleError) window.juleError('Speichern fehlgeschlagen: ' + (err.message || err));
            }
        });

        // Vorschau unter den Einstellungen: Video → Player, Bild → mittlere Auflösungsstufe
        if (m.type === 'video') {
            videoPlayerEl({parent: editBody, m, cls: 'media-edit-preview'});
        } else {
            const resized = m.resized || [];
            const thumbFile = resized.find(r => r.width <= 1600)?.filename || resized[0]?.filename || m.filename;
            dom.create({
                parent: editBody, tagName: 'img', cssClassName: 'media-edit-preview',
                src: `/api/getImg/media/${thumbFile}`, attr: {alt: m.altName || m.title || ''},
            });
        }
    };

    await reload();
};
