'use strict';

// Modal: Newsletter – Tab-Menü: Empfänger / Kommende / Archiv
// - Empfänger: Liste mit Suche, Status-Filter, Aktiv/Inaktiv-Toggle, Löschen, Hinzufügen
// - Kommende: Newsletter ohne sentDate (als nächstes geplant)
// - Archiv: Newsletter mit sentDate (bereits versandt)

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {iconButton, textButton} from '../icons.js';
import {makeClearable} from '../helpers.js';

const debounce = (fn, ms) => {
    let t = null;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};

const fmtDate = (ts) => ts ? new Date(Number(ts)).toLocaleString(lang.currentLanguage === 'en' ? 'en-GB' : 'de-DE') : '—';

export const openNewsletterModal = async () => {
    const {body} = openModal({title: lang.t('newsletters'), wide: true});

    // ---------- Tab-Menü ----------
    const tabs = dom.create({parent: body, cssClassName: 'tabs', attr: {role: 'tablist'}});
    const panels = {};
    const makeTab = (id, labelKey, active = false) => {
        const btn = dom.create({
            parent: tabs, tagName: 'button', type: 'button',
            cssClassName: 'tab-btn' + (active ? ' active' : ''), attr: {role: 'tab', 'data-tab': id},
            text: lang.t(labelKey),
        });
        const panel = dom.create({parent: body, cssClassName: 'tab-panel' + (active ? '' : ' hidden'), attr: {role: 'tabpanel'}});
        panels[id] = panel;
        btn.addEventListener('click', () => {
            tabs.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
            Object.entries(panels).forEach(([pid, p]) => p.classList.toggle('hidden', pid !== id));
        });
        return panel;
    };
    const pRecipients = makeTab('recipients', 'tabRecipients', true);
    const pUpcoming = makeTab('upcoming', 'tabUpcoming');
    const pArchive = makeTab('archive', 'tabArchive');

    // ---------- Tab: Empfänger ----------
    let allRecipients = [];
    let recipientSearch = '';
    let recipientStatus = '';

    const recToolbar = dom.create({parent: pRecipients, cssClassName: 'modal-toolbar'});
    const recSearch = dom.create({
        parent: recToolbar, tagName: 'input', type: 'search', cssClassName: 'input media-picker-search',
        attr: {placeholder: lang.t('searchRecipients')},
    });
    makeClearable(recSearch);
    const recStatus = dom.create({parent: recToolbar, tagName: 'select', cssClassName: 'input media-picker-filter'});
    dom.create({parent: recStatus, tagName: 'option', attr: {value: ''}, text: `${lang.t('filterTags') === 'Tags' ? 'Status' : 'Status'}: ${lang.t('statusAll')}`});
    dom.create({parent: recStatus, tagName: 'option', attr: {value: 'active'}, text: lang.t('statusActive')});
    dom.create({parent: recStatus, tagName: 'option', attr: {value: 'inactive'}, text: lang.t('statusInactive')});
    const recCount = dom.create({parent: recToolbar, tagName: 'span', cssClassName: 'media-picker-count', text: ''});

    // Empfänger hinzufügen
    const addForm = dom.create({parent: pRecipients, tagName: 'form', cssClassName: 'modal-toolbar', styles: {borderBottom: 'none', paddingBottom: 0, marginBottom: '0.5rem'}});
    const addInput = makeClearable(dom.create({
        parent: addForm, tagName: 'input', type: 'email', cssClassName: 'input media-picker-search',
        attr: {placeholder: lang.t('emailPlaceholder'), required: 'required'},
    }));
    textButton({
        parent: addForm, icon: 'plus', text: lang.t('addRecipient'), variant: 'primary', type: 'submit',
    });
    addForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await ajax.addNewsletterRecipient(addInput.value);
        if (res.status === 'success') { addInput.value = ''; await renderRecipients(); }
        else alert(res.msg || lang.t('invalidEmail'));
    });

    const recList = dom.create({parent: pRecipients, cssClassName: 'newsletter-list'});

    const renderRecipients = async () => {
        const res = await ajax.loadNewsletterRecipients();
        allRecipients = res.payload || [];
        applyRecipientFilter();
    };
    const applyRecipientFilter = () => {
        dom.clear(recList);
        const filtered = allRecipients.filter(r => {
            if (recipientSearch && !r.email.toLowerCase().includes(recipientSearch.toLowerCase())) return false;
            if (recipientStatus === 'active' && !r.active) return false;
            if (recipientStatus === 'inactive' && r.active) return false;
            return true;
        });
        recCount.textContent = `${filtered.length} / ${allRecipients.length}`;
        if (!filtered.length) {
            dom.create({parent: recList, cssClassName: 'media-empty', text: lang.t('noRecipients')});
            return;
        }
        filtered.forEach(r => {
            const row = dom.create({parent: recList, cssClassName: 'row newsletter-row'});
            dom.create({parent: row, tagName: 'span', cssClassName: 'newsletter-title', text: r.email, attr: {title: r.email}});
            dom.create({
                parent: row, tagName: 'span',
                cssClassName: 'badge ' + (r.active ? 'badge-primary' : ''),
                text: r.active ? lang.t('statusActive') : lang.t('statusInactive'),
            });
            const actions = dom.create({parent: row, cssClassName: 'row-actions'});
            iconButton({
                parent: actions, icon: r.active ? 'close' : 'check', size: 'sm',
                title: r.active ? lang.t('statusInactive') : lang.t('statusActive'),
                onClick: async () => { await ajax.toggleNewsletterRecipient(r.email, !r.active); await renderRecipients(); },
            });
            iconButton({
                parent: actions, icon: 'trash', size: 'sm', variant: 'danger', title: lang.t('delete'),
                onClick: async () => {
                    if (!confirm(`${lang.t('delete')}: ${r.email}?`)) return;
                    await ajax.removeNewsletterRecipient(r.email);
                    await renderRecipients();
                },
            });
        });
    };
    recSearch.addEventListener('input', debounce(() => { recipientSearch = recSearch.value.trim(); applyRecipientFilter(); }, 250));
    recStatus.addEventListener('change', () => { recipientStatus = recStatus.value; applyRecipientFilter(); });

    // ---------- Tab: Kommende ----------
    const upToolbar = dom.create({parent: pUpcoming, cssClassName: 'modal-toolbar'});
    textButton({
        parent: upToolbar, icon: 'plus', text: lang.t('newNewsletter'), variant: 'primary',
        onClick: async () => {
            await ajax.saveNewsletter({id: `nl_${Date.now().toString(36)}`, title: lang.t('newNewsletter'), isActive: true, content: []});
            await renderNewsletterLists();
        },
    });
    const upList = dom.create({parent: pUpcoming, cssClassName: 'newsletter-list'});

    // ---------- Tab: Archiv ----------
    const arList = dom.create({parent: pArchive, cssClassName: 'newsletter-list'});

    const renderNewsletterLists = async () => {
        const res = await ajax.loadNewsletters();
        const all = res.payload || [];
        const upcoming = all.filter(n => !n.sentDate).sort((a, b) => (a.crDate || 0) - (b.crDate || 0));
        const archive = all.filter(n => n.sentDate).sort((a, b) => (b.sentDate || 0) - (a.sentDate || 0));

        dom.clear(upList);
        if (!upcoming.length) dom.create({parent: upList, cssClassName: 'media-empty', text: lang.t('noResults')});
        upcoming.forEach(nl => renderNewsletterRow(upList, nl, false));

        dom.clear(arList);
        if (!archive.length) dom.create({parent: arList, cssClassName: 'media-empty', text: lang.t('noResults')});
        archive.forEach(nl => renderNewsletterRow(arList, nl, true));
    };

    const renderNewsletterRow = (list, nl, isArchive) => {
        const row = dom.create({parent: list, cssClassName: 'row newsletter-row'});
        dom.create({parent: row, tagName: 'span', cssClassName: 'newsletter-title', text: nl.title || nl.id});
        if (isArchive) {
            dom.create({parent: row, tagName: 'span', cssClassName: 'form-hint', text: `${lang.t('sentOn')}: ${fmtDate(nl.sentDate)}`});
            const n = (nl.sentTo || []).length;
            dom.create({parent: row, tagName: 'span', cssClassName: 'badge', text: `${n} ${lang.t('recipientsShort')}`});
        } else {
            dom.create({
                parent: row, tagName: 'span',
                cssClassName: 'badge ' + (nl.isActive ? 'badge-primary' : ''),
                text: nl.isActive ? lang.t('statusActive') : lang.t('statusInactive'),
            });
        }
        const actions = dom.create({parent: row, cssClassName: 'row-actions'});
        iconButton({
            parent: actions, icon: 'trash', size: 'sm', variant: 'danger', title: lang.t('delete'),
            onClick: async () => {
                if (!confirm(`${lang.t('delete')}: ${nl.title || nl.id}?`)) return;
                await ajax.removeNewsletter(nl.id);
                await renderNewsletterLists();
            },
        });
    };

    await renderRecipients();
    await renderNewsletterLists();
};
