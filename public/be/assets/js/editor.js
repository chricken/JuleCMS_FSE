'use strict';

// FSE Editor – Haupt-Einstieg für ?edit=true
// Ablauf: Auth prüfen → Struktur laden → Seite aus URL bestimmen → rendern mit Editor-Tools

import ajax from './ajax.js';
import dom from './dom.js';
import lang from './lang.js';
import {renderEditorPage} from './blocks.js';
import {initToolbar} from './toolbar.js';
import {initModal, openLoginModal} from './modal.js';

// ---------- Globaler Fehler-Handler: Fehler sichtbar im Editor ----------
const installErrorHandler = () => {
    const banner = dom.create({
        parent: document.body,
        cssClassName: 'error-banner hidden',
        id: 'errorBanner',
    });
    const show = (msg) => {
        banner.textContent = '⚠ ' + msg;
        banner.classList.remove('hidden');
        console.error(msg);
    };
    window.addEventListener('error', (e) => show(`${e.message} (${e.filename}:${e.lineno})`));
    window.addEventListener('unhandledrejection', (e) => show('Promise-Fehler: ' + (e.reason?.message || e.reason)));
    window.juleError = show;
};

// ---------- Hilfsfunktionen ----------

// Bestimmt aktuelle Seite + Sprache aus der URL
// /en/slug?edit=true → {pageSlug: 'slug', lang: 'en'}
// /slug?edit=true → {pageSlug: 'slug', lang: 'de'}
const resolveFromURL = (structure) => {
    const params = new URLSearchParams(location.search);
    const path = location.pathname.replace(/^\/+|\/+$/g, '');
    const segments = path.split('/').filter(Boolean);
    const langs = ['de', 'en'];
    let lang = 'de';
    let slugSegments = segments;
    if (segments.length > 0 && langs.includes(segments[0]) && segments[0] !== 'de') {
        lang = segments[0];
        slugSegments = segments.slice(1);
    }
    const pages = (structure && structure.pages) || [];
    const findPage = (segs) => {
        const root = pages.find(p => p.id === 'root');
        if (!segs.length) return root || null;
        if (!root) return null;
        let current = root;
        let found = root;
        for (const seg of segs) {
            if (!current || !current.children) break;
            const next = current.children
                .map(id => pages.find(p => p.id === id))
                .find(p => p && (p.slug === seg || p.id === seg));
            if (!next) break;
            found = next;
            current = next;
        }
        return found;
    };
    const page = findPage(slugSegments);
    return {page, lang, isEdit: params.get('edit') === 'true'};
};

// Sprache nur aus der URL (ohne Struktur – für init vor dem Laden)
const detectLangFromURL = () => {
    const segments = location.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    return segments[0] === 'en' ? 'en' : 'de';
};

const pageURL = (page, structure, lang) => {
    if (!page || page.id === 'root') return lang === 'de' ? '/' : `/${lang}/`;
    // Vorfahren-Kette
    const chain = [page];
    let cur = page;
    while (cur && cur.id !== 'root') {
        const parent = structure.pages.find(p => (p.children || []).includes(cur.id));
        if (!parent) break;
        chain.unshift(parent);
        cur = parent;
    }
    const slugs = chain.filter(p => p.id !== 'root').map(p => encodeURIComponent(p.slug || p.id));
    const base = lang === 'de' ? '' : `/${lang}`;
    return `${base}/${slugs.join('/')}`;
};

// ---------- SSG-Statusleiste ----------
const initSSGStatusBar = () => {
    const bar = dom.create({
        parent: document.body,
        cssClassName: 'ssg-status-bar hidden',
        id: 'ssgStatusBar',
    });
    const text = dom.create({parent: bar, cssClassName: 'ssg-status-text', text: lang.t('ssgRendering')});
    let visible = false;
    const poll = async () => {
        try {
            const status = await ajax.ssgStatus();
            if (status.status === 'rendering' || status.status === 'pending') {
                if (!visible) { bar.classList.remove('hidden'); visible = true; }
                text.textContent = status.status === 'rendering' ? lang.t('ssgRendering') : `${lang.t('ssgRendering')} (${status.dirtyCount})`;
            } else if (status.status === 'done') {
                if (!visible) { bar.classList.remove('hidden'); visible = true; }
                text.textContent = lang.t('ssgDone');
                setTimeout(() => { bar.classList.add('hidden'); visible = false; }, 3000);
            } else {
                if (visible) { bar.classList.add('hidden'); visible = false; }
            }
        } catch {}
        setTimeout(poll, 2000);
    };
    poll();
    return bar;
};

// ---------- Haupt-Init ----------
const init = async () => {
    installErrorHandler();
    lang.currentLanguage = detectLangFromURL();

    // Auth prüfen
    let authResult;
    try {
        authResult = await ajax.checkAuth();
    } catch (e) {
        console.error('checkAuth fehlgeschlagen:', e);
        authResult = {authenticated: false, passwordSet: true};
    }
    if (!authResult.authenticated) {
        // Nicht eingeloggt → Login-Modal anzeigen, bei Erfolg Editor laden
        openLoginModal({
            passwordSet: authResult.passwordSet !== false,
            onSuccess: () => boot(),
        });
        return;
    }
    boot().catch(err => {
        console.error('Boot-Fehler:', err);
        document.body.innerHTML = `<pre style="color:red;padding:2rem">Editor-Fehler: ${String(err)}</pre>`;
    });
};

const boot = async () => {
    // Struktur + Block-Typen laden
    const [structureRes, blockTypesRes] = await Promise.all([
        ajax.loadStructure(),
        ajax.loadBlockTypes(),
    ]);
    // API liefert {pages: [...]} – normalisieren
    const pages = Array.isArray(structureRes) ? structureRes : (structureRes.pages || []);
    const structure = {pages};
    window.jule = {structure, blockTypes: blockTypesRes};

    const {page, lang: pageLang} = resolveFromURL(structure);
    lang.currentLanguage = pageLang;

    if (!page) {
        document.body.innerHTML = '<h1>404</h1><p>Seite nicht gefunden: ' + location.pathname + '</p>';
        return;
    }

    // Seite rendern (leert body!) – danach Modal-Root neu anlegen
    await renderEditorPage({page, structure, lang: pageLang, parent: document.body});
    initModal();

    // Toolbar + SSG-Status
    initToolbar({page, structure, lang: pageLang});
    initSSGStatusBar();

    // History: popstate → neu rendern
    window.addEventListener('popstate', async () => {
        const resolved = resolveFromURL(structure);
        if (resolved.page) {
            dom.clear(document.body);
            await renderEditorPage({page: resolved.page, structure, lang: resolved.lang, parent: document.body});
            initToolbar({page: resolved.page, structure, lang: resolved.lang});
        }
    });
};

init();
