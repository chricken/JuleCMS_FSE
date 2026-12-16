'use strict';

// Modal: Newsletter – Tab-Menü: Empfänger / Kommende / Archiv
// - Empfänger: Liste mit Suche, Status-Filter, Aktiv/Inaktiv-Toggle, Löschen, Hinzufügen
// - Kommende: Newsletter ohne sentDate, aufklappbar mit Blöcken + "Versenden"-Button
// - Archiv: Newsletter mit sentDate + Versand-Statistik + "Zu Kommende kopieren"
// Versand-Modal: HTML-Vorschau der Mail, sortier-/filterbare Empfängerliste mit Switches,
//   Fortschrittsbalken während des Versands, Statistik nach Abschluss.

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {iconButton, textButton, setIcon} from '../icons.js';
import {makeClearable, makeSwitch} from '../helpers.js';
import {renderBlock, openBlockPicker, openBlockSettings} from '../blocks.js';

const debounce = (fn, ms) => {
    let t = null;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};

const fmtDate = (ts) => ts ? new Date(Number(ts)).toLocaleString(lang.currentLanguage === 'en' ? 'en-GB' : 'de-DE') : '—';

// ---------- Versand-Modal ----------
// Öffnet ein Modal mit HTML-Vorschau der Mail, Empfängerliste (sortierbar/filterbar/Switch)
// und "Jetzt absenden" → Fortschrittsbalken → Statistik.
const openSendModal = async (nl, onDone) => {
    const {body, footer, close} = openModal({title: `${lang.t('sendNewsletterTitle')}: ${nl.title || nl.id}`, wide: true});

    // SMTP-Hinweis: smtpPass kommt vom Server als '***' maskiert zurück – presence reicht
    const settingsRes = await ajax.loadSettings().catch(() => null);
    const smtpConfigured = !!(settingsRes?.payload?.smtpHost && settingsRes?.payload?.smtpUser && settingsRes?.payload?.smtpPass);
    if (!smtpConfigured) {
        dom.create({parent: body, cssClassName: 'form-hint nl-smtp-hint', text: '⚠ ' + lang.t('noSmtpHint')});
    }

    // ---------- Fortschritt + Statistik (OBEN, damit der Balken nie verdrängt wird) ----------
    const progressWrap = dom.create({parent: body, cssClassName: 'nl-send-progress hidden'});
    const progressBar = dom.create({parent: progressWrap, cssClassName: 'nl-progress-bar'});
    const progressFill = dom.create({parent: progressBar, cssClassName: 'nl-progress-fill'});
    const progressText = dom.create({parent: progressWrap, cssClassName: 'nl-progress-text', text: ''});

    const statsWrap = dom.create({parent: body, cssClassName: 'nl-send-stats hidden'});

    // ---------- Mail-Vorschau (HTML in iframe) ----------
    const previewSection = dom.create({parent: body, cssClassName: 'nl-send-section'});
    dom.create({parent: previewSection, tagName: 'h3', cssClassName: 'nl-send-section-title', text: lang.t('mailPreview')});
    const previewWrap = dom.create({parent: previewSection, cssClassName: 'nl-mail-preview-wrap'});
    const previewFrame = dom.create({parent: previewWrap, tagName: 'iframe', cssClassName: 'nl-mail-preview', attr: {sandbox: 'allow-same-origin', title: lang.t('mailPreview')}});
    previewWrap.appendChild(dom.create({tagName: 'div', cssClassName: 'nl-mail-preview-loading', text: '…'}));
    const previewRes = await ajax.newsletterPreview(nl.id, 'beispiel@example.com');
    previewWrap.querySelector('.nl-mail-preview-loading')?.remove();
    if (previewRes.status === 'success') {
        previewFrame.srcdoc = previewRes.payload.html;
    } else {
        dom.create({parent: previewWrap, cssClassName: 'form-error', text: previewRes.msg || 'Fehler'});
    }

    // ---------- Empfängerliste ----------
    const recipientsSection = dom.create({parent: body, cssClassName: 'nl-send-section'});
    dom.create({parent: recipientsSection, tagName: 'h3', cssClassName: 'nl-send-section-title', text: lang.t('selectRecipients')});
    const recRes = await ajax.loadNewsletterRecipients();
    const allRecs = (recRes.payload || []).filter(r => r.active); // nur aktive sind relevant
    let selSearch = '';
    let selSort = 'email-asc';
    const selected = new Set(allRecs.map(r => r.email)); // alle vorselektiert

    const selControls = dom.create({parent: recipientsSection, cssClassName: 'recipient-controls'});
    const selSearchInput = dom.create({parent: selControls, tagName: 'input', type: 'search', cssClassName: 'input recipient-search', attr: {placeholder: lang.t('searchRecipients')}});
    makeClearable(selSearchInput);
    const selSortSel = dom.create({parent: selControls, tagName: 'select', cssClassName: 'input recipient-sort', attr: {title: lang.t('sortBy')}});
    [['email-asc', 'sortEmailAsc'], ['email-desc', 'sortEmailDesc'], ['name-asc', 'sortNameAsc'], ['name-desc', 'sortNameDesc'], ['date-desc', 'sortNewest'], ['date-asc', 'sortOldest']]
        .forEach(([v, k]) => dom.create({parent: selSortSel, tagName: 'option', attr: {value: v}, text: lang.t(k)}));
    selSortSel.value = selSort;
    const selCount = dom.create({parent: selControls, tagName: 'span', cssClassName: 'media-picker-count', text: ''});

    const selGrid = dom.create({parent: recipientsSection, cssClassName: 'recipient-grid nl-send-recipients'});

    const selSorters = {
        'date-desc': (a, b) => (b.crDate || 0) - (a.crDate || 0),
        'date-asc': (a, b) => (a.crDate || 0) - (b.crDate || 0),
        'name-asc': (a, b) => (a.name || '').localeCompare(b.name || '', lang.currentLanguage),
        'name-desc': (a, b) => (b.name || '').localeCompare(a.name || '', lang.currentLanguage),
        'email-asc': (a, b) => a.email.localeCompare(b.email),
        'email-desc': (a, b) => b.email.localeCompare(a.email),
    };

    const renderSelList = () => {
        dom.clear(selGrid);
        const q = selSearch.toLowerCase();
        const filtered = allRecs.filter(r => !q || `${r.email} ${r.name || ''}`.toLowerCase().includes(q));
        filtered.sort(selSorters[selSort] || selSorters['email-asc']);
        selCount.textContent = `${selected.size} / ${allRecs.length}`;
        if (!filtered.length) {
            dom.create({parent: selGrid, cssClassName: 'media-empty', text: lang.t('noResults')});
            return;
        }
        filtered.forEach(r => {
            const card = dom.create({parent: selGrid, cssClassName: 'recipient-card' + (selected.has(r.email) ? '' : ' is-inactive')});
            if (r.name) dom.create({parent: card, tagName: 'div', cssClassName: 'rec-name', text: r.name});
            dom.create({parent: card, tagName: 'div', cssClassName: 'rec-email', text: r.email, attr: {title: r.email}});
            const f = dom.create({parent: card, cssClassName: 'rec-footer'});
            const sw = dom.create({parent: f, tagName: 'input', type: 'checkbox'});
            sw.checked = selected.has(r.email);
            makeSwitch(sw, selected.has(r.email) ? lang.t('recipientIncluded') : lang.t('recipientExcluded'));
            sw.addEventListener('change', () => {
                if (sw.checked) selected.add(r.email); else selected.delete(r.email);
                renderSelList();
            });
        });
    };
    selSearchInput.addEventListener('input', debounce(() => { selSearch = selSearchInput.value.trim(); renderSelList(); }, 250));
    selSortSel.addEventListener('change', () => { selSort = selSortSel.value; renderSelList(); });
    renderSelList();

    // ---------- Absenden ----------
    const sendBtn = textButton({
        parent: footer, icon: 'newsletter', text: lang.t('sendNow'), variant: 'primary',
        onClick: async () => {
            const recipients = [...selected];
            if (!recipients.length) { alert(lang.t('noRecipients')); return; }
            if (!confirm(`${lang.t('sendNow')}: ${nl.title || nl.id} → ${recipients.length} ${lang.t('recipientsShort')}?`)) return;
            sendBtn.disabled = true;
            progressWrap.classList.remove('hidden');
            statsWrap.classList.add('hidden');
            progressText.textContent = lang.t('sending');
            progressFill.style.width = '0%';

            const res = await ajax.sendNewsletter(nl.id, recipients);
            if (res.status !== 'success') {
                progressWrap.classList.add('hidden');
                sendBtn.disabled = false;
                alert(res.msg || 'Fehler');
                return;
            }
            // Fortschritt pollen
            const poll = setInterval(async () => {
                const st = await ajax.newsletterSendStatus().catch(() => null);
                if (!st || st.status === 'idle') { clearInterval(poll); return; }
                if (st.status === 'running') {
                    const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
                    progressFill.style.width = pct + '%';
                    progressText.textContent = `${lang.t('sendProgress', {done: st.done, total: st.total})} · ${lang.t('sentOk', {n: st.sent})} · ${lang.t('sentFailed', {n: st.failed})}`;
                } else if (st.status === 'done' || st.status === 'error') {
                    clearInterval(poll);
                    progressFill.style.width = '100%';
                    progressFill.classList.add('is-done');
                    progressText.textContent = st.status === 'done' ? lang.t('sendDone') : ('Fehler: ' + (st.error || ''));
                    sendBtn.disabled = false;
                    // Mail-Vorschau + Empfängerliste ausblenden, nur Statistik zeigen
                    previewSection.classList.add('hidden');
                    recipientsSection.classList.add('hidden');
                    renderStats(st);
                    onDone?.();
                }
            }, 500);
        },
    });

    const renderStats = (job) => {
        dom.clear(statsWrap);
        statsWrap.classList.remove('hidden');
        dom.create({parent: statsWrap, tagName: 'h3', cssClassName: 'nl-send-section-title', text: lang.t('statsTitle')});
        const okCls = job.sent > 0 ? 'nl-stat-ok' : '';
        const failCls = job.failed > 0 ? 'nl-stat-fail' : '';
        const row = dom.create({parent: statsWrap, cssClassName: 'nl-stats-row'});
        dom.create({parent: row, tagName: 'span', cssClassName: `badge badge-success ${okCls}`, text: lang.t('sentOk', {n: job.sent || 0})});
        dom.create({parent: row, tagName: 'span', cssClassName: `badge badge-danger ${failCls}`, text: lang.t('sentFailed', {n: job.failed || 0})});
        dom.create({parent: row, tagName: 'span', cssClassName: 'form-hint', text: `${lang.t('sentAt')}: ${fmtDate(job.finishedAt || Date.now())}`});
        // Detail-Ergebnisse
        if (job.results?.length) {
            const detailList = dom.create({parent: statsWrap, cssClassName: 'nl-stats-detail'});
            job.results.forEach(r => {
                dom.create({
                    parent: detailList, tagName: 'div',
                    cssClassName: 'nl-stat-line ' + (r.ok ? 'is-ok' : 'is-fail'),
                    text: `${r.ok ? '✓' : '✗'} ${r.email}${r.error ? ' — ' + r.error : ''}${r.fallback ? ' (.eml)' : ''}`,
                });
            });
        }
    };
};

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
    const pUpcoming = makeTab('upcoming', 'tabUpcoming', true);
    const pArchive = makeTab('archive', 'tabArchive');
    const pRecipients = makeTab('recipients', 'tabRecipients');
    const pSettings = makeTab('settings', 'tabSettings');

    // ---------- Tab: Einstellungen ----------
    // Antwortadresse (Reply-To) für Newsletter – vorher im Settings-Tab "Newsletter"
    {
        const settingsRes = await ajax.loadSettings();
        const s = settingsRes.payload || {};
        const wrap = dom.create({parent: pSettings, cssClassName: 'form-field settings-field', styles: {maxWidth: '480px', marginTop: '1rem'}});
        dom.create({parent: wrap, tagName: 'label', cssClassName: 'form-label', text: lang.t('newsletterReplyTo')});
        const input = dom.create({
            parent: wrap, tagName: 'input', type: 'email', cssClassName: 'input',
            attr: {value: s.newsletterReplyTo || '', placeholder: s.replyToEmail || s.adminEmail || ''},
        });
        dom.create({parent: wrap, cssClassName: 'form-hint', text: lang.t('newsletterReplyToHint')});
        const saveBtn = dom.create({
            parent: wrap, tagName: 'button', type: 'button', cssClassName: 'btn btn-primary',
            text: lang.t('saveSettings'), styles: {marginTop: '0.5rem'},
        });
        const status = dom.create({parent: wrap, cssClassName: 'form-hint', text: ''});
        saveBtn.addEventListener('click', async () => {
            saveBtn.disabled = true;
            status.textContent = '…';
            await ajax.saveSetting('newsletterReplyTo', input.value.trim());
            status.textContent = lang.t('settingsSaved');
            saveBtn.disabled = false;
        });
    }

    // ---------- Tab: Empfänger ----------
    let allRecipients = [];
    let recipientSearch = '';
    let recipientStatus = '';
    let recipientSort = 'date-desc';

    // "Empfänger hinzufügen": Eingabe + Hinzufügen-Button nebeneinander
    dom.create({parent: pRecipients, tagName: 'h3', cssClassName: 'recipient-add-title', text: lang.t('addRecipient')});
    const addForm = dom.create({parent: pRecipients, tagName: 'form', cssClassName: 'recipient-add-form'});
    const addInput = makeClearable(dom.create({
        parent: addForm, tagName: 'input', type: 'email', cssClassName: 'input',
        attr: {placeholder: lang.t('emailPlaceholder'), required: 'required'},
    }));
    textButton({parent: addForm, icon: 'plus', text: lang.t('add'), variant: 'primary', type: 'submit'});
    addForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await ajax.addNewsletterRecipient(addInput.value);
        if (res.status === 'success') { addInput.value = ''; await renderRecipients(); }
        else alert(res.msg || lang.t('invalidEmail'));
    });

    // Filter + Sortierung + Aktiv/Inaktiv zusammen in einer Reihe
    const recControls = dom.create({parent: pRecipients, cssClassName: 'recipient-controls'});
    const recSearch = dom.create({
        parent: recControls, tagName: 'input', type: 'search', cssClassName: 'input recipient-search',
        attr: {placeholder: lang.t('searchRecipients')},
    });
    makeClearable(recSearch);
    const recSort = dom.create({parent: recControls, tagName: 'select', cssClassName: 'input recipient-sort', attr: {title: lang.t('sortBy')}});
    [['date-desc', 'sortNewest'], ['date-asc', 'sortOldest'], ['name-asc', 'sortNameAsc'], ['name-desc', 'sortNameDesc'], ['email-asc', 'sortEmailAsc'], ['email-desc', 'sortEmailDesc']]
        .forEach(([v, k]) => dom.create({parent: recSort, tagName: 'option', attr: {value: v}, text: lang.t(k)}));
    recSort.value = recipientSort;
    const recStatus = dom.create({parent: recControls, tagName: 'select', cssClassName: 'input recipient-status', attr: {title: lang.t('statusAll')}});
    dom.create({parent: recStatus, tagName: 'option', attr: {value: ''}, text: lang.t('statusAll')});
    dom.create({parent: recStatus, tagName: 'option', attr: {value: 'active'}, text: lang.t('statusActive')});
    dom.create({parent: recStatus, tagName: 'option', attr: {value: 'inactive'}, text: lang.t('statusInactive')});
    const recCount = dom.create({parent: recControls, tagName: 'span', cssClassName: 'media-picker-count', text: ''});

    const recGrid = dom.create({parent: pRecipients, cssClassName: 'recipient-grid'});

    const recSorters = {
        'date-desc': (a, b) => (b.crDate || 0) - (a.crDate || 0),
        'date-asc': (a, b) => (a.crDate || 0) - (b.crDate || 0),
        'name-asc': (a, b) => (a.name || '').localeCompare(b.name || '', lang.currentLanguage),
        'name-desc': (a, b) => (b.name || '').localeCompare(a.name || '', lang.currentLanguage),
        'email-asc': (a, b) => a.email.localeCompare(b.email),
        'email-desc': (a, b) => b.email.localeCompare(a.email),
    };

    const renderRecipients = async () => {
        const res = await ajax.loadNewsletterRecipients();
        allRecipients = res.payload || [];
        applyRecipientFilter();
    };
    const applyRecipientFilter = () => {
        dom.clear(recGrid);
        const q = recipientSearch.toLowerCase();
        const filtered = allRecipients.filter(r => {
            if (q && !(`${r.email} ${r.name || ''} ${r.message || ''}`).toLowerCase().includes(q)) return false;
            if (recipientStatus === 'active' && !r.active) return false;
            if (recipientStatus === 'inactive' && r.active) return false;
            return true;
        });
        filtered.sort(recSorters[recipientSort] || recSorters['date-desc']);
        recCount.textContent = `${filtered.length} / ${allRecipients.length}`;
        if (!filtered.length) {
            dom.create({parent: recGrid, cssClassName: 'media-empty recipient-empty', text: lang.t('noRecipients')});
            return;
        }
        filtered.forEach(r => {
            const card = dom.create({parent: recGrid, cssClassName: 'recipient-card' + (r.active ? '' : ' is-inactive')});
            if (r.name) dom.create({parent: card, tagName: 'div', cssClassName: 'rec-name', text: r.name, attr: {title: r.name}});
            dom.create({parent: card, tagName: 'div', cssClassName: 'rec-email', text: r.email, attr: {title: r.email}});
            if (r.message) dom.create({parent: card, tagName: 'div', cssClassName: 'rec-message', text: r.message, attr: {title: r.message}});
            const footer = dom.create({parent: card, cssClassName: 'rec-footer'});
            // (De-)Aktivieren als Switch
            const swInput = dom.create({parent: footer, tagName: 'input', type: 'checkbox'});
            swInput.checked = !!r.active;
            makeSwitch(swInput, lang.t('statusActive'));
            swInput.addEventListener('change', async () => {
                await ajax.toggleNewsletterRecipient(r.email, swInput.checked);
                await renderRecipients();
            });
            iconButton({
                parent: footer, icon: 'trash', size: 'sm', variant: 'danger', title: lang.t('delete'),
                onClick: async () => {
                    if (!confirm(`${lang.t('delete')}: ${r.email}?`)) return;
                    await ajax.removeNewsletterRecipient(r.email);
                    await renderRecipients();
                },
            });
        });
    };
    recSearch.addEventListener('input', debounce(() => { recipientSearch = recSearch.value.trim(); applyRecipientFilter(); }, 250));
    recSort.addEventListener('change', () => { recipientSort = recSort.value; applyRecipientFilter(); });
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
        for (const nl of upcoming) await renderNewsletterCard(upList, nl);

        dom.clear(arList);
        if (!archive.length) dom.create({parent: arList, cssClassName: 'media-empty', text: lang.t('noResults')});
        archive.forEach(nl => renderArchiveRow(arList, nl));
    };

    // Aufklappbare Newsletter-Karte (Kommende): Titel editierbar, Aktiv-Switch, Blöcke mit DnD
    const renderNewsletterCard = async (list, nl) => {
        const card = dom.create({parent: list, cssClassName: 'nl-card' + (nl.isActive ? ' is-active' : '')});
        const header = dom.create({parent: card, cssClassName: 'nl-card-header'});

        // Aktiv-Switch – serverseitig wird dadurch genau einer aktiv (saveNewsletter)
        const sw = dom.create({parent: header, tagName: 'input', type: 'checkbox'});
        sw.checked = !!nl.isActive;
        makeSwitch(sw, lang.t('statusActive'));
        sw.addEventListener('change', async () => {
            await ajax.saveNewsletter({...nl, isActive: sw.checked});
            await renderNewsletterLists();
        });

        // Titel editierbar
        const titleIn = dom.create({
            parent: header, tagName: 'input', type: 'text', cssClassName: 'input nl-title-input',
            attr: {value: nl.title || '', placeholder: lang.t('title')},
        });
        titleIn.addEventListener('change', async () => {
            await ajax.saveNewsletter({...nl, title: titleIn.value.trim() || nl.title});
            await renderNewsletterLists();
        });

        if (nl.isActive) dom.create({parent: header, tagName: 'span', cssClassName: 'badge badge-primary nl-active-badge', text: lang.t('statusActive')});
        dom.create({parent: header, tagName: 'span', cssClassName: 'badge', text: `${(nl.content || []).length} ${lang.t('nlBlocks')}`});

        const actions = dom.create({parent: header, cssClassName: 'row-actions'});
        // Auf/Zu – aktiver Newsletter startet aufgeklappt
        let open = !!nl.isActive;
        const body = dom.create({parent: card, cssClassName: 'nl-card-body' + (open ? '' : ' hidden')});
        // Dreieck: nach unten = geöffnet, nach rechts rotiert = geschlossen
        const toggleBtn = iconButton({
            parent: actions, icon: 'chevron-down', size: 'sm', extraCls: 'nl-toggle' + (open ? '' : ' is-closed'),
            title: open ? lang.t('collapse') : lang.t('expand'),
            onClick: () => {
                open = !open;
                body.classList.toggle('hidden', !open);
                sendBtnWrap.classList.toggle('hidden', !open);
                toggleBtn.classList.toggle('is-closed', !open);
                toggleBtn.title = open ? lang.t('collapse') : lang.t('expand');
            },
        });
        header.addEventListener('click', (e) => {
            if (e.target.closest('input, button, .switch-box, select, .row-actions')) return;
            toggleBtn.click();
        });
        iconButton({
            parent: actions, icon: 'trash', size: 'sm', variant: 'danger', title: lang.t('delete'),
            onClick: async () => {
                if (!confirm(`${lang.t('delete')}: ${nl.title || nl.id}?`)) return;
                await ajax.removeNewsletter(nl.id);
                await renderNewsletterLists();
            },
        });

        // ---------- Blöcke des Newsletters (wie auf Webseiten, mit DnD) ----------
        const blocksEl = dom.create({parent: body, cssClassName: 'nl-blocks'});
        const ids = nl.content || [];
        for (let i = 0; i < ids.length; i++) {
            const res = await ajax.loadContent(ids[i]);
            if (!res.payload) continue;
            const blockItem = res.payload;
            renderBlock({
                item: blockItem, lang: lang.currentLanguage, pageID: null, parent: blocksEl, index: i,
                onChanged: () => renderNewsletterLists(),
                overrides: {
                    onRemove: async () => {
                        if (!confirm(`${lang.t('removeBlock')}?`)) return;
                        await ajax.removeItem(blockItem.id); // löscht Item + Referenz (removeItem räumt Newsletter auf)
                        await renderNewsletterLists();
                    },
                    onDuplicate: async () => {
                        const copy = await ajax.duplicateItem(blockItem.id);
                        if (copy.payload) {
                            nl.content.splice(i + 1, 0, copy.payload.id);
                            await ajax.saveNewsletter(nl);
                            await renderNewsletterLists();
                        }
                    },
                    onDrop: async (dragID, targetIndex) => {
                        const arr = (nl.content || []).filter(c => c !== dragID);
                        arr.splice(targetIndex, 0, dragID);
                        nl.content = arr;
                        await ajax.saveNewsletter(nl);
                    },
                    onSettings: () => openBlockSettings({
                        item: blockItem, blockEl: null,
                        onSaved: () => renderNewsletterLists(),
                    }),
                },
            });
        }
        // "+" Inserter am Ende
        const ins = dom.create({parent: blocksEl, cssClassName: 'block-inserter', attr: {contenteditable: 'false'}});
        const insBtn = dom.create({parent: ins, tagName: 'button', type: 'button', cssClassName: 'add-btn inserter-btn', attr: {title: lang.t('addBlock')}});
        setIcon(insBtn, 'plus');
        insBtn.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            openBlockPicker({
                x: e.clientX, y: e.clientY,
                onSelect: async (type) => {
                    const created = await ajax.createItem({type}); // ohne pageID → nur anlegen
                    if (created.payload) {
                        nl.content = nl.content || [];
                        nl.content.push(created.payload.id);
                        await ajax.saveNewsletter(nl);
                        await renderNewsletterLists();
                    }
                },
            });
        });

        // ---------- "Versenden"-Button (sichtbar wenn aufgeklappt) ----------
        const sendBtnWrap = dom.create({parent: body, cssClassName: 'nl-send-btn-wrap' + (open ? '' : ' hidden')});
        textButton({
            parent: sendBtnWrap, icon: 'newsletter', text: lang.t('sendNewsletter'), variant: 'primary',
            onClick: () => openSendModal(nl, () => renderNewsletterLists()),
        });
    };

    const renderArchiveRow = (list, nl) => {
        const card = dom.create({parent: list, cssClassName: 'nl-archive-card'});
        const row = dom.create({parent: card, cssClassName: 'row newsletter-row'});
        dom.create({parent: row, tagName: 'span', cssClassName: 'newsletter-title', text: nl.title || nl.id});
        dom.create({parent: row, tagName: 'span', cssClassName: 'form-hint', text: `${lang.t('sentOn')}: ${fmtDate(nl.sentDate)}`});
        const n = (nl.sentTo || []).length;
        dom.create({parent: row, tagName: 'span', cssClassName: 'badge', text: `${n} ${lang.t('recipientsShort')}`});
        // Statistik-Badges
        if (nl.stats) {
            dom.create({parent: row, tagName: 'span', cssClassName: 'badge badge-success', text: `✓ ${nl.stats.sent}`});
            if (nl.stats.failed) dom.create({parent: row, tagName: 'span', cssClassName: 'badge badge-danger', text: `✗ ${nl.stats.failed}`});
        }
        if (nl.isActive) dom.create({parent: row, tagName: 'span', cssClassName: 'badge badge-primary', text: lang.t('statusActive')});
        const actions = dom.create({parent: row, cssClassName: 'row-actions'});
        // "Zu Kommende kopieren"
        textButton({
            parent: actions, icon: 'duplicate', text: lang.t('copyToUpcoming'), size: 'sm',
            onClick: async () => {
                const res = await ajax.copyNewsletterToUpcoming(nl.id);
                if (res.status === 'success') {
                    alert(lang.t('copiedToUpcoming'));
                    await renderNewsletterLists();
                } else {
                    alert(res.msg || 'Fehler');
                }
            },
        });
        iconButton({
            parent: actions, icon: 'trash', size: 'sm', variant: 'danger', title: lang.t('delete'),
            onClick: async () => {
                if (!confirm(`${lang.t('delete')}: ${nl.title || nl.id}?`)) return;
                await ajax.removeNewsletter(nl.id);
                await renderNewsletterLists();
            },
        });

        // Aufklappbare Statistik
        if (nl.stats?.results?.length) {
            const detToggle = dom.create({parent: card, tagName: 'button', type: 'button', cssClassName: 'nl-stats-toggle', text: `▸ ${lang.t('statsTitle')}`});
            const detWrap = dom.create({parent: card, cssClassName: 'nl-stats-detail hidden'});
            let detOpen = false;
            detToggle.addEventListener('click', () => {
                detOpen = !detOpen;
                detWrap.classList.toggle('hidden', !detOpen);
                detToggle.textContent = (detOpen ? '▾ ' : '▸ ') + lang.t('statsTitle');
            });
            nl.stats.results.forEach(r => {
                dom.create({
                    parent: detWrap, tagName: 'div',
                    cssClassName: 'nl-stat-line ' + (r.ok ? 'is-ok' : 'is-fail'),
                    text: `${r.ok ? '✓' : '✗'} ${r.email}${r.error ? ' — ' + r.error : ''}${r.fallback ? ' (.eml)' : ''}`,
                });
            });
        }
    };

    await renderRecipients();
    await renderNewsletterLists();
};
