'use strict';

// Floating-Toolbar mit SVG-Icons – öffnet Modals für Seitenstruktur, Media, Wasserzeichen, Newsletter, Einstellungen.
// Views werden per Lazy Loading (dynamischer Import) erst beim Klick geladen.

import dom from './dom.js';
import lang from './lang.js';
import ajax from './ajax.js';
import {setIcon} from './icons.js';

// Icons liegen als SVG-Dateien unter assets/img/icons/ (Styleguide) und werden über icons.js geladen
const TOOLS = [
    {id: 'pageSettings', icon: 'pageSettings', label: 'pageSettings', module: './views/PageSettings.js', export: 'openPageSettingsModal'},
    {id: 'structure', icon: 'structure', label: 'structure', module: './views/Structure.js', export: 'openStructureModal'},
    {id: 'systemPages', icon: 'systemPages', label: 'systemPages', module: './views/SystemPages.js', export: 'openSystemPagesModal'},
    {id: 'settings', icon: 'settings', label: 'settings', module: './views/Settings.js', export: 'openSettingsModal'},
    {id: 'media', icon: 'media', label: 'media', module: './views/Media.js', export: 'openMediaModal'},
    {id: 'watermarks', icon: 'watermark', label: 'watermarks', module: './views/Watermarks.js', export: 'openWatermarksModal'},
    {id: 'newsletters', icon: 'newsletter', label: 'newsletters', module: './views/Newsletter.js', export: 'openNewsletterModal'},
];

// Feste Reihenfolge der Toolbar-Buttons (Drag-Handle bleibt ganz vorne, ist kein Tool-Button)
const ORDER = [
    'pageSettings', 'structure', 'systemPages', 'home',
    'settings', 'media', 'watermarks', 'newsletters',
    'render', 'frontend', 'logout',
];

