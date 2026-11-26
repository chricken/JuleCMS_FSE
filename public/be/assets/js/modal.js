'use strict';

// Modal-System + Login-Modal
import dom from './dom.js';
import ajax from './ajax.js';
import lang from './lang.js';
import {iconButton, setIcon} from './icons.js';
import {makeClearable} from './helpers.js';

let modalRoot = null;

export const initModal = () => {
    // Nur neu anlegen, wenn noch keins existiert ODER das alte nicht mehr im DOM hängt
    // (renderEditorPage leert document.body → modalRoot wäre sonst detached)
    if (modalRoot && modalRoot.isConnected) return modalRoot;
    document.getElementById('modalRoot')?.remove();
    modalRoot = dom.create({parent: document.body, cssClassName: 'modal-root', id: 'modalRoot'});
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
    document.addEventListener('keydown', function esc(e) {
        if (e.key === 'Escape') {
            closeModal();
            document.removeEventListener('keydown', esc);
        }
    });
    return {modal, body, footer, close: closeModal};
};

// ---------- Login-Modal ----------
export const openLoginModal = ({passwordSet = true, onSuccess}) => {
    const {body, footer, close} = openModal({title: lang.t('login')});
    const form = dom.create({parent: body, tagName: 'form', cssClassName: 'form login-form'});

    if (!passwordSet) {
        dom.create({parent: form, tagName: 'p', text: 'Noch kein Passwort gesetzt – jetzt anlegen:'});
    }

    const input = makeClearable(dom.create({
        parent: form, tagName: 'input', type: 'password', cssClassName: 'input',
        attr: {placeholder: lang.t('password'), required: 'required', autocomplete: 'current-password'},
    }));
    const err = dom.create({parent: form, cssClassName: 'form-error hidden'});
    const btn = dom.create({
        parent: footer, tagName: 'button', type: 'button', cssClassName: 'btn btn-primary',
        text: passwordSet ? lang.t('login') : lang.t('save'),
        listeners: {click: () => form.requestSubmit()},
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        err.classList.add('hidden');
        btn.disabled = true;
        try {
            const res = passwordSet
                ? await ajax.login(input.value)
                : await ajax.savePassword(input.value);
            if (res.authenticated || res.status === 'success') {
                if (res.token) ajax.setToken(res.token);
                close();
                onSuccess?.();
            } else {
                err.textContent = res.msg || 'Fehler';
                err.classList.remove('hidden');
            }
        } catch (err2) {
            err.textContent = String(err2);
            err.classList.remove('hidden');
        } finally {
            btn.disabled = false;
        }
    });
    input.focus();
};
