'use strict';

// LLM-Aufruf für Übersetzung + Rechtschreibung.
// Provider-Liste zentral hier definiert – das Settings-UI baut daraus die Selects.
import settings from './settings.js';

const langNames = {en: 'English', nl: 'Dutch', fr: 'French', es: 'Spanish'};

// Verfügbare Provider + Modelle. "none" = deaktiviert (kein API-Key nötig).
const PROVIDERS = [
    {id: 'none', label: 'Kein (deaktiviert)', models: []},
    {
        id: 'mistral', label: 'Mistral AI',
        models: [
            {id: 'mistral-5-flash', label: 'Mistral 5 Flash (schnell)'},
            {id: 'mistral-5-nano', label: 'Mistral 5 Nano (sehr günstig)'},
            {id: 'mistral-large-latest', label: 'Mistral Large (beste Qualität)'},
            {id: 'mistral-medium-latest', label: 'Mistral Medium'},
            {id: 'mistral-small-latest', label: 'Mistral Small (günstig)'},
            {id: 'pixtral-large-latest', label: 'Pixtral Large (Vision)'},
        ],
    },
];

const callLLM = async ({provider, model, apiKey, system, user}) => {
    if (!provider || !apiKey) throw new Error('Kein LLM-Anbieter oder API-Key konfiguriert');
    const messages = [{role: 'system', content: system}, {role: 'user', content: user}];
    let url, headers, body;
    switch (provider) {
        case 'mistral':
            url = 'https://api.mistral.ai/v1/chat/completions';
            headers = {'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}`};
            body = JSON.stringify({model, messages});
            break;
        default:
            throw new Error(`Unbekannter Anbieter: ${provider}`);
    }
    const res = await fetch(url, {method: 'POST', headers, body});
    if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`LLM-Fehler (${provider}, ${res.status}): ${errText.slice(0, 300)}`);
    }
    const data = await res.json();
    const content = data.choices?.[0]?.message?.content ?? '';
    // Alte Modelle: content ist ein String. Neue Modelle (z. B. Mistral 5 Flash/Nano):
    // content ist ein Array von Teilen ({type:'thinking'…}, {type:'text', text:'…'}).
    // Nur die Text-Teile verketten, Thinking ignorieren.
    if (typeof content === 'string') return content.trim();
    if (Array.isArray(content)) {
        return content
            .filter(part => part && part.type === 'text' && typeof part.text === 'string')
            .map(part => part.text)
            .join('')
            .trim();
    }
    return '';
};

const translate = async (text, targetLang) => {
    if (!text?.trim()) return null;
    const llm = settings.get('llm') || {};
    if (!llm.provider || llm.provider === 'none' || !llm.apiKey) throw new Error('Kein LLM konfiguriert (Settings → KI: Provider + API-Key setzen)');
    const targetName = langNames[targetLang] || targetLang;
    const system = `You are a professional translator. Translate the following German text into ${targetName}. IMPORTANT: after translating, check whether the text contains any other language than German (e.g. English words or sentences inside the German text) – if so, translate those parts into ${targetName} as well, so the result is entirely in ${targetName}. Return ONLY the translation, no explanations.`;
    return callLLM({provider: llm.provider, model: llm.model, apiKey: llm.apiKey, system, user: String(text)});
};

const spellcheck = async (text) => {
    if (!text?.trim()) return null;
    const llm = settings.get('llm') || {};
    if (!llm.provider || llm.provider === 'none' || !llm.apiKey) throw new Error('Kein LLM konfiguriert (Settings → KI: Provider + API-Key setzen)');
    const system = 'Du bist ein Lektorat. Korrigiere AUSSCHLIESSLICH die Rechtschreibung und offensichtliche Tippfehler. Gib NUR den korrigierten Text zurück.';
    return callLLM({provider: llm.provider, model: llm.model, apiKey: llm.apiKey, system, user: String(text)});
};

export default {callLLM, translate, spellcheck, PROVIDERS};
