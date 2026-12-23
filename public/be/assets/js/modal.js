'use strict';

// Modal-System + Login-Modal
import dom from './dom.js';
import ajax from './ajax.js';
import lang from './lang.js';
import {iconButton, setIcon} from './icons.js';

let modalRoot = null;

// Globaler ESC-Handler: schließt nur das oberste (zuletzt geöffnete) Modal.
// Wird einmalig bei initModal registriert, nicht pro Modal.
let escHandlerInstalled = false;
const installEscHandler = () => {
    if (escHandlerInstalled) return;
    escHandlerInstalled = true;
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        // Oberstes Modal = letztes .modal-overlay Kind im modalRoot
        const overlays = modalRoot?.querySelectorAll(':scope > .modal-overlay');
        const top = overlays?.[overlays.length - 1];
        if (top) {
            e.preventDefault();
            e.stopPropagation();
            top.querySelector('.modal-close')?.click();
        }
    });
};

export const initModal = () => {
    // Nur neu anlegen, wenn noch keins existiert ODER das alte nicht mehr im DOM hängt
    // (renderEditorPage leert document.body → modalRoot wäre sonst detached)
    if (modalRoot && modalRoot.isConnected) return modalRoot;
    document.getElementById('modalRoot')?.remove();
    modalRoot = dom.create({parent: document.body, cssClassName: 'modal-root', id: 'modalRoot'});
    installEscHandler();
    return modalRoot;
};

export const openModal = ({title = '', content = '', wide = false, onClose = null}) => {
    initModal(); // stellt sicher, dass modalRoot im DOM hängt
    const overlay = dom.create({parent: modalRoot, cssClassName: 'modal-overlay'});
    const modal = dom.create({
        parent: overlay,
        cssClassName: `modal${wide ? ' modal-wide' : ''}`,
        attr: {contenteditable: 'false'},
    });
    const header = dom.create({parent: modal, cssClassName: 'modal-header'});
    if (title) dom.create({parent: header, tagName: 'h2', cssClassName: 'modal-title', text: title});
    iconButton({
        parent: header, icon: 'close', title: lang.t('close'), extraCls: 'modal-close',
        onClick: () => closeModal(),
    });
    const body = dom.create({parent: modal, cssClassName: 'modal-body'});
    if (typeof content === 'string') body.innerHTML = content;
    else if (content instanceof Node) body.append(content);
    // Fester Footer am unteren Modal-Rand (scrollt nicht mit) – Bedienelemente immer erreichbar
    const footer = dom.create({parent: modal, cssClassName: 'modal-footer'});

    const closeModal = () => {
        overlay.remove();
        onClose?.();
    };
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal();
    });
    return {modal, body, footer, close: closeModal};
};

// ---------- Login-Modal (Magic-Link, kein Passwort) ----------
export const openLoginModal = ({adminEmailSet = true, onSuccess}) => {
    const {body, footer, close} = openModal({title: lang.t('login')});
    const form = dom.create({parent: body, tagName: 'form', cssClassName: 'form login-form'});

    // Keine Admin-Mail hinterlegt → nur Hinweis, keine Eingabemaske
    if (!adminEmailSet) {
        dom.create({parent: form, tagName: 'p', cssClassName: 'form-error', text: lang.t('noAdminEmail')});
        return;
    }

    dom.create({parent: form, tagName: 'p', text: lang.t('loginLinkHint')});
    const msg = dom.create({parent: form, cssClassName: 'form-error hidden'});
    const warn = dom.create({parent: form, cssClassName: 'form-warning hidden'});
    const ok = dom.create({parent: form, cssClassName: 'form-success hidden'});
    const btn = dom.create({
        parent: footer, tagName: 'button', type: 'button', cssClassName: 'btn btn-primary',
        text: lang.t('sendLoginLink'),
        listeners: {click: () => form.requestSubmit()},
    });

    // Mail-Konfiguration vorab prüfen und warnen, wenn SMTP unvollständig ist oder baseURL fehlt
    ajax.mailStatus().then((st) => {
        if (!st || st.status !== 'success') return;
        const problems = [];
        if (st.smtp && !st.smtp.configured) {
            const fields = [...(st.smtp.missing || []), ...(st.smtp.invalid || []).map(i => i.field)];
            problems.push(lang.t('smtpIncomplete', {fields: fields.join(', ') || '?'}));
        }
        if (st.baseURLSet === false) problems.push(lang.t('needBaseURL'));
        if (problems.length) {
            warn.textContent = lang.t('mailStatusHint', {detail: problems.join(' · ')});
            warn.classList.remove('hidden');
        }
    }).catch(() => {});

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        msg.classList.add('hidden');
        warn.classList.add('hidden');
        ok.classList.add('hidden');
        btn.disabled = true;
        try {
            const res = await ajax.requestLoginLink();
            if (res.status === 'success') {
                ok.textContent = res.msg || lang.t('loginLinkSent');
                ok.classList.remove('hidden');
            } else if (res.status === 'warning' && res.mail && res.mail.sent === false) {
                // Link erstellt, Mail aber nicht versendet → Grund konkret anzeigen
                const m = res.mail;
                const lines = [];
                if (m.reason === 'not_configured') {
                    const fields = [...(m.missing || []), ...(m.invalid || []).map(i => i.field)];
                    lines.push(lang.t('smtpIncomplete', {fields: fields.join(', ') || '?'}));
                } else if (m.reason === 'smtp_error') {
                    lines.push(lang.t('smtpSendFailed', {error: m.error || '?'}));
                }
                if (m.fallback) lines.push(lang.t('mailNotSentFallback', {file: m.fallback}));
                warn.textContent = lines.join(' ');
                warn.classList.remove('hidden');
            } else if (res.needAdminEmail) {
                msg.textContent = lang.t('noAdminEmail');
                msg.classList.remove('hidden');
            } else if (res.needBaseURL) {
                msg.textContent = lang.t('needBaseURL');
                msg.classList.remove('hidden');
            } else {
                msg.textContent = res.msg || 'Fehler';
                msg.classList.remove('hidden');
            }
        } catch (err2) {
            msg.textContent = String(err2);
            msg.classList.remove('hidden');
        } finally {
            btn.disabled = false;
        }
    });
    btn.focus();
};

