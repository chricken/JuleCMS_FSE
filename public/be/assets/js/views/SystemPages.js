'use strict';

// Modal: Funktionsseiten (Systemseiten) – 404, Newsletter-Anmeldung/-Abmeldung.
// Diese Seiten haben eine feste Route, erscheinen nicht im Menü und können nicht
// verschoben oder gelöscht werden. Hier nur auflisten + zum Bearbeiten öffnen.
// (Footer-Seiten werden stattdessen in der Seitenstruktur verwaltet – Structure.js)

import dom from '../dom.js';
import ajax from '../ajax.js';
import lang from '../lang.js';
import {openModal} from '../modal.js';
import {iconButton, textButton} from '../icons.js';

export const openSystemPagesModal = async ({lang: pageLang}) => {
    const {body, close} = openModal({title: lang.t('systemPages'), wide: true});

    dom.create({
        parent: body, cssClassName: 'system-pages-hint',
        text: lang.t('systemPagesHint'),
    });

    const list = dom.create({parent: body, cssClassName: 'system-pages-list'});

    let pages = [];
    try {
        const res = await ajax.loadStructure();
        pages = (res.pages || res).filter(p => p.system);
    } catch (err) {
        dom.create({parent: list, cssClassName: 'system-pages-error', text: String(err?.message || err)});
        return;
    }

    if (!pages.length) {
        dom.create({parent: list, cssClassName: 'system-pages-empty', text: lang.t('noResults')});
        return;
    }

    const pageURL = (p, edit) => {
        const base = pageLang === 'de' ? '' : `/${pageLang}`;
        return `${base}/${p.slug || p.id}${edit ? '?edit=true' : ''}`;
    };

    pages.forEach(p => {
        const card = dom.create({parent: list, cssClassName: 'system-page-card'});
        const head = dom.create({parent: card, cssClassName: 'system-page-head'});
        dom.create({parent: head, tagName: 'span', cssClassName: 'system-page-title', text: p.title || p.id});
        dom.create({parent: head, cssClassName: 'badge badge-primary', text: lang.t('systemType_' + p.system)});
        dom.create({parent: card, cssClassName: 'system-page-route', text: `/${p.slug || p.id}`});
        const actions = dom.create({parent: card, cssClassName: 'system-page-actions'});
        textButton({
            parent: actions, icon: 'edit', text: lang.t('edit'), size: 'sm', variant: 'primary',
            onClick: () => { location.href = pageURL(p, true); },
        });
        iconButton({
            parent: actions, icon: 'frontend', size: 'sm', title: lang.t('showFrontend'),
            onClick: () => window.open(pageURL(p, false), '_blank', 'noopener'),
        });
    });
};
