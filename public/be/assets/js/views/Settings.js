'use strict';

// Modal: Einstellungen (Settings) – Theme, Base-URL, showAdminLink, SSG-Debounce, SMTP, LLM, etc.

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {makeClearable} from '../helpers.js';

export const openSettingsModal = async () => {
    const res = await ajax.loadSettings();
    const s = res.payload || {};
    const {body} = openModal({title: lang.t('settings'), wide: true});

    const form = dom.create({parent: body, tagName: 'form', cssClassName: 'form settings-form'});

    // Helper für Felder
    const field = (label, input) => {
        const wrap = dom.create({parent: form, cssClassName: 'form-field settings-field'});
        dom.create({parent: wrap, tagName: 'label', cssClassName: 'form-label', text: label});
        wrap.append(input);
        makeClearable(input);
        return input;
    };

    // Theme
    const themesRes = await ajax.loadThemes();
    const themeSelect = dom.create({parent: form, tagName: 'select', cssClassName: 'input'});
    (themesRes.payload || []).forEach(t => {
        const opt = dom.create({parent: themeSelect, tagName: 'option', attr: {value: t}, text: t});
        if (t === s.theme) opt.selected = true;
    });
    field(lang.t('theme'), themeSelect);

    // Base-URL
    const baseURL = field(lang.t('baseURL'), dom.create({
        tagName: 'input', type: 'text', cssClassName: 'input', attr: {value: s.baseURL || ''},
    }));

    // showAdminLink
    const showAdmin = field(lang.t('showAdminLink'), dom.create({
        tagName: 'input', type: 'checkbox', attr: s.showAdminLink !== false ? {checked: 'checked'} : {},
    }));

    // SSG Debounce
    const ssgDeb = field(lang.t('ssgDebounce'), dom.create({
        tagName: 'input', type: 'number', cssClassName: 'input',
        attr: {value: String(s.ssgDebounceMs || 5000), min: '500', step: '500'},
    }));

    // Admin Email
    const adminEmail = field('Admin E-Mail', dom.create({
        tagName: 'input', type: 'email', cssClassName: 'input', attr: {value: s.adminEmail || ''},
    }));

    // SMTP
    dom.create({parent: form, tagName: 'h3', text: 'SMTP'});
    const smtpHost = field('SMTP Host', dom.create({tagName: 'input', cssClassName: 'input', attr: {value: s.smtpHost || ''}}));
    const smtpPort = field('SMTP Port', dom.create({tagName: 'input', type: 'number', cssClassName: 'input', attr: {value: String(s.smtpPort || 465)}}));
    const smtpUser = field('SMTP Benutzer', dom.create({tagName: 'input', cssClassName: 'input', attr: {value: s.smtpUser || ''}}));
    const smtpPass = field('SMTP Passwort', dom.create({tagName: 'input', type: 'password', cssClassName: 'input', attr: {placeholder: s.smtpPass === '***' ? '***' : ''}}));

    // LLM
    dom.create({parent: form, tagName: 'h3', text: 'LLM / KI'});
    const llmProvider = field('Provider', dom.create({tagName: 'input', cssClassName: 'input', attr: {value: s.llm?.provider || '', placeholder: 'mistral, openai, ...'}}));
    const llmModel = field('Model', dom.create({tagName: 'input', cssClassName: 'input', attr: {value: s.llm?.model || ''}}));
    const llmKey = field('API Key', dom.create({tagName: 'input', type: 'password', cssClassName: 'input', attr: {placeholder: s.llm?.apiKey === '***' ? '***' : ''}}));

    // Speichern
    const actions = dom.create({parent: form, cssClassName: 'form-actions'});
    dom.create({
        parent: actions, tagName: 'button', type: 'submit', cssClassName: 'btn btn-primary', text: lang.t('save'),
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await ajax.saveSetting('theme', themeSelect.value);
        // Theme-Wechsel triggert selectTheme für SSG
        if (themeSelect.value !== s.theme) await ajax.selectTheme(themeSelect.value);
        await ajax.saveSetting('baseURL', baseURL.value);
        await ajax.saveSetting('showAdminLink', showAdmin.checked);
        await ajax.saveSetting('ssgDebounceMs', parseInt(ssgDeb.value, 10) || 5000);
        await ajax.saveSetting('adminEmail', adminEmail.value);
        await ajax.saveSetting('smtpHost', smtpHost.value);
        await ajax.saveSetting('smtpPort', parseInt(smtpPort.value, 10) || 465);
        await ajax.saveSetting('smtpUser', smtpUser.value);
        if (smtpPass.value && smtpPass.value !== '***') await ajax.saveSetting('smtpPass', smtpPass.value);
        await ajax.saveSetting('llm', {
            ...(s.llm || {}),
            provider: llmProvider.value,
            model: llmModel.value,
            apiKey: llmKey.value && llmKey.value !== '***' ? llmKey.value : (s.llm?.apiKey === '***' ? undefined : llmKey.value),
        });
        alert(lang.t('saved'));
    });
};
