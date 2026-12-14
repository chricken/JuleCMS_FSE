'use strict';

// Zentraler Jimp-Import mit WebP-Support (WASM-Plugin).
// Alle serverseitigen Bildoperationen (Resize, Wasserzeichen, WebP-Encoding)
// laufen über dieses Modul, damit das WebP-Format überall registriert ist.

import {createJimp} from '@jimp/core';
import {defaultFormats, defaultPlugins} from 'jimp';
import webp from '@jimp/wasm-webp';

const Jimp = createJimp({
    formats: [...defaultFormats, webp],
    plugins: defaultPlugins,
});

// WebP-Qualität für alle Resize-Stufen und _full (gutes Verhältnis Größe/Qualität bei Fotos)
export const WEBP_QUALITY = 80;

export default Jimp;
