'use strict';

// Block-Rendering im Editor-Modus (?edit=true).
// Jeder Block ist eine Komponente mit Hover-Tools (remove, duplicate, drag),
// einem "+"-Inserter davor/danach und debounced Save mit Rahmen-Farben.

import ajax from './ajax.js';
import dom from './dom.js';
import lang from './lang.js';
import {setIcon, iconButton, textButton} from './icons.js';
import {openModal, openLangModal} from './modal.js';
import {shortFilename, makeClearable, makeSwitch} from './helpers.js';
import {buildCells, mergeCells, splitCell, normalizeCells} from './gallery.js';
import {mediaThumb} from './mediaThumb.js';
import {openFileSelect, openUploadModal} from './upload.js';

// ---------- Media-Meta-Cache (für Video/Bild-Unterscheidung bei Thumbs) ----------
const mediaMetaCache = new Map();
export const primeMediaMeta = async () => {
    try {
        const res = await ajax.loadMedia();
        (res.payload || []).forEach(m => mediaMetaCache.set(m.id, m));
    } catch {}
};
export const invalidateMediaMeta = () => { mediaMetaCache.clear(); primeMediaMeta(); };

// ---------- Debounced Save mit Status-Rahmen ----------
// rot = editing, gelb = saving, weg = saved
const makeSaver = (blockEl, getData) => {
    let timer = null;
    let pending = false;
    const save = () => {
        blockEl.classList.add('saving');       // gelb
        blockEl.classList.remove('editing');
        ajax.saveItem(getData()).then(() => {
            blockEl.classList.remove('saving'); // weg
            pending = false;
        }).catch(() => {
            blockEl.classList.remove('saving');
            blockEl.classList.add('editing');    // Fehler → wieder rot
            pending = false;
        });
    };
    return () => {
        blockEl.classList.add('editing');        // rot
        blockEl.classList.remove('saving');
        clearTimeout(timer);
        pending = true;
        timer = setTimeout(save, 800);
    };
};

// ---------- Markdown (einfach, inline) ----------
// Nur ungefährliche URL-Schemes (kein javascript:, data: ...) – wie serverseitig in lib/render.js
const safeUrl = (url) => {
    const u = String(url || '').trim();
    if (/^(https?|mailto|tel):/i.test(u)) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return '#';
    return u;
};
const renderMD = (text) => {
    if (!text) return '';
    let html = String(text)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, t, u) => `<a href="${safeUrl(u)}">${t}</a>`);
    html = html.replace(/\n/g, '<br>');
    return html;
};

// ---------- Hover-Toolbar für einen Block ----------
const createBlockToolbar = ({blockEl, item, onRemove, onDuplicate, onDragStart, onSettings}) => {
    // Styleguide: .frame-toolbar + .frame-tool mit SVG-Icons aus Dateien
    const toolbar = dom.create({
        parent: blockEl,
        cssClassName: 'frame-toolbar block-toolbar',
        attr: {contenteditable: 'false'},
    });
    const tool = (icon, title, cls, listeners, extraAttr = {}) => {
        const b = dom.create({
            parent: toolbar, tagName: 'button', type: 'button',
            cssClassName: `frame-tool block-tool ${cls}`,
            attr: {title, ...extraAttr},
        });
        setIcon(b, icon);
        Object.entries(listeners).forEach(([ev, fn]) => b.addEventListener(ev, fn));
        return b;
    };
    // Drag-Handle: Button ist Drag-Source (draggable), mousedown NICHT preventDefault-en (sonst startet kein Drag)
    tool('drag', lang.t('moveBlock'), 'block-drag', {
        dragstart: (e) => onDragStart?.(e),
        dragend: (e) => { e.target.closest('.block-editor')?.classList.remove('dragging'); },
    }, {draggable: 'true'});
    // Settings
    tool('gear', lang.t('blockSettings'), 'block-settings', {
        click: (e) => { e.preventDefault(); e.stopPropagation(); onSettings?.(); },
    });
    // Duplicate
    tool('duplicate', lang.t('duplicateBlock'), 'block-duplicate', {
        click: (e) => { e.preventDefault(); e.stopPropagation(); onDuplicate?.(); },
    });
    // Remove
    tool('trash', lang.t('removeBlock'), 'block-remove danger', {
        click: (e) => { e.preventDefault(); e.stopPropagation(); onRemove?.(); },
    });
    return toolbar;
};

