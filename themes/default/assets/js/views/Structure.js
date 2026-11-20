'use strict';

// Modal: Seitenstruktur (wie Legacy Pages View, ohne Inhalte)
// Seiten anlegen, verschieben (DnD), entfernen, öffnen (?edit=true)

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';

export const openStructureModal = ({page, structure, lang: pageLang}) => {
    const pages = structure.pages;
    const {body, close} = openModal({title: lang.t('structure'), wide: true});

    const toolbar = dom.create({parent: body, cssClassName: 'structure-toolbar'});
    dom.create({
        parent: toolbar, tagName: 'button', cssClassName: 'btn btn-primary',
        text: `+ ${lang.t('newPage')}`,
        listeners: {
            click: async () => {
                const res = await ajax.createPage({title: lang.t('newPage'), parentID: 'root'});
                if (res.status === 'success') {
                    close();
                    openStructureModal({page, structure: {pages: await ajax.loadStructure().then(r => r.pages || r)}, lang: pageLang});
                }
            },
        },
    });

    const tree = dom.create({parent: body, cssClassName: 'structure-tree'});

    const renderNode = (p, parentEl, depth = 0) => {
        const node = dom.create({
            parent: parentEl, cssClassName: 'structure-node',
            attr: {'data-page-id': p.id, draggable: p.id !== 'root' ? 'true' : 'false'},
            styles: {'--depth': depth},
        });
        const row = dom.create({parent: node, cssClassName: 'structure-row'});
        dom.create({parent: row, cssClassName: 'structure-indent', text: '　'.repeat(depth)});
        dom.create({
            parent: row, tagName: 'span', cssClassName: 'structure-title' + (p.id === page.id ? ' active' : ''),
            text: p.title || p.id,
        });
        const actions = dom.create({parent: row, cssClassName: 'structure-actions'});
        // Öffnen im Editor
        dom.create({
            parent: actions, tagName: 'button', cssClassName: 'btn btn-small', text: '↗',
            attr: {title: lang.t('edit')},
            listeners: {
                click: () => {
                    const slug = p.slug || p.id;
                    const url = pageLang === 'de'
                        ? (p.id === 'root' ? '/?edit=true' : `/${slug}?edit=true`)
                        : (p.id === 'root' ? `/en/?edit=true` : `/en/${slug}?edit=true`);
                    location.href = url;
                },
            },
        });
        // Löschen
        if (p.id !== 'root') {
            dom.create({
                parent: actions, tagName: 'button', cssClassName: 'btn btn-small btn-danger', text: '✕',
                attr: {title: lang.t('delete')},
                listeners: {
                    click: async () => {
                        if (!confirm(`${lang.t('delete')}: ${p.title}?`)) return;
                        await ajax.removePage(p.id);
                        node.remove();
                    },
                },
            });
        }
        // Kinder
        const children = dom.create({parent: node, cssClassName: 'structure-children'});
        (p.children || []).map(id => pages.find(pg => pg.id === id)).filter(Boolean)
            .forEach(child => renderNode(child, children, depth + 1));

        // DnD
        if (p.id !== 'root') {
            row.addEventListener('dragstart', (e) => {
                e.dataTransfer.setData('text/page-id', p.id);
                row.classList.add('dragging');
            });
            row.addEventListener('dragend', () => row.classList.remove('dragging'));
            row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drag-over'); });
            row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
            row.addEventListener('drop', async (e) => {
                e.preventDefault();
                row.classList.remove('drag-over');
                const dragID = e.dataTransfer.getData('text/page-id');
                if (!dragID || dragID === p.id) return;
                await ajax.movePage({dragID, targetID: p.id, position: 'after'});
                close();
                openStructureModal({page, structure: {pages: await ajax.loadStructure().then(r => r.pages || r)}, lang: pageLang});
            });
        }
    };

    const root = pages.find(p => p.id === 'root');
    if (root) renderNode(root, tree, 0);
};
