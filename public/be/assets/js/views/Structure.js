'use strict';

// Modal: Seitenstruktur (wie Legacy Pages View, ohne Inhalte)
// - Drag & Drop mit drei Positionen: before / after / into (oberes/unteres Drittel/Mitte)
// - Pro Seite drei "+"-Buttons: darüber, dahinter, hinein (hinein = immer als letztes Kind)
// - Öffnen, Löschen

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {iconButton, textButton} from '../icons.js';

// Parent einer Seite finden
const findParent = (pages, pageID) => pages.find(p => (p.children || []).includes(pageID)) || null;

// Vorfahren-Kette einer Seite: [root, ..., page]
const ancestorsOf = (pages, page) => {
    const chain = [page];
    let cur = page;
    while (cur && cur.id !== 'root') {
        const parent = findParent(pages, cur.id);
        if (!parent) break;
        chain.unshift(parent);
        cur = parent;
    }
    return chain;
};

export const openStructureModal = ({page, structure, lang: pageLang}) => {
    const pages = structure.pages;
    const {body, close} = openModal({title: lang.t('structure'), wide: true});

    // Nach Änderung Modal neu laden
    const reload = async () => {
        const res = await ajax.loadStructure();
        const newPages = res.pages || res;
        close();
        openStructureModal({page, structure: {pages: newPages, footerPages: res.footerPages || []}, lang: pageLang});
    };

    // Aufgeklappt-Status: standardmäßig nur die Vorfahren der aktiven Seite + die aktive Seite selbst
    const activeChainIDs = new Set(ancestorsOf(pages, page).map(p => p.id));
    const openIDs = new Set(activeChainIDs);

    // ---------- Toolbar ----------
    const toolbar = dom.create({parent: body, cssClassName: 'modal-toolbar'});
    textButton({
        parent: toolbar, icon: 'plus', text: lang.t('newPage'), variant: 'primary',
        onClick: async () => {
            await ajax.createPage({title: lang.t('newPage'), parentID: 'root'});
            await reload();
        },
    });

    // ---------- Baum ----------
    const tree = dom.create({parent: body, cssClassName: 'structure-tree'});

    const renderNode = (p, parentEl, depth = 0) => {
        const node = dom.create({
            parent: parentEl, cssClassName: 'structure-node',
            attr: {'data-page-id': p.id},
            styles: {'--depth': depth},
        });
        const row = dom.create({
            parent: node, cssClassName: 'structure-row',
            attr: {draggable: (p.id !== 'root' && !p.system) ? 'true' : 'false'},
        });
        dom.create({parent: row, cssClassName: 'structure-indent', text: '　'.repeat(depth)});

        // Auf/Zu-Toggle für Seiten mit Kindern – jede Zeile bekommt denselben festen Slot,
        // damit Seiten mit und ohne Unterseiten derselben Ebene linksbündig sind (leer ohne Kinder)
        const hasKids = (p.children || []).length > 0;
        const isOpen = openIDs.has(p.id);
        const toggleSlot = dom.create({parent: row, tagName: 'span', cssClassName: 'structure-toggle-slot'});
        let toggleBtn = null;
        if (hasKids) {
            toggleBtn = dom.create({
                parent: toggleSlot, tagName: 'button', cssClassName: 'structure-toggle' + (isOpen ? ' open' : ''),
                attr: {type: 'button', 'aria-label': 'Auf/Zu'},
                content: '▸',
            });
            toggleBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (openIDs.has(p.id)) openIDs.delete(p.id);
                else openIDs.add(p.id);
                toggleBtn.classList.toggle('open', openIDs.has(p.id));
                toggleBtn.textContent = openIDs.has(p.id) ? '▾' : '▸';
                const cc = node.querySelector('.structure-children');
                if (cc) cc.style.display = openIDs.has(p.id) ? '' : 'none';
            });
        }

        dom.create({
            parent: row, tagName: 'span', cssClassName: 'structure-title' + (p.id === page.id ? ' active' : ''),
            text: p.title || p.id,
        });
        if (p.system) {
            dom.create({parent: row, cssClassName: 'badge badge-primary', text: lang.t('systemType_' + p.system)});
        }
        if ((structure.footerPages || []).includes(p.id)) {
            dom.create({parent: row, cssClassName: 'badge', text: lang.t('footerBadge')});
        }

        // ---------- Actions (Styleguide: .row-actions + .icon-btn-sm mit SVG) ----------
        const actions = dom.create({parent: row, cssClassName: 'row-actions structure-actions'});

        // Neue Seite HINEIN (immer als letztes Kind)
        iconButton({
            parent: actions, icon: 'plusInto', size: 'sm',
            title: 'Neue Seite in ' + (p.title || p.id) + ' (als letzte)',
            onClick: async () => {
                await ajax.createPage({title: lang.t('newPage'), parentID: p.id});
                await reload();
            },
        });

        // Neue Seite DARÜBER / DAHINTER (als Geschwister)
        if (p.id !== 'root') {
            const parent = findParent(pages, p.id);
            const parentID = parent ? parent.id : 'root';
            iconButton({
                parent: actions, icon: 'plusAbove', size: 'sm',
                title: 'Neue Seite vor ' + (p.title || p.id),
                onClick: async () => {
                    const res = await ajax.createPage({title: lang.t('newPage'), parentID});
                    if (res.status === 'success' && res.payload?.id) {
                        await ajax.movePage({dragID: res.payload.id, targetID: p.id, position: 'before'});
                    }
                    await reload();
                },
            });
            iconButton({
                parent: actions, icon: 'plusBelow', size: 'sm',
                title: 'Neue Seite nach ' + (p.title || p.id),
                onClick: async () => {
                    const res = await ajax.createPage({title: lang.t('newPage'), parentID});
                    if (res.status === 'success' && res.payload?.id) {
                        await ajax.movePage({dragID: res.payload.id, targetID: p.id, position: 'after'});
                    }
                    await reload();
                },
            });
        }

        // Seiteneinstellungen öffnen (Modal bleibt über der Struktur geöffnet)
        iconButton({
            parent: actions, icon: 'pageSettings', size: 'sm', title: lang.t('pageSettings'),
            onClick: async () => {
                const mod = await import('./PageSettings.js');
                // Frischeste Daten laden, damit die Einstellungen aktuell sind
                const res = await ajax.loadStructure();
                const freshPages = res.pages || res;
                const freshPage = freshPages.find(pg => pg.id === p.id) || p;
                mod.openPageSettingsModal({
                    page: freshPage,
                    structure: {pages: freshPages, footerPages: res.footerPages || []},
                    lang: pageLang,
                    onSaved: reload,
                });
            },
        });

        // Öffnen im Editor
        iconButton({
            parent: actions, icon: 'open', size: 'sm', title: lang.t('edit'),
            onClick: () => {
                const slug = p.slug || p.id;
                const url = pageLang === 'de'
                    ? (p.id === 'root' ? '/?edit=true' : `/${slug}?edit=true`)
                    : (p.id === 'root' ? `/en/?edit=true` : `/en/${slug}?edit=true`);
                location.href = url;
            },
        });

        // Löschen (nicht für root und nicht für Funktionsseiten)
        if (p.id !== 'root' && !p.system) {
            iconButton({
                parent: actions, icon: 'trash', size: 'sm', variant: 'danger', title: lang.t('delete'),
                onClick: async () => {
                    if (!confirm(`${lang.t('delete')}: ${p.title}?`)) return;
                    await ajax.removePage(p.id);
                    await reload();
                },
            });
        }

        // ---------- Kinder (nur wenn aufgeklappt) ----------
        if (hasKids) {
            const children = dom.create({
                parent: node, cssClassName: 'structure-children',
                styles: {display: isOpen ? '' : 'none'},
            });
            if (toggleBtn) {
                toggleBtn.textContent = isOpen ? '▾' : '▸';
            }
            (p.children || []).map(id => pages.find(pg => pg.id === id)).filter(pg => pg && !pg.system && pg.footer !== true)
                .forEach(child => renderNode(child, children, depth + 1));
        }

        // ---------- Drag & Drop: before / after / into ----------
        if (p.id !== 'root' && !p.system) {
            row.addEventListener('dragstart', (e) => {
                e.dataTransfer.setData('text/page-id', p.id);
                e.dataTransfer.effectAllowed = 'move';
                row.classList.add('dragging');
            });
            row.addEventListener('dragend', () => {
                row.classList.remove('dragging', 'drop-before', 'drop-after', 'drop-into');
            });

            row.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const rect = row.getBoundingClientRect();
                const y = (e.clientY - rect.top) / rect.height;
                row.classList.remove('drop-before', 'drop-after', 'drop-into');
                if (y < 0.25) row.classList.add('drop-before');
                else if (y > 0.75) row.classList.add('drop-after');
                else row.classList.add('drop-into');
            });
            row.addEventListener('dragleave', () => {
                row.classList.remove('drop-before', 'drop-after', 'drop-into');
            });
            row.addEventListener('drop', async (e) => {
                e.preventDefault();
                const rect = row.getBoundingClientRect();
                const y = (e.clientY - rect.top) / rect.height;
                let position = 'into';
                if (y < 0.25) position = 'before';
                else if (y > 0.75) position = 'after';
                row.classList.remove('drop-before', 'drop-after', 'drop-into');

                const dragID = e.dataTransfer.getData('text/page-id');
                if (!dragID || dragID === p.id) return;
                // Footer-Seite auf den normalen Baum gezogen → aus dem Footer entfernen (Seite bleibt erhalten)
                const dragPage = pages.find(pg => pg.id === dragID);
                if (dragPage?.footer === true) {
                    try {
                        await ajax.saveFooterPages((structure.footerPages || []).filter(x => x !== dragID));
                        await reload();
                    } catch (err) {
                        alert(String(err?.msg || err));
                    }
                    return;
                }
                try {
                    await ajax.movePage({dragID, targetID: p.id, position});
                    await reload();
                } catch (err) {
                    alert(String(err?.msg || err));
                }
            });
        }
    };

    const root = pages.find(p => p.id === 'root');
    if (root) renderNode(root, tree, 0);
    // Funktionsseiten (system) werden nicht im Baum gezeigt – eigener Toolbar-Punkt (SystemPages.js)

    // ---------- Footer-Sektion ----------
    // Footer-Seiten (Page.footer === true) stehen abgesetzt unter dem Baum unter der Überschrift „Footer“.
    // Per Drag & Drop: Reihenfolge ändern, normale Seiten aus dem Baum hierher ziehen (werden Footer-Seiten),
    // Footer-Seiten auf den Baum ziehen (werden wieder normale Seiten – siehe Drop-Handler oben).
    const footerOrder = () => structure.footerPages || [];
    const footerPagesList = () => pages
        .filter(pg => pg.footer === true)
        .sort((a, b) => {
            const o = footerOrder();
            const ia = o.indexOf(a.id), ib = o.indexOf(b.id);
            return (ia === -1 ? o.length : ia) - (ib === -1 ? o.length : ib);
        });

    const footerSection = dom.create({parent: body, cssClassName: 'structure-footer-section'});
    const footerHeadRow = dom.create({parent: footerSection, cssClassName: 'structure-footer-head-row'});
    dom.create({parent: footerHeadRow, tagName: 'h3', cssClassName: 'structure-footer-head', text: lang.t('footerHeading')});
    // "+"-Button: neue Seite anlegen und direkt als Footer-Seite hinzufügen
    iconButton({
        parent: footerHeadRow, icon: 'plus', size: 'sm',
        title: lang.t('newPage'),
        onClick: async () => {
            try {
                const res = await ajax.createPage({title: lang.t('newPage'), parentID: 'root'});
                if (res.status === 'success' && res.payload?.id) {
                    await ajax.saveFooterPages([...footerOrder(), res.payload.id]);
                }
                await reload();
            } catch (err) {
                alert(String(err?.msg || err));
            }
        },
    });
    const flist = dom.create({parent: footerSection, cssClassName: 'structure-footer-list structure-tree'});

    // Drop auf eine Footer-Zeile → an dieser Position einfügen (before/after wie im Baum)
    const dropAtRow = async (e, rowEl, before) => {
        const dragID = e.dataTransfer.getData('text/page-id');
        if (!dragID || dragID === rowEl.parentNode?.dataset.pageId) return;
        const rows = [...flist.querySelectorAll('.structure-row')];
        let idx = before ? rows.indexOf(rowEl) : rows.indexOf(rowEl) + 1;
        const list = footerOrder().filter(x => x !== dragID);
        idx = Math.max(0, Math.min(list.length, idx === -1 ? list.length : idx));
        list.splice(idx, 0, dragID);
        await ajax.saveFooterPages(list);
        await reload();
    };

    const renderFooterRow = (p) => {
        const node = dom.create({parent: flist, cssClassName: 'structure-node', attr: {'data-page-id': p.id}});
        const row = dom.create({
            parent: node, cssClassName: 'structure-row',
            attr: {draggable: 'true'},
        });
        // Leerer Toggle-Slot, damit die Footer-Zeilen linksbündig zum Baum sind
        dom.create({parent: row, tagName: 'span', cssClassName: 'structure-toggle-slot'});
        dom.create({parent: row, cssClassName: 'structure-title', text: p.title || p.id});
        dom.create({parent: row, cssClassName: 'badge', text: lang.t('footerBadge')});

        const actions = dom.create({parent: row, cssClassName: 'row-actions structure-actions'});
        // Seiteneinstellungen öffnen (Modal bleibt über der Struktur geöffnet)
        iconButton({
            parent: actions, icon: 'pageSettings', size: 'sm', title: lang.t('pageSettings'),
            onClick: async () => {
                const mod = await import('./PageSettings.js');
                const res = await ajax.loadStructure();
                const freshPages = res.pages || res;
                const freshPage = freshPages.find(pg => pg.id === p.id) || p;
                mod.openPageSettingsModal({
                    page: freshPage,
                    structure: {pages: freshPages, footerPages: res.footerPages || []},
                    lang: pageLang,
                    onSaved: reload,
                });
            },
        });
        // Öffnen im Editor
        iconButton({
            parent: actions, icon: 'open', size: 'sm', title: lang.t('edit'),
            onClick: () => {
                const slug = p.slug || p.id;
                const url = pageLang === 'de' ? `/${slug}?edit=true` : `/en/${slug}?edit=true`;
                location.href = url;
            },
        });
        // Aus dem Footer entfernen (Seite bleibt als normale Seite erhalten)
        iconButton({
            parent: actions, icon: 'close', size: 'sm', title: lang.t('removeFromFooter'),
            onClick: async () => {
                try {
                    await ajax.saveFooterPages(footerOrder().filter(x => x !== p.id));
                    await reload();
                } catch (err) {
                    alert(String(err?.msg || err));
                }
            },
        });

        row.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/page-id', p.id);
            e.dataTransfer.effectAllowed = 'move';
            row.classList.add('dragging');
        });
        row.addEventListener('dragend', () => {
            row.classList.remove('dragging', 'drop-before', 'drop-after');
        });
        row.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            const rect = row.getBoundingClientRect();
            const y = (e.clientY - rect.top) / rect.height;
            row.classList.remove('drop-before', 'drop-after');
            row.classList.add(y < 0.5 ? 'drop-before' : 'drop-after');
        });
        row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after'));
        row.addEventListener('drop', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const rect = row.getBoundingClientRect();
            const y = (e.clientY - rect.top) / rect.height;
            row.classList.remove('drop-before', 'drop-after');
            try {
                await dropAtRow(e, row, y < 0.5);
            } catch (err) {
                alert(String(err?.msg || err));
            }
        });
    };

    footerPagesList().forEach(renderFooterRow);

    // Drop auf die Liste selbst (freie Fläche) → hinten anhängen
    flist.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    });
    flist.addEventListener('drop', async (e) => {
        if (e.target !== flist && e.target.closest('.structure-row')) return; // wird von der Zeile behandelt
        e.preventDefault();
        const dragID = e.dataTransfer.getData('text/page-id');
        if (!dragID) return;
        try {
            const list = footerOrder().filter(x => x !== dragID);
            list.push(dragID);
            await ajax.saveFooterPages(list);
            await reload();
        } catch (err) {
            alert(String(err?.msg || err));
        }
    });
};