// ---------- Block-Einstellungen-Modal (id, type, crDate, chDate, visible, Titel editierbar, Typ änderbar) ----------
export const openBlockSettings = async ({item, blockEl, onSaved, allowedTypes = null}) => {
    const fmtDate = (ts) => ts ? new Date(Number(ts)).toLocaleString(lang.currentLanguage === 'en' ? 'en-GB' : 'de-DE') : '—';

    // Block umrahmen während das Modal offen ist
    blockEl?.classList.add('settings-open');

    const {body, footer, close} = openModal({
        title: `${lang.t('blockSettings')}: ${item.title || item.id}`,
        onClose: () => blockEl?.classList.remove('settings-open'),
    });

    const info = dom.create({parent: body, cssClassName: 'info-bar settings-info'});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('id')}: ${item.id}`});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('crDate')}: ${fmtDate(item.crDate)}`});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('chDate')}: ${fmtDate(item.chDate)}`});

    const form = dom.create({parent: body, tagName: 'form', cssClassName: 'form settings-form'});

    // Titel editierbar
    const titleWrap = dom.create({parent: form, cssClassName: 'form-field settings-field'});
    dom.create({parent: titleWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('title')});
    const titleIn = makeClearable(dom.create({parent: titleWrap, tagName: 'input', type: 'text', cssClassName: 'input', attr: {value: item.title || ''}}));

    // Block-Typ änderbar: gleiches Icon-Grid wie beim Anlegen (openBlockPicker), aktueller Typ markiert.
    // allowedTypes (z. B. in Spalten): nur erlaubte Typen wählbar.
    const typeWrap = dom.create({parent: form, cssClassName: 'form-field settings-field'});
    dom.create({parent: typeWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('blockType')});
    const defs = window.jule?.blockTypes?.definitions || {};
    let types = window.jule?.blockTypes?.types || [];
    if (Array.isArray(allowedTypes) && allowedTypes.length) types = types.filter(t => allowedTypes.includes(t));
    let selectedType = item.type || 'text';
    const typeGrid = dom.create({parent: typeWrap, cssClassName: 'block-picker-grid type-picker-grid'});
    types.forEach(t => {
        const label = defs[t]?.label?.[lang.currentLanguage] || defs[t]?.label?.de || t;
        const icon = defs[t]?.icon || t;
        const btn = dom.create({
            parent: typeGrid, tagName: 'button', type: 'button',
            cssClassName: 'block-picker-item' + (t === selectedType ? ' selected' : ''),
            attr: {'data-type': t, title: label},
        });
        const ic = dom.create({parent: btn, cssClassName: 'picker-icon', attr: {'aria-hidden': 'true'}});
        setIcon(ic, icon);
        dom.create({parent: btn, tagName: 'span', cssClassName: 'picker-label', text: label});
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            selectedType = t;
            typeGrid.querySelectorAll('.block-picker-item').forEach(b => b.classList.toggle('selected', b.dataset.type === t));
        });
    });

    // Sichtbarkeit als Switch
    const visWrap = dom.create({parent: form, cssClassName: 'form-field'});
    const visCheck = makeSwitch(dom.create({parent: visWrap, tagName: 'input', type: 'checkbox', attr: item.visible !== false ? {checked: 'checked'} : {}}), lang.t('visible'));

    // ---------- Slideshow-Switch (bei textImage* und linkCard) ----------
    const TEXT_IMAGE_TYPES = ['textImageLeft', 'textImageRight', 'textImageBottom'];
    const SLIDESHOW_TYPES = [...TEXT_IMAGE_TYPES, 'linkCard'];
    const hasSlideshow = () => SLIDESHOW_TYPES.includes(selectedType);
    const ssWrap = dom.create({parent: form, cssClassName: 'form-field slideshow-settings' + (hasSlideshow() ? '' : ' hidden')});
    // textImage* default: an — linkCard default: aus
    const ssDefault = TEXT_IMAGE_TYPES.includes(item.type) ? item.settings?.slideshow !== false : item.settings?.slideshow === true;
    const ssCheck = makeSwitch(
        dom.create({parent: ssWrap, tagName: 'input', type: 'checkbox', attr: ssDefault ? {checked: 'checked'} : {}}),
        lang.t('enableSlideshow'),
    );

    // ---------- Bildeffekt (nur bei linkCard): Hover-Effekt für die Bilder ----------
    const effectWrap = dom.create({parent: form, cssClassName: 'form-field linkcard-effect-settings' + (selectedType === 'linkCard' ? '' : ' hidden')});
    dom.create({parent: effectWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('imageEffect')});
    const effectIn = dom.create({
        parent: effectWrap, tagName: 'select', cssClassName: 'input input-sm',
    });
    [
        ['', 'imageEffectNone'],
        ['scale', 'imageEffectScale'],
        ['scaleCrop', 'imageEffectScaleCrop'],
        ['saturation', 'imageEffectSaturation'],
        ['blur', 'imageEffectBlur'],
    ].forEach(([value, labelKey]) => {
        dom.create({
            parent: effectIn, tagName: 'option',
            attr: {value, ...(item.settings?.imageEffect === value || (!item.settings?.imageEffect && value === '') ? {selected: 'selected'} : {})},
            text: lang.t(labelKey),
        });
    });
    effectIn.addEventListener('change', () => {
        item.settings = item.settings || {};
        item.settings.imageEffect = effectIn.value || undefined;
    });

    // ---------- Titelposition auf dem Bild (nur bei linkCard): 0 = oben, 100 = unten ----------
    const titlePosWrap = dom.create({parent: form, cssClassName: 'form-field linkcard-titlepos-settings' + (selectedType === 'linkCard' ? '' : ' hidden')});
    dom.create({parent: titlePosWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('titlePosition')});
    const titlePosRow = dom.create({parent: titlePosWrap, cssClassName: 'range-row'});
    const titlePosIn = dom.create({
        parent: titlePosRow, tagName: 'input', type: 'range', cssClassName: 'input-range',
        attr: {min: '0', max: '100', step: '1', value: String(item.settings?.titlePosition ?? 80)},
    });
    const titlePosVal = dom.create({parent: titlePosRow, tagName: 'span', cssClassName: 'range-value', text: String(item.settings?.titlePosition ?? 80)});
    titlePosIn.addEventListener('input', () => {
        titlePosVal.textContent = titlePosIn.value;
        item.settings = item.settings || {};
        item.settings.titlePosition = parseInt(titlePosIn.value, 10);
    });

    // ---------- Spalten-Eingabe (bei textImage* immer sichtbar – Mail hat keine Slideshow,
    // dort greift immer die Spaltenanzahl; default: left/right 2, bottom 3) ----------
    const tiDefaultCols = selectedType === 'textImageBottom' ? 3 : 2;
    const colsTiWrap = dom.create({parent: form, cssClassName: 'form-field textimage-cols-settings' + (TEXT_IMAGE_TYPES.includes(selectedType) ? '' : ' hidden')});
    dom.create({parent: colsTiWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('imageColumns')});
    const colsTiIn = dom.create({
        parent: colsTiWrap, tagName: 'input', type: 'number', cssClassName: 'input input-sm',
        attr: {min: '1', max: '6', step: '1', value: String(item.settings?.columns || tiDefaultCols)},
    });
    colsTiIn.addEventListener('input', () => {
        item.settings.columns = Math.max(1, Math.min(6, parseInt(colsTiIn.value, 10) || tiDefaultCols));
    });

    // ---------- Galerie-spezifische Einstellungen (nur bei Typ gallery) ----------
    const galWrap = dom.create({parent: form, cssClassName: 'form-field gallery-settings' + (selectedType === 'gallery' ? '' : ' hidden')});
    item.settings = item.settings || {};

    // Live-Update ins Editor-Grid feuern: mode = 'template' | 'normalize' | 'style'
    const fireGalleryUpdate = (mode = 'normalize') => {
        document.dispatchEvent(new CustomEvent('jule:gallerySettingsChanged', {detail: {item, mode}}));
    };

    // Spaltenzahl
    const colsWrap = dom.create({parent: galWrap, cssClassName: 'gallery-settings-row'});
    dom.create({parent: colsWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('galleryColumns')});
    const colsIn = dom.create({
        parent: colsWrap, tagName: 'input', type: 'number', cssClassName: 'input input-sm',
        attr: {min: '1', max: '8', step: '1', value: String(item.settings.columns || 3)},
    });
    colsIn.addEventListener('input', () => {
        const v = Math.max(1, Math.min(8, parseInt(colsIn.value, 10) || 3));
        item.settings.columns = v;
        fireGalleryUpdate('normalize'); // Spalten geändert → Zellen reparieren, Merges behalten
    });

    // Zeilenhöhe
    const rowWrap = dom.create({parent: galWrap, cssClassName: 'gallery-settings-row'});
    dom.create({parent: rowWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('galleryRowHeight')});
    const rowIn = dom.create({
        parent: rowWrap, tagName: 'input', type: 'number', cssClassName: 'input input-sm',
        attr: {min: '40', max: '800', step: '10', value: String(item.settings.rowHeight || 200)},
    });
    rowIn.addEventListener('input', () => {
        const v = Math.max(40, Math.min(800, parseInt(rowIn.value, 10) || 200));
        item.settings.rowHeight = v;
        fireGalleryUpdate('style'); // nur Höhe → Zellen unverändert
    });

    // Reset-Button: alle Bilder belegen wieder je ein eigenes Feld (equal, 1×1)
    const resetWrap = dom.create({parent: galWrap, cssClassName: 'gallery-settings-row gallery-reset-row'});
    textButton({
        parent: resetWrap, icon: 'refresh',
        text: lang.currentLanguage === 'en' ? 'Reset grid (1 field per image)' : 'Raster zurücksetzen (1 Feld pro Bild)',
        size: 'sm',
        onClick: () => {
            const cols = Math.max(1, Math.min(8, parseInt(colsIn.value, 10) || item.settings.columns || 3));
            item.settings.template = 'equal';
            item.cells = buildCells('equal', cols, (item.images || []).length);
            fireGalleryUpdate('template'); // Editor-Grid sofort neu aufbauen
        },
    });

    // Galerie-/Slideshow-Sektion ein-/ausblenden wenn Typ gewechselt wird
    const syncGalSection = () => {
        galWrap.classList.toggle('hidden', selectedType !== 'gallery');
        ssWrap.classList.toggle('hidden', !hasSlideshow());
        colsTiWrap.classList.toggle('hidden', !hasSlideshow() || ssCheck.checked);
        effectWrap.classList.toggle('hidden', selectedType !== 'linkCard');
        titlePosWrap.classList.toggle('hidden', selectedType !== 'linkCard');
    };
    // bestehende Typ-Buttons erweitern: nach Klick syncGalSection aufrufen
    typeGrid.querySelectorAll('.block-picker-item').forEach(b => {
        b.addEventListener('click', syncGalSection);
    });

    const formActions = dom.create({parent: footer, cssClassName: 'form-actions'});
    // Block (Kopie) in den aktiven Newsletter übertragen
    textButton({
        parent: formActions, icon: 'newsletter', text: lang.t('toActiveNewsletter'),
        onClick: async () => {
            const res = await ajax.copyItemToActiveNewsletter(item.id);
            if (res.status === 'success') {
                alert(lang.t('copiedToNewsletter'));
                close();
                onSaved?.(false);
            } else {
                alert(res.msg || lang.t('noActiveNewsletter'));
            }
        },
    });
    dom.create({
        parent: formActions, tagName: 'button', type: 'button', cssClassName: 'btn btn-primary', text: lang.t('save'),
        listeners: {click: () => form.requestSubmit()},
    });
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const typeChanged = selectedType !== item.type;
        item.title = titleIn.value;
        item.type = selectedType;
        item.visible = visCheck.checked;
        if (hasSlideshow()) {
            item.settings.slideshow = ssCheck.checked;
            // Spaltenanzahl bei textImage* immer speichern (auch bei Slideshow – für die Mail ohne Slideshow)
            if (TEXT_IMAGE_TYPES.includes(selectedType)) {
                item.settings.columns = Math.max(1, Math.min(6, parseInt(colsTiIn.value, 10) || (selectedType === 'textImageBottom' ? 3 : 2)));
            }
        }
        if (selectedType === 'linkCard') {
            item.settings.imageEffect = effectIn.value || undefined;
            item.settings.titlePosition = Math.max(0, Math.min(100, parseInt(titlePosIn.value, 10) || 80));
        }
        if (selectedType === 'gallery') {
            item.settings.columns = Math.max(1, Math.min(8, parseInt(colsIn.value, 10) || 3));
            item.settings.rowHeight = Math.max(40, Math.min(800, parseInt(rowIn.value, 10) || 200));
            if (!item.settings.template) item.settings.template = 'equal';
            // Zellen nur neu bauen, wenn noch keine vorhanden (Reset im Modal baut sofort neu)
            if (!Array.isArray(item.cells) || !item.cells.length) {
                item.cells = buildCells(item.settings.template || 'equal', item.settings.columns, (item.images || []).length);
            }
        }
        await ajax.saveItem(item);
        close();
        onSaved?.(typeChanged);
    });
};

// ---------- "+" Inserter ----------
const createInserter = ({onInsert, parent}) => {
    const inserter = dom.create({
        parent,
        cssClassName: 'block-inserter',
        attr: {contenteditable: 'false'},
    });
    const btn = dom.create({
        parent: inserter, tagName: 'button', type: 'button', cssClassName: 'add-btn inserter-btn',
        attr: {title: lang.t('addBlock')},
        listeners: {
            click: (e) => { e.preventDefault(); e.stopPropagation(); onInsert?.(e); },
        },
    });
    setIcon(btn, 'plus');
    return inserter;
};

// ---------- Block-Typ-Auswahl (Popup an der Mausposition, SVG-Icons mit Tooltip) ----------
// allowedTypes: schränkt die wählbaren Typen ein (z. B. in Spalten nur COLUMN_ALLOWED_TYPES)
export const openBlockPicker = ({x, y, onSelect, allowedTypes = null}) => {
    let types = window.jule?.blockTypes?.types || ['text', 'heading', 'gallery', 'columns', 'accordion', 'divider'];
    if (Array.isArray(allowedTypes) && allowedTypes.length) types = types.filter(t => allowedTypes.includes(t));
    const defs = window.jule?.blockTypes?.definitions || {};

    // Nahe am rechten/unteren Rand: in den Viewport clampen
    const pickerWidth = 260;
    const pickerHeight = 200;
    const px = Math.max(8, Math.min(x, window.innerWidth - pickerWidth - 8));
    const py = Math.max(8, Math.min(y, window.innerHeight - pickerHeight - 8));

    const picker = dom.create({
        parent: document.body,
        cssClassName: 'block-picker',
        attr: {contenteditable: 'false'},
        styles: {
            position: 'fixed',
            left: `${px}px`,
            top: `${py}px`,
            zIndex: 10000,
        },
    });
    const grid = dom.create({parent: picker, cssClassName: 'block-picker-grid'});
    types.forEach(type => {
        const def = defs[type] || {};
        const label = def.label?.[lang.currentLanguage] || def.label?.de || type;
        const icon = def.icon || type;
        const item = dom.create({
            parent: grid, tagName: 'button', cssClassName: 'block-picker-item',
            attr: {'data-type': type, title: label},
            listeners: {
                click: (e) => { e.preventDefault(); e.stopPropagation(); picker.remove(); onSelect(type); },
            },
        });
        // Icon als SVG-Datei inline (Styleguide: icons.js), damit currentColor greift
        const ic = dom.create({parent: item, cssClassName: 'picker-icon', attr: {'aria-hidden': 'true'}});
        setIcon(ic, icon);
        dom.create({parent: item, tagName: 'span', cssClassName: 'picker-label', text: label});
    });
    // Klick außerhalb schließt
    setTimeout(() => {
        const close = (e) => {
            if (!picker.contains(e.target)) {
                picker.remove();
                document.removeEventListener('click', close);
            }
        };
        document.addEventListener('click', close);
    }, 0);
    return picker;
};

// ---------- Einzelner Block rendern (Editor) ----------
// overrides (z. B. Newsletter-Modal): onRemove, onDuplicate, onDragStart, onSettings, onDrop(dragID, targetIndex)
// Text eines contenteditable-Felds auslesen – ohne die lang-tools (Badges/Translate-Button),
// sonst landet deren Text (z. B. "en\nnl") via innerText im gespeicherten Content.
const textWithoutTools = (el) => {
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.lang-tools').forEach(t => t.remove());
    return clone.innerText;
};

// ---------- Sprach-Tools: Übersetzen-Button + Sprach-Badges an jedem Textfeld ----------
// Badge pro aktiver Sprache (grün = <field>_<lang> existiert, rot = fehlt), Klick öffnet das
// Übersetzen-Modal für diese Sprache. Button oben rechts öffnet das Modal allgemein.
let editorSettingsCache = null;
const loadEditorSettings = () => editorSettingsCache || (editorSettingsCache = ajax.loadSettings().then(r => r.payload || {}).catch(() => ({})));

const attachLangTools = (container, item) => {
    container.querySelectorAll('[contenteditable="true"]').forEach(el => {
        if (el.dataset.langTools) return;
        el.dataset.langTools = '1';
        const field = el.dataset.field || (el.tagName === 'H3' || el.classList.contains('block-title-editable') || el.classList.contains('block-heading-editable') ? 'title' : 'content');
        el.classList.add('lang-host');

        // Placeholder-Sichtbarkeit: :empty greift nicht, weil .lang-tools als Kind
        // eingefügt wird. Stattdessen .is-empty togglen (Text ohne lang-tools prüfen).
        const updateEmptyState = () => {
            el.classList.toggle('is-empty', !textWithoutTools(el).trim());
        };
        updateEmptyState();
        el.addEventListener('input', updateEmptyState);
        el.addEventListener('blur', updateEmptyState);

        const tools = dom.create({parent: el, cssClassName: 'lang-tools', attr: {contenteditable: 'false'}});
        const badges = dom.create({parent: tools, cssClassName: 'lang-badges'});
        const refreshBadges = async () => {
            const s = await loadEditorSettings();
            const langs = Array.isArray(s.languages) ? s.languages : ['de'];
            const def = s.defaultLanguage || 'de';
            dom.clear(badges);
            for (const code of langs.filter(l => l !== def)) {
                const has = !!String(item[`${field}_${code}`] || '').trim();
                dom.create({
                    parent: badges, tagName: 'button', type: 'button',
                    cssClassName: 'lang-badge ' + (has ? 'ok' : 'missing'),
                    text: code, attr: {title: `${lang.t('translation')} (${code})`},
                    listeners: {click: () => openLangModal({item, field, langCode: code, onSaved, onChanged})},
                });
            }
        };
        refreshBadges();
        // Rahmen des Blocks: rot während Änderung im Modal, gelb während Speichern
        const onChanged = () => { container.classList.add('editing'); container.classList.remove('saving'); };
        const onSaved = () => {
            refreshBadges();
            container.classList.add('saving');
            container.classList.remove('editing');
            setTimeout(() => container.classList.remove('saving'), 600);
        };
        iconButton({
            parent: tools, icon: 'translate', variant: 'overlay', title: lang.t('translateTitle'),
            onClick: () => openLangModal({item, field, onSaved, onChanged}),
        });
    });
};

export const renderBlock = ({item, lang: blockLang, pageID, parentItemID = null, index, onChanged, parent, overrides = {}, colIndex = null, onInsertAfter = null, insertBefore = null}) => {
    const container = dom.create({
        parent,
        cssClassName: `block-editor block-type-${item.type || 'text'}`,
        attr: {'data-block-id': item.id, 'data-block-type': item.type || 'text'},
    });

    // Falls eine konkrete Einfüge-Position gewünscht ist (z. B. beim Einfügen an Index i),
    // Container dorthin verschieben, bevor der Trailing-Inserter angebangt wird.
    if (insertBefore && insertBefore.parentNode === parent) {
        parent.insertBefore(container, insertBefore);
    }

    const saver = makeSaver(container, () => item);

    // Aktuellen Index dieses Blocks in der Datenliste ermitteln.
    // Seite: Blöcke sind direkte Geschwister in .page-blocks.
    // Spalten/Akkordeon: Block liegt in einem Wrapper (.column-child-wrap / .accordion-item),
    // dann zählt die Position des Wrappers unter seinen Geschwistern.
    // Wird bei Klick auf den Inserter dynamisch berechnet – robust gegen
    // zwischenzeitliche Einfüge-/Löschoperationen.
    const currentIndex = () => {
        const parentEl = container.parentNode;
        if (!parentEl) return index;

        // Fall 1: Direkte Block-Geschwister (Seite-Ebene)
        const directBlocks = [...parentEl.querySelectorAll(':scope > .block-editor')];
        const directIdx = directBlocks.indexOf(container);
        if (directIdx >= 0 && directBlocks.length > 1) return directIdx;
        if (directIdx === 0 && directBlocks.length === 1 && !container.closest('.column-child-wrap, .accordion-item')) return 0;

        // Fall 2: Block in Wrapper (Spalte/Akkordeon) – Position des Wrappers zählen
        const wrap = container.closest('.column-child-wrap, .accordion-item');
        if (wrap && wrap.parentNode) {
            const wraps = [...wrap.parentNode.children].filter(
                el => el.classList.contains('column-child-wrap') || el.classList.contains('accordion-item')
            );
            const wrapIdx = wraps.indexOf(wrap);
            if (wrapIdx >= 0) return wrapIdx;
        }

        return directIdx >= 0 ? directIdx : index;
    };

    const onRemove = overrides.onRemove || (async () => {
        if (!confirm(`${lang.t('removeBlock')}?`)) return;
        await ajax.removeItem(item.id);
        const wrap = container.parentNode;
        container._trailingInserter?.remove();
        container.remove();
        // Leeren Wrapper mit entfernen (Spalten/Akkordeon) – sonst bleiben leere Hüllen zurück
        if (wrap && wrap.classList &&
            (wrap.classList.contains('column-child-wrap') || wrap.classList.contains('accordion-item')) &&
            wrap.children.length === 0) {
            wrap.remove();
        }
        onChanged?.();
    });
    const onDuplicate = overrides.onDuplicate || (async () => {
        const copy = await ajax.duplicateItem(item.id);
        if (copy.payload) {
            // Duplikat direkt nach diesem Block einfügen (vor dessen Trailing-Inserter)
            const newEl = renderBlock({
                item: copy.payload, lang: blockLang, pageID, parentItemID,
                index: currentIndex() + 1, onChanged, overrides, colIndex, onInsertAfter,
                insertBefore: container._trailingInserter || null,
            });
            if (!container._trailingInserter) container.after(newEl);
            onChanged?.();
        }
    });
    const onDragStart = overrides.onDragStart || ((e) => {
        e.dataTransfer.setData('text/block-id', item.id);
        e.dataTransfer.effectAllowed = 'move';
        container.classList.add('dragging');
    });

    createBlockToolbar({
        blockEl: container, item, onRemove, onDuplicate, onDragStart,
        onSettings: overrides.onSettings || (() => openBlockSettings({
            item, blockEl: container,
            // In Spalten (colIndex gesetzt): nur erlaubte Kind-Typen wählbar
            allowedTypes: colIndex !== null ? (window.jule?.blockTypes?.columnAllowedTypes || null) : null,
            onSaved: (typeChanged) => { if (typeChanged) location.reload(); else onChanged?.(); },
        })),
    });

    // Block-Inhalt je nach Typ
    const content = dom.create({parent: container, cssClassName: 'block-content'});
    renderBlockContent({item, content, saver, lang: blockLang, pageID, onChanged});
    attachLangTools(container, item);

    // Drag-Events: Container ist Drop-Ziel (vor/hinter sich), Quelle ist der Handle-Button
    container.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes('text/block-id')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = container.getBoundingClientRect();
        const before = (e.clientY - rect.top) < rect.height / 2;
        container.classList.toggle('drop-before', before);
        container.classList.toggle('drop-after', !before);
    });
    container.addEventListener('dragleave', () => container.classList.remove('drop-before', 'drop-after'));
    container.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();   // Bubbling stoppen: Container/Spalte darf nicht zusätzlich handeln
        const rect = container.getBoundingClientRect();
        const after = (e.clientY - rect.top) >= rect.height / 2;
        container.classList.remove('drop-before', 'drop-after');
        const dragID = e.dataTransfer.getData('text/block-id');
        if (!dragID || dragID === item.id) return;
        const parentEl = container.parentNode;
        const blocks = [...parentEl.querySelectorAll(':scope > .block-editor')];
        const dragEl = blocks.find(b => b.dataset.blockId === dragID);
        if (!dragEl) return;
        const dragInserter = dragEl._trailingInserter;
        // Ziel-Index in der Blockliste (ohne Inserter)
        let targetIndex = blocks.indexOf(container) + (after ? 1 : 0);
        const dragIdx = blocks.indexOf(dragEl);
        if (dragIdx >= 0 && dragIdx < targetIndex) targetIndex--;
        // DOM sofort verschieben (responsiv), dann serverseitig speichern.
        // Block und sein Trailing-Inserter werden als Einheit verschoben.
        if (after) {
            const ref = container._trailingInserter
                ? container._trailingInserter.nextSibling
                : container.nextSibling;
            parentEl.insertBefore(dragEl, ref);
            if (dragInserter) parentEl.insertBefore(dragInserter, ref);
        } else {
            parentEl.insertBefore(dragEl, container);
            if (dragInserter) parentEl.insertBefore(dragInserter, container);
        }
        if (overrides.onDrop) await overrides.onDrop(dragID, targetIndex);
        else await ajax.moveItem({
            itemID: dragID,
            targetPageID: pageID,
            targetIndex,
            targetParentItemID: parentItemID,
            targetColIndex: colIndex ?? undefined,
        });
        onChanged?.();
    });
    container.addEventListener('dragend', () => container.classList.remove('dragging'));

    // Eigener Trailing-Inserter: Jeder Block rendert sein eigenes "danach einfügen"-Symbol.
    // Der Einfüge-Index wird bei Klick dynamisch aus der DOM-Position ermittelt.
    // Beim Entfernen/Duplizieren/Verschieben wird der Inserter automatisch mittreated.
    if (onInsertAfter) {
        const inserter = createInserter({
            parent: container.parentNode,
            onInsert: (e) => onInsertAfter(e, currentIndex() + 1),
        });
        container.after(inserter);
        container._trailingInserter = inserter;
    }

    return container;
};

// ---------- Block-Inhalt je Typ ----------
const renderBlockContent = ({item, content, saver, lang: blockLang, pageID, onChanged}) => {
    const type = item.type || 'text';

    switch (type) {
        case 'heading': {
            const level = item.settings?.level || 2;
            const h = dom.create({
                parent: content, tagName: `h${Math.min(6, Math.max(1, level))}`,
                cssClassName: 'block-heading-editable', content: renderMD(item.title || item.content || ''),
                attr: {contenteditable: 'true', 'data-field': 'content', 'data-placeholder': lang.t('placeholderHeading')},
            });
            h.addEventListener('input', () => { item.content = textWithoutTools(h); item.title = textWithoutTools(h); saver(); });
            break;
        }
        case 'contactForm': {
            if (item.title) {
                const t = dom.create({
                    parent: content, tagName: 'h3', cssClassName: 'block-title-editable',
                    content: renderMD(item.title || ""), attr: {contenteditable: 'true', 'data-field': 'title', 'data-placeholder': lang.t('placeholderTitle')},
                });
                t.addEventListener('input', () => { item.title = textWithoutTools(t); saver(); });
            }
            const c = dom.create({
                parent: content, cssClassName: 'block-text-editable content-md',
                content: renderMD(item.content || ''), attr: {contenteditable: 'true', 'data-field': 'content', 'data-placeholder': lang.t('placeholderText')},
            });
            c.addEventListener('input', () => { item.content = textWithoutTools(c); saver(); });
            // Formular-Vorschau (nicht funktional im Editor)
            const formPrev = dom.create({parent: content, cssClassName: 'contact-form contact-form-preview', attr: {contenteditable: 'false'}});
            dom.create({parent: formPrev, tagName: 'input', type: 'text', attr: {placeholder: lang.t('contactNamePh'), disabled: 'disabled'}});
            dom.create({parent: formPrev, tagName: 'input', type: 'email', attr: {placeholder: lang.t('contactMailPh'), disabled: 'disabled'}});
            dom.create({parent: formPrev, tagName: 'p', cssClassName: 'form-error', attr: {'data-error-for': 'email'}});
            dom.create({parent: formPrev, tagName: 'textarea', attr: {placeholder: lang.t('contactMessagePh'), disabled: 'disabled', rows: '4'}});
            dom.create({parent: formPrev, tagName: 'button', type: 'button', text: lang.t('contactSend'), attr: {disabled: 'disabled'}});
            break;
        }
        case 'text': {
            if (item.title) {
                const t = dom.create({
                    parent: content, tagName: 'h3', cssClassName: 'block-title-editable',
                    content: renderMD(item.title || ""), attr: {contenteditable: 'true', 'data-field': 'title', 'data-placeholder': lang.t('placeholderTitle')},
                });
                t.addEventListener('input', () => { item.title = textWithoutTools(t); saver(); });
            }
            const c = dom.create({
                parent: content, cssClassName: 'block-text-editable content-md',
                content: renderMD(item.content || ''), attr: {contenteditable: 'true', 'data-field': 'content', 'data-placeholder': lang.t('placeholderText')},
            });
            c.addEventListener('input', () => { item.content = textWithoutTools(c); saver(); });
            break;
        }
        case 'divider': {
            dom.create({parent: content, tagName: 'hr', cssClassName: 'block-divider-preview'});
            break;
        }
        case 'image': // Legacy-Alias: als Galerie mit einem Bild rendern
        case 'slideshow': // Fallback für bestehende Items (Block-Typ entfernt)
        {
            const title = dom.create({
                parent: content, tagName: 'h3', cssClassName: 'block-title-editable',
                content: renderMD(item.title || lang.t('title')), attr: {contenteditable: 'true', 'data-field': 'title', 'data-placeholder': lang.t('placeholderTitle')},
            });
            title.addEventListener('input', () => { item.title = textWithoutTools(title); saver(); });
            const mediaArea = dom.create({parent: content, cssClassName: 'block-media-area', attr: {'data-field': 'images'}});
            setupMediaArea(mediaArea, item, saver);
            break;
        }
        case 'gallery': {
            const title = dom.create({
                parent: content, tagName: 'h3', cssClassName: 'block-title-editable',
                content: renderMD(item.title || lang.t('gallery')), attr: {contenteditable: 'true', 'data-field': 'title', 'data-placeholder': lang.t('placeholderTitle')},
            });
            title.addEventListener('input', () => { item.title = textWithoutTools(title); saver(); });
            renderGalleryEditor({parent: content, item, saver, lang: blockLang});
            break;
        }
        case 'textImageLeft':
        case 'textImageRight':
        case 'textImageBottom': {
            const pos = type.replace('textImage', '').toLowerCase();
            const wrap = dom.create({parent: content, cssClassName: `text-image-wrap text-image-${pos}`});
            const mediaArea = dom.create({parent: wrap, cssClassName: 'text-image-media'});
            setupMediaArea(mediaArea, item, saver);
            const textWrap = dom.create({parent: wrap, cssClassName: 'text-image-text'});
            const t = dom.create({
                parent: textWrap, tagName: 'h3', cssClassName: 'block-title-editable',
                content: renderMD(item.title || ""),
                attr: {contenteditable: 'true', 'data-field': 'title', 'data-placeholder': lang.t('placeholderTitle')},
            });
            t.addEventListener('input', () => { item.title = textWithoutTools(t); saver(); });
            const c = dom.create({
                parent: textWrap, cssClassName: 'block-text-editable content-md',
                content: renderMD(item.content || ''),
                attr: {contenteditable: 'true', 'data-field': 'content', 'data-placeholder': lang.t('placeholderText')},
            });
            c.addEventListener('input', () => { item.content = textWithoutTools(c); saver(); });
            break;
        }
        case 'linkCard': {
            // Editor: wie bisher – Titel UNTER dem Medien-Bereich (kein Overlay).
            // Das Overlay mit Titelposition gibt es nur im Frontend (render.js).
            const effectCls = item.settings?.imageEffect ? ` link-card-effect-${item.settings.imageEffect}` : '';
            const wrap = dom.create({parent: content, cssClassName: `link-card-editor${effectCls}`});
            // Link-URL-Feld
            const urlWrap = dom.create({parent: wrap, cssClassName: 'link-card-url-row'});
            const urlIcon = dom.create({parent: urlWrap, cssClassName: 'link-card-url-icon', attr: {'aria-hidden': 'true'}});
            setIcon(urlIcon, 'linkCard');
            const urlIn = makeClearable(dom.create({
                parent: urlWrap, tagName: 'input', type: 'text', cssClassName: 'input link-card-url-input',
                attr: {value: item.linkUrl || '', placeholder: lang.t('placeholderLinkUrl'), 'data-field': 'linkUrl'},
            }));
            urlIn.addEventListener('input', () => { item.linkUrl = urlIn.value; saver(); });
            // Medien-Bereich
            const mediaArea = dom.create({parent: wrap, cssClassName: 'link-card-media'});
            setupMediaArea(mediaArea, item, saver);
            // Titel unter dem Medien-Bereich (wie bisher)
            const t = dom.create({
                parent: wrap, tagName: 'h3', cssClassName: 'block-title-editable',
                content: renderMD(item.title || ''), attr: {contenteditable: 'true', 'data-field': 'title', 'data-placeholder': lang.t('placeholderTitle')},
            });
            t.addEventListener('input', () => { item.title = textWithoutTools(t); saver(); });
            break;
        }
        case 'columns': {
            const count = 2;   // fest zwei Spalten nebeneinander
            const title = dom.create({parent: content, tagName: 'h3', cssClassName: 'block-title-editable', content: renderMD(item.title || lang.t('columns')), attr: {contenteditable: 'true', 'data-field': 'title', 'data-placeholder': lang.t('placeholderTitle')}});
            title.addEventListener('input', () => { item.title = textWithoutTools(title); saver(); });
            const row = dom.create({parent: content, cssClassName: 'columns-row', styles: {'--cols': count}});
            // cols-Struktur sicherstellen (Legacy: flache children round-robin auf Spalten verteilen)
            if (!Array.isArray(item.cols)) {
                item.cols = Array.from({length: count}, () => []);
                (item.children || []).forEach((cid, i) => item.cols[i % count].push(cid));
                item.children = [];
            }
            while (item.cols.length < count) item.cols.push([]);
            item.cols = item.cols.slice(0, count);
            // Jede Spalte: eigene Kinder + Plus-Button + Drop-Zone (hineinziehen)
            item.cols.forEach((colIDs, ci) => {
                const col = dom.create({parent: row, cssClassName: 'column-cell', attr: {'data-col-index': ci}});
                col.addEventListener('dragover', (e) => {
                    if (!e.dataTransfer.types.includes('text/block-id')) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    col.classList.add('drop-into');
                });
                col.addEventListener('dragleave', () => col.classList.remove('drop-into'));
                col.addEventListener('drop', async (e) => {
                    if (!e.dataTransfer.types.includes('text/block-id')) return;
                    if (e.target.closest('.block-editor')) return;   // Kind-Block hat selbst gehandelt (stopPropagation)
                    e.preventDefault();
                    e.stopPropagation();
                    col.classList.remove('drop-into');
                    const dragID = e.dataTransfer.getData('text/block-id');
                    if (!dragID || dragID === item.id) return;
                    try {
                        await ajax.moveItem({
                            itemID: dragID, targetParentItemID: item.id, targetColIndex: ci,
                            targetIndex: (item.cols[ci] || []).length, targetPageID: pageID,
                        });
                    } catch (err) {
                        console.error('Drop in Spalte fehlgeschlagen:', err);
                        if (window.juleError) window.juleError('DnD: ' + (err?.message || err));
                    }
                    onChanged?.();
                });

                // Zentraler Insert-Handler für diese Spalte.
                // Wird vom spalten-eigenen Erst-Inserter und von den Block-eigenen
                // Trailing-Insertern aufgerufen. Der Index kommt dynamisch vom Inserter.
                const handleColumnInsert = (e, insertIndex) => openBlockPicker({
                    x: e.clientX, y: e.clientY,
                    allowedTypes: window.jule?.blockTypes?.columnAllowedTypes || null,
                    onSelect: async (newType) => {
                        const created = await ajax.createItem({
                            pageID, type: newType, parentItemID: item.id, colIndex: ci, index: insertIndex,
                        });
                        if (created.payload) {
                            item.cols[ci] = item.cols[ci] || [];
                            item.cols[ci].splice(insertIndex, 0, created.payload.id);
                            saver();
                            // Referenzknoten: vorhandenen Block an Position insertIndex suchen
                            const existingWraps = [...col.querySelectorAll(':scope > .column-child-wrap')];
                            const refWrap = insertIndex < existingWraps.length ? existingWraps[insertIndex] : null;
                            const wrap = dom.create({parent: col, cssClassName: 'column-child-wrap'});
                            if (refWrap) col.insertBefore(wrap, refWrap);
                            renderBlock({
                                item: created.payload, lang: blockLang, pageID,
                                parentItemID: item.id, colIndex: ci, index: insertIndex,
                                onChanged, parent: wrap, onInsertAfter: handleColumnInsert,
                            });
                            onChanged?.();
                        }
                    },
                });

                // Inserter VOR dem ersten Kind (leere Spalte = nur dieser Plus-Button)
                createInserter({parent: col, onInsert: (e) => handleColumnInsert(e, 0)});
                (colIDs || []).forEach((childID, i) => {
                    // Wrapper synchron anlegen → DOM-Reihenfolge bleibt korrekt,
                    // auch wenn der Inhalt asynchron nachlädt.
                    const childWrap = dom.create({parent: col, cssClassName: 'column-child-wrap'});
                    ajax.loadContent(childID).then(res => {
                        if (res.payload) renderBlock({
                            item: res.payload, lang: blockLang, pageID,
                            parentItemID: item.id, colIndex: ci, index: i, onChanged,
                            parent: childWrap, onInsertAfter: handleColumnInsert,
                        });
                    });
                });
            });
            break;
        }
        case 'accordion': {
            const title = dom.create({parent: content, tagName: 'h3', cssClassName: 'block-title-editable', content: renderMD(item.title || lang.t('accordion')), attr: {contenteditable: 'true', 'data-field': 'title', 'data-placeholder': lang.t('placeholderTitle')}});
            title.addEventListener('input', () => { item.title = textWithoutTools(title); saver(); });
            const list = dom.create({parent: content, cssClassName: 'accordion-list'});
            const kids = item.children || [];
            // Zentraler Insert-Handler für das Akkordeon.
            // Wird vom akkordeon-eigenen Erst-Inserter und von den Block-eigenen
            // Trailing-Insertern aufgerufen. Der Index kommt dynamisch vom Inserter.
            const handleAccordionInsert = (e, insertIndex) => openBlockPicker({
                x: e.clientX, y: e.clientY,
                onSelect: async (newType) => {
                    const created = await ajax.createItem({pageID, type: newType, parentItemID: item.id, index: insertIndex});
                    if (created.payload) {
                        item.children = item.children || [];
                        item.children.splice(insertIndex, 0, created.payload.id);
                        saver();
                        // Referenzknoten: vorhandenes Akkordeon-Item an Position insertIndex
                        const existing = [...list.querySelectorAll(':scope > .accordion-item')];
                        const refNode = insertIndex < existing.length ? existing[insertIndex] : null;
                        const accItem = dom.create({parent: list, cssClassName: 'accordion-item', attr: {'data-child-id': created.payload.id}});
                        if (refNode) list.insertBefore(accItem, refNode);
                        renderBlock({
                            item: created.payload, lang: blockLang, pageID,
                            parentItemID: item.id, index: insertIndex, onChanged,
                            parent: accItem, onInsertAfter: handleAccordionInsert,
                        });
                        onChanged?.();
                    }
                },
            });
            // Plus-Button VOR dem ersten Element (leeres Akkordeon = nur Plus)
            createInserter({parent: list, onInsert: (e) => handleAccordionInsert(e, 0)});
            kids.forEach((childID, i) => {
                const accItem = dom.create({parent: list, cssClassName: 'accordion-item', attr: {'data-child-id': childID}});
                ajax.loadContent(childID).then(res => {
                    if (res.payload) renderBlock({
                        item: res.payload, lang: blockLang, pageID, parentItemID: item.id,
                        index: i, onChanged, parent: accItem, onInsertAfter: handleAccordionInsert,
                    });
                });
            });
            break;
        }
        default: {
            const c = dom.create({
                parent: content, cssClassName: 'block-text-editable content-md',
                content: renderMD(item.content || ''), attr: {contenteditable: 'true', 'data-field': 'content', 'data-placeholder': lang.t('placeholderText')},
            });
            c.addEventListener('input', () => { item.content = textWithoutTools(c); saver(); });
        }
    }
};

// ---------- Medien-Bereich im Block: Thumbs (DnD + X) oben, Buttons unten ----------
const setupMediaArea = (mediaArea, item, saver) => {
    dom.clear(mediaArea);
    mediaArea.classList.add('media-area-block');

    // Zeile mit den Thumbs
    const thumbsRow = dom.create({parent: mediaArea, cssClassName: 'media-thumbs-row'});
    // Zeile mit den Buttons (immer unter den Bildern)
    const buttonsRow = dom.create({parent: mediaArea, cssClassName: 'media-buttons-row'});

    const renderThumbs = () => {
        dom.clear(thumbsRow);
        const ids = item.images || [];
        if (!ids.length) {
            dom.create({parent: thumbsRow, cssClassName: 'media-empty', text: `${lang.t('images')}: ${lang.t('noResults')}`});
            return;
        }
        ids.forEach((id, idx) => {
            const wrap = dom.create({
                parent: thumbsRow, cssClassName: 'block-thumb-wrap card-thumb-wrap overlay-host',
                attr: {draggable: 'true', 'data-media-id': id, 'data-index': idx},
            });
            const meta = mediaMetaCache.get(id);
            mediaThumb({parent: wrap, m: meta || {id, filename: `${id}_350`, resized: [{filename: `${id}_350`}]}, cls: 'block-thumb', imgCls: 'block-thumb'});
            // Entfernen-Icon oben rechts im Bild (Styleguide: .overlay-actions + icon-btn-overlay)
            const thumbActions = dom.create({parent: wrap, cssClassName: 'overlay-actions', attr: {contenteditable: 'false'}});
            iconButton({
                parent: thumbActions, icon: 'close', variant: 'overlay danger',
                title: lang.t('removeBlock') || 'Entfernen',
                onClick: () => {
                    item.images = (item.images || []).filter(x => x !== id);
                    saver();
                    renderThumbs();
                },
            });

            // ---------- DnD: Reihenfolge ändern ----------
            wrap.addEventListener('dragstart', (e) => {
                e.dataTransfer.setData('text/media-thumb-id', id);
                e.dataTransfer.effectAllowed = 'move';
                wrap.classList.add('dragging');
            });
            wrap.addEventListener('dragend', () => wrap.classList.remove('dragging', 'drop-left', 'drop-right'));
            wrap.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const rect = wrap.getBoundingClientRect();
                const x = (e.clientX - rect.left) / rect.width;
                wrap.classList.toggle('drop-left', x < 0.5);
                wrap.classList.toggle('drop-right', x >= 0.5);
            });
            wrap.addEventListener('dragleave', () => wrap.classList.remove('drop-left', 'drop-right'));
            wrap.addEventListener('drop', (e) => {
                e.preventDefault();
                wrap.classList.remove('drop-left', 'drop-right');
                const dragID = e.dataTransfer.getData('text/media-thumb-id');
                if (!dragID || dragID === id) return;
                const rect = wrap.getBoundingClientRect();
                const x = (e.clientX - rect.left) / rect.width;
                const arr = item.images || [];
                const fromIdx = arr.indexOf(dragID);
                let toIdx = arr.indexOf(id);
                if (fromIdx < 0 || toIdx < 0) return;
                arr.splice(fromIdx, 1);
                if (x >= 0.5) toIdx = arr.indexOf(id) + 1;
                else toIdx = arr.indexOf(id);
                arr.splice(toIdx, 0, dragID);
                item.images = arr;
                saver();
                renderThumbs();
            });
        });
    };

    // ---------- Buttons: + Bilder, Hochladen (immer unter den Thumbs) ----------
    textButton({
        parent: buttonsRow, icon: 'plus', text: lang.t('images'), size: 'sm', extraCls: 'media-add-btn',
        onClick: () => openMediaPicker({item, saver, renderThumbs, append: true}),
    });
    textButton({
        parent: buttonsRow, icon: 'upload', text: lang.t('upload'), size: 'sm', extraCls: 'media-add-btn media-upload-btn',
        attr: {title: lang.t('upload')},
        onClick: async () => {
            const {openFileSelect, openUploadModal} = await import('./upload.js');
            const files = await openFileSelect({accept: 'image/*,video/*', multiple: true});
            if (!files.length) return;
            openUploadModal({
                files,
                onDone: (ids) => {
                    invalidateMediaMeta();   // neue Medien (auch Videos) im Meta-Cache
                    item.images = item.images || [];
                    item.images.push(...ids);
                    saver();
                    renderThumbs();
                },
            });
        },
    });

    renderThumbs();
    return renderThumbs;
};

// ---------- Galerie-Editor: editierbares CSS-Grid mit Merge (Strg+Klick) ----------
const renderGalleryEditor = ({parent, item, saver, lang: blockLang}) => {
    item.settings = item.settings || {};

    const wrap = dom.create({parent, cssClassName: 'gallery-editor', attr: {contenteditable: 'false'}});
    const grid = dom.create({
        parent: wrap, cssClassName: 'gallery-grid gallery-grid-editor',
    });

    // Grid-Style aus settings setzen (wird bei Live-Änderung aktualisiert).
    // columns ist KEINE const: bei Spalten-Wechsel (Settings-Modal) muss der Wert
    // mitlaufen, sonst arbeiten Merge/Split/Drop danach mit der alten Spaltenzahl.
    const applyGridStyle = () => {
        const cols = Math.max(1, parseInt(item.settings.columns, 10) || 3);
        const rh = Math.max(40, parseInt(item.settings.rowHeight, 10) || 200);
        grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        grid.style.gridAutoRows = `${rh}px`;
        return cols;
    };
    let columns = applyGridStyle();
    const imageCount = (item.images || []).length;

    // Zellen: gespeichert → normalisieren (sauberes Raster), sonst aus Template bauen
    if (!Array.isArray(item.cells) || !item.cells.length) {
        item.cells = buildCells(item.settings.template || item.settings.layout || 'equal', columns, imageCount);
    } else {
        item.cells = normalizeCells(item.cells, columns, imageCount);
    }

    let selectedCellIndex = null; // Index in item.cells der markierten Zelle (auch leere Zellen)

    const rerenderSelection = () => {
        grid.querySelectorAll('.gallery-cell-editor').forEach(el => {
            const idx = el.dataset.cellIndex === '' ? null : Number(el.dataset.cellIndex);
            el.classList.toggle('selected', idx !== null && idx === selectedCellIndex);
        });
    };

    const rerender = () => {
        columns = applyGridStyle();
        dom.clear(grid);
        selectedCellIndex = null;
        (item.cells || []).forEach((cell, cellIndex) => {
            const isEmpty = cell.imageIndex === null || cell.imageIndex === undefined;
            const mediaID = isEmpty ? null : (item.images || [])[cell.imageIndex];
            const cellEl = dom.create({
                parent: grid, cssClassName: 'gallery-cell gallery-cell-editor' + (isEmpty ? ' is-empty' : ''),
                styles: {
                    'grid-column': `${cell.col + 1} / span ${cell.colSpan}`,
                    'grid-row': `${cell.row + 1} / span ${cell.rowSpan}`,
                },
                attr: {'data-image-index': isEmpty ? '' : cell.imageIndex, 'data-cell-index': cellIndex, draggable: mediaID ? 'true' : 'false'},
            });
            if (mediaID) {
                const meta = mediaMetaCache.get(mediaID);
                mediaThumb({
                    parent: cellEl, m: meta || {id: mediaID, filename: `${mediaID}_350`, resized: [{filename: `${mediaID}_350`}]},
                    imgCls: 'gallery-cell-img',
                });
            } else {
                dom.create({parent: cellEl, cssClassName: 'gallery-cell-empty', text: '+'});
            }
            // Span-Badge bei gemergten Zellen
            if (cell.colSpan > 1 || cell.rowSpan > 1) {
                dom.create({
                    parent: cellEl, cssClassName: 'gallery-cell-span-badge',
                    text: `${cell.colSpan}×${cell.rowSpan}`,
                });
            }

            // ---------- Overlay-Actions: Split + Entfernen + Bild einfügen ----------
            // Belegte Zelle: Split (bei Merge) + Bild entfernen.
            // Leere Zelle: Bild einfügen (+) + Zelle entfernen (X).
            const actions = dom.create({parent: cellEl, cssClassName: 'overlay-actions gallery-cell-actions', attr: {contenteditable: 'false'}});
            if (mediaID) {
                const canSplit = cell.colSpan > 1 || cell.rowSpan > 1;
                iconButton({
                    parent: actions, icon: 'split', variant: 'overlay' + (canSplit ? '' : ' disabled'),
                    title: lang.t('galleryUnmerge') || 'Verbindung aufheben',
                    onClick: () => {
                        if (!canSplit) return;
                        item.cells = normalizeCells(splitCell(item.cells, cellIndex, columns), columns, (item.images || []).length);
                        saver();
                        rerender();
                    },
                });
                iconButton({
                    parent: actions, icon: 'close', variant: 'overlay danger',
                    title: lang.t('galleryRemoveImage') || 'Bild entfernen',
                    onClick: () => {
                        // Zelle wird LEER (null), nicht entfernt — Bild kann per Drag ersetzt werden
                        const removedIdx = cell.imageIndex;
                        item.images = (item.images || []).filter((_, i) => i !== removedIdx);
                        item.cells = (item.cells || [])
                            .map(c => ({...c, imageIndex: c.imageIndex === removedIdx ? null : (c.imageIndex > removedIdx ? c.imageIndex - 1 : c.imageIndex)}));
                        item.cells = normalizeCells(item.cells, columns, item.images.length);
                        saver();
                        rerender();
                    },
                });
            } else {
                // Leere Zelle: Bild einfügen (öffnet Media-Picker im Single-Modus)
                iconButton({
                    parent: actions, icon: 'plus', variant: 'overlay',
                    title: lang.t('galleryAddImageToCell') || 'Bild in diese Zelle einfügen',
                    onClick: () => {
                        openMediaPicker({
                            item, saver, single: true,
                            onPickSingle: (mediaID) => {
                                item.images = item.images || [];
                                item.images.push(mediaID);
                                cell.imageIndex = item.images.length - 1;
                                item.cells = normalizeCells(item.cells, columns, item.images.length);
                                saver();
                                rerender();
                            },
                        });
                    },
                });
                // Leere Zelle: neues Bild hochladen und direkt einfügen
                iconButton({
                    parent: actions, icon: 'upload', variant: 'overlay',
                    title: lang.t('galleryUploadToCell') || 'Bild hochladen und in diese Zelle einfügen',
                    onClick: async () => {
                        const {openFileSelect, openUploadModal} = await import('./upload.js');
                        const files = await openFileSelect({accept: 'image/*', multiple: false});
                        if (!files.length) return;
                        openUploadModal({
                            files,
                            onDone: (ids) => {
                                if (!ids.length) return;
                                item.images = item.images || [];
                                item.images.push(...ids);
                                cell.imageIndex = item.images.length - ids.length; // erstes neue Bild
                                item.cells = normalizeCells(item.cells, columns, item.images.length);
                                saver();
                                rerender();
                            },
                        });
                    },
                });
                // Leere Zelle komplett entfernen
                iconButton({
                    parent: actions, icon: 'close', variant: 'overlay danger',
                    title: lang.t('galleryRemoveCell') || 'Zelle entfernen',
                    onClick: () => {
                        item.cells = (item.cells || []).filter(c => c !== cell);
                        saver();
                        rerender();
                    },
                });
            }

            // ---------- Klick = markieren; Strg+Klick = mergen (auch leere Zellen) ----------
            cellEl.addEventListener('click', (e) => {
                e.preventDefault(); e.stopPropagation();
                if (e.ctrlKey || e.metaKey) {
                    // Strg+Klick: mit der aktuell markierten Zelle mergen (belegt oder leer)
                    if (selectedCellIndex !== null && selectedCellIndex !== cellIndex) {
                        item.cells = normalizeCells(mergeCells(item.cells, selectedCellIndex, cellIndex, columns), columns, (item.images || []).length);
                        saver();
                        rerender();
                        return;
                    }
                    // sonst: diese Zelle markieren
                    selectedCellIndex = cellIndex;
                } else {
                    // Normaler Klick: markieren (oder abwählen wenn schon markiert)
                    selectedCellIndex = (selectedCellIndex === cellIndex) ? null : cellIndex;
                }
                rerenderSelection();
            });
            // Doppelklick entfernt – zu leicht versehentlich. Split geht nur noch über das Split-Icon.

            // ---------- Drag & Drop: Zelle→Zelle (swap/move) oder Thumb→Zelle ----------
            if (!isEmpty) {
                cellEl.addEventListener('dragstart', (e) => {
                    e.dataTransfer.setData('text/gallery-cell-swap', String(cell.imageIndex));
                    e.dataTransfer.effectAllowed = 'move';
                    cellEl.classList.add('dragging');
                });
            }
            cellEl.addEventListener('dragend', () => {
                cellEl.classList.remove('dragging');
                grid.querySelectorAll('.gallery-cell-editor').forEach(el => el.classList.remove('drop-swap', 'drop-empty'));
            });
            cellEl.addEventListener('dragover', (e) => {
                if (!e.dataTransfer.types.includes('text/gallery-cell-swap')) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                cellEl.classList.add(isEmpty ? 'drop-empty' : 'drop-swap');
            });
            cellEl.addEventListener('dragleave', () => cellEl.classList.remove('drop-swap', 'drop-empty'));
            cellEl.addEventListener('drop', (e) => {
                e.preventDefault();
                cellEl.classList.remove('drop-swap', 'drop-empty');
                const imgCount = (item.images || []).length;
                const fromCellIdx = e.dataTransfer.getData('text/gallery-cell-swap');
                if (fromCellIdx === '') return;

                // Drag von anderer Zelle
                const fromIdx = Number(fromCellIdx);
                if (Number.isNaN(fromIdx) || fromIdx === cell.imageIndex) return;
                const fromCell = item.cells.find(c => c.imageIndex === fromIdx);
                if (!fromCell) return;
                if (isEmpty) {
                    // Ziel leer → verschieben: Quelle wird leer, Ziel bekommt Bild
                    cell.imageIndex = fromIdx;
                    fromCell.imageIndex = null;
                } else {
                    // beide belegt → swap
                    const tmp = fromCell.imageIndex;
                    fromCell.imageIndex = cell.imageIndex;
                    cell.imageIndex = tmp;
                }
                item.cells = normalizeCells(item.cells, columns, imgCount);
                saver();
                rerender();
            });
        });
    };
    rerender();

    // ---------- Live-Update aus dem Settings-Modal ----------
    // Template-/Spalten-Wechsel → Zellen neu aus Template bauen + neu rendern.
    // Zeilenhöhe → nur Grid-Style aktualisieren (rebuild: false).
    const onSettingsChanged = (e) => {
        if (e.detail?.item?.id !== item.id) return;
        if (!wrap.isConnected) {
            document.removeEventListener('jule:gallerySettingsChanged', onSettingsChanged);
            return;
        }
        columns = applyGridStyle();
        const cols = columns;
        const mode = e.detail.mode || 'normalize';
        if (mode === 'template') {
            // Reset/Template → komplett neu aufbauen
            item.cells = buildCells(item.settings.template || item.settings.layout || 'equal', cols, (item.images || []).length);
        } else if (mode === 'normalize') {
            // Spalten geändert → bestehende Zellen reparieren (Merges bleiben erhalten)
            item.cells = normalizeCells(item.cells, cols, (item.images || []).length);
        }
        // mode 'style' → nur Grid-Style (Zeilenhöhe), Zellen unverändert
        rerender();
    };
    document.addEventListener('jule:gallerySettingsChanged', onSettingsChanged);

    // ---------- Toolbar unter dem Grid: Bilder hinzufügen + Hinweis ----------
    const toolbar = dom.create({parent: wrap, cssClassName: 'media-buttons-row gallery-editor-toolbar'});
    textButton({
        parent: toolbar, icon: 'plus', text: lang.t('images'), size: 'sm',
        onClick: () => {
            openMediaPicker({
                item, saver, append: true,
                renderThumbs: () => {
                    // Neue Bilder anhängen → fehlende in freie Lücken platzieren + normalisieren
                    const newCount = (item.images || []).length;
                    item.cells = normalizeCells(item.cells, columns, newCount);
                    saver();
                    rerender();
                },
            });
        },
    });
    textButton({
        parent: toolbar, icon: 'upload', text: lang.t('upload'), size: 'sm',
        onClick: async () => {
            const {openFileSelect, openUploadModal} = await import('./upload.js');
            const files = await openFileSelect({accept: 'image/*,video/*', multiple: true});
            if (!files.length) return;
            openUploadModal({
                files,
                onDone: (ids) => {
                    item.images = item.images || [];
                    item.images.push(...ids);
                    const newCount = item.images.length;
                    item.cells = normalizeCells(item.cells, columns, newCount);
                    saver();
                    rerender();
                },
            });
        },
    });
    dom.create({
        parent: toolbar, tagName: 'span', cssClassName: 'gallery-hint',
        text: lang.t('galleryHint'),
        attr: {title: lang.t('galleryHintTitle')},
    });

    return {rerender};
};

// ---------- Medien-Picker (Multi-Select mit Ctrl/Shift, Suche, Filter) ----------
export const openMediaPicker = ({item, saver, renderThumbs, single = false, onPickSingle = null, append = false}) => {
    ajax.loadMedia().then(res => {
        if (res.status !== 'success' || !Array.isArray(res.payload)) {
            const {body, footer, close} = openModal({title: lang.t('selectMedia')});
            dom.create({parent: body, cssClassName: 'media-picker-empty', text: res.msg || lang.t('noResults')});
            dom.create({
                parent: footer, tagName: 'button', type: 'button', cssClassName: 'btn',
                text: lang.t('close'), listeners: {click: () => close()},
            });
            return;
        }
        let media = res.payload;
        const existingIDs = single ? [] : (item.images || []);

        // State
        const selectedIDs = new Set(existingIDs.filter(id => media.some(m => m.id === id)));
        let lastClickedID = null;
        let searchText = '';
        let tagFilter = '';
        let ratioFilter = '';

        const {body, footer, close} = openModal({title: lang.t('selectMedia'), wide: true});

        // Alle vorhandenen Tags sammeln
        const allTags = [...new Set(media.flatMap(m => m.tags || []))].sort();

        // ---------- Toolbar: Upload + Suche + Filter ----------
        const toolbar = dom.create({parent: body, cssClassName: 'media-picker-toolbar'});

        // Upload-Button: öffnet das bekannte Upload-Modal (Cards mit Bilddaten),
        // lädt danach die Medienliste neu und wählt Hochgeladenes direkt aus
        textButton({
            parent: toolbar, icon: 'upload', text: lang.t('upload'), variant: 'primary',
            onClick: async () => {
                const files = await openFileSelect({accept: 'image/*,video/*', multiple: true});
                if (!files.length) return;
                openUploadModal({
                    files,
                    onDone: async (newIDs) => {
                        // Medienliste neu laden
                        const res2 = await ajax.loadMedia();
                        if (res2.status === 'success' && Array.isArray(res2.payload)) {
                            media = res2.payload;
                        }
                        // Hochgeladene Bilder vorauswählen – Picker-Modal bleibt offen
                        newIDs.forEach(id => selectedIDs.add(id));
                        countLabel.textContent = `${selectedIDs.size} ${lang.t('selectedCount')}`;
                        renderGrid();
                    },
                });
            },
        });

        const searchIn = dom.create({
            parent: toolbar, tagName: 'input', type: 'search', cssClassName: 'input media-picker-search',
            attr: {placeholder: lang.t('searchMedia')},
        });

        const tagSel = dom.create({parent: toolbar, tagName: 'select', cssClassName: 'input media-picker-filter'});
        dom.create({parent: tagSel, tagName: 'option', attr: {value: ''}, text: `${lang.t('filterTags')}: ${lang.t('filterAll')}`});
        allTags.forEach(t => dom.create({parent: tagSel, tagName: 'option', attr: {value: t}, text: t}));

        const ratioSel = dom.create({parent: toolbar, tagName: 'select', cssClassName: 'input media-picker-filter'});
        dom.create({parent: ratioSel, tagName: 'option', attr: {value: ''}, text: `${lang.t('filterRatio')}: ${lang.t('filterAll')}`});
        dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'landscape'}, text: lang.t('filterLandscape')});
        dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'portrait'}, text: lang.t('filterPortrait')});
        dom.create({parent: ratioSel, tagName: 'option', attr: {value: 'square'}, text: lang.t('filterSquare')});

        const countLabel = dom.create({
            parent: toolbar, tagName: 'span', cssClassName: 'media-picker-count' + (single ? ' hidden' : ''),
            text: `${selectedIDs.size} ${lang.t('selectedCount')}`,
        });

        // ---------- Grid ----------
        const grid = dom.create({parent: body, cssClassName: 'media-picker-grid media-picker-grid-wide'});

        // Proportions-Kategorie aus width/height ableiten
        const ratioCategory = (w, h) => {
            if (!w || !h) return '';
            const r = w / h;
            if (Math.abs(r - 1) < 0.05) return 'square';
            return r > 1 ? 'landscape' : 'portrait';
        };

        const matchesFilter = (m, ratio) => {
            if (searchText) {
                const hay = `${m.title || ''} ${m.filename || ''} ${m.description || ''} ${(m.tags || []).join(' ')}`.toLowerCase();
                if (!hay.includes(searchText.toLowerCase())) return false;
            }
            if (tagFilter && !(m.tags || []).includes(tagFilter)) return false;
            if (ratioFilter && ratio !== ratioFilter) return false;
            return true;
        };

        const renderGrid = () => {
            dom.clear(grid);
            let visibleCount = 0;
            media.forEach(m => {
                const card = dom.create({
                    parent: grid, tagName: 'button', type: 'button',
                    cssClassName: 'media-picker-thumb' + (selectedIDs.has(m.id) ? ' selected' : ''),
                    attr: {'data-media-id': m.id, title: m.title || m.filename},
                });
                const thumb = mediaThumb({parent: card, m});
                // Proportionen ermitteln und als data-Attribut speichern (nur Bilder)
                if (thumb.tagName === 'IMG') {
                    thumb.addEventListener('load', () => {
                        const cat = ratioCategory(thumb.naturalWidth, thumb.naturalHeight);
                        card.dataset.ratio = cat;
                        if (ratioFilter && cat !== ratioFilter) card.classList.add('hidden');
                    });
                } else {
                    // Video: Proportionen aus dem Video-Element nach Metadaten
                    const v = thumb.querySelector('video');
                    v?.addEventListener('loadedmetadata', () => {
                        card.dataset.ratio = ratioCategory(v.videoWidth, v.videoHeight);
                    });
                }
                dom.create({parent: card, tagName: 'span', cssClassName: 'media-picker-label', text: m.title || shortFilename(m.filename || m.id)});
                if (selectedIDs.has(m.id)) {
                    dom.create({parent: card, cssClassName: 'media-picker-check', content: ''});
                    setIcon(card.querySelector('.media-picker-check'), 'check');
                }

                card.addEventListener('click', (e) => {
                    e.preventDefault();
                    const id = m.id;
                    // Single-Modus: Klick wählt sofort aus und schließt das Modal
                    if (single) {
                        onPickSingle?.(id);
                        close();
                        return;
                    }
                    if (e.shiftKey && lastClickedID && lastClickedID !== id) {
                        // Bereich von lastClicked bis current
                        const ids = media.map(x => x.id);
                        const from = ids.indexOf(lastClickedID);
                        const to = ids.indexOf(id);
                        if (from >= 0 && to >= 0) {
                            const [lo, hi] = [Math.min(from, to), Math.max(from, to)];
                            for (let i = lo; i <= hi; i++) selectedIDs.add(ids[i]);
                        }
                    } else if (e.ctrlKey || e.metaKey) {
                        // Toggle einzelner Eintrag
                        if (selectedIDs.has(id)) selectedIDs.delete(id);
                        else selectedIDs.add(id);
                    } else if (append) {
                        // Append-Modus: normaler Klick fügt hinzu (bestehende Auswahl bleibt erhalten)
                        selectedIDs.add(id);
                    } else {
                        // Normaler Klick: nur diesen auswählen
                        selectedIDs.clear();
                        selectedIDs.add(id);
                    }
                    lastClickedID = id;
                    countLabel.textContent = `${selectedIDs.size} ${lang.t('selectedCount')}`;
                    renderGrid();
                });

                // Filter anwenden
                const cat = card.dataset.ratio || '';
                if (!matchesFilter(m, cat)) card.classList.add('hidden');
                else visibleCount++;
            });
            if (visibleCount === 0) {
                dom.create({parent: grid, cssClassName: 'media-picker-empty', text: lang.t('noResults')});
            }
        };

        // Filter-Events
        makeClearable(searchIn);
        searchIn.addEventListener('input', () => { searchText = searchIn.value; renderGrid(); });
        tagSel.addEventListener('change', () => { tagFilter = tagSel.value; renderGrid(); });
        ratioSel.addEventListener('change', () => { ratioFilter = ratioSel.value; renderGrid(); });

        // ---------- Footer: Abbrechen + Übernehmen (nur im Multi-Modus) ----------
        const pickerFooter = dom.create({parent: footer, cssClassName: 'media-picker-footer'});
        dom.create({
            parent: pickerFooter, tagName: 'button', type: 'button', cssClassName: 'btn',
            text: lang.t('cancel'),
            listeners: {click: () => close()},
        });
        if (!single) {
            dom.create({
                parent: pickerFooter, tagName: 'button', type: 'button', cssClassName: 'btn btn-primary',
                text: `${lang.t('addSelected')} (${selectedIDs.size})`,
                listeners: {
                    click: () => {
                        item.images = [...selectedIDs];
                        saver();
                        close();
                        if (renderThumbs) renderThumbs();
                    },
                },
            });
        }

        renderGrid();
    });
};

// ---------- Globale Grafiken (Settings → Grafiken) auch im Editor rendern ----------
// Damit der Editor dicht am FE-Design bleibt: Header-Bild, Footer-Bild, Favicon,
// Hintergrundbild (body.has-custom-bg) und die site-bg-Randbänder (Layout "sidebar").
// Idempotent – wird beim Rendern und nach dem Speichern der Settings aufgerufen.

// BE: gewählte Schriften (Settings → Layout → Schriften) als @font-face + CSS-Variablen
// ins Editor-DOM injizieren, damit BE und FE dieselben Schriften zeigen.
// Inline auf <body> → schlägt Layout-Regeln wie body[data-layout="sidebar"] { --font-body: … }.
const applyFonts = async (s = {}) => {
    const resolve = async (id) => {
        if (!id) return null;
        try {
            const r = await ajax.get(`/api/fonts?resolve=${encodeURIComponent(id)}`);
            return r.payload || null;
        } catch { return null; }
    };
    const [body, heading] = await Promise.all([resolve(s.fontBody), resolve(s.fontHeading)]);
    const bodyScale = parseFloat(s.fontBodyScale) || 1;
    const headingScale = parseFloat(s.fontHeadingScale) || 1;
    let css = '';
    let rootRules = '';
    if (body) {
        css += `@font-face{font-family:'JuleFontBody';src:url('${body.url}') format('${body.format}');font-weight:100 900;font-display:swap;}`;
        rootRules += `--font-body:'JuleFontBody',system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;`;
    }
    if (heading) {
        css += `@font-face{font-family:'JuleFontHeading';src:url('${heading.url}') format('${heading.format}');font-weight:100 900;font-display:swap;}`;
        rootRules += `--font-heading:'JuleFontHeading',var(--font-body);`;
    }
    rootRules += `--font-body-scale:${bodyScale};--font-heading-scale:${headingScale};`;
    // style-Element NACH dem Layout-Stylesheet platzieren, damit html:root bei gleicher
    // Spezifität gewinnt (theme-variants.css definiert :root-Variablen)
    let styleEl = document.getElementById('jule-font-faces');
    if (!styleEl) {
        styleEl = dom.create({tagName: 'style', id: 'jule-font-faces'});
        const lastLink = document.head.querySelector('link[rel="stylesheet"]');
        if (lastLink && lastLink.nextSibling) document.head.insertBefore(styleEl, lastLink.nextSibling);
        else document.head.appendChild(styleEl);
    }
    styleEl.textContent = css + (rootRules ? `html:root{${rootRules}}` : '');
    if (body) document.body.style.setProperty('--font-body', `'JuleFontBody',system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`);
    else document.body.style.removeProperty('--font-body');
    if (heading) document.body.style.setProperty('--font-heading', `'JuleFontHeading',var(--font-body)`);
    else document.body.style.removeProperty('--font-heading');
    document.body.style.setProperty('--font-body-scale', String(bodyScale));
    document.body.style.setProperty('--font-heading-scale', String(headingScale));
};

// BE-only: Favicon (Tab-Leiste) farblich invertieren – Bild laden, per Canvas invertieren,
// als data-URL zurücksetzen. Same-Origin → Canvas nicht getaintet.
const invertFavicon = (src) => {
    const img = new Image();
    img.onload = () => {
        try {
            const c = document.createElement('canvas');
            c.width = img.naturalWidth || 32;
            c.height = img.naturalHeight || 32;
            const ctx = c.getContext('2d');
            ctx.filter = 'invert(1)';
            ctx.drawImage(img, 0, 0);
            const fav = document.querySelector('link[rel="icon"]');
            if (fav) fav.setAttribute('href', c.toDataURL());
        } catch {}
    };
    img.src = src;
};

export const applyGlobalGraphics = (s = {}) => {
    const body = document.body;
    if (!body) return;

    // Header-Bild (vor dem Seitentitel, wie im FE)
    const header = body.querySelector(':scope > .site-header');
    if (header) {
        let img = header.querySelector('.site-header-img');
        if (s.headerImage) {
            if (!img) img = dom.create({parent: header, tagName: 'img', cssClassName: 'site-header-img', attr: {alt: '', 'data-media-id': s.headerImage}, insert: 'prepend'});
            img.setAttribute('src', `/api/getImg/media/${s.headerImage}_350`);
            img.setAttribute('data-media-id', s.headerImage);
        } else if (img) img.remove();
    }

    // Footer-Bild (am Anfang des Footers, wie im FE)
    const footer = body.querySelector(':scope > .site-footer');
    if (footer) {
        let img = footer.querySelector('.site-footer-img');
        if (s.footerImage) {
            if (!img) img = dom.create({parent: footer, tagName: 'img', cssClassName: 'site-footer-img', attr: {alt: '', 'data-media-id': s.footerImage}, insert: 'prepend'});
            img.setAttribute('src', `/api/getImg/media/${s.footerImage}_600`);
            img.setAttribute('data-media-id', s.footerImage);
        } else if (img) img.remove();
    }

    // Favicon (siteIcon), sonst Default aus der Shell – type-Attribut entfernen (liefert ggf. WebP).
    // BE-only: Favicon in der Tab-Leiste farblich invertieren (unterscheidbar vom FE).
    const fav = document.querySelector('link[rel="icon"]');
    if (fav && s.siteIcon) {
        const href = `/api/getImg/media/${s.siteIcon}_160`;
        fav.setAttribute('href', href);
        fav.removeAttribute('type');
        invertFavicon(href);
    }

    // Seitentitel im Header (wie im FE): Icon (siteIcon) neben dem Titel-Text – live aktualisieren
    const titleH1 = body.querySelector(':scope > .site-header .site-title');
    if (titleH1) {
        const title = s.siteTitle || s.senderName || 'JuleCMS';
        let icon = titleH1.querySelector('.site-title-icon');
        if (s.siteIcon) {
            if (!icon) icon = dom.create({parent: titleH1, tagName: 'img', cssClassName: 'site-title-icon', attr: {alt: ''}, insert: 'prepend'});
            icon.setAttribute('src', `/api/getImg/media/${s.siteIcon}_160`);
        } else if (icon) icon.remove();
        const link = titleH1.querySelector('a');
        if (link) link.textContent = title;
    }

    // Hintergrundbild als CSS-Variable auf <body>
    const bgOn = s.backgroundImageEnabled === true && s.backgroundImage;
    body.classList.toggle('has-custom-bg', !!bgOn);
    if (bgOn) body.style.setProperty('--site-bg-image', `url('/api/getImg/media/${s.backgroundImage}_1600')`);
    else body.style.removeProperty('--site-bg-image');

    // site-bg-Randbänder (Top = Header-Bild, Bottom = Footer-Bild) – default display:none,
    // Layouts wie "sidebar" blenden sie als fixed Bänder ein
    let bgTop = body.querySelector(':scope > .site-bg-top');
    if (s.headerImage) {
        if (!bgTop) bgTop = dom.create({parent: body, tagName: 'div', cssClassName: 'site-bg site-bg-top', attr: {'aria-hidden': 'true'}, insert: 'prepend'});
        bgTop.style.setProperty('--bg-img', `url('/api/getImg/media/${s.headerImage}_1600')`);
    } else if (bgTop) bgTop.remove();
    let bgBottom = body.querySelector(':scope > .site-bg-bottom');
    if (s.footerImage) {
        if (!bgBottom) bgBottom = dom.create({parent: body, tagName: 'div', cssClassName: 'site-bg site-bg-bottom', attr: {'aria-hidden': 'true'}});
        bgBottom.style.setProperty('--bg-img', `url('/api/getImg/media/${s.footerImage}_1600')`);
    } else if (bgBottom) bgBottom.remove();

    // Schriften (Settings → Layout → Schriften) live im Editor anwenden
    applyFonts(s);
};

// ---------- Ganze Seite rendern (Editor) ----------
export const renderEditorPage = async ({page, structure, lang: pageLang, parent}) => {
    dom.clear(parent);
    lang.currentLanguage = pageLang;

    // Header – Seitentitel wie im FE (Icon + siteTitle aus den Settings, gefüllt von applyGlobalGraphics);
    // der konkrete Seiten-Titel steht als h1.page-title im Artikel
    const header = dom.create({parent, tagName: 'header', cssClassName: 'site-header editor-header'});
    const titleH1 = dom.create({parent: header, tagName: 'h1', cssClassName: 'site-title'});
    dom.create({
        parent: titleH1, tagName: 'a',
        href: pageLang === 'de' ? '/?edit=true' : `/${pageLang}/?edit=true`,
        text: (window.jule?.settings?.siteTitle) || (window.jule?.settings?.senderName) || 'JuleCMS',
    });
    // Funktionsseite (404, Newsletter-Bestätigungen): Hinweis-Banner
    if (page.system) {
        dom.create({
            parent: header, cssClassName: 'system-page-banner',
            text: `⚙ ${lang.t('systemPageHint', {route: '/' + (page.slug || page.id)})}`,
        });
    }

    // Navigation wie im FE (render.js buildNavTree): rekursiv verschachtelt –
    // Unterseiten stehen im <li> der Eltern-Seite, nicht als eigene Zeile darunter.
    // Nur der Zweig der aktiven Seite (Vorfahren-Kette inkl. Seite selbst) ist aufgeklappt.
    // Links mit ?edit=true.
    const nav = dom.create({parent: header, tagName: 'nav', cssClassName: 'main-nav'});
    const navPath = (p) => {
        const chain = [];
        let cur = p;
        while (cur && cur.id !== 'root') {
            chain.unshift(cur.slug || cur.id);
            cur = structure.pages.find(pg => (pg.children || []).includes(cur.id));
        }
        return chain.join('/');
    };
    const navHref = (p) => pageLang === 'de' ? `/${navPath(p)}?edit=true` : `/${pageLang}/${navPath(p)}?edit=true`;
    // Vorfahren-Kette der aktiven Seite (inkl. Seite selbst)
    const chain = [];
    let cur = page;
    while (cur && cur.id !== 'root') {
        chain.unshift(cur);
        cur = structure.pages.find(pg => (pg.children || []).includes(cur.id));
    }
    const openIDs = new Set(chain.map(p => p.id));
    const kidsOf = (parentID) => {
        const parent = structure.pages.find(p => p.id === parentID);
        // Im BE alle Nicht-Systemseiten zeigen – auch menü-ausgeblendete (menuVisible: false).
        // Diese werden in navLink mit .menu-hidden (80 % Deckkraft) gekennzeichnet.
        // Footer-Seiten (footer: true) erscheinen NICHT im Menü – sie haben ihren eigenen
        // Footer-Bereich und werden über die Struktur-Ansicht verwaltet.
        return (parent?.children || [])
            .map(id => structure.pages.find(p => p.id === id))
            .filter(p => p && !p.system && p.footer !== true);
    };
    const navLink = (p, parentUl) => {
        const li = dom.create({parent: parentUl, tagName: 'li'});
        const isActive = p.id === page.id;
        const isAncestor = !isActive && openIDs.has(p.id);
        // Menü-ausgeblendete Seiten im BE mit 80 % Deckkraft darstellen
        const isMenuHidden = p.menuVisible === false || p.visible === false;
        dom.create({
            parent: li, tagName: 'a', href: navHref(p), text: p.title,
            cssClassName: [isActive ? 'active' : '', isAncestor ? 'ancestor' : '', isMenuHidden ? 'menu-hidden' : ''].filter(Boolean).join(' '),
        });
        return li;
    };
    // Rekursive Verschachtelung: Kinder im <li> des Elternpunkts.
    // Layout "classic" (Dropdown): alle Zweige rendern, damit auch nicht-aktive Elternseiten
    // ihr Untermenü per Hover aufklappen können. Andere Layouts: nur Vorfahren-Kette der aktiven Seite.
    const renderAllBranches = (window.jule?.settings?.layout || 'classic') === 'classic';
    const buildNavTree = (parentID, parentUl, depth) => {
        if (!renderAllBranches && parentID !== 'root' && !openIDs.has(parentID)) return;
        kidsOf(parentID).forEach(p => {
            const li = navLink(p, parentUl);
            if ((renderAllBranches || openIDs.has(p.id)) && kidsOf(p.id).length) {
                const sub = dom.create({parent: li, tagName: 'ul', cssClassName: `nav-level-${depth + 1}`});
                buildNavTree(p.id, sub, depth + 1);
            }
        });
    };
    const ul0 = dom.create({parent: nav, tagName: 'ul', cssClassName: 'nav-level-0'});
    buildNavTree('root', ul0, 0);

    // Sprachumschalter
    const langSwitch = dom.create({parent: header, cssClassName: 'lang-switcher'});
    ['de', 'en'].forEach(l => {
        const slug = page.slug || (page.id === 'root' ? '' : page.id);
        const href = l === 'de'
            ? (page.id === 'root' ? '/?edit=true' : `/${slug}?edit=true`)
            : (page.id === 'root' ? `/en/?edit=true` : `/en/${slug}?edit=true`);
        dom.create({
            parent: langSwitch, tagName: 'a', href, text: l.toUpperCase(),
            cssClassName: l === pageLang ? 'active' : '',
        });
    });

    // Main mit Blöcken
    const main = dom.create({parent, tagName: 'main', cssClassName: 'site-main editor-main'});
    const article = dom.create({parent: main, tagName: 'article', cssClassName: 'page', attr: {'data-page-id': page.id}});
    const h1 = dom.create({parent: article, tagName: 'h1', cssClassName: 'page-title', text: page.title || ''});

    const blocksContainer = dom.create({parent: article, cssClassName: 'page-blocks'});

    const onChanged = () => {
        // Strukturelle Änderung – SSG wird serverseitig via markDirty getriggert,
        // die Statusleiste pollt automatisch.
    };

    const blockIDs = page.content || [];

    // Zentraler Insert-Handler: wird von allen Insertern (erster + Block-eigene) genutzt.
    // Der Index wird vom aufrufenden Inserter dynamisch mitgeliefert.
    const handleInsert = (e, insertIndex) => openBlockPicker({
        x: e.clientX, y: e.clientY,
        onSelect: async (type) => {
            const created = await ajax.createItem({pageID: page.id, index: insertIndex, type});
            if (created.payload) {
                page.content = page.content || [];
                page.content.splice(insertIndex, 0, created.payload.id);
                // Empty-State entfernen, falls vorhanden (erster Block auf leerer Seite)
                const emptyState = blocksContainer.querySelector('.blocks-empty-state');
                if (emptyState) {
                    emptyState.remove();
                    // Ersten Inserter vor dem ersten Block ergänzen
                    createInserter({
                        parent: blocksContainer,
                        onInsert: (e2) => handleInsert(e2, 0),
                    });
                }
                // Referenzknoten: Block, der aktuell an Position insertIndex steht
                const existing = [...blocksContainer.querySelectorAll(':scope > .block-editor')];
                const refNode = insertIndex < existing.length ? existing[insertIndex] : null;
                renderBlock({
                    item: created.payload, lang: pageLang, pageID: page.id, index: insertIndex,
                    onChanged, parent: blocksContainer, onInsertAfter: handleInsertAfter,
                    insertBefore: refNode,
                });
                onChanged?.();
            }
        },
    });

    // Wrapper, der dem Block-eigenen Inserter den Klick-Event + Index weiterreicht
    const handleInsertAfter = (e, insertIndex) => handleInsert(e, insertIndex);

    // Leere Seite: großes Icon zum Anlegen des ersten Blocks
    if (blockIDs.length === 0) {
        const emptyState = dom.create({
            parent: blocksContainer,
            cssClassName: 'blocks-empty-state',
            attr: {contenteditable: 'false'},
        });
        const emptyBtn = dom.create({
            parent: emptyState,
            tagName: 'button',
            cssClassName: 'empty-state-btn add-btn-empty',
            attr: {title: lang.t('addBlock')},
            listeners: {
                click: (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleInsert(e, 0);
                },
            },
        });
        setIcon(emptyBtn, 'plus');
        dom.create({
            parent: emptyState,
            tagName: 'span',
            cssClassName: 'empty-state-label',
            text: lang.t('addBlock'),
        });
    }

    // Inserter VOR dem ersten Block (einziger seiten-eigener Inserter – alle weiteren
    // rendert jeder Block selbst als Trailing-Inserter)
    if (blockIDs.length > 0) {
        createInserter({
            parent: blocksContainer,
            onInsert: (e) => handleInsert(e, 0),
        });
    }

    // Blöcke laden und rendern – jeder Block bringt seinen eigenen Trailing-Inserter mit
    for (let i = 0; i < blockIDs.length; i++) {
        const res = await ajax.loadContent(blockIDs[i]);
        if (res.payload) {
            renderBlock({
                item: res.payload, lang: pageLang, pageID: page.id, index: i,
                onChanged, parent: blocksContainer, onInsertAfter: handleInsertAfter,
            });
        }
    }

    // Footer wie im FE: Footer-Menü (Seiten mit footer-Flag, Reihenfolge via footerPages, Links mit ?edit=true) + Hinweis
    const footer = dom.create({parent, tagName: 'footer', cssClassName: 'site-footer'});
    const footerOrder = structure.footerPages || [];
    const footerPages = structure.pages
        .filter(p => p.footer === true)
        .sort((a, b) => {
            const ia = footerOrder.indexOf(a.id), ib = footerOrder.indexOf(b.id);
            return (ia === -1 ? footerOrder.length : ia) - (ib === -1 ? footerOrder.length : ib);
        });
    if (footerPages.length) {
        const footerNav = dom.create({parent: footer, tagName: 'nav', cssClassName: 'footer-nav', attr: {'aria-label': 'Footer'}});
        const ul = dom.create({parent: footerNav, tagName: 'ul'});
        footerPages.forEach(p => {
            const li = dom.create({parent: ul, tagName: 'li'});
            dom.create({parent: li, tagName: 'a', href: navHref(p), text: p.title || p.slug || p.id});
        });
    }
    dom.create({parent: footer, tagName: 'p', text: `© ${new Date().getFullYear()} – Edit-Modus`});

    // Globale Grafiken aus den Settings (Header/Footer-Bild, Hintergrund, Favicon) ins Editor-Layout spiegeln
    applyGlobalGraphics(window.jule?.settings || {});
};
