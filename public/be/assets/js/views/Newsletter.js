'use strict';

// Modal: Newsletter-Verwaltung (Liste, anlegen, bearbeiten, löschen)

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {iconButton, textButton} from '../icons.js';

export const openNewsletterModal = () => {
    const {body, close} = openModal({title: lang.t('newsletters'), wide: true});

    const toolbar = dom.create({parent: body, cssClassName: 'modal-toolbar'});
    textButton({
        parent: toolbar, icon: 'plus', text: lang.t('newsletters'), variant: 'primary',
        onClick: async () => {
            await ajax.saveNewsletter({id: `nl_${Date.now().toString(36)}`, title: lang.t('newsletters'), isActive: true, content: []});
            await renderList();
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
            const row = dom.create({parent: listEl, cssClassName: 'row newsletter-row'});
            dom.create({parent: row, tagName: 'span', cssClassName: 'newsletter-title', text: nl.title || nl.id});
            dom.create({parent: row, tagName: 'span', cssClassName: 'badge' + (nl.isActive ? ' badge-primary' : ''), text: nl.isActive ? '✓ aktiv' : '—'});
            const actions = dom.create({parent: row, cssClassName: 'row-actions'});
            iconButton({
                parent: actions, icon: 'trash', size: 'sm', variant: 'danger', title: lang.t('delete'),
                onClick: async () => {
                    if (!confirm(`${lang.t('delete')}?`)) return;
                    await ajax.removeNewsletter(nl.id);
                    await renderList();
                },
            });
        });
    };

    renderList();
};
