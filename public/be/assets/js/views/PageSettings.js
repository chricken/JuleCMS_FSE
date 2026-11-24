'use strict';

// Modal: Seiteneinstellungen – Titel, Slug, Description, Preview/OG-Bild, Meta, OG, Sichtbarkeit.
// Vererbung: leere Felder zeigen an, von welcher Parent-Seite sie geerbt werden.

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {setIcon} from '../icons.js';
import {makeClearable} from '../helpers.js';

// Vorfahren-Kette aus structure (clientseitig)
const ancestorsOf = (pages, page) => {
    const chain = [page];
    let cur = page;
    while (cur && cur.id !== 'root') {
        const parent = pages.find(p => (p.children || []).includes(cur.id));
        if (!parent) break;
        chain.unshift(parent);
        cur = parent;
    }
    return chain;
};

// Prüft ob ein Feld auf der Seite leer ist und von welchem Parent es geerbt würde
const inheritedFrom = (pages, page, field) => {
    const chain = ancestorsOf(pages, page);
    for (let i = chain.length - 2; i >= 0; i--) { // page selbst überspringen
        const p = chain[i];
        const val = p[field];
        if (val !== undefined && val !== null && val !== '' && (!Array.isArray(val) || val.length > 0)) {
            return p;
        }
    }
    return null;
};

const fmtDate = (ts) => ts ? new Date(Number(ts)).toLocaleString(lang.currentLanguage === 'en' ? 'en-GB' : 'de-DE') : '—';

// Bild-Auswahl-Picker (Medien) – gibt mediaID zurück
const pickImage = (currentID) => new Promise((resolve) => {
    ajax.loadMedia().then(res => {
        const media = res.payload || [];
        const {body, close} = openModal({title: lang.t('selectImage')});
        const grid = dom.create({parent: body, cssClassName: 'media-picker-grid'});
        const noneBtn = dom.create({
            parent: grid, tagName: 'button', cssClassName: 'media-picker-thumb media-picker-none' + (currentID ? '' : ' selected'),
            attr: {title: lang.t('noImage')},
            listeners: {click: () => { close(); resolve(''); }},
        });
        setIcon(noneBtn, 'close');
        media.forEach(m => {
            const thumb = m.resized?.slice(-1)[0]?.filename || m.filename;
            dom.create({
                parent: grid, tagName: 'button',
                cssClassName: 'media-picker-thumb' + (m.id === currentID ? ' selected' : ''),
                attr: {title: m.title || m.id},
                content: `<img src="/api/getImg/media/${thumb}" alt="">`,
                listeners: {click: () => { close(); resolve(m.id); }},
            });
        });
    });
});

