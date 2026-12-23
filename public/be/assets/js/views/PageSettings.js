'use strict';

// Modal: Seiteneinstellungen – Tab-Menü: Allgemein / Medien / SEO & OG.
// Vererbung: leere Felder zeigen an, von welcher Parent-Seite sie geerbt werden.

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {setIcon, textButton} from '../icons.js';
import {makeClearable, makeSwitch} from '../helpers.js';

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
    for (let i = chain.length - 2; i >= 0; i--) {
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

export const openPageSettingsModal = async ({page, structure, lang: pageLang, onSaved = null}) => {
    const pages = structure.pages;
    const {body, footer, close} = openModal({title: `${lang.t('pageSettings')}: ${page.title || page.id}`, wide: true});

    // Info-Leiste: ID, Daten
    const info = dom.create({parent: body, cssClassName: 'info-bar settings-info'});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('id')}: ${page.id}`});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('crDate')}: ${fmtDate(page.crDate)}`});
    dom.create({parent: info, tagName: 'span', text: `${lang.t('chDate')}: ${fmtDate(page.chDate)}`});

    const form = dom.create({parent: body, tagName: 'form', cssClassName: 'form settings-form'});

    // ---------- Tab-Menü ----------
    const tabs = dom.create({parent: form, cssClassName: 'tabs', attr: {role: 'tablist'}});
    const panels = {};
    const makeTab = (id, labelKey, active = false) => {
        const btn = dom.create({
            parent: tabs, tagName: 'button', type: 'button',
            cssClassName: 'tab-btn' + (active ? ' active' : ''), attr: {role: 'tab', 'data-tab': id},
            text: lang.t(labelKey),
        });
        const panel = dom.create({parent: form, cssClassName: 'tab-panel' + (active ? '' : ' hidden'), attr: {role: 'tabpanel'}});
        panels[id] = panel;
        btn.addEventListener('click', () => {
            tabs.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
            Object.entries(panels).forEach(([pid, p]) => p.classList.toggle('hidden', pid !== id));
        });
        return panel;
    };
    const pGeneral = makeTab('general', 'tabGeneral', true);
    const pMedia = makeTab('media', 'tabMedia');
    const pSEO = makeTab('seo', 'tabSEO');

    // Helper für Felder (mit Clear-Button + Vererbungs-Hinweis)
    const field = (panel, labelText, input, inheritField) => {
        const wrap = dom.create({parent: panel, cssClassName: 'form-field settings-field'});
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

    // slugify lokal (gleich wie Server helpers.slugify)
    const slugifyLocal = (text) => String(text || '')
        .toLowerCase()
        .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
        .replace(/Ä/g, 'ae').replace(/Ö/g, 'oe').replace(/Ü/g, 'ue')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

    // ---------- Tab: Allgemein ----------
    const titleIn = field(pGeneral, lang.t('title'), dom.create({tagName: 'input', cssClassName: 'input', attr: {value: page.title || ''}}));
    const slugIn = field(pGeneral, lang.t('slug'), dom.create({tagName: 'input', cssClassName: 'input', attr: {value: page.slug || ''}}));
    // Funktionsseiten: Slug ist die feste Route → nicht änderbar (serverseitig zusätzlich erzwungen)
    if (page.system) slugIn.disabled = true;

    // Auto-Slug: Titel ändern → Slug neu generieren, solange Slug nicht manuell bearbeitet wurde
    let slugManuallyEdited = false;
    slugIn.addEventListener('input', () => { slugManuallyEdited = true; });
    titleIn.addEventListener('input', () => {
        if (!slugManuallyEdited) {
            slugIn.value = slugifyLocal(titleIn.value);
        }
    });
    const descIn = field(pGeneral, lang.t('pageDescription'), dom.create({tagName: 'textarea', cssClassName: 'input', attr: {rows: '3'}}), 'description');
    descIn.value = page.description || '';
    const visWrap = dom.create({parent: pGeneral, cssClassName: 'form-field settings-field'});
    const visibleIn = makeSwitch(dom.create({parent: visWrap, tagName: 'input', type: 'checkbox', attr: page.visible !== false ? {checked: 'checked'} : {}}), lang.t('visible'));
    const menuWrap = dom.create({parent: pGeneral, cssClassName: 'form-field settings-field'});
    const menuIn = makeSwitch(dom.create({parent: menuWrap, tagName: 'input', type: 'checkbox', attr: page.menuVisible !== false ? {checked: 'checked'} : {}}), lang.t('menuVisible'));
    // Newsletter-Float auf dieser Seite deaktivieren (global in Settings → Allgemein aktiv)
    const nlFloatWrap = dom.create({parent: pGeneral, cssClassName: 'form-field settings-field'});
    const nlFloatIn = makeSwitch(dom.create({parent: nlFloatWrap, tagName: 'input', type: 'checkbox', attr: page.newsletterFloatDisabled === true ? {checked: 'checked'} : {}}), lang.t('newsletterFloatDisablePage'));
    // Footer-Seite: erscheint im Footer-Menü auf allen Seiten (Reihenfolge in der Seitenstruktur per DnD)
    // Nicht für root und Funktionsseiten (Systemseiten haben feste Routen, nie im Footer)
    let footerIn = null;
    if (page.id !== 'root' && !page.system) {
        const footerWrap = dom.create({parent: pGeneral, cssClassName: 'form-field settings-field'});
        footerIn = makeSwitch(dom.create({parent: footerWrap, tagName: 'input', type: 'checkbox', attr: page.footer === true ? {checked: 'checked'} : {}}), lang.t('footerSwitch'));
    }

    // ---------- Tab: Medien ----------
    const imgField = (panel, labelText, currentID, inheritField) => {
        const wrap = dom.create({parent: panel, cssClassName: 'form-field settings-field'});
        const labelRow = dom.create({parent: wrap, cssClassName: 'form-label-row settings-label-row'});
        dom.create({parent: labelRow, tagName: 'label', cssClassName: 'form-label', text: labelText});
        if (inheritField) {
            const parent = inheritedFrom(pages, page, inheritField);
            if (parent) dom.create({parent: labelRow, tagName: 'span', cssClassName: 'inherited-hint', text: `⇡ ${lang.t('inheritedFrom')}: ${parent.title || parent.id}`});
        }
        let curID = currentID || '';
        const preview = dom.create({parent: wrap, cssClassName: 'image-preview-thumb'});
        const renderThumb = () => { preview.innerHTML = curID ? `<img src="/api/getImg/media/${curID}_160" alt="">` : ''; };
        renderThumb();
        textButton({
            parent: wrap, text: lang.t('selectImage'), size: 'sm',
            onClick: async () => { curID = await pickImage(curID); renderThumb(); },
        });
        return () => curID;
    };
    const getPreviewID = imgField(pMedia, lang.t('previewImage'), page.previewImage, 'previewImage');
    const getOgImageID = imgField(pMedia, lang.t('ogImage'), page.ogImage, 'ogImage');

    // ---------- Tab: SEO & OG ----------
    const metaTitleIn = field(pSEO, lang.t('metaTitle'), dom.create({tagName: 'input', cssClassName: 'input', attr: {value: page.metaTitle || ''}}), 'metaTitle');
    const metaDescIn = field(pSEO, lang.t('metaDescription'), dom.create({tagName: 'textarea', cssClassName: 'input', attr: {rows: '2'}}), 'metaDescription');
    metaDescIn.value = page.metaDescription || '';
    const metaKwIn = field(pSEO, lang.t('metaKeywords'), dom.create({tagName: 'input', cssClassName: 'input', attr: {value: (page.metaKeywords || []).join(', ')}}), 'metaKeywords');
    const ogTitleIn = field(pSEO, lang.t('ogTitle'), dom.create({tagName: 'input', cssClassName: 'input', attr: {value: page.ogTitle || ''}}), 'ogTitle');
    const ogDescIn = field(pSEO, lang.t('ogDescription'), dom.create({tagName: 'textarea', cssClassName: 'input', attr: {rows: '2'}}), 'ogDescription');
    ogDescIn.value = page.ogDescription || '';

    // ---------- Speichern ----------
    const formActions = dom.create({parent: footer, cssClassName: 'form-actions'});
    dom.create({
        parent: formActions, tagName: 'button', type: 'button', cssClassName: 'btn btn-primary', text: lang.t('save'),
        listeners: {click: () => form.requestSubmit()},
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await ajax.savePage({
            ...page,
            title: titleIn.value,
            slug: slugifyLocal(slugIn.value) || slugifyLocal(titleIn.value) || page.slug,
            description: descIn.value,
            visible: visibleIn.checked,
            menuVisible: menuIn.checked,
            newsletterFloatDisabled: nlFloatIn.checked,
            footer: footerIn ? footerIn.checked : page.footer === true,
            previewImage: getPreviewID(),
            ogImage: getOgImageID(),
            metaTitle: metaTitleIn.value,
            metaDescription: metaDescIn.value,
            metaKeywords: metaKwIn.value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean),
            ogTitle: ogTitleIn.value,
            ogDescription: ogDescIn.value,
        });
        // Wenn ein onSaved-Callback übergeben wurde (z. B. aus der Struktur-Ansicht),
        // damit arbeiten statt die ganze Seite neu zu laden – so bleibt das
        // darunterliegende Modal erhalten.
        if (onSaved) {
            close();
            onSaved();
        } else {
            location.reload();
        }
    });
};
