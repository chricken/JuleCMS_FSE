'use strict';

// Modal: Einstellungen (Settings) – mit Tab-Menü: Allgemein / E-Mail / KI (LLM)

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {makeClearable, makeSwitch} from '../helpers.js';
import {openMediaPicker} from '../blocks.js';
import {mediaThumb} from '../mediaThumb.js';

// Ein Media-Pick-Feld: Thumb-Vorschau + "Auswählen"-Button + Entfernen.
// Liefert {wrap, getID} zurück. mediaList = Media-Overview für Thumbs.
const mediaPickField = (parent, label, currentID, mediaList) => {
    const wrap = dom.create({parent, cssClassName: 'form-field settings-field media-pick-field'});
    dom.create({parent: wrap, tagName: 'label', cssClassName: 'form-label', text: label});
    const row = dom.create({parent: wrap, cssClassName: 'media-pick-row'});
    const thumbWrap = dom.create({parent: row, cssClassName: 'media-pick-thumb'});
    let current = currentID || null;

    const clearBtn = dom.create({
        parent: row, tagName: 'button', type: 'button', cssClassName: 'btn btn-sm btn-danger',
        text: 'Entfernen',
    });

    const renderThumb = () => {
        dom.clear(thumbWrap);
        if (current) {
            const m = mediaList.find(x => x.id === current);
            if (m) mediaThumb({parent: thumbWrap, m, cls: 'media-pick-thumb-img', imgCls: 'media-pick-thumb-img'});
        }
        clearBtn.toggleAttribute('disabled', !current);
    };
    renderThumb();

    dom.create({
        parent: row, tagName: 'button', type: 'button', cssClassName: 'btn btn-sm', text: 'Bild auswählen',
        listeners: {click: () => openMediaPicker({
            item: {images: []}, saver: () => {}, renderThumbs: () => {},
            single: true,
            onPickSingle: (id) => { current = id; renderThumb(); },
        })},
    });
    clearBtn.addEventListener('click', () => { current = null; renderThumb(); });

    return {wrap, getID: () => current};
};