export const initToolbar = ({page, structure, lang: pageLang}) => {
    document.querySelector('.floating-toolbar')?.remove();

    const toolbar = dom.create({
        parent: document.body,
        cssClassName: 'floating-toolbar',
        attr: {contenteditable: 'false'},
    });

    // ---------- Verschiebbar per Drag-Handle (Position in localStorage) ----------
    const TOOLBAR_POS_KEY = 'juleToolbarPos';
    const applyToolbarPos = (x, y) => {
        const pad = 8;
        const maxX = Math.max(pad, window.innerWidth - toolbar.offsetWidth - pad);
        const maxY = Math.max(pad, window.innerHeight - toolbar.offsetHeight - pad);
        const cx = Math.max(pad, Math.min(x, maxX));
        const cy = Math.max(pad, Math.min(y, maxY));
        toolbar.style.left = `${cx}px`;
        toolbar.style.top = `${cy}px`;
        toolbar.style.right = 'auto';
        toolbar.style.bottom = 'auto';
    };
    // Gespeicherte Position wiederherstellen (erst nach Layout, damit offsetWidth stimmt)
    try {
        const saved = JSON.parse(localStorage.getItem(TOOLBAR_POS_KEY) || 'null');
        if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
            requestAnimationFrame(() => applyToolbarPos(saved.x, saved.y));
        }
    } catch {}

    const handle = dom.create({
        parent: toolbar, tagName: 'button', type: 'button',
        cssClassName: 'toolbar-btn toolbar-drag-handle',
        attr: {title: lang.t('moveToolbar'), 'aria-label': lang.t('moveToolbar')},
    });
    setIcon(handle, 'drag');
    let dragOffset = null;
    const onMove = (e) => {
        if (!dragOffset) return;
        applyToolbarPos(e.clientX - dragOffset.dx, e.clientY - dragOffset.dy);
    };
    const onUp = () => {
        if (!dragOffset) return;
        dragOffset = null;
        toolbar.classList.remove('dragging');
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        const rect = toolbar.getBoundingClientRect();
        localStorage.setItem(TOOLBAR_POS_KEY, JSON.stringify({x: rect.left, y: rect.top}));
    };
    handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = toolbar.getBoundingClientRect();
        dragOffset = {dx: e.clientX - rect.left, dy: e.clientY - rect.top};
        toolbar.classList.add('dragging');
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    });

    // ---------- Button-Builder ----------
    const builders = {};

    // Tool-Buttons (Views per Lazy Loading)
    TOOLS.forEach(tool => {
        builders[tool.id] = () => {
            const btn = dom.create({
                parent: toolbar,
                tagName: 'button',
                type: 'button',
                cssClassName: `toolbar-btn toolbar-${tool.id}`,
                attr: {title: lang.t(tool.label), 'data-tool': tool.id},
                listeners: {
                    click: async (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        try {
                            // Lazy Loading: View-Modul erst beim Klick laden
                            const mod = await import(tool.module);
                            const openFn = mod[tool.export];
                            if (openFn) openFn({page, structure, lang: pageLang});
                            else throw new Error(`Export "${tool.export}" nicht gefunden in ${tool.module}`);
                        } catch (err) {
                            console.error(`[toolbar] ${tool.id} Fehler:`, err);
                            if (window.juleError) window.juleError(`Toolbar ${tool.id}: ${err.message}`);
                            alert(`Fehler beim Öffnen von ${lang.t(tool.label)}:\n${err.message}`);
                        }
                    },
                },
            });
            setIcon(btn, tool.icon);
        };
    });

    // Render-All Button (rendert auch alle Wasserzeichen-Bilder neu – kann dauern)
    builders.render = () => {
        const renderBtn = dom.create({
            parent: toolbar,
            tagName: 'button',
            type: 'button',
            cssClassName: 'toolbar-btn toolbar-render',
            attr: {title: lang.t('renderAll')},
            listeners: {
                click: async (e) => {
                    e.preventDefault();
                    renderBtn.disabled = true;
                    renderBtn.classList.add('working');
                    setIcon(renderBtn, 'refresh');
                    try {
                        await ajax.renderAll();   // startet Job, antwortet sofort mit jobId
                        // Button bleibt disabled + spinnernd, bis der Job fertig ist (Poll via ssgStatus)
                        const pollTimer = setInterval(async () => {
                            try {
                                const st = await ajax.ssgStatus();
                                const job = st.renderJob;
                                if (!job || job.status !== 'running') {
                                    clearInterval(pollTimer);
                                    renderBtn.disabled = false;
                                    renderBtn.classList.remove('working');
                                }
                            } catch { clearInterval(pollTimer); renderBtn.disabled = false; renderBtn.classList.remove('working'); }
                        }, 500);
                    } catch (err) {
                        console.error('Render-All Fehler:', err);
                        if (window.juleError) window.juleError('Render-All: ' + (err.message || err));
                        renderBtn.disabled = false;
                        renderBtn.classList.remove('working');
                    }
                },
            },
        });
        setIcon(renderBtn, 'refresh');
    };

    // Zur Hauptseite (Editor-Modus, gleiche Sprache)
    builders.home = () => {
        const homeBtn = dom.create({
            parent: toolbar,
            tagName: 'button',
            type: 'button',
            cssClassName: 'toolbar-btn toolbar-home',
            attr: {title: lang.t('gotoHome')},
            listeners: {
                click: (e) => {
                    e.preventDefault();
                    const base = pageLang === 'de' ? '/' : `/${pageLang}/`;
                    location.href = `${base}?edit=true`;
                },
            },
        });
        setIcon(homeBtn, 'home');
    };

    // Frontend in neuem Fenster (ohne ?edit=true)
    builders.frontend = () => {
        const feBtn = dom.create({
            parent: toolbar,
            tagName: 'button',
            type: 'button',
            cssClassName: 'toolbar-btn toolbar-frontend',
            attr: {title: lang.t('showFrontend')},
            listeners: {
                click: (e) => {
                    e.preventDefault();
                    const url = new URL(location.href);
                    url.searchParams.delete('edit');
                    window.open(url.toString(), '_blank', 'noopener');
                },
            },
        });
        setIcon(feBtn, 'frontend');
    };

    // Logout: Token invalidieren + localStorage löschen + zurück zur statischen Ansicht
    builders.logout = () => {
        const logoutBtn = dom.create({
            parent: toolbar,
            tagName: 'button',
            type: 'button',
            cssClassName: 'toolbar-btn toolbar-logout',
            attr: {title: lang.t('logout')},
            listeners: {
                click: async (e) => {
                    e.preventDefault();
                    try {
                        await ajax.logout();
                    } catch (err) {
                        console.warn('Logout-Serverfehler (ignoriert):', err);
                    }
                    ajax.clearToken();
                    const url = new URL(location.href);
                    url.searchParams.delete('edit');
                    location.href = url.toString();
                },
            },
        });
        setIcon(logoutBtn, 'logout');
    };

    // ---------- Buttons in fester Reihenfolge rendern ----------
    ORDER.forEach(id => { if (builders[id]) builders[id](); });

    return toolbar;
};
