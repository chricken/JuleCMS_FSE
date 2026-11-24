'use strict';

// Zentrales DOM-Helper – gleiches API wie im Legacy (dom.create)
const dom = {
    create({
        content = false,
        value = false,
        tagName = 'div',
        type = false,
        parent = false,
        name = false,
        src = false,
        href = false,
        id = false,
        target = false,
        cssClassName = false,
        cssClasses = [],
        attr = {},
        listeners = {},
        styles = {},
        insert = 'append',
        text = false,
    } = {}) {
        const el = document.createElement(tagName);
        if (content) el.innerHTML = content;
        if (text) el.textContent = text;
        if (name) el.setAttribute('name', name);
        if (src) el.setAttribute('src', src);
        if (href) el.setAttribute('href', href);
        if (target) el.setAttribute('target', target);
        if (id) el.setAttribute('id', id);
        if (type) el.setAttribute('type', type);
        if (value) el.setAttribute('value', value);
        if (cssClassName) el.className = cssClassName;
        if (cssClasses.length) el.classList.add(...cssClasses);
        Object.entries(attr).forEach(([k, v]) => el.setAttribute(k, v));
        Object.entries(listeners).forEach(([evt, fn]) => el.addEventListener(evt, fn));
        Object.entries(styles).forEach(([k, v]) => { el.style[k] = v; });
        if (parent) {
            if (insert === 'append') parent.append(el);
            else if (insert === 'prepend') parent.prepend(el);
            else if (insert === 'before') parent.before(el);
            else if (insert === 'after') parent.after(el);
        }
        return el;
    },
    clear(el) { if (el) el.innerHTML = ''; },
    remove(el) { if (el) el.remove(); },
};

export default dom;