// ---------- Übersetzen/Sprachen-Modal ----------
// Pro Textfeld im Editor: Autokorrektur (falls in Settings aktiv) + Übersetzung in jede
// aktive Sprache. Übersetzung landet als <field>_<lang> im Item und ist manuell editierbar
// (Textarea mit debounced Autosave).
export const openLangModal = async ({item, field, langCode = null, onSaved, onChanged}) => {
    const settingsRes = await ajax.loadSettings();
    const s = settingsRes.payload || {};
    const languages = Array.isArray(s.languages) ? s.languages : ['de'];
    const defaultLang = s.defaultLanguage || 'de';
    const extraLangs = languages.filter(l => l !== defaultLang);
    const spellcheckOn = !!(s.llm?.spellcheck && s.llm?.provider && s.llm.provider !== 'none' && s.llm?.apiKey !== '');

    const fieldKey = (code) => `${field}_${code}`;
    const {body, footer, close} = openModal({title: `${lang.t('translateTitle')} – ${field}`, wide: true});

    // Originaltext
    dom.create({parent: body, tagName: 'p', cssClassName: 'form-label', text: lang.t('originalText') + ` (${defaultLang})`});
    const orig = dom.create({parent: body, tagName: 'div', cssClassName: 'lang-original content-md', text: item[field] || ''});

    // Debounced Autosave einer Übersetzung ins Item (<field>_<lang>)
    const saveTranslation = (code, value) => {
        item[fieldKey(code)] = value;
        ajax.saveItem(item).then(() => onSaved?.(item, field, code)).catch(() => {});
    };

    // Autokorrektur-Button (korrigiert den Originaltext) – nur wenn in Settings aktiv
    const actions = dom.create({parent: body, cssClassName: 'lang-actions'});
    if (spellcheckOn) {
        dom.create({
            parent: actions, tagName: 'button', type: 'button', cssClassName: 'btn btn-sm',
            text: lang.t('autocorrect'),
            listeners: {click: async (e) => {
                const btn = e.target.closest('button');
                btn.disabled = true;
                try {
                    const res = await ajax.spellcheck(item[field] || '');
                    if (res.status === 'success' && res.payload) {
                        item[field] = res.payload;
                        orig.textContent = res.payload;
                        await ajax.saveItem(item);
                        onSaved?.(item, field, null);
                    } else {
                        alert(res.msg || 'Fehler');
                    }
                } catch (err) { alert(String(err)); }
                btn.disabled = false;
            }},
        });
    }
    dom.create({parent: body, tagName: 'p', cssClassName: 'form-hint', text: lang.t('saveTranslationHint')});

    // Alle Übersetzungen auf einmal: pro aktiver Sprache ein eigener Block mit
    // "Übersetzen"-Button + Textarea (vorbefüllt, manuell editierbar, debounced save)
    const textareas = {};
    for (const code of extraLangs) {
        const wrap = dom.create({parent: body, cssClassName: 'lang-block'});
        const head = dom.create({parent: wrap, cssClassName: 'lang-block-head'});
        dom.create({parent: head, tagName: 'span', cssClassName: 'form-label', text: `${lang.t('translation')} (${code.toUpperCase()})`});
        dom.create({
            parent: head, tagName: 'button', type: 'button', cssClassName: 'btn btn-sm',
            text: `${lang.t('translateTo')} ${code.toUpperCase()}`,
            listeners: {click: async (e) => {
                const btn = e.target.closest('button');
                btn.disabled = true;
                try {
                    const res = await ajax.translate(item[field] || '', code);
                    if (res.status === 'success' && res.payload) {
                        ta.value = res.payload;
                        saveTranslation(code, ta.value);
                    } else {
                        alert(res.msg || 'Fehler');
                    }
                } catch (err) { alert(String(err)); }
                btn.disabled = false;
            }},
        });
        const ta = dom.create({parent: wrap, tagName: 'textarea', cssClassName: 'input lang-textarea', attr: {rows: '5', placeholder: code}});
        ta.value = item[fieldKey(code)] || '';
        textareas[code] = ta;
        let timer = null;
        ta.addEventListener('input', () => {
            onChanged?.(); // Block-Rahmen rot (editing) während der Änderung
            clearTimeout(timer);
            timer = setTimeout(() => saveTranslation(code, ta.value), 800);
        });
    }
    if (langCode && textareas[langCode]) textareas[langCode].focus();

    dom.create({parent: footer, tagName: 'button', type: 'button', cssClassName: 'btn', text: lang.t('close') || 'Schließen', listeners: {click: close}});
};
