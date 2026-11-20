'use strict';

// Block-Rendering im Editor-Modus (?edit=true).
// Jeder Block ist eine Komponente mit Hover-Tools (remove, duplicate, drag),
// einem "+"-Inserter davor/danach und debounced Save mit Rahmen-Farben.

import ajax from './ajax.js';
import dom from './dom.js';
import lang from './lang.js';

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
    const toolbar = dom.create({
        parent: blockEl,
        cssClassName: 'block-toolbar',
        attr: {contenteditable: 'false'},
    });
    // Drag-Handle
    dom.create({
        parent: toolbar, tagName: 'button', cssClassName: 'block-tool block-drag',
        attr: {title: lang.t('moveBlock'), draggable: 'true'}, content: '⠿',
        listeners: {
            mousedown: (e) => { e.preventDefault(); onDragStart?.(e); },
        },
    });
    // Settings (⚙)
    dom.create({
        parent: toolbar, tagName: 'button', cssClassName: 'block-tool block-settings',
        attr: {title: lang.t('blockSettings')}, content: '⚙',
        listeners: {click: (e) => { e.preventDefault(); e.stopPropagation(); onSettings?.(); }},
    });
    // Duplicate
    dom.create({
        parent: toolbar, tagName: 'button', cssClassName: 'block-tool block-duplicate',
        attr: {title: lang.t('duplicateBlock')}, content: '⧉',
        listeners: {click: (e) => { e.preventDefault(); e.stopPropagation(); onDuplicate?.(); }},
    });
    // Remove
    dom.create({
        parent: toolbar, tagName: 'button', cssClassName: 'block-tool block-remove',
        attr: {title: lang.t('removeBlock')}, content: '✕',
        listeners: {click: (e) => { e.preventDefault(); e.stopPropagation(); onRemove?.(); }},
    });
    return toolbar;
};

