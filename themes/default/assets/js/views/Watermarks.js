'use strict';

// Modal: Wasserzeichen-Verwaltung (Upload + Übersicht + Löschen)

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';

export const openWatermarksModal = () => {
    const {body} = openModal({title: lang.t('watermarks'), wide: true});

    const layout = dom.create({parent: body, cssClassName: 'media-layout'});
    const left = dom.create({parent: layout, cssClassName: 'media-upload'});
    const right = dom.create({parent: layout, cssClassName: 'media-overview'});

    // Upload
    dom.create({parent: left, tagName: 'h3', text: lang.t('upload')});
    const form = dom.create({parent: left, tagName: 'form', cssClassName: 'media-upload-form'});
    const fileInput = dom.create({parent: form, tagName: 'input', type: 'file', attr: {accept: 'image/*', required: 'required'}});
    const titleInput = dom.create({parent: form, tagName: 'input', attr: {placeholder: lang.t('title'), name: 'title'}});
    const sizeInput = dom.create({parent: form, tagName: 'input', type: 'number', attr: {value: '10', name: 'size', placeholder: 'Größe %', min: '1', max: '100'}});
    const opacityInput = dom.create({parent: form, tagName: 'input', type: 'number', attr: {value: '80', name: 'opacity', placeholder: 'Deckkraft %', min: '0', max: '100'}});
    const posSelect = dom.create({parent: form, tagName: 'select', name: 'position'});
    ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'center'].forEach(p => {
        dom.create({parent: posSelect, tagName: 'option', attr: {value: p}, text: p});
    });
    const blendSelect = dom.create({parent: form, tagName: 'select', name: 'blendMode'});
    ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten'].forEach(b => {
        dom.create({parent: blendSelect, tagName: 'option', attr: {value: b}, text: b});
    });
    const tilingCheckbox = dom.create({parent: form, tagName: 'label', cssClassName: 'checkbox-label'});
    dom.create({parent: tilingCheckbox, tagName: 'input', type: 'checkbox', name: 'tiling', attr: {value: 'true'}});
    dom.create({parent: tilingCheckbox, tagName: 'span', text: ' Kacheln (Tiling)'});
    dom.create({parent: form, tagName: 'button', type: 'submit', cssClassName: 'btn btn-primary', text: lang.t('upload')});

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.append('file', fileInput.files[0]);
        fd.append('title', titleInput.value);
        fd.append('size', sizeInput.value);
        fd.append('opacity', opacityInput.value);
        fd.append('position', posSelect.value);
        fd.append('blendMode', blendSelect.value);
        fd.append('tiling', tilingCheckbox.querySelector('input').checked ? 'true' : 'false');
        const res = await ajax.saveWatermark(fd);
        if (res.status === 'success') {
            form.reset();
            await renderOverview();
        }
    });

    // Übersicht
    const renderOverview = async () => {
        dom.clear(right);
        dom.create({parent: right, tagName: 'h3', text: lang.t('watermarks')});
        const grid = dom.create({parent: right, cssClassName: 'media-grid'});
        const res = await ajax.loadWatermarks();
        const wms = res.payload || [];
        if (!wms.length) {
            dom.create({parent: grid, cssClassName: 'media-empty', text: lang.t('noResults')});
            return;
        }
        wms.forEach(wm => {
            const card = dom.create({parent: grid, cssClassName: 'media-card'});
            dom.create({parent: card, tagName: 'img', src: `/api/getImg/watermarks/${wm.filename}`, cssClassName: 'media-thumb wm-thumb', attr: {alt: wm.title}});
            dom.create({parent: card, tagName: 'span', cssClassName: 'media-title', text: wm.title || wm.id});
            const actions = dom.create({parent: card, cssClassName: 'media-actions'});
            dom.create({
                parent: actions, tagName: 'button', cssClassName: 'btn btn-small btn-danger', text: lang.t('delete'),
                listeners: {
                    click: async () => {
                        if (!confirm(`${lang.t('delete')}?`)) return;
                        await ajax.deleteWatermark(wm.id);
                        await renderOverview();
                    },
                },
            });
        });
    };

    renderOverview();
};
