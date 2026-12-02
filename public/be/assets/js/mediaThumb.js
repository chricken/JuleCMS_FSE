'use strict';

// Zentraler Thumb-Renderer für Medien im Editor (BE): Bild → <img>, Video → <video preload="metadata">.
// Video zeigt dadurch den ersten Frame als Thumb + Play-Badge. Kein Wasserzeichen/Skalierung nötig.

import dom from './dom.js';

const PLAY_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';

export const isVideo = (m) => m?.type === 'video';

// Kleinstes resized-Bild (oder Original bei Video/Fehler)
export const thumbSrc = (m) => `/api/getImg/media/${m.resized?.slice(-1)[0]?.filename || m.filename}`;

// Erzeugt ein Thumb-Element für Medium m. Rückgabe: img oder video-Wrapper.
export const mediaThumb = ({parent, m, cls = '', imgCls = ''}) => {
    if (isVideo(m)) {
        const wrap = dom.create({parent, cssClassName: `media-video-thumb ${cls}`});
        dom.create({
            parent: wrap, tagName: 'video',
            src: `/api/getImg/media/${m.filename}`,
            cssClassName: imgCls,
            attr: {preload: 'metadata', muted: 'muted', playsinline: 'playsinline', 'aria-label': m.title || m.filename || ''},
        });
        const badge = dom.create({parent: wrap, cssClassName: 'media-video-badge', attr: {'aria-hidden': 'true'}});
        badge.innerHTML = PLAY_SVG;
        return wrap;
    }
    return dom.create({
        parent, tagName: 'img', cssClassName: imgCls,
        src: thumbSrc(m), attr: {alt: m.title || ''},
    });
};

// Echter Video-Player (wie im FE) für das BE – z. B. Edit-Modal.
// Initialisierung übernimmt videoplayer.js (initVideoPlayers/observeVideoPlayers im Editor).
export const videoPlayerEl = ({parent, m, cls = ''}) => {
    const wrap = dom.create({parent, cssClassName: `video-player ${cls}`, attr: {'data-media-id': m.id}});
    dom.create({
        parent: wrap, tagName: 'video', cssClassName: 'video-el',
        src: `/api/getImg/media/${m.filename}`,
        attr: {preload: 'metadata', playsinline: 'playsinline', 'aria-label': m.title || m.filename || ''},
    });
    const bigPlay = dom.create({parent: wrap, tagName: 'button', type: 'button', cssClassName: 'video-big-play', attr: {'aria-label': 'Abspielen'}});
    bigPlay.innerHTML = PLAY_SVG;
    const bar = dom.create({parent: wrap, cssClassName: 'video-bar'});
    dom.create({parent: bar, tagName: 'button', type: 'button', cssClassName: 'video-pp', attr: {'aria-label': 'Play/Pause'}});
    dom.create({parent: bar, tagName: 'input', type: 'range', cssClassName: 'video-progress', attr: {min: '0', max: '1000', value: '0', 'aria-label': 'Fortschritt'}});
    dom.create({parent: bar, tagName: 'span', cssClassName: 'video-time', text: '0:00 / 0:00'});
    dom.create({parent: bar, tagName: 'input', type: 'range', cssClassName: 'video-volume', attr: {min: '0', max: '1', step: '0.05', value: '1', 'aria-label': 'Lautstärke'}});
    return wrap;
};
