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
        openStructureModal({page, structure: {pages: newPages}, lang: pageLang});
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

        // Auf/Zu-Toggle für Seiten mit Kindern
        const hasKids = (p.children || []).length > 0;
        const isOpen = openIDs.has(p.id);
        let toggleBtn = null;
        if (hasKids) {
            toggleBtn = dom.create({
                parent: row, tagName: 'button', cssClassName: 'structure-toggle' + (isOpen ? ' open' : ''),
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
            (p.children || []).map(id => pages.find(pg => pg.id === id)).filter(pg => pg && !pg.system)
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
};
