'use strict';

let counter = 0;

const helpers = {
    createID() {
        return Date.now().toString(36) + '_' + (counter++);
    },
    debounce(fn, ms) {
        let timer = null;
        const debounced = (...args) => {
            clearTimeout(timer);
            timer = setTimeout(() => fn(...args), ms);
        };
        debounced.cancel = () => clearTimeout(timer);
        debounced.flush = (...args) => {
            clearTimeout(timer);
            return fn(...args);
        };
        return debounced;
    },
    slugify(text) {
        return String(text || '')
            .toLowerCase()
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    },
};

export default helpers;
