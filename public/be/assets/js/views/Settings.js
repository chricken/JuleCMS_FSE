'use strict';

// Modal: Einstellungen (Settings) – mit Tab-Menü: Allgemein / E-Mail / KI (LLM)

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {makeClearable, makeSwitch} from '../helpers.js';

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
    const tMail = makeTab('mail', 'tabMail');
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

    // ---------- Tab: E-Mail (SMTP) ----------
    const pMail = panels.mail;
    const smtpHost = field(pMail, 'SMTP Host', dom.create({tagName: 'input', cssClassName: 'input', attr: {value: s.smtpHost || ''}}));
    const smtpPort = field(pMail, 'SMTP Port', dom.create({tagName: 'input', type: 'number', cssClassName: 'input', attr: {value: String(s.smtpPort || 465)}}));
    const smtpUser = field(pMail, 'SMTP Benutzer', dom.create({tagName: 'input', cssClassName: 'input', attr: {value: s.smtpUser || ''}}));
    const smtpPass = field(pMail, 'SMTP Passwort', dom.create({tagName: 'input', type: 'password', cssClassName: 'input', attr: {placeholder: s.smtpPass === '***' ? '***' : ''}}));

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
