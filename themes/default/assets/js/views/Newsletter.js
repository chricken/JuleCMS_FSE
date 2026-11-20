'use strict';

// Modal: Newsletter-Verwaltung (Liste, anlegen, bearbeiten, löschen)

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';

export const openNewsletterModal = () => {
    const {body, close} = openModal({title: lang.t('newsletters'), wide: true});

    const toolbar = dom.create({parent: body, cssClassName: 'structure-toolbar'});
    dom.create({
        parent: toolbar, tagName: 'button', cssClassName: 'btn btn-primary',
        text: `+ ${lang.t('newsletters')}`,
        listeners: {
            click: async () => {
                await ajax.saveNewsletter({id: `nl_${Date.now().toString(36)}`, title: lang.t('newsletters'), isActive: true, content: []});
                await renderList();
            },
        },
    });

    const listEl = dom.create({parent: body, cssClassName: 'newsletter-list'});

    const renderList = async () => {
        dom.clear(listEl);
        const res = await ajax.loadNewsletters();
        const items = res.payload || [];
        if (!items.length) {
            dom.create({parent: listEl, cssClassName: 'media-empty', text: lang.t('noResults')});
            return;
        }
        items.forEach(nl => {
            const row = dom.create({parent: listEl, cssClassName: 'newsletter-row'});
            dom.create({parent: row, tagName: 'span', cssClassName: 'newsletter-title', text: nl.title || nl.id});
            dom.create({parent: row, tagName: 'span', cssClassName: 'newsletter-status', text: nl.isActive ? '✓' : '—'});
            const actions = dom.create({parent: row, cssClassName: 'structure-actions'});
            dom.create({
                parent: actions, tagName: 'button', cssClassName: 'btn btn-small btn-danger', text: lang.t('delete'),
                listeners: {
                    click: async () => {
                        if (!confirm(`${lang.t('delete')}?`)) return;
                        await ajax.removeNewsletter(nl.id);
                        await renderList();
                    },
                },
            });
        });
    };

    renderList();
};
