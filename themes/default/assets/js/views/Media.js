'use strict';

// Modal: Medien-Verwaltung (Upload + Übersicht + Bearbeiten + Löschen)

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {openFileSelect, openUploadModal} from '../upload.js';

export const openMediaModal = () => {
    const {body, close} = openModal({title: lang.t('media'), wide: true});

    const layout = dom.create({parent: body, cssClassName: 'media-layout'});
    const left = dom.create({parent: layout, cssClassName: 'media-upload'});
    const right = dom.create({parent: layout, cssClassName: 'media-overview'});

    // Upload-Bereich: Button öffnet System-Fileselect → Upload-Modal
    dom.create({parent: left, tagName: 'h3', text: lang.t('upload')});
    const uploadBtn = dom.create({
        parent: left, tagName: 'button', cssClassName: 'btn btn-primary',
        text: '⬆ ' + lang.t('upload'),
        listeners: {
            click: async () => {
                const files = await openFileSelect({accept: 'image/*,video/*', multiple: true});
                if (!files.length) return;
                openUploadModal({
                    files,
                    onDone: async () => { await renderOverview(); },
                });
            },
        },
    });
    dom.create({parent: left, tagName: 'p', cssClassName: 'media-hint', text: 'Bilder & Videos, mehrere auf einmal'});

    const form = dom.create({parent: left, tagName: 'form', cssClassName: 'media-upload-form hidden'});
    const fileInput = dom.create({parent: form, tagName: 'input', type: 'file', attr: {accept: 'image/*', required: 'required'}});
    const titleInput = dom.create({parent: form, tagName: 'input', attr: {placeholder: lang.t('title'), name: 'title'}});
    const tagsInput = dom.create({parent: form, tagName: 'input', attr: {placeholder: lang.t('tags') + ' (Komma-getrennt)', name: 'tags'}});
    const wmSelect = dom.create({parent: form, tagName: 'select', name: 'watermark'});
    dom.create({parent: wmSelect, tagName: 'option', attr: {value: ''}, text: '— Wasserzeichen —'});
    const descInput = dom.create({parent: form, tagName: 'textarea', attr: {placeholder: 'Beschreibung', name: 'description'}});
    dom.create({
        parent: form, tagName: 'button', type: 'submit', cssClassName: 'btn btn-primary', text: lang.t('upload'),
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.append('file', fileInput.files[0]);
        fd.append('title', titleInput.value);
        fd.append('tags', tagsInput.value);
        fd.append('watermark', wmSelect.value);
        fd.append('description', descInput.value);
        const res = await ajax.saveMedia(fd);
        if (res.status === 'success') {
            form.reset();
            await renderOverview();
        }
    });

    // Wasserzeichen-Optionen laden
    ajax.loadWatermarks().then(res => {
        (res.payload || []).forEach(wm => {
            dom.create({parent: wmSelect, tagName: 'option', attr: {value: wm.id}, text: wm.title});
        });
    });

    // Übersicht
    const renderOverview = async () => {
        dom.clear(right);
        dom.create({parent: right, tagName: 'h3', text: lang.t('media')});
        const grid = dom.create({parent: right, cssClassName: 'media-grid'});
        const res = await ajax.loadMedia();
        const media = res.payload || [];
        if (!media.length) {
            dom.create({parent: grid, cssClassName: 'media-empty', text: lang.t('noResults')});
            return;
        }
        media.forEach(m => {
            const card = dom.create({parent: grid, cssClassName: 'media-card', attr: {'data-media-id': m.id}});
            const thumb = m.resized?.slice(-1)[0]?.filename || m.filename;
            dom.create({parent: card, tagName: 'img', src: `/api/getImg/media/${thumb}`, cssClassName: 'media-thumb', attr: {alt: m.title || ''}});
            dom.create({parent: card, tagName: 'span', cssClassName: 'media-title', text: m.title || m.id});
            const actions = dom.create({parent: card, cssClassName: 'media-actions'});
            dom.create({
                parent: actions, tagName: 'button', cssClassName: 'btn btn-small', text: lang.t('edit'),
                listeners: {click: () => openEditMedia(m, renderOverview)},
            });
            dom.create({
                parent: actions, tagName: 'button', cssClassName: 'btn btn-small btn-danger', text: lang.t('delete'),
                listeners: {
                    click: async () => {
                        if (!confirm(`${lang.t('delete')}?`)) return;
                        await ajax.deleteMedia(m.id);
                        await renderOverview();
                    },
                },
            });
        });
    };

    const openEditMedia = (m, onSaved) => {
        const {body: editBody, close: editClose} = openModal({title: `${lang.t('edit')}: ${m.title || m.id}`});
        const form = dom.create({parent: editBody, tagName: 'form', cssClassName: 'media-edit-form'});
        const title = dom.create({parent: form, tagName: 'input', attr: {value: m.title || '', placeholder: lang.t('title')}});
        const desc = dom.create({parent: form, tagName: 'textarea', attr: {placeholder: 'Beschreibung'}, text: m.description || ''});
        const alt = dom.create({parent: form, tagName: 'input', attr: {value: m.altName || '', placeholder: 'Alt-Text'}});
        const tags = dom.create({parent: form, tagName: 'input', attr: {value: (m.tags || []).join(', '), placeholder: lang.t('tags')}});
        dom.create({
            parent: form, tagName: 'button', type: 'submit', cssClassName: 'btn btn-primary', text: lang.t('save'),
        });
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

    renderOverview();
};
