'use strict';

// Upload-Workflow: System-Fileselect → Upload-Modal mit Karten pro Datei → XHR mit Progress-Bar → /api/saveMedia

import dom from './dom.js';
import ajax from './ajax.js';
import lang from './lang.js';
import {openModal} from './modal.js';
import {iconButton, textButton} from './icons.js';
import {shortFilename, makeClearable} from './helpers.js';

// ---------- System-Fileselect ----------
export const openFileSelect = ({accept = 'image/*,video/*', multiple = true}) => new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.click();
    input.addEventListener('change', () => {
        resolve(Array.from(input.files || []));
    });
});

// ---------- Wasserzeichen-Auswahl (aufklappbar, Thumbnails + "kein Wasserzeichen") ----------
const WatermarkPicker = ({selected, onChange}) => {
    const wrap = dom.create({cssClassName: 'wm-picker'});
    const toggle = dom.create({
        parent: wrap, tagName: 'button', type: 'button', cssClassName: 'wm-picker-toggle btn btn-sm',
        attr: {type: 'button'},
    });
    let open = false;
    const list = dom.create({parent: wrap, cssClassName: 'wm-picker-list hidden'});

    const renderToggle = () => {
        if (!selected) toggle.textContent = '— ' + lang.t('watermarks') + ' —';
        else {
            const wm = WatermarkPicker.cache?.find(w => w.id === selected);
            toggle.textContent = wm ? wm.title : selected;
        }
    };

    ajax.loadWatermarks().then(res => {
        WatermarkPicker.cache = res.payload || [];
        // "Kein Wasserzeichen"
        const noneBtn = dom.create({
            parent: list, tagName: 'button', type: 'button',
            cssClassName: 'wm-picker-item' + (selected ? '' : ' selected'),
            attr: {title: lang.t('noImage') === 'Kein Bild' ? 'Kein Wasserzeichen' : 'No watermark'},
            content: `<span class="wm-thumb wm-none">✕</span><span class="wm-title">—</span>`,
            listeners: {click: () => { onChange(''); open = false; list.classList.add('hidden'); renderToggle(); [...list.children].forEach(c => c.classList.remove('selected')); noneBtn.classList.add('selected'); }},
        });
        WatermarkPicker.cache.forEach(wm => {
            dom.create({
                parent: list, tagName: 'button', type: 'button',
                cssClassName: 'wm-picker-item' + (wm.id === selected ? ' selected' : ''),
                attr: {title: wm.title},
                content: `<img class="wm-thumb" src="/api/getImg/watermarks/${wm.filename}" alt=""><span class="wm-title">${wm.title || wm.id}</span>`,
                listeners: {click: () => { onChange(wm.id); open = false; list.classList.add('hidden'); renderToggle(); [...list.children].forEach(c => c.classList.remove('selected')); }},
            });
        });
        renderToggle();
    });

    toggle.addEventListener('click', (e) => {
        e.preventDefault();
        open = !open;
        list.classList.toggle('hidden', !open);
    });
    renderToggle();
    return wrap;
};