export const openPageSettingsModal = async ({page, structure, lang: pageLang}) => {
    const pages = structure.pages;
    const {body, close} = openModal({title: `${lang.t('pageSettings')}: ${page.title || page.id}`, wide: true});

    // Info-Leiste: ID, Daten
    const info = dom.create({parent: body, cssClassName: 'info-bar settings-info'});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('id')}: ${page.id}`});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('crDate')}: ${fmtDate(page.crDate)}`});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('chDate')}: ${fmtDate(page.chDate)}`});

    const form = dom.create({parent: body, tagName: 'form', cssClassName: 'form settings-form'});

    const field = (labelText, input, inheritField) => {
        const wrap = dom.create({parent: form, cssClassName: 'form-field settings-field'});
        const labelRow = dom.create({parent: wrap, cssClassName: 'form-label-row settings-label-row'});
        dom.create({parent: labelRow, tagName: 'label', cssClassName: 'form-label', text: labelText});
        if (inheritField) {
            const parent = inheritedFrom(pages, page, inheritField);
            if (parent) {
                dom.create({
                    parent: labelRow, tagName: 'span', cssClassName: 'inherited-hint',
                    text: `⇡ ${lang.t('inheritedFrom')}: ${parent.title || parent.id}`,
                    attr: {title: `${lang.t('inheritedFrom')}: ${parent.title || parent.id}`},
                });
            }
        }
        wrap.append(input);
        makeClearable(input);
        return input;
    };

    // Basis
    dom.create({parent: form, tagName: 'h3', text: lang.t('pages')});
    const titleIn = field(lang.t('title'), dom.create({tagName: 'input', cssClassName: 'input', attr: {value: page.title || ''}}));
    const slugIn = field(lang.t('slug'), dom.create({tagName: 'input', cssClassName: 'input', attr: {value: page.slug || ''}}));
    const descIn = field(lang.t('pageDescription'), dom.create({tagName: 'textarea', cssClassName: 'input', attr: {rows: '3'}}, ), 'description');
    descIn.value = page.description || '';
    const visibleIn = field(lang.t('visible'), dom.create({tagName: 'input', type: 'checkbox', attr: page.visible !== false ? {checked: 'checked'} : {}}));
    const menuIn = field(lang.t('menuVisible'), dom.create({tagName: 'input', type: 'checkbox', attr: page.menuVisible !== false ? {checked: 'checked'} : {}}));

    // Medien-Bilder
    dom.create({parent: form, tagName: 'h3', text: lang.t('media')});
    const previewWrap = dom.create({parent: form, cssClassName: 'form-field settings-field'});
    dom.create({parent: previewWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('previewImage')});
    if (inheritedFrom(pages, page, 'previewImage')) {
        dom.create({parent: previewWrap, tagName: 'span', cssClassName: 'inherited-hint', text: `⇡ ${lang.t('inheritedFrom')}: ${inheritedFrom(pages, page, 'previewImage').title}`});
    }
    let previewID = page.previewImage || '';
    const previewPreview = dom.create({parent: previewWrap, cssClassName: 'image-preview-thumb'});
    const renderPreviewThumb = () => {
        previewPreview.innerHTML = previewID
            ? `<img src="/api/getImg/media/${previewID}_160.png" alt="">`
            : '';
    };
    renderPreviewThumb();
    dom.create({
        parent: previewWrap, tagName: 'button', type: 'button', cssClassName: 'btn btn-sm',
        text: lang.t('selectImage'),
        listeners: {click: async () => { previewID = await pickImage(previewID); renderPreviewThumb(); }},
    });

    const ogWrap = dom.create({parent: form, cssClassName: 'form-field settings-field'});
    dom.create({parent: ogWrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('ogImage')});
    let ogID = page.ogImage || '';
    const ogPreview = dom.create({parent: ogWrap, cssClassName: 'image-preview-thumb'});
    const renderOgThumb = () => { ogPreview.innerHTML = ogID ? `<img src="/api/getImg/media/${ogID}_160.png" alt="">` : ''; };
    renderOgThumb();
    dom.create({
        parent: ogWrap, tagName: 'button', type: 'button', cssClassName: 'btn btn-sm',
        text: lang.t('selectImage'),
        listeners: {click: async () => { ogID = await pickImage(ogID); renderOgThumb(); }},
    });

    // Meta + OG
    dom.create({parent: form, tagName: 'h3', text: 'SEO / Open Graph'});
    const metaTitleIn = field(lang.t('metaTitle'), dom.create({tagName: 'input', cssClassName: 'input', attr: {value: page.metaTitle || ''}}), 'metaTitle');
    const metaDescIn = field(lang.t('metaDescription'), dom.create({tagName: 'textarea', cssClassName: 'input', attr: {rows: '2'}}), 'metaDescription');
    metaDescIn.value = page.metaDescription || '';
    const metaKwIn = field(lang.t('metaKeywords'), dom.create({tagName: 'input', cssClassName: 'input', attr: {value: (page.metaKeywords || []).join(', ')}}), 'metaKeywords');
    const ogTitleIn = field(lang.t('ogTitle'), dom.create({tagName: 'input', cssClassName: 'input', attr: {value: page.ogTitle || ''}}), 'ogTitle');
    const ogDescIn = field(lang.t('ogDescription'), dom.create({tagName: 'textarea', cssClassName: 'input', attr: {rows: '2'}}), 'ogDescription');
    ogDescIn.value = page.ogDescription || '';

    const formActions = dom.create({parent: form, cssClassName: 'form-actions'});
    dom.create({parent: formActions, tagName: 'button', type: 'submit', cssClassName: 'btn btn-primary', text: lang.t('save')});

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        // Slug vor dem Speichern normalisieren (Umlaute → ae/oe/ue, Akzente entfernen, etc.)
        const slugify = (text) => String(text || '')
            .toLowerCase()
            .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
            .replace(/Ä/g, 'ae').replace(/Ö/g, 'oe').replace(/Ü/g, 'ue')
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        await ajax.savePage({
            ...page,
            title: titleIn.value,
            slug: slugify(slugIn.value) || page.slug,
            description: descIn.value,
            visible: visibleIn.checked,
            menuVisible: menuIn.checked,
            previewImage: previewID,
            ogImage: ogID,
            metaTitle: metaTitleIn.value,
            metaDescription: metaDescIn.value,
            metaKeywords: metaKwIn.value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean),
            ogTitle: ogTitleIn.value,
            ogDescription: ogDescIn.value,
        });
        close();
        location.reload();
    });
};
