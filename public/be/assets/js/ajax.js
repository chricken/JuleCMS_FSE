'use strict';

// Alle fetch()-Calls zu /api/* mit Bearer-Token aus localStorage
const TOKEN_KEY = 'juleToken';

const authHeaders = () => {
    const t = localStorage.getItem(TOKEN_KEY);
    return t ? {Authorization: 'Bearer ' + t} : {};
};

const apiFetch = (url, options = {}) => {
    options.headers = Object.assign({}, authHeaders(), options.headers || {});
    return fetch(url, options);
};

const parseJsonSafe = (res) => res.text().then(text => {
    try { return JSON.parse(text); } catch {
        return {status: 'err', msg: `Ungültige Antwort (HTTP ${res.status})`};
    }
});

const ajax = {
    get: (url) => apiFetch(url).then(parseJsonSafe),
    post: (url, body) => apiFetch(url, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
    }).then(parseJsonSafe),
    postForm: (url, formData) => apiFetch(url, {method: 'POST', body: formData}).then(parseJsonSafe),

    loadStructure: () => ajax.get('/api/structure'),
    loadBlockTypes: () => ajax.get('/api/blockTypes'),
    loadContent: (id) => ajax.get(`/api/content/${id}`),
    saveItem: (item) => ajax.post('/api/saveItem', item),
    createItem: (data) => ajax.post('/api/createItem', data),
    removeItem: (id) => ajax.post('/api/removeItem', {id}),
    moveItem: (data) => ajax.post('/api/moveItem', data),
    duplicateItem: (id) => ajax.post('/api/duplicateItem', {id}),
    savePage: (page) => ajax.post('/api/savePage', page),
    createPage: (data) => ajax.post('/api/createPage', data),
    removePage: (id) => ajax.post('/api/removePage', {id}),
    movePage: (data) => ajax.post('/api/movePage', data),
    saveFooterPages: (footerPages) => ajax.post('/api/saveFooterPages', {footerPages}),
    checkAuth: () => ajax.get('/api/checkAuth'),
    requestLoginLink: () => ajax.post('/api/requestLoginLink', {}),
    mailStatus: () => ajax.get('/api/mailStatus'),
    logout: () => ajax.post('/api/logout', {}),
    loadMedia: () => ajax.get('/api/loadMediaOverview'),
    saveMedia: (formData) => ajax.postForm('/api/saveMedia', formData),
    updateMedia: (data) => ajax.post('/api/updateMedia', data),
    deleteMedia: (id) => ajax.post('/api/deleteMedia', {id}),
    duplicateMedia: (id) => ajax.post('/api/duplicateMedia', {id}),
    saveMediaOrder: (order) => ajax.post('/api/saveMediaOrder', {order}),
    loadWatermarks: () => ajax.get('/api/loadWatermarkOverview'),
    saveWatermark: (formData) => ajax.postForm('/api/saveWatermark', formData),
    updateWatermark: (data) => ajax.post('/api/updateWatermark', data),
    deleteWatermark: (id) => ajax.post('/api/deleteWatermark', {id}),
    loadSettings: () => ajax.get('/api/settings'),
    saveSetting: (key, value) => ajax.post('/api/saveSettings', {key, value}),
    loadMouseFxEffects: () => ajax.get('/api/mouseFxEffects'),
    loadLayouts: () => ajax.get('/api/layouts'),
    selectLayout: (layout) => ajax.post('/api/selectLayout', {layout}),
    loadFonts: () => ajax.get('/api/fonts'),
    resolveFont: (id) => ajax.get(`/api/fonts?resolve=${encodeURIComponent(id)}`),
    renderAll: () => ajax.post('/api/renderAll', {}),
    ssgStatus: () => ajax.get('/api/ssgStatus'),
    loadNewsletters: () => ajax.get('/api/newsletters'),
    loadNewsletterRecipients: () => ajax.get('/api/newsletterRecipients'),
    addNewsletterRecipient: (email) => ajax.post('/api/addNewsletterRecipient', {email}),
    removeNewsletterRecipient: (email) => ajax.post('/api/removeNewsletterRecipient', {email}),
    toggleNewsletterRecipient: (email, active) => ajax.post('/api/toggleNewsletterRecipient', {email, active}),
    saveNewsletter: (nl) => ajax.post('/api/saveNewsletter', nl),
    removeNewsletter: (id) => ajax.post('/api/removeNewsletter', {id}),
    copyItemToActiveNewsletter: (itemID) => ajax.post('/api/copyItemToActiveNewsletter', {itemID}),
    loadLLMProviders: () => ajax.get('/api/llmProviders'),
    translate: (text, targetLang) => ajax.post('/api/translate', {text, targetLang}),
    spellcheck: (text) => ajax.post('/api/spellcheck', {text}),
    newsletterPreview: (id, email) => ajax.post('/api/newsletterPreview', {id, email}),
    sendNewsletter: (id, recipients) => ajax.post('/api/sendNewsletter', {id, recipients}),
    newsletterSendStatus: () => ajax.get('/api/newsletterSendStatus'),
    copyNewsletterToUpcoming: (id) => ajax.post('/api/copyNewsletterToUpcoming', {id}),
    loadNewsletterTemplate: (theme) => ajax.get(`/api/newsletterTemplate/${theme}`),
    saveNewsletterTemplate: (theme, html) => ajax.post('/api/saveNewsletterTemplate', {theme, html}),
    sendTestMail: () => ajax.post('/api/sendTestMail', {}),

    setToken: (token) => localStorage.setItem(TOKEN_KEY, token),
    getToken: () => localStorage.getItem(TOKEN_KEY),
    clearToken: () => localStorage.removeItem(TOKEN_KEY),
};

export default ajax;