// ---------- Block-Einstellungen-Modal (id, type, crDate, chDate, visible, Titel editierbar, Typ änderbar) ----------
const openBlockSettings = async ({item, blockEl, onSaved}) => {
    const {openModal} = await import('./modal.js');
    const fmtDate = (ts) => ts ? new Date(Number(ts)).toLocaleString(lang.currentLanguage === 'en' ? 'en-GB' : 'de-DE') : '—';

    // Block umrahmen während das Modal offen ist
    blockEl?.classList.add('settings-open');

    const {body, close} = openModal({
        title: `${lang.t('blockSettings')}: ${item.title || item.id}`,
        onClose: () => blockEl?.classList.remove('settings-open'),
    });

    const info = dom.create({parent: body, cssClassName: 'settings-info'});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('id')}: ${item.id}`});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('crDate')}: ${fmtDate(item.crDate)}`});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('chDate')}: ${fmtDate(item.chDate)}`});

    const form = dom.create({parent: body, tagName: 'form', cssClassName: 'settings-form'});

    // Titel editierbar
    const titleWrap = dom.create({parent: form, cssClassName: 'settings-field'});
    dom.create({parent: titleWrap, tagName: 'label', text: lang.t('title')});
    const titleIn = dom.create({parent: titleWrap, tagName: 'input', type: 'text', cssClassName: 'input', attr: {value: item.title || ''}});

    // Block-Typ änderbar
    const typeWrap = dom.create({parent: form, cssClassName: 'settings-field'});
    dom.create({parent: typeWrap, tagName: 'label', text: lang.t('blockType')});
    const typeSel = dom.create({parent: typeWrap, tagName: 'select', cssClassName: 'input'});
    const defs = window.jule?.blockTypes?.definitions || {};
    const types = window.jule?.blockTypes?.types || [];
    types.forEach(t => {
        const label = defs[t]?.label?.[lang.currentLanguage] || defs[t]?.label?.de || t;
        const opt = dom.create({parent: typeSel, tagName: 'option', attr: {value: t}, text: label});
        if (t === item.type) opt.selected = true;
    });

    // Sichtbarkeit
    const visLabel = dom.create({parent: form, cssClassName: 'settings-field checkbox-label'});
    const visCheck = dom.create({parent: visLabel, tagName: 'input', type: 'checkbox', attr: item.visible !== false ? {checked: 'checked'} : {}});
    dom.create({parent: visLabel, tagName: 'span', text: ` ${lang.t('visible')}`});

    dom.create({parent: form, tagName: 'button', type: 'submit', cssClassName: 'btn btn-primary', text: lang.t('save')});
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
        parent: inserter, tagName: 'button', cssClassName: 'inserter-btn',
        content: '+', attr: {title: lang.t('addBlock')},
        listeners: {
            click: (e) => { e.preventDefault(); e.stopPropagation(); onInsert?.(e); },
        },
    });
    return inserter;
};

// ---------- Block-Typ-Auswahl (Popup an der Mausposition, SVG-Icons mit Tooltip) ----------
export const openBlockPicker = ({x, y, onSelect}) => {
    const types = window.jule?.blockTypes?.types || ['text', 'heading', 'image', 'gallery', 'slideshow', 'columns', 'accordion', 'divider'];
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
        dom.create({
            parent: grid, tagName: 'button', cssClassName: 'block-picker-item',
            attr: {'data-type': type, title: label},
            content: `<img src="/themes/default/assets/img/icons/${icon}.svg" alt="${label}"><span class="picker-label">${label}</span>`,
            listeners: {
                click: (e) => { e.preventDefault(); e.stopPropagation(); picker.remove(); onSelect(type); },
            },
        });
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
                attr: {contenteditable: 'true', 'data-field': 'content'},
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
                    content: renderMD(item.title || ""), attr: {contenteditable: 'true', 'data-field': 'title'},
                });
                t.addEventListener('input', () => { item.title = t.innerText; saver(); });
            }
            const c = dom.create({
                parent: content, cssClassName: 'block-text-editable content-md',
                content: renderMD(item.content || ''), attr: {contenteditable: 'true', 'data-field': 'content'},
            });
            c.addEventListener('input', () => { item.content = c.innerText; saver(); });
            break;
        }
        case 'divider': {
            dom.create({parent: content, tagName: 'hr', cssClassName: 'block-divider-preview'});
            break;
        }
        case 'image':
        case 'gallery':
        case 'slideshow': {
            const title = dom.create({
                parent: content, tagName: 'h3', cssClassName: 'block-title-editable',
                content: renderMD(item.title || lang.t('title')), attr: {contenteditable: 'true', 'data-field': 'title'},
            });
            title.addEventListener('input', () => { item.title = title.innerText; saver(); });
            const mediaArea = dom.create({parent: content, cssClassName: 'block-media-area', attr: {'data-field': 'images'}});
            const imgs = (item.images || []).map(id =>
                `<img src="/api/getImg/media/${id}_350.png" class="block-thumb" data-media-id="${id}" alt="">`
            ).join('');
            mediaArea.innerHTML = imgs || `<span class="media-empty">${lang.t('images')}: ${lang.t('noResults')}</span>`;
            attachMediaButtons({item, saver, mediaArea});
            break;
        }
        case 'textImageLeft':
        case 'textImageRight':
        case 'textImageBottom': {
            const pos = type.replace('textImage', '').toLowerCase();
            const wrap = dom.create({parent: content, cssClassName: `text-image-wrap text-image-${pos}`});
            const mediaArea = dom.create({parent: wrap, cssClassName: 'text-image-media'});
            mediaArea.innerHTML = (item.images || []).map(id =>
                `<img src="/api/getImg/media/${id}_350.png" class="block-thumb" data-media-id="${id}" alt="">`
            ).join('') || `<span class="media-empty">+ ${lang.t('images')}</span>`;
            attachMediaButtons({item, saver, mediaArea});
            const textWrap = dom.create({parent: wrap, cssClassName: 'text-image-text'});
            const t = dom.create({parent: textWrap, tagName: 'h3', content: renderMD(item.title || ""), attr: {contenteditable: 'true'}});
            t.addEventListener('input', () => { item.title = t.innerText; saver(); });
            const c = dom.create({parent: textWrap, cssClassName: 'block-text-editable content-md', content: renderMD(item.content || ''), attr: {contenteditable: 'true'}});
            c.addEventListener('input', () => { item.content = c.innerText; saver(); });
            break;
        }
        case 'columns': {
            const count = item.settings?.count || 2;
            const title = dom.create({parent: content, tagName: 'h3', content: renderMD(item.title || lang.t('columns')), attr: {contenteditable: 'true'}});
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
            const title = dom.create({parent: content, tagName: 'h3', content: renderMD(item.title || lang.t('accordion')), attr: {contenteditable: 'true'}});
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
                content: renderMD(item.content || ''), attr: {contenteditable: 'true'},
            });
            c.addEventListener('input', () => { item.content = c.innerText; saver(); });
        }
    }
};

// ---------- Medien-Buttons: "aus Medien wählen" + "hochladen" ----------
// Nach Upload werden die neuen IDs an item.images angehängt
const attachMediaButtons = ({item, saver, mediaArea}) => {
    const renderThumbs = () => {
        const imgs = (item.images || []).map(id =>
            `<img src="/api/getImg/media/${id}_350.png" class="block-thumb" data-media-id="${id}" alt="">`
        ).join('');
        const existing = mediaArea.querySelectorAll('.block-thumb, .media-empty');
        existing.forEach(el => el.remove());
        if (imgs) mediaArea.insertAdjacentHTML('afterbegin', imgs);
        else if (!mediaArea.querySelector('.media-empty')) {
            dom.create({parent: mediaArea, cssClassName: 'media-empty', insert: 'afterbegin', text: lang.t('noResults')});
        }
    };

    dom.create({
        parent: mediaArea, tagName: 'button', cssClassName: 'media-add-btn',
        content: '+ ' + lang.t('images'),
        listeners: {click: () => openMediaPicker({item, saver, mediaArea, renderThumbs})},
    });
    dom.create({
        parent: mediaArea, tagName: 'button', cssClassName: 'media-add-btn media-upload-btn',
        attr: {title: lang.t('upload')},
        content: '⬆ ' + lang.t('upload'),
        listeners: {
            click: async () => {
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
        },
    });
};

// ---------- Medien-Picker (bestehende Medien auswählen) ----------
const openMediaPicker = ({item, saver, mediaArea, renderThumbs}) => {
    ajax.loadMedia().then(res => {
        const media = res.payload || [];
        const picker = dom.create({parent: document.body, cssClassName: 'media-picker-modal', attr: {contenteditable: 'false'}});
        const inner = dom.create({parent: picker, cssClassName: 'media-picker-inner'});
        dom.create({parent: inner, tagName: 'h3', text: lang.t('media')});
        const grid = dom.create({parent: inner, cssClassName: 'media-picker-grid'});
        media.forEach(m => {
            const thumb = dom.create({
                parent: grid, tagName: 'button', cssClassName: 'media-picker-thumb',
                content: `<img src="/api/getImg/media/${m.resized?.slice(-1)[0]?.filename || m.filename}" alt="">`,
                listeners: {
                    click: () => {
                        item.images = item.images || [];
                        item.images.push(m.id);
                        saver();
                        picker.remove();
                        renderThumbs?.() || (mediaArea.innerHTML = item.images.map(id =>
                            `<img src="/api/getImg/media/${id}_350.png" class="block-thumb" data-media-id="${id}" alt="">`
                        ).join(''));
                    },
                },
            });
        });
        dom.create({
            parent: inner, tagName: 'button', cssClassName: 'btn', text: lang.t('close'),
            listeners: {click: () => picker.remove()},
        });
    });
};

// ---------- Ganze Seite rendern (Editor) ----------
export const renderEditorPage = async ({page, structure, lang: pageLang, parent}) => {
    dom.clear(parent);
    lang.currentLanguage = pageLang;

    // Header
    const header = dom.create({parent, tagName: 'header', cssClassName: 'site-header editor-header'});
    dom.create({parent: header, tagName: 'h1', cssClassName: 'site-title', text: page.title || 'JuleCMS'});

    // Navigation (vereinfacht)
    const nav = dom.create({parent: header, tagName: 'nav', cssClassName: 'main-nav'});
    const ul = dom.create({parent: nav, tagName: 'ul'});
    const root = structure.pages.find(p => p.id === 'root');
    (root?.children || []).map(id => structure.pages.find(p => p.id === id))
        .filter(p => p && p.visible)
        .forEach(p => {
            const href = pageLang === 'de' ? `/${p.slug || p.id}?edit=true` : `/${pageLang}/${p.slug || p.id}?edit=true`;
            const li = dom.create({parent: ul, tagName: 'li'});
            dom.create({
                parent: li, tagName: 'a', href, text: p.title,
                cssClassName: p.id === page.id ? 'active' : '',
            });
        });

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

    // Inserter vor dem ersten Block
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

    // Blöcke laden und rendern
    const blockIDs = page.content || [];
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
