'use strict';

import helpers from '../lib/helpers.js';

class Image {
    constructor({
        id = null,
        title = '',
        filename = '',
        tags = [],
        resized = [],
        description = '',
        altName = '',
        type = 'default',
        visible = true,
        crDate = null,
        chDate = null,
        watermark = '',       // Legacy: einzelnes Wasserzeichen (string)
        watermarks = null,   // neu: Array von Wasserzeichen-IDs
        width = 0,
        height = 0,
    } = {}) {
        // Migration: singular → Array
        const wms = watermarks !== null
            ? watermarks
            : (watermark ? [watermark] : []);
        Object.assign(this, {
            title, type, visible, tags, filename,
            watermarks: wms,
            description, altName, resized, width, height,
        });
        this.id = id || helpers.createID();
        this.crDate = crDate ? +crDate : Date.now();
        this.chDate = chDate ? +chDate : Date.now();
    }
}

export default Image;
