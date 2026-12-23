'use strict';

// Modal: Einstellungen (Settings) – mit Tab-Menü: Allgemein / E-Mail / KI (LLM)

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {makeClearable, makeSwitch} from '../helpers.js';
import {openMediaPicker, applyGlobalGraphics} from '../blocks.js';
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
    const tLayout = makeTab('layout', 'tabLayout');
    const tLanguages = makeTab('languages', 'tabLanguages');
    const tGraphics = makeTab('graphics', 'tabGraphics');
    const tMail = makeTab('mail', 'tabMail');
    const tLLM = makeTab('llm', 'tabLLM');
    const tMouse = makeTab('mouse', 'tabMouse');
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

    const baseURL = field(pGeneral, lang.t('baseURL'), dom.create({
        tagName: 'input', type: 'text', cssClassName: 'input', attr: {value: s.baseURL || ''},
    }));

    // Seitentitel: wird im Header von FE und BE angezeigt (neben dem Seiten-Icon, falls gesetzt)
    const siteTitle = field(pGeneral, lang.t('siteTitle'), dom.create({
        tagName: 'input', type: 'text', cssClassName: 'input',
        attr: {value: s.siteTitle || s.senderName || '', placeholder: s.senderName || 'JuleCMS'},
    }));

    const adminWrap = dom.create({parent: pGeneral, cssClassName: 'form-field settings-field'});
    const showAdmin = makeSwitch(dom.create({
        parent: adminWrap, tagName: 'input', type: 'checkbox', attr: s.showAdminLink !== false ? {checked: 'checked'} : {},
    }), lang.t('showAdminLink'));

    // Newsletter-Float global aktivieren (auf allen Seiten, außer pro Seite deaktiviert)
    const nlFloatWrap = dom.create({parent: pGeneral, cssClassName: 'form-field settings-field'});
    const nlFloatEnabled = makeSwitch(dom.create({
        parent: nlFloatWrap, tagName: 'input', type: 'checkbox', attr: s.newsletterFloat?.enabled === true ? {checked: 'checked'} : {},
    }), lang.t('newsletterFloatEnable'));

    // Farbschema-Switcher (Hell/Dunkel/Kontrast) im Frontend-Header anzeigen – aus = Buttons weg
    const schemeWrap = dom.create({parent: pGeneral, cssClassName: 'form-field settings-field'});
    const schemeEnabled = makeSwitch(dom.create({
        parent: schemeWrap, tagName: 'input', type: 'checkbox', attr: s.colorSchemeSwitcher !== false ? {checked: 'checked'} : {},
    }), lang.t('colorSchemeSwitcher'));

    const ssgDeb = field(pGeneral, lang.t('ssgDebounce'), dom.create({
        tagName: 'input', type: 'number', cssClassName: 'input',
        attr: {value: String(s.ssgDebounceMs || 5000), min: '500', step: '500'},
    }));

    const adminEmail = field(pGeneral, 'Admin E-Mail (Login-Link)', dom.create({
        tagName: 'input', type: 'email', cssClassName: 'input', attr: {value: s.adminEmail || ''},
    }));

    const loginLinkMins = field(pGeneral, 'Loginlink gültig (Minuten)', dom.create({
        tagName: 'input', type: 'number', cssClassName: 'input',
        attr: {value: String(s.loginLinkValidityMinutes || 10), min: '1', max: '1440', step: '1'},
    }));

    // ---------- Tab: Sprachen ----------
    // Switches: Autokorrektur (KI) + jede zusätzliche Sprache. Default-Sprache (de) ist immer aktiv.
    const pLangs = panels.languages;
    const curLangs = Array.isArray(s.languages) ? s.languages : ['de'];
    const curDefault = s.defaultLanguage || 'de';
    const spellCheckSwitch = makeSwitch(dom.create({
        parent: dom.create({parent: pLangs, cssClassName: 'form-field settings-field'}), tagName: 'input', type: 'checkbox',
        attr: s.llm?.spellcheck ? {checked: 'checked'} : {},
    }), lang.t('autocorrectKI'));
    const langSwitches = {};
    for (const code of ['en', 'nl', 'fr', 'es']) {
        const wrap = dom.create({parent: pLangs, cssClassName: 'form-field settings-field'});
        langSwitches[code] = makeSwitch(dom.create({
            parent: wrap, tagName: 'input', type: 'checkbox',
            attr: curLangs.includes(code) && code !== curDefault ? {checked: 'checked'} : {},
        }), lang.t('lang_' + code));
    }

    // ---------- Tab: Layout ----------
    // Auswahl mit Titel, Beschreibung, Screenshot (layouts/<name>/screenshots/) und Metadaten aus layout.json
    const pLayout = panels.layout;
    const layoutsRes = await ajax.loadLayouts();
    const layoutsList = layoutsRes.payload || [];
    const activeLayout = layoutsRes.active || s.layout || 'classic';
    const layoutGrid = dom.create({parent: pLayout, cssClassName: 'layout-grid'});
    for (const l of layoutsList) {
        const card = dom.create({parent: layoutGrid, cssClassName: 'layout-card' + (l.name === activeLayout ? ' active' : '')});
        const shot = (l.screenshots || [])[0];
        if (shot) {
            dom.create({parent: card, tagName: 'img', cssClassName: 'layout-shot', attr: {src: shot, alt: l.title || l.name, loading: 'lazy'}});
        } else {
            dom.create({parent: card, cssClassName: 'layout-shot layout-shot-empty', text: '…'});
        }
        dom.create({parent: card, tagName: 'h4', cssClassName: 'layout-title', text: l.title || l.name});
        if (l.description) dom.create({parent: card, tagName: 'p', cssClassName: 'layout-desc', text: l.description});
        const meta = [];
        if (l.createdAt) meta.push('erstellt ' + new Date(l.createdAt).toLocaleDateString('de-DE'));
        if (l.changedAt) meta.push('geändert ' + new Date(l.changedAt).toLocaleDateString('de-DE'));
        if (meta.length) dom.create({parent: card, tagName: 'p', cssClassName: 'layout-meta', text: meta.join(' · ')});
        if (l.name === activeLayout) {
            dom.create({parent: card, tagName: 'span', cssClassName: 'layout-active-badge', text: lang.t('layoutActive')});
        } else {
            dom.create({
                parent: card, tagName: 'button', type: 'button', cssClassName: 'btn btn-sm btn-primary',
                text: lang.t('layoutActivate'),
                listeners: {click: async () => { await ajax.selectLayout(l.name); location.reload(); }},
            });
        }
    }

    // ---------- Tab Layout: Schriften ----------
    // Zwei Aufklapper (details): Fließtext (body/menü/bildunterschriften) und Titel (Überschriften/Seitentitel).
    // Gefüllt aus public/assets/fonts/fliesstext|titel/ – pro Schrift Titel + Vorschau in der Schrift selbst.
    const fontsWrap = dom.create({parent: pLayout, cssClassName: 'fonts-settings'});
    dom.create({
        parent: fontsWrap, tagName: 'h3', cssClassName: 'settings-section-title',
        text: lang.currentLanguage === 'en' ? 'Fonts' : 'Schriften',
    });
    let fontsPayload = {fliesstext: [], titel: []};
    try {
        const fontsRes = await ajax.loadFonts();
        fontsPayload = fontsRes.payload || fontsPayload;
    } catch {}

    // Ein Aufklapp-Element mit Font-Kacheln für eine Kategorie + Range-Regler für die Schriftgröße.
    // Speichert sofort (saveSetting) und aktualisiert das Editor-DOM live (applyGlobalGraphics → applyFonts).
    const makeFontDetails = (title, list, settingKey, scaleKey) => {
        const det = dom.create({parent: fontsWrap, tagName: 'details', cssClassName: 'font-details'});
        dom.create({parent: det, tagName: 'summary', cssClassName: 'font-details-summary', text: title});
        const grid = dom.create({parent: det, cssClassName: 'font-grid'});
        let current = s[settingKey] || null;

        // ---------- Range-Regler: Schriftgröße skalieren ----------
        const scaleWrap = dom.create({parent: det, cssClassName: 'font-scale-wrap'});
        dom.create({
            parent: scaleWrap, tagName: 'label', cssClassName: 'font-scale-label',
            text: lang.currentLanguage === 'en' ? 'Size' : 'Größe',
        });
        const scaleVal = parseFloat(s[scaleKey]) || 1;
        const valLabel = dom.create({
            parent: scaleWrap, tagName: 'span', cssClassName: 'font-scale-value',
            text: Math.round(scaleVal * 100) + '%',
        });
        const range = dom.create({
            parent: scaleWrap, tagName: 'input', type: 'range', cssClassName: 'font-scale-range',
            attr: {min: '0.5', max: '2', step: '0.05', value: String(scaleVal)},
        });
        let scaleTimer = null;
        range.addEventListener('input', () => {
            const v = parseFloat(range.value);
            valLabel.textContent = Math.round(v * 100) + '%';
            s[scaleKey] = v;
            applyGlobalGraphics(s); // Live-Preview im Editor
            clearTimeout(scaleTimer);
            scaleTimer = setTimeout(() => ajax.saveSetting(scaleKey, v), 400); // debounced speichern
        });

        const markSelected = () => {
            grid.querySelectorAll('.font-item').forEach(b => b.classList.toggle('selected', b.dataset.fontId === current));
        };
        const pick = async (id) => {
            current = id;
            markSelected();
            await ajax.saveSetting(settingKey, id);
            s[settingKey] = id;
            applyGlobalGraphics(s); // Editor live aktualisieren (Schrift-Vorschau im Header etc.)
        };

        // "System"-Option (keine eigene Schrift)
        const sysBtn = dom.create({
            parent: grid, tagName: 'button', type: 'button',
            cssClassName: 'font-item font-item-system', attr: {'data-font-id': ''},
            listeners: {click: () => pick(null)},
        });
        dom.create({parent: sysBtn, tagName: 'span', cssClassName: 'font-preview', text: 'AaBbCc 123'});
        dom.create({parent: sysBtn, tagName: 'span', cssClassName: 'font-name', text: lang.currentLanguage === 'en' ? 'System default' : 'Systemstandard'});

        for (const f of list) {
            // @font-face für die Vorschau (einmalig pro Font-ID)
            const famName = 'prev-' + f.id.replace(/[^a-z0-9]/gi, '');
            const styleId = 'font-preview-' + f.id.replace(/[^a-z0-9]/gi, '');
            if (!document.getElementById(styleId)) {
                const st = document.createElement('style');
                st.id = styleId;
                st.textContent = `@font-face{font-family:'${famName}';src:url('${f.file}');font-display:swap;}`;
                document.head.appendChild(st);
            }
            const btn = dom.create({
                parent: grid, tagName: 'button', type: 'button',
                cssClassName: 'font-item', attr: {'data-font-id': f.id, title: f.title},
                listeners: {click: () => pick(f.id)},
            });
            dom.create({
                parent: btn, tagName: 'span', cssClassName: 'font-preview',
                text: 'AaBbCc 123', styles: {fontFamily: `'${famName}', sans-serif`},
            });
            dom.create({parent: btn, tagName: 'span', cssClassName: 'font-name', text: f.title});
        }
        markSelected();
        return det;
    };

    makeFontDetails(lang.currentLanguage === 'en' ? 'Body text (text, menu, captions)' : 'Fließtext (Text, Menü, Bildunterschriften)', fontsPayload.fliesstext || [], 'fontBody', 'fontBodyScale');
    makeFontDetails(lang.currentLanguage === 'en' ? 'Headings (headings, site title)' : 'Titel (Überschriften, Seitentitel)', fontsPayload.titel || [], 'fontHeading', 'fontHeadingScale');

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

    // Status-Hinweis: warnt sofort, wenn SMTP unvollständig/ungültig ist (nur Feldnamen, keine Werte)
    const smtpStatus = dom.create({parent: pMail, cssClassName: 'form-warning hidden', styles: {marginTop: '0.5rem'}});
    ajax.mailStatus().then((st) => {
        if (!st || st.status !== 'success' || !st.smtp || st.smtp.configured) return;
        const fields = [...(st.smtp.missing || []), ...(st.smtp.invalid || []).map(i => `${i.field} (${i.detail})`)];
        smtpStatus.textContent = lang.t('smtpIncomplete', {fields: fields.join(', ')});
        smtpStatus.classList.remove('hidden');
    }).catch(() => {});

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

    // ---------- Tab: KI (LLM) ----------
    // Provider + Modelle kommen serverseitig aus lib/llm.js (PROVIDERS) – Selects, Modell hängt vom Provider ab
    const pLLM = panels.llm;
    const providersRes = await ajax.loadLLMProviders();
    const providers = providersRes.payload || [];
    const curProvider = providers.some(p => p.id === s.llm?.provider) ? s.llm.provider : 'none';

    const llmProvider = field(pLLM, 'Provider', dom.create({tagName: 'select', cssClassName: 'input'}));
    providers.forEach(p => {
        const opt = dom.create({parent: llmProvider, tagName: 'option', attr: {value: p.id}, text: p.label});
        if (p.id === curProvider) opt.selected = true;
    });

    const llmModel = field(pLLM, 'Modell', dom.create({tagName: 'select', cssClassName: 'input'}));
    const fillModels = (providerID) => {
        llmModel.innerHTML = '';
        const prov = providers.find(p => p.id === providerID) || {models: []};
        if (!prov.models.length) {
            dom.create({parent: llmModel, tagName: 'option', attr: {value: ''}, text: '–'});
            llmModel.disabled = true;
            return;
        }
        llmModel.disabled = false;
        prov.models.forEach(m => {
            const opt = dom.create({parent: llmModel, tagName: 'option', attr: {value: m.id}, text: m.label});
            if (m.id === s.llm?.model) opt.selected = true;
        });
        if (![...llmModel.options].some(o => o.selected)) llmModel.selectedIndex = 0;
    };
    fillModels(curProvider);
    llmProvider.addEventListener('change', () => fillModels(llmProvider.value));

    const llmKey = field(pLLM, 'API Key', dom.create({tagName: 'input', type: 'password', cssClassName: 'input', attr: {placeholder: s.llm?.apiKey === '***' ? '***' : ''}}));

    // ---------- Tab: Maus (Mauseffekte: festgenagelte Standard-Effekte) ----------
    const pMouse = panels.mouse;
    const mf = s.mouseFx || {};
    const L = lang.currentLanguage;
    const tr = (o) => (o && (o[L] || o.de)) || '';

    // Range-Feld mit Live-Wertanzeige (generisch aus dem Effekt-Schema)
    const rangeField = (parent, label, min, max, step, value, unit) => {
        const wrap = dom.create({parent, cssClassName: 'form-field settings-field'});
        dom.create({parent: wrap, tagName: 'label', cssClassName: 'form-label', text: label});
        const row = dom.create({parent: wrap, cssClassName: 'range-row'});
        const input = dom.create({parent: row, tagName: 'input', type: 'range', cssClassName: 'input-range', attr: {min: String(min), max: String(max), step: String(step), value: String(value)}});
        const val = dom.create({parent: row, tagName: 'span', cssClassName: 'range-value', text: value + unit});
        input.addEventListener('input', () => { val.textContent = input.value + unit; });
        return input;
    };

    // Ein/Aus für alle Mauseffekte (globaler Schalter)
    const mouseEnabledWrap = dom.create({parent: pMouse, cssClassName: 'form-field settings-field'});
    const mouseEnabled = makeSwitch(dom.create({
        parent: mouseEnabledWrap, tagName: 'input', type: 'checkbox', attr: mf.enabled ? {checked: 'checked'} : {},
    }), L === 'en' ? 'Enable mouse effects' : 'Mauseffekte aktivieren');

    // Effekt-Definitionen (Schema) vom Server laden – die Eingabefelder jedes Effekts
    // werden dynamisch aus diesem Schema erzeugt (range / switch / colors)
    const effectsRes = await ajax.loadMouseFxEffects();
    const effectDefs = Array.isArray(effectsRes.payload) ? effectsRes.payload : [];
    const effectCollectors = {}; // Effekt-ID → () => aktuelles Config-Objekt aus den Feldern

    for (const def of effectDefs) {
        const cur = (mf.effects && mf.effects[def.id]) || {};
        const card = dom.create({parent: pMouse, cssClassName: 'mousefx-effect-card'});

        // Kopf: Effekt-Name + Ein/Aus-Schalter pro Effekt
        const head = dom.create({parent: card, cssClassName: 'mousefx-effect-head'});
        dom.create({parent: head, tagName: 'h4', cssClassName: 'mousefx-effect-title', text: tr(def.label) || def.id});
        const enSwitch = makeSwitch(dom.create({
            parent: dom.create({parent: head, cssClassName: 'mousefx-effect-switch'}),
            tagName: 'input', type: 'checkbox', attr: cur.enabled !== false ? {checked: 'checked'} : {},
        }), L === 'en' ? 'Enabled' : 'Aktiviert');
        if (def.desc) dom.create({parent: card, tagName: 'p', cssClassName: 'mousefx-effect-desc', text: tr(def.desc)});

        // Einstellungs-Felder des Effekts – verschwinden, wenn der Effekt deaktiviert ist
        const settingsBox = dom.create({
            parent: card, cssClassName: 'mousefx-effect-settings' + (cur.enabled === false ? ' hidden' : ''),
        });
        enSwitch.addEventListener('change', () => settingsBox.classList.toggle('hidden', !enSwitch.checked));

        const collectors = {}; // Settings-Key → () => Feldwert
        for (const f of def.settings || []) {
            const curVal = cur[f.key] !== undefined ? cur[f.key] : f.default;
            if (f.type === 'range') {
                const input = rangeField(settingsBox, tr(f.label) || f.key, f.min, f.max, f.step, curVal, f.unit || '');
                collectors[f.key] = () => parseFloat(input.value);
            } else if (f.type === 'switch') {
                const wrap = dom.create({parent: settingsBox, cssClassName: 'form-field settings-field'});
                const sw = makeSwitch(dom.create({
                    parent: wrap, tagName: 'input', type: 'checkbox', attr: curVal === true ? {checked: 'checked'} : {},
                }), tr(f.label) || f.key);
                collectors[f.key] = () => sw.checked;
            } else if (f.type === 'color') {
                // Einzelner Farbwähler
                const wrap = dom.create({parent: settingsBox, cssClassName: 'form-field settings-field'});
                dom.create({parent: wrap, tagName: 'label', cssClassName: 'form-label', text: tr(f.label) || f.key});
                const input = dom.create({
                    parent: wrap, tagName: 'input', type: 'color', cssClassName: 'input-color',
                    attr: {value: /^#[0-9a-fA-F]{6}$/.test(curVal) ? curVal : (f.default || '#000000')},
                });
                collectors[f.key] = () => input.value;
            } else if (f.type === 'colors') {
                // Farbwähler-Liste: pro Farbe ein input[type=color] + Entfernen-Button,
                // darunter ein Hinzufügen-Button (add/remove dynamisch)
                const wrap = dom.create({parent: settingsBox, cssClassName: 'form-field settings-field'});
                dom.create({parent: wrap, tagName: 'label', cssClassName: 'form-label', text: tr(f.label) || f.key});
                const list = dom.create({parent: wrap, cssClassName: 'color-list'});
                const maxColors = f.max || 16;
                const addRow = (val) => {
                    const row = dom.create({parent: list, cssClassName: 'color-row'});
                    dom.create({
                        parent: row, tagName: 'input', type: 'color', cssClassName: 'input-color',
                        attr: {value: /^#[0-9a-fA-F]{6}$/.test(val) ? val : '#888888'},
                    });
                    const del = dom.create({
                        parent: row, tagName: 'button', type: 'button', cssClassName: 'btn btn-sm btn-danger',
                        text: '✕', attr: {title: L === 'en' ? 'Remove color' : 'Farbe entfernen'},
                    });
                    del.addEventListener('click', () => {
                        // die letzte verbleibende Farbe darf nicht entfernt werden
                        if (list.querySelectorAll('.color-row').length <= 1) return;
                        row.remove();
                    });
                };
                (Array.isArray(curVal) && curVal.length ? curVal : (f.default || [])).forEach(c => addRow(c));
                dom.create({
                    parent: wrap, tagName: 'button', type: 'button', cssClassName: 'btn btn-sm mousefx-color-add',
                    text: L === 'en' ? '+ Add color' : '+ Farbe hinzufügen',
                    listeners: {click: () => {
                        if (list.querySelectorAll('.color-row').length >= maxColors) return;
                        addRow('#888888');
                    }},
                });
                collectors[f.key] = () => [...list.querySelectorAll('.input-color')].map(i => i.value);
            }
        }
        effectCollectors[def.id] = () => {
            const out = {enabled: enSwitch.checked};
            for (const [k, get] of Object.entries(collectors)) out[k] = get();
            return out;
        };
    }

    // ---------- Speichern ----------
    const actions = dom.create({parent: footer, cssClassName: 'form-actions'});
    dom.create({
        parent: actions, tagName: 'button', type: 'button', cssClassName: 'btn btn-primary', text: lang.t('save'),
        listeners: {click: () => form.requestSubmit()},
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await ajax.saveSetting('baseURL', baseURL.value);
        await ajax.saveSetting('siteTitle', siteTitle.value.trim());
        await ajax.saveSetting('showAdminLink', showAdmin.checked);
        await ajax.saveSetting('colorSchemeSwitcher', schemeEnabled.checked);
        await ajax.saveSetting('newsletterFloat', {enabled: nlFloatEnabled.checked});
        await ajax.saveSetting('ssgDebounceMs', parseInt(ssgDeb.value, 10) || 5000);
        await ajax.saveSetting('adminEmail', adminEmail.value.trim());
        await ajax.saveSetting('loginLinkValidityMinutes', Math.max(1, parseInt(loginLinkMins.value, 10) || 10));
        await ajax.saveSetting('siteIcon', siteIconPick.getID());
        await ajax.saveSetting('backgroundImage', bgPick.getID());
        await ajax.saveSetting('backgroundImageEnabled', bgEnabled.checked);
        await ajax.saveSetting('headerImage', headerPick.getID());
        await ajax.saveSetting('footerImage', footerPick.getID());
        // Globale Grafiken + Seitentitel im Editor sofort live aktualisieren (sonst erst nach Reload sichtbar)
        applyGlobalGraphics({
            siteTitle: siteTitle.value.trim(),
            senderName: s.senderName,
            siteIcon: siteIconPick.getID(),
            backgroundImage: bgPick.getID(),
            backgroundImageEnabled: bgEnabled.checked,
            headerImage: headerPick.getID(),
            footerImage: footerPick.getID(),
        });
        await ajax.saveSetting('smtpHost', smtpHost.value);
        await ajax.saveSetting('smtpPort', parseInt(smtpPort.value, 10) || 465);
        await ajax.saveSetting('smtpUser', smtpUser.value);
        if (smtpPass.value && smtpPass.value !== '***') await ajax.saveSetting('smtpPass', smtpPass.value);
        // Sprachen: Default-Sprache zuerst, dann die aktivierten Switches in fester Reihenfolge
        const activeLangs = [curDefault, ...['en', 'nl', 'fr', 'es'].filter(c => langSwitches[c].checked && c !== curDefault)];
        await ajax.saveSetting('languages', activeLangs);
        // API-Key nur mitsenden, wenn ein neuer Wert eingegeben wurde – bei leerem Feld
        // behält der Server den gespeicherten Key (serverseitiges Merge in /api/saveSettings)
        const llmUpdate = {
            provider: llmProvider.value,
            model: llmProvider.value === 'none' ? '' : llmModel.value,
            spellcheck: spellCheckSwitch.checked,
        };
        if (llmKey.value && llmKey.value !== '***') llmUpdate.apiKey = llmKey.value;
        await ajax.saveSetting('llm', llmUpdate);
        // Mauseffekte: komplettes Objekt schicken (Server merged pro Effekt + normalisiert gegen das EFFECTS-Schema)
        const mouseFxEffects = {};
        for (const [id, get] of Object.entries(effectCollectors)) mouseFxEffects[id] = get();
        await ajax.saveSetting('mouseFx', {enabled: mouseEnabled.checked, effects: mouseFxEffects});
        alert(lang.t('saved'));
    });
};
