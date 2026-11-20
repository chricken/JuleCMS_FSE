'use strict';

// Floating-Toolbar mit SVG-Icons – öffnet Modals für Seitenstruktur, Media, Wasserzeichen, Newsletter, Einstellungen.
// Views werden per Lazy Loading (dynamischer Import) erst beim Klick geladen.

import dom from './dom.js';
import lang from './lang.js';
import ajax from './ajax.js';

// SVG-Icons als Inline-Strings (Dateien liegen auch unter assets/img/icons/)
const ICONS = {
    structure: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 5h18M3 12h18M3 19h18"/><circle cx="7" cy="5" r="1.5" fill="currentColor"/><circle cx="7" cy="12" r="1.5" fill="currentColor"/><circle cx="7" cy="19" r="1.5" fill="currentColor"/></svg>',
    media: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>',
    watermark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z"/></svg>',
    newsletter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 7l10 6 10-6"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.01a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51h.01a1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.01a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
    frontend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
    pageSettings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><circle cx="12" cy="14" r="2.5"/><path d="M12 10.5v1M12 16.5v1M8.5 14h1M14.5 14h1"/></svg>',
};

// Lazy-Loader: Modulpfad pro Tool – wird erst beim Klick importiert
const TOOLS = [
    {id: 'pageSettings', icon: ICONS.pageSettings, label: 'pageSettings', module: './views/PageSettings.js', export: 'openPageSettingsModal'},
    {id: 'structure', icon: ICONS.structure, label: 'structure', module: './views/Structure.js', export: 'openStructureModal'},
    {id: 'media', icon: ICONS.media, label: 'media', module: './views/Media.js', export: 'openMediaModal'},
    {id: 'watermarks', icon: ICONS.watermark, label: 'watermarks', module: './views/Watermarks.js', export: 'openWatermarksModal'},
    {id: 'newsletters', icon: ICONS.newsletter, label: 'newsletters', module: './views/Newsletter.js', export: 'openNewsletterModal'},
    {id: 'settings', icon: ICONS.settings, label: 'settings', module: './views/Settings.js', export: 'openSettingsModal'},
];

export const initToolbar = ({page, structure, lang: pageLang}) => {
    document.querySelector('.floating-toolbar')?.remove();

    const toolbar = dom.create({
        parent: document.body,
        cssClassName: 'floating-toolbar',
        attr: {contenteditable: 'false'},
    });

    TOOLS.forEach(tool => {
        dom.create({
            parent: toolbar,
            tagName: 'button',
            type: 'button',
            cssClassName: `toolbar-btn toolbar-${tool.id}`,
            attr: {title: lang.t(tool.label), 'data-tool': tool.id},
            content: tool.icon,
            listeners: {
                click: async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    console.log('[toolbar] Klick auf', tool.id, '→ lade', tool.module);
                    try {
                        // Lazy Loading: View-Modul erst beim Klick laden
                        const mod = await import(tool.module);
                        console.log('[toolbar] Modul geladen:', tool.id, Object.keys(mod));
                        const openFn = mod[tool.export];
                        if (openFn) {
                            openFn({page, structure, lang: pageLang});
                            console.log('[toolbar] geöffnet:', tool.id);
                        } else {
                            throw new Error(`Export "${tool.export}" nicht gefunden in ${tool.module}`);
                        }
                    } catch (err) {
                        console.error(`[toolbar] ${tool.id} Fehler:`, err);
                        if (window.juleError) window.juleError(`Toolbar ${tool.id}: ${err.message}`);
                        alert(`Fehler beim Öffnen von ${lang.t(tool.label)}:\n${err.message}`);
                    }
                },
            },
        });
    });

    // Render-All Button
    dom.create({
        parent: toolbar,
        tagName: 'button',
        type: 'button',
        cssClassName: 'toolbar-btn toolbar-render',
        attr: {title: lang.t('renderAll')},
        content: '⟳',
        listeners: {
            click: async (e) => {
                e.preventDefault();
                try {
                    await ajax.renderAll();
                } catch (err) {
                    console.error('Render-All Fehler:', err);
                }
            },
        },
    });

    // Frontend in neuem Fenster (ohne ?edit=true)
    dom.create({
        parent: toolbar,
        tagName: 'button',
        type: 'button',
        cssClassName: 'toolbar-btn toolbar-frontend',
        attr: {title: lang.t('showFrontend')},
        content: ICONS.frontend,
        listeners: {
            click: (e) => {
                e.preventDefault();
                const url = new URL(location.href);
                url.searchParams.delete('edit');
                window.open(url.toString(), '_blank', 'noopener');
            },
        },
    });

    // Logout: Token invalidieren + localStorage löschen + zurück zur statischen Ansicht
    dom.create({
        parent: toolbar,
        tagName: 'button',
        type: 'button',
        cssClassName: 'toolbar-btn toolbar-logout',
        attr: {title: lang.t('logout')},
        content: ICONS.logout,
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

    return toolbar;
};

export {ICONS};