export const openSettingsModal = async () => {
    const res = await ajax.loadSettings();
    const s = res.payload || {};
    const {body, footer} = openModal({title: lang.t('settings'), wide: true});

    const form = dom.create({parent: body, tagName: 'form', cssClassName: 'form settings-form'});

    // ---------- Tab-Menü ----------
    const tabs = dom.create({parent: form, cssClassName: 'tabs', attr: {role: 'tablist'}});
    const panels = {};
    const makeTab = (id, labelKey) => {
        const btn = dom.create({
            parent: tabs, tagName: 'button', type: 'button',
            cssClassName: 'tab-btn', attr: {role: 'tab', 'data-tab': id},
            text: lang.t(labelKey),
        });
        const panel = dom.create({parent: form, cssClassName: 'tab-panel hidden', attr: {role: 'tabpanel', 'data-panel': id}});
        panels[id] = panel;
        btn.addEventListener('click', () => {
            tabs.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
            Object.entries(panels).forEach(([pid, p]) => p.classList.toggle('hidden', pid !== id));
        });
        return {btn, panel};
    };
    const tGeneral = makeTab('general', 'tabGeneral');
    const tGraphics = makeTab('graphics', 'tabGraphics');
    const tMail = makeTab('mail', 'tabMail');
    const tNewsletter = makeTab('newsletter', 'tabNewsletterSettings');
    const tLLM = makeTab('llm', 'tabLLM');
    tGeneral.btn.classList.add('active');
    tGeneral.panel.classList.remove('hidden');

    // Helper für Felder (mit Clear-Button)
    const field = (parentPanel, label, input) => {
        const wrap = dom.create({parent: parentPanel, cssClassName: 'form-field settings-field'});
        dom.create({parent: wrap, tagName: 'label', cssClassName: 'form-label', text: label});
        wrap.append(input);
        makeClearable(input);
        return input;
    };

    // ---------- Tab: Allgemein ----------
    const pGeneral = panels.general;
    const themesRes = await ajax.loadThemes();
    const themeSelect = dom.create({parent: pGeneral, tagName: 'select', cssClassName: 'input'});
    (themesRes.payload || []).forEach(t => {
        const opt = dom.create({parent: themeSelect, tagName: 'option', attr: {value: t}, text: t});
        if (t === s.theme) opt.selected = true;
    });
    field(pGeneral, lang.t('theme'), themeSelect);

    const baseURL = field(pGeneral, lang.t('baseURL'), dom.create({
        tagName: 'input', type: 'text', cssClassName: 'input', attr: {value: s.baseURL || ''},
    }));

    const adminWrap = dom.create({parent: pGeneral, cssClassName: 'form-field settings-field'});
    const showAdmin = makeSwitch(dom.create({
        parent: adminWrap, tagName: 'input', type: 'checkbox', attr: s.showAdminLink !== false ? {checked: 'checked'} : {},
    }), lang.t('showAdminLink'));

    const ssgDeb = field(pGeneral, lang.t('ssgDebounce'), dom.create({
        tagName: 'input', type: 'number', cssClassName: 'input',
        attr: {value: String(s.ssgDebounceMs || 5000), min: '500', step: '500'},
    }));

    const adminEmail = field(pGeneral, 'Admin E-Mail', dom.create({
        tagName: 'input', type: 'email', cssClassName: 'input', attr: {value: s.adminEmail || ''},
    }));

    // ---------- Tab: Grafiken ----------
    // Vier globale Bilder: Icon (Favicon), Hintergrund (mit Switch), Titel-Grafik (Header), Footer-Grafik.
    // Alle optional – kein Theme muss sie verwenden.
    const pGraphics = panels.graphics;
    const mediaRes = await ajax.loadMedia();
    const mediaList = Array.isArray(mediaRes.payload) ? mediaRes.payload : [];

    const siteIconPick = mediaPickField(pGraphics, 'Seiten-Icon (Favicon + Logo)', s.siteIcon, mediaList);
    const bgPick = mediaPickField(pGraphics, 'Hintergrundbild', s.backgroundImage, mediaList);
    const bgWrap = dom.create({parent: pGraphics, cssClassName: 'form-field settings-field'});
    const bgEnabled = makeSwitch(dom.create({
        parent: bgWrap, tagName: 'input', type: 'checkbox', attr: s.backgroundImageEnabled ? {checked: 'checked'} : {},
    }), 'Hintergrundbild als Seitenhintergrund verwenden');
    const headerPick = mediaPickField(pGraphics, 'Titel-Grafik (Header)', s.headerImage, mediaList);
    const footerPick = mediaPickField(pGraphics, 'Footer-Grafik', s.footerImage, mediaList);

    // ---------- Tab: E-Mail (SMTP) ----------
    const pMail = panels.mail;
    const smtpHost = field(pMail, 'SMTP Host', dom.create({tagName: 'input', cssClassName: 'input', attr: {value: s.smtpHost || ''}}));
    const smtpPort = field(pMail, 'SMTP Port', dom.create({tagName: 'input', type: 'number', cssClassName: 'input', attr: {value: String(s.smtpPort || 465)}}));
    const smtpUser = field(pMail, 'SMTP Benutzer', dom.create({tagName: 'input', cssClassName: 'input', attr: {value: s.smtpUser || ''}}));
    const smtpPass = field(pMail, 'SMTP Passwort', dom.create({tagName: 'input', type: 'password', cssClassName: 'input', attr: {placeholder: s.smtpPass === '***' ? '***' : ''}}));

    // ---------- Test-Mail mit Analyse ----------
    const testMailBtn = dom.create({
        parent: pMail, tagName: 'button', type: 'button', cssClassName: 'btn btn-secondary',
        text: '📧 ' + lang.t('sendTestMail'),
        styles: {marginTop: '0.75rem'},
    });
    const testMailResult = dom.create({parent: pMail, cssClassName: 'test-mail-result hidden', styles: {marginTop: '0.75rem'}});
    testMailBtn.addEventListener('click', async () => {
        testMailBtn.disabled = true;
        testMailResult.classList.remove('hidden');
        testMailResult.innerHTML = '';
        dom.create({parent: testMailResult, cssClassName: 'form-hint', text: lang.t('testMailSending')});
        try {
            const res = await ajax.sendTestMail();
            dom.clear(testMailResult);
            const p = res.payload || {};
            // Ergebnis-Kopf
            const head = dom.create({
                parent: testMailResult, tagName: 'div',
                cssClassName: 'test-mail-head ' + (res.status === 'success' ? 'is-ok' : 'is-fail'),
                text: (res.status === 'success' ? '✓ ' + lang.t('testMailSent') : '✗ ' + lang.t('testMailFailed')) + (p.to ? ` → ${p.to}` : ''),
            });
            if (p.error) dom.create({parent: testMailResult, cssClassName: 'form-error', text: p.error});
            // Analyse
            if (p.analysis?.length) {
                dom.create({parent: testMailResult, tagName: 'h4', cssClassName: 'test-mail-analysis-title', text: lang.t('testMailAnalysis')});
                const list = dom.create({parent: testMailResult, cssClassName: 'test-mail-analysis'});
                p.analysis.forEach(a => {
                    const row = dom.create({parent: list, cssClassName: 'test-mail-check ' + (a.ok ? 'is-ok' : 'is-fail')});
                    dom.create({parent: row, tagName: 'span', cssClassName: 'test-mail-check-icon', text: a.ok ? '✓' : '✗'});
                    dom.create({parent: row, tagName: 'span', cssClassName: 'test-mail-check-name', text: a.name});
                    if (a.detail) dom.create({parent: row, tagName: 'span', cssClassName: 'test-mail-check-detail', text: a.detail});
                });
            }
        } catch (e) {
            dom.clear(testMailResult);
            dom.create({parent: testMailResult, cssClassName: 'form-error', text: String(e.message || e)});
        } finally {
            testMailBtn.disabled = false;
        }
    });

    // ---------- Tab: Newsletter ----------
    const pNewsletter = panels.newsletter;
    const nlReplyTo = field(pNewsletter, lang.t('newsletterReplyTo'), dom.create({
        tagName: 'input', type: 'email', cssClassName: 'input', attr: {value: s.newsletterReplyTo || '', placeholder: s.replyToEmail || s.adminEmail || ''},
    }));
    dom.create({parent: pNewsletter, cssClassName: 'form-hint', text: lang.t('newsletterReplyToHint')});

    // ---------- Tab: KI (LLM) ----------
    const pLLM = panels.llm;
    const llmProvider = field(pLLM, 'Provider', dom.create({tagName: 'input', cssClassName: 'input', attr: {value: s.llm?.provider || '', placeholder: 'mistral, openai, ...'}}));
    const llmModel = field(pLLM, 'Model', dom.create({tagName: 'input', cssClassName: 'input', attr: {value: s.llm?.model || ''}}));
    const llmKey = field(pLLM, 'API Key', dom.create({tagName: 'input', type: 'password', cssClassName: 'input', attr: {placeholder: s.llm?.apiKey === '***' ? '***' : ''}}));

    // ---------- Speichern ----------
    const actions = dom.create({parent: footer, cssClassName: 'form-actions'});
    dom.create({
        parent: actions, tagName: 'button', type: 'button', cssClassName: 'btn btn-primary', text: lang.t('save'),
        listeners: {click: () => form.requestSubmit()},
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await ajax.saveSetting('theme', themeSelect.value);
        if (themeSelect.value !== s.theme) await ajax.selectTheme(themeSelect.value);
        await ajax.saveSetting('baseURL', baseURL.value);
        await ajax.saveSetting('showAdminLink', showAdmin.checked);
        await ajax.saveSetting('ssgDebounceMs', parseInt(ssgDeb.value, 10) || 5000);
        await ajax.saveSetting('adminEmail', adminEmail.value);
        await ajax.saveSetting('siteIcon', siteIconPick.getID());
        await ajax.saveSetting('backgroundImage', bgPick.getID());
        await ajax.saveSetting('backgroundImageEnabled', bgEnabled.checked);
        await ajax.saveSetting('headerImage', headerPick.getID());
        await ajax.saveSetting('footerImage', footerPick.getID());
        await ajax.saveSetting('smtpHost', smtpHost.value);
        await ajax.saveSetting('smtpPort', parseInt(smtpPort.value, 10) || 465);
        await ajax.saveSetting('smtpUser', smtpUser.value);
        if (smtpPass.value && smtpPass.value !== '***') await ajax.saveSetting('smtpPass', smtpPass.value);
        await ajax.saveSetting('newsletterReplyTo', nlReplyTo.value.trim());
        await ajax.saveSetting('llm', {
            ...(s.llm || {}),
            provider: llmProvider.value,
            model: llmModel.value,
            apiKey: llmKey.value && llmKey.value !== '***' ? llmKey.value : (s.llm?.apiKey === '***' ? undefined : llmKey.value),
        });
        alert(lang.t('saved'));
    });
};