// ---------- Upload-Modal: eine Karte pro Datei ----------
// onDone(newMediaIDs: string[]) – wird nach erfolgreichem Upload aller Dateien aufgerufen
export const openUploadModal = ({files, onDone}) => {
    const metas = files.map(f => ({
        file: f,
        title: f.name.replace(/\.[^.]+$/, ''),
        description: '',
        altName: '',
        tags: '',
        watermark: '',
    }));

    const {body, close} = openModal({title: `${lang.t('upload')} (${files.length})`, wide: true});

    const grid = dom.create({parent: body, cssClassName: 'upload-grid'});

    // Modal-Titel aktualisieren (Anzahl verbleibender Karten)
    const updateTitle = () => {
        const h2 = body.closest('.modal')?.querySelector('.modal-header h2');
        if (h2) h2.textContent = `${lang.t('upload')} (${metas.length})`;
    };

    metas.forEach((meta, i) => {
        const card = dom.create({parent: grid, cssClassName: 'upload-card', attr: {'data-index': i}});

        // X-Button oben rechts im Bild: Karte + Medium entfernen (Styleguide: .overlay-actions + icon-btn-overlay)
        const cardActions = dom.create({parent: card, cssClassName: 'overlay-actions'});
        iconButton({
            parent: cardActions, icon: 'close', variant: 'overlay danger',
            title: lang.t('removeBlock') || 'Entfernen',
            onClick: () => {
                const idx = metas.indexOf(meta);
                if (idx >= 0) metas.splice(idx, 1);
                card.remove();
                updateTitle();
                if (metas.length === 0) {
                    dom.clear(grid);
                    dom.create({parent: grid, cssClassName: 'upload-empty', text: lang.t('noResults') || 'Keine Dateien mehr'});
                    uploadBtn.disabled = true;
                    uploadBtn.classList.add('hidden');
                }
            },
        });

        // Vorschau (Bild) oder Datei-Icon
        if (meta.file.type.startsWith('image/')) {
            const url = URL.createObjectURL(meta.file);
            dom.create({parent: card, tagName: 'img', cssClassName: 'upload-thumb', src: url, attr: {alt: meta.file.name}});
        } else {
            dom.create({parent: card, cssClassName: 'upload-thumb upload-file-icon', text: '🎬 ' + meta.file.type});
        }
        dom.create({parent: card, tagName: 'span', cssClassName: 'upload-filename', text: shortFilename(meta.file.name), attr: {title: meta.file.name}});

        const titleIn = makeClearable(dom.create({parent: card, tagName: 'input', type: 'text', cssClassName: 'input input-sm', attr: {placeholder: lang.t('title'), value: meta.title}}));
        titleIn.addEventListener('input', () => { meta.title = titleIn.value; });
        const descIn = makeClearable(dom.create({parent: card, tagName: 'input', type: 'text', cssClassName: 'input input-sm', attr: {placeholder: 'Description'}}));
        descIn.addEventListener('input', () => { meta.description = descIn.value; });
        const altIn = makeClearable(dom.create({parent: card, tagName: 'input', type: 'text', cssClassName: 'input input-sm', attr: {placeholder: 'Alt-Text'}}));
        altIn.addEventListener('input', () => { meta.altName = altIn.value; });
        const tagsIn = makeClearable(dom.create({parent: card, tagName: 'input', type: 'text', cssClassName: 'input input-sm', attr: {placeholder: lang.t('tags')}}));
        tagsIn.addEventListener('input', () => { meta.tags = tagsIn.value; });

        const wmPicker = WatermarkPicker({
            selected: meta.watermark,
            onChange: (id) => { meta.watermark = id; },
        });
        card.append(wmPicker);
    });

    // Progress-Bar + Upload-Button
    const footer = dom.create({parent: body, cssClassName: 'upload-footer'});
    const progressWrap = dom.create({parent: footer, cssClassName: 'upload-progress hidden'});
    const progressBar = dom.create({parent: progressWrap, cssClassName: 'upload-progress-bar'});
    const progressText = dom.create({parent: progressWrap, cssClassName: 'upload-progress-text', text: '0%'});
    const uploadBtn = textButton({
        parent: footer, icon: 'upload', text: lang.t('upload'), variant: 'primary',
        onClick: null,
        attr: {},
    });
    uploadBtn.addEventListener('click', async () => {
        uploadBtn.disabled = true;
        progressWrap.classList.remove('hidden');
        try {
            const ids = await uploadFiles({metas, onProgress: (pct) => {
                progressBar.style.width = pct + '%';
                progressText.textContent = Math.round(pct) + '%';
            }});
            close();
            onDone?.(ids);
        } catch (err) {
            console.error('Upload-Fehler:', err);
            if (window.juleError) window.juleError('Upload: ' + err.message);
            uploadBtn.disabled = false;
        }
    });
};

// ---------- Upload aller Dateien mit Progress (pro Datei ein XHR) ----------
export const uploadFiles = ({metas, onProgress}) => new Promise((resolve, reject) => {
    const ids = [];
    let done = 0;
    const total = metas.length;
    // Mindestens 1 Sekunde Progress sichtbar: starte Timer
    const startTime = Date.now();
    const MIN_DURATION = 1000;

    if (total === 0) return resolve([]);

    let failed = null;
    metas.forEach((meta) => {
        const fd = new FormData();
        fd.append('file', meta.file, meta.file.name);
        fd.append('title', meta.title);
        fd.append('description', meta.description);
        fd.append('altName', meta.altName);
        fd.append('tags', meta.tags);
        fd.append('watermark', meta.watermark);

        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/saveMedia');
        const token = ajax.getToken();
        if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);

        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
                const overall = ((done + e.loaded / e.total) / total) * 100;
                onProgress?.(overall);
            }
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
                // Mindestens 1 Sekunde anzeigen
                const elapsed = Date.now() - startTime;
                const wait = Math.max(0, MIN_DURATION - elapsed);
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
                const elapsed = Date.now() - startTime;
                setTimeout(() => {
                    if (ids.length === 0) reject(new Error(failed));
                    else resolve(ids);
                }, Math.max(0, MIN_DURATION - elapsed));
            }
        };
        xhr.send(fd);
    });
});
