'use strict';

// Block-Rendering im Editor-Modus (?edit=true).
// Jeder Block ist eine Komponente mit Hover-Tools (remove, duplicate, drag),
// einem "+"-Inserter davor/danach und debounced Save mit Rahmen-Farben.

import ajax from './ajax.js';
import dom from './dom.js';
import lang from './lang.js';
import {setIcon, iconButton, textButton} from './icons.js';
import {openModal} from './modal.js';
import {shortFilename, makeClearable} from './helpers.js';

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
const renderMD = (text) => {
    if (!text) return '';
    let html = String(text)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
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
    // Drag-Handle
    tool('drag', lang.t('moveBlock'), 'block-drag', {
        mousedown: (e) => { e.preventDefault(); onDragStart?.(e); },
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
const openBlockSettings = async ({item, blockEl, onSaved}) => {
    const fmtDate = (ts) => ts ? new Date(Number(ts)).toLocaleString(lang.currentLanguage === 'en' ? 'en-GB' : 'de-DE') : '—';

    // Block umrahmen während das Modal offen ist
    blockEl?.classList.add('settings-open');

    const {body, close} = openModal({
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

    // Block-Typ änderbar
    const typeWrap = dom.create({parent: form, cssClassName: 'form-field settings-field'});
    dom.create({parent: typeWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('blockType')});
    const typeSel = dom.create({parent: typeWrap, tagName: 'select', cssClassName: 'input'});
    const defs = window.jule?.blockTypes?.definitions || {};
    const types = window.jule?.blockTypes?.types || [];
    types.forEach(t => {
        const label = defs[t]?.label?.[lang.currentLanguage] || defs[t]?.label?.de || t;
        const opt = dom.create({parent: typeSel, tagName: 'option', attr: {value: t}, text: label});
        if (t === item.type) opt.selected = true;
    });

    // Sichtbarkeit
    const visLabel = dom.create({parent: form, cssClassName: 'form-field checkbox-label'});
    const visCheck = dom.create({parent: visLabel, tagName: 'input', type: 'checkbox', attr: item.visible !== false ? {checked: 'checked'} : {}});
    dom.create({parent: visLabel, tagName: 'span', text: ` ${lang.t('visible')}`});

    const formActions = dom.create({parent: form, cssClassName: 'form-actions'});
    dom.create({parent: formActions, tagName: 'button', type: 'submit', cssClassName: 'btn btn-primary', text: lang.t('save')});
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const typeChanged = typeSel.value !== item.type;
        item.title = titleIn.value;
        item.type = typeSel.value;
        item.visible = visCheck.checked;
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
export const openBlockPicker = ({x, y, onSelect}) => {
    const types = window.jule?.blockTypes?.types || ['text', 'heading', 'gallery', 'slideshow', 'columns', 'accordion', 'divider'];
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
export const renderBlock = ({item, lang: blockLang, pageID, parentItemID = null, index, onChanged, parent}) => {
    const container = dom.create({
        parent,
        cssClassName: `block-editor block-type-${item.type || 'text'}`,
        attr: {'data-block-id': item.id, 'data-block-type': item.type || 'text'},
    });

    const saver = makeSaver(container, () => item);

    const onRemove = async () => {
        if (!confirm(`${lang.t('removeBlock')}?`)) return;
        await ajax.removeItem(item.id);
        container.remove();
        onChanged?.();
    };
    const onDuplicate = async () => {
        const copy = await ajax.duplicateItem(item.id);
        if (copy.payload) {
            // Nach diesem Block einfügen
            const newEl = renderBlock({
                item: copy.payload, lang: blockLang, pageID, parentItemID, index: index + 1, onChanged,
            });
            container.after(newEl);
            onChanged?.();
        }
    };
    const onDragStart = (e) => {
        e.dataTransfer?.setData('text/block-id', item.id);
        container.classList.add('dragging');
    };

    createBlockToolbar({
        blockEl: container, item, onRemove, onDuplicate, onDragStart,
        onSettings: () => openBlockSettings({
            item, blockEl: container,
            onSaved: (typeChanged) => { if (typeChanged) location.reload(); else onChanged?.(); },
        }),
    });

    // Block-Inhalt je nach Typ
    const content = dom.create({parent: container, cssClassName: 'block-content'});
    renderBlockContent({item, content, saver, lang: blockLang, pageID, onChanged});

    // Drag-Events
    container.addEventListener('dragstart', onDragStart);
    container.addEventListener('dragend', () => container.classList.remove('dragging'));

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
            h.addEventListener('input', () => { item.content = h.textContent; item.title = h.innerText; saver(); });
            break;
        }
        case 'text':
        case 'contactForm':
        case 'newsletter': {
            if (item.title) {
                const t = dom.create({
                    parent: content, tagName: 'h3', cssClassName: 'block-title-editable',
                    content: renderMD(item.title || ""), attr: {contenteditable: 'true', 'data-field': 'title', 'data-placeholder': lang.t('placeholderTitle')},
                });
                t.addEventListener('input', () => { item.title = t.innerText; saver(); });
            }
            const c = dom.create({
                parent: content, cssClassName: 'block-text-editable content-md',
                content: renderMD(item.content || ''), attr: {contenteditable: 'true', 'data-field': 'content', 'data-placeholder': lang.t('placeholderText')},
            });
            c.addEventListener('input', () => { item.content = c.innerText; saver(); });
            break;
        }
        case 'divider': {
            dom.create({parent: content, tagName: 'hr', cssClassName: 'block-divider-preview'});
            break;
        }
        case 'image': // Legacy-Alias: als Galerie mit einem Bild rendern
        case 'gallery':
        case 'slideshow': {
            const title = dom.create({
                parent: content, tagName: 'h3', cssClassName: 'block-title-editable',
                content: renderMD(item.title || lang.t('title')), attr: {contenteditable: 'true', 'data-field': 'title', 'data-placeholder': lang.t('placeholderTitle')},
            });
            title.addEventListener('input', () => { item.title = title.innerText; saver(); });
            const mediaArea = dom.create({parent: content, cssClassName: 'block-media-area', attr: {'data-field': 'images'}});
            setupMediaArea(mediaArea, item, saver);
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
            const t = dom.create({parent: textWrap, tagName: 'h3', content: renderMD(item.title || ""), attr: {contenteditable: 'true', 'data-placeholder': lang.t('placeholderTitle')}});
            t.addEventListener('input', () => { item.title = t.innerText; saver(); });
            const c = dom.create({parent: textWrap, cssClassName: 'block-text-editable content-md', content: renderMD(item.content || ''), attr: {contenteditable: 'true', 'data-placeholder': lang.t('placeholderText')}});
            c.addEventListener('input', () => { item.content = c.innerText; saver(); });
            break;
        }
        case 'columns': {
            const count = item.settings?.count || 2;
            const title = dom.create({parent: content, tagName: 'h3', content: renderMD(item.title || lang.t('columns')), attr: {contenteditable: 'true', 'data-placeholder': lang.t('placeholderTitle')}});
            title.addEventListener('input', () => { item.title = title.innerText; saver(); });
            const row = dom.create({parent: content, cssClassName: 'columns-row', styles: {'--cols': count}});
            (item.children || []).forEach((childID, i) => {
                const col = dom.create({parent: row, cssClassName: 'column-cell', attr: {'data-child-id': childID}});
                ajax.loadContent(childID).then(res => {
                    if (res.payload) renderBlock({item: res.payload, lang: blockLang, pageID, parentItemID: item.id, index: i, onChanged, parent: col});
                });
                // Inserter in Spalte
                createInserter({
                    parent: col,
                    onInsert: (e) => openBlockPicker({
                        x: e.clientX, y: e.clientY,
                        onSelect: async (newType) => {
                            const created = await ajax.createItem({pageID, index: i, type: newType, parentItemID: item.id});
                            if (created.payload) {
                                item.children = item.children || [];
                                item.children.splice(i, 0, created.payload.id);
                                saver();
                                onChanged?.();
                            }
                        },
                    }),
                });
            });
            break;
        }
        case 'accordion': {
            const title = dom.create({parent: content, tagName: 'h3', content: renderMD(item.title || lang.t('accordion')), attr: {contenteditable: 'true', 'data-placeholder': lang.t('placeholderTitle')}});
            title.addEventListener('input', () => { item.title = title.innerText; saver(); });
            const list = dom.create({parent: content, cssClassName: 'accordion-list'});
            (item.children || []).forEach((childID, i) => {
                const accItem = dom.create({parent: list, cssClassName: 'accordion-item'});
                ajax.loadContent(childID).then(res => {
                    if (res.payload) renderBlock({item: res.payload, lang: blockLang, pageID, parentItemID: item.id, index: i, onChanged, parent: accItem});
                });
            });
            break;
        }
        default: {
            const c = dom.create({
                parent: content, cssClassName: 'block-text-editable content-md',
                content: renderMD(item.content || ''), attr: {contenteditable: 'true', 'data-placeholder': lang.t('placeholderText')},
            });
            c.addEventListener('input', () => { item.content = c.innerText; saver(); });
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
            const img = dom.create({
                parent: wrap, tagName: 'img', cssClassName: 'block-thumb',
                src: `/api/getImg/media/${id}_350.png`, attr: {alt: '', draggable: 'false'},
            });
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
        onClick: () => openMediaPicker({item, saver, renderThumbs}),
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

// ---------- Medien-Picker (Multi-Select mit Ctrl/Shift, Suche, Filter) ----------
const openMediaPicker = ({item, saver, renderThumbs}) => {
    ajax.loadMedia().then(res => {
        const media = res.payload || [];
        const existingIDs = item.images || [];

        // State
        const selectedIDs = new Set(existingIDs.filter(id => media.some(m => m.id === id)));
        let lastClickedID = null;
        let searchText = '';
        let tagFilter = '';
        let ratioFilter = '';

        const {body, close} = openModal({title: lang.t('selectMedia'), wide: true});

        // Alle vorhandenen Tags sammeln
        const allTags = [...new Set(media.flatMap(m => m.tags || []))].sort();

        // ---------- Toolbar: Suche + Filter ----------
        const toolbar = dom.create({parent: body, cssClassName: 'media-picker-toolbar'});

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
            parent: toolbar, tagName: 'span', cssClassName: 'media-picker-count',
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
                const thumbFile = m.resized?.slice(-1)[0]?.filename || m.filename;
                const card = dom.create({
                    parent: grid, tagName: 'button', type: 'button',
                    cssClassName: 'media-picker-thumb' + (selectedIDs.has(m.id) ? ' selected' : ''),
                    attr: {'data-media-id': m.id, title: m.title || m.filename},
                });
                const img = dom.create({
                    parent: card, tagName: 'img',
                    src: `/api/getImg/media/${thumbFile}`, attr: {alt: m.title || '', loading: 'lazy'},
                });
                // Proportionen ermitteln und als data-Attribut speichern
                img.addEventListener('load', () => {
                    const cat = ratioCategory(img.naturalWidth, img.naturalHeight);
                    card.dataset.ratio = cat;
                    // Neu filtern falls Ratio-Filter aktiv
                    if (ratioFilter && cat !== ratioFilter) card.classList.add('hidden');
                });
                dom.create({parent: card, tagName: 'span', cssClassName: 'media-picker-label', text: m.title || shortFilename(m.filename || m.id)});
                if (selectedIDs.has(m.id)) {
                    dom.create({parent: card, cssClassName: 'media-picker-check', content: ''});
                    setIcon(card.querySelector('.media-picker-check'), 'check');
                }

                card.addEventListener('click', (e) => {
                    e.preventDefault();
                    const id = m.id;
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

        // ---------- Footer: Abbrechen + Übernehmen ----------
        const footer = dom.create({parent: body, cssClassName: 'media-picker-footer'});
        dom.create({
            parent: footer, tagName: 'button', type: 'button', cssClassName: 'btn',
            text: lang.t('cancel'),
            listeners: {click: () => close()},
        });
        dom.create({
            parent: footer, tagName: 'button', type: 'button', cssClassName: 'btn btn-primary',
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

        renderGrid();
    });
};

// ---------- Ganze Seite rendern (Editor) ----------
export const renderEditorPage = async ({page, structure, lang: pageLang, parent}) => {
    dom.clear(parent);
    lang.currentLanguage = pageLang;

    // Header
    const header = dom.create({parent, tagName: 'header', cssClassName: 'site-header editor-header'});
    dom.create({parent: header, tagName: 'h1', cssClassName: 'site-title', text: page.title || 'JuleCMS'});

    // Navigation (rekursiv mit Untermenüs)
    const nav = dom.create({parent: header, tagName: 'nav', cssClassName: 'main-nav'});
    const ul = dom.create({parent: nav, tagName: 'ul', cssClassName: 'nav-level-0'});
    const buildNavItems = (parentID, parentUl, depth) => {
        const parent = structure.pages.find(p => p.id === parentID);
        if (!parent?.children?.length) return;
        parent.children
            .map(id => structure.pages.find(p => p.id === id))
            .filter(p => p && p.visible)
            .forEach(p => {
                // kompletter Pfad aus Vorfahren
                const chain = [];
                let cur = p;
                while (cur && cur.id !== 'root') {
                    chain.unshift(cur.slug || cur.id);
                    cur = structure.pages.find(pg => (pg.children || []).includes(cur.id));
                }
                const path = chain.join('/');
                const href = pageLang === 'de' ? `/${path}?edit=true` : `/${pageLang}/${path}?edit=true`;
                const li = dom.create({parent: parentUl, tagName: 'li'});
                dom.create({
                    parent: li, tagName: 'a', href, text: p.title,
                    cssClassName: p.id === page.id ? 'active' : '',
                });
                const subUl = dom.create({parent: li, tagName: 'ul', cssClassName: `nav-sub nav-level-${depth + 1}`});
                buildNavItems(p.id, subUl, depth + 1);
            });
    };
    buildNavItems('root', ul, 0);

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
        // Seite neu laden nach strukturellen Änderungen
    };

    const blockIDs = page.content || [];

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
                    openBlockPicker({
                        x: e.clientX, y: e.clientY,
                        onSelect: async (type) => {
                            const created = await ajax.createItem({pageID: page.id, index: 0, type});
                            if (created.payload) location.reload();
                        },
                    });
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

    // Inserter vor dem ersten Block
    if (blockIDs.length > 0) {
        createInserter({
            parent: blocksContainer,
            onInsert: (e) => openBlockPicker({
                x: e.clientX, y: e.clientY,
                onSelect: async (type) => {
                    const created = await ajax.createItem({pageID: page.id, index: 0, type});
                    if (created.payload) location.reload();
                },
            }),
        });
    }

    // Blöcke laden und rendern
    for (let i = 0; i < blockIDs.length; i++) {
        const res = await ajax.loadContent(blockIDs[i]);
        if (res.payload) {
            renderBlock({
                item: res.payload, lang: pageLang, pageID: page.id, index: i,
                onChanged, parent: blocksContainer,
            });
        }
        // Inserter nach jedem Block
        createInserter({
            parent: blocksContainer,
            onInsert: (e) => openBlockPicker({
                x: e.clientX, y: e.clientY,
                onSelect: async (type) => {
                    const created = await ajax.createItem({pageID: page.id, index: i + 1, type});
                    if (created.payload) location.reload();
                },
            }),
        });
    }

    // Footer mit Admin-Hinweis
    const footer = dom.create({parent, tagName: 'footer', cssClassName: 'site-footer'});
    dom.create({parent: footer, tagName: 'p', text: `© ${new Date().getFullYear()} – Edit-Modus`});
};
