'use strict';

// Modal: Wasserzeichen-Verwaltung (Upload + Übersicht + Löschen)
// Styleguide: .form/.form-field für das Upload-Formular, .card + .overlay-actions in der Übersicht

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {iconButton, textButton} from '../icons.js';
import {makeClearable} from '../helpers.js';

export const openWatermarksModal = () => {
    const {body} = openModal({title: lang.t('watermarks'), wide: true});

    const layout = dom.create({parent: body, cssClassName: 'media-layout'});
    const left = dom.create({parent: layout, cssClassName: 'media-upload'});
    const right = dom.create({parent: layout, cssClassName: 'media-overview'});

    // ---------- Upload-Formular (Styleguide: .form) ----------
    dom.create({parent: left, tagName: 'h3', text: lang.t('upload')});
    const form = dom.create({parent: left, tagName: 'form', cssClassName: 'form media-upload-form'});

    const field = (labelText, input) => {
        const wrap = dom.create({parent: form, cssClassName: 'form-field'});
        dom.create({parent: wrap, tagName: 'label', cssClassName: 'form-label', text: labelText});
        wrap.append(input);
        makeClearable(input);
        return input;
    };

    const fileInput = field(lang.t('file') || 'Datei', dom.create({
        tagName: 'input', type: 'file', attr: {accept: 'image/*', required: 'required'},
    }));
    const titleInput = field(lang.t('title'), dom.create({
        tagName: 'input', type: 'text', cssClassName: 'input', attr: {name: 'title', placeholder: lang.t('title')},
    }));
    const sizeInput = field('Größe %', dom.create({
        tagName: 'input', type: 'number', cssClassName: 'input', attr: {value: '10', name: 'size', min: '1', max: '100'},
    }));
    const opacityInput = field('Deckkraft %', dom.create({
        tagName: 'input', type: 'number', cssClassName: 'input', attr: {value: '80', name: 'opacity', min: '0', max: '100'},
    }));
    const posSelect = field('Position', dom.create({tagName: 'select', cssClassName: 'input', name: 'position'}));
    ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'center'].forEach(p => {
        dom.create({parent: posSelect, tagName: 'option', attr: {value: p}, text: p});
    });
    const blendSelect = field('Blending', dom.create({tagName: 'select', cssClassName: 'input', name: 'blendMode'}));
    ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten'].forEach(b => {
        dom.create({parent: blendSelect, tagName: 'option', attr: {value: b}, text: b});
    });
    const tilingCheckbox = dom.create({parent: form, cssClassName: 'form-field'});
    const tilingLabel = dom.create({parent: tilingCheckbox, tagName: 'label', cssClassName: 'checkbox-label'});
    const tilingInput = dom.create({parent: tilingLabel, tagName: 'input', type: 'checkbox', attr: {name: 'tiling', value: 'true'}});
    dom.create({parent: tilingLabel, tagName: 'span', text: 'Kacheln (Tiling)'});

    const actions = dom.create({parent: form, cssClassName: 'form-actions'});
    textButton({parent: actions, icon: 'upload', text: lang.t('upload'), variant: 'primary', type: 'submit'});

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.append('file', fileInput.files[0]);
        fd.append('title', titleInput.value);
        fd.append('size', sizeInput.value);
        fd.append('opacity', opacityInput.value);
        fd.append('position', posSelect.value);
        fd.append('blendMode', blendSelect.value);
        fd.append('tiling', tilingInput.checked ? 'true' : 'false');
        const res = await ajax.saveWatermark(fd);
        if (res.status === 'success') {
            form.reset();
            await renderOverview();
        }
    });

    // ---------- Übersicht (Styleguide: .card + .overlay-actions oben rechts) ----------
    const renderOverview = async () => {
        dom.clear(right);
        dom.create({parent: right, tagName: 'h3', text: lang.t('watermarks')});
        const scroll = dom.create({parent: right, cssClassName: 'media-grid-scroll'});
        const grid = dom.create({parent: scroll, cssClassName: 'media-grid'});
        const res = await ajax.loadWatermarks();
        const wms = res.payload || [];
        if (!wms.length) {
            dom.create({parent: grid, cssClassName: 'media-empty', text: lang.t('noResults')});
            return;
        }
        wms.forEach(wm => {
            const card = dom.create({parent: grid, cssClassName: 'card media-card'});
            const thumbWrap = dom.create({parent: card, cssClassName: 'card-thumb-wrap media-thumb-wrap overlay-host'});
            dom.create({
                parent: thumbWrap, tagName: 'img', src: `/api/getImg/watermarks/${wm.filename}`,
                cssClassName: 'media-thumb wm-thumb', attr: {alt: wm.title || ''},
            });
            const actionsEl = dom.create({parent: thumbWrap, cssClassName: 'overlay-actions'});
            iconButton({
                parent: actionsEl, icon: 'trash', title: lang.t('delete'), variant: 'overlay danger',
                onClick: async () => {
                    if (!confirm(`${lang.t('delete')}?`)) return;
                    await ajax.deleteWatermark(wm.id);
                    await renderOverview();
                },
            });
            const meta = dom.create({parent: card, cssClassName: 'card-meta media-meta'});
            dom.create({parent: meta, tagName: 'span', cssClassName: 'card-title media-title', text: wm.title || wm.id});
        });
    };

    renderOverview();
};
