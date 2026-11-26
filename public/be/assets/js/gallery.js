'use strict';

// Galerie-Grid-Logik + Templates – rein (keine DOM-Zugriffe), teilbar zwischen
// Server (lib/render.js via import) und Editor (Browser via <script type=module>).
//
// Datenmodell einer Zelle:
//   { imageIndex: number, col: number, row: number, colSpan: number, rowSpan: number }
// col/row sind 0-basiert. imageIndex verweist in item.images[].

// ---------- Hilfsfunktionen ----------

// Prüft ob ein Rechteck (col,row,colSpan,rowSpan) mit vorhandenen Zellen kollidiert
const overlaps = (cells, col, row, colSpan, rowSpan, ignoreImageIndex = -1) => {
    return cells.some(c => {
        if (c.imageIndex === ignoreImageIndex) return false;
        return !(col + colSpan <= c.col || c.col + c.colSpan <= col ||
                 row + rowSpan <= c.row || c.row + c.rowSpan <= row);
    });
};

// Findet die nächste freie Position für eine Zelle mit gegebener Größe.
// Scannt zeilenweise (row 0..∞, col 0..columns-colSpan).
const findFreeCell = (cells, columns, colSpan = 1, rowSpan = 1) => {
    let row = 0;
    for (;;) {
        for (let col = 0; col <= columns - colSpan; col++) {
            if (!overlaps(cells, col, row, colSpan, rowSpan)) {
                return {col, row};
            }
        }
        row++;
        if (row > 1000) return {col: 0, row: 0}; // Sicherheitslimit
    }
};

// ---------- Templates ----------
// Jedes Template: { name, label: {de, en}, icon, build(columns, imageCount) => cells[] }

export const GALLERY_TEMPLATES = {
    equal: {
        name: 'equal',
        label: {de: 'Gleichmäßig', en: 'Equal'},
        icon: 'galleryEqual',
        description: {de: 'Alle Bilder gleich groß im Raster', en: 'All images equal size in the grid'},
        build(columns, imageCount) {
            const cols = Math.max(1, columns);
            const cells = [];
            for (let i = 0; i < imageCount; i++) {
                cells.push({imageIndex: i, col: i % cols, row: Math.floor(i / cols), colSpan: 1, rowSpan: 1});
            }
            return cells;
        },
    },
    bigFirst: {
        name: 'bigFirst',
        label: {de: 'Großes Bild zuerst', en: 'Big first'},
        icon: 'galleryBigFirst',
        description: {de: 'Erstes Bild oben links, doppelt so breit', en: 'First image top-left, double width'},
        build(columns, imageCount) {
            const cols = Math.max(1, columns);
            const cells = [];
            if (imageCount === 0) return cells;
            // Erstes Bild: oben links, colSpan = min(2, cols), rowSpan 1
            const firstSpan = Math.min(2, cols);
            cells.push({imageIndex: 0, col: 0, row: 0, colSpan: firstSpan, rowSpan: 1});
            // Rest reihenweise in freie 1×1-Zellen
            for (let i = 1; i < imageCount; i++) {
                const pos = findFreeCell(cells, cols, 1, 1);
                cells.push({imageIndex: i, col: pos.col, row: pos.row, colSpan: 1, rowSpan: 1});
            }
            return cells;
        },
    },
    bigFirstTall: {
        name: 'bigFirstTall',
        label: {de: 'Großes Bild hoch', en: 'Big tall first'},
        icon: 'galleryBigFirstTall',
        description: {de: 'Erstes Bild oben links, doppelt so hoch', en: 'First image top-left, double height'},
        build(columns, imageCount) {
            const cols = Math.max(1, columns);
            const cells = [];
            if (imageCount === 0) return cells;
            const firstRowSpan = 2;
            cells.push({imageIndex: 0, col: 0, row: 0, colSpan: 1, rowSpan: firstRowSpan});
            for (let i = 1; i < imageCount; i++) {
                const pos = findFreeCell(cells, cols, 1, 1);
                cells.push({imageIndex: i, col: pos.col, row: pos.row, colSpan: 1, rowSpan: 1});
            }
            return cells;
        },
    },
};

export const GALLERY_TEMPLATE_NAMES = Object.keys(GALLERY_TEMPLATES);

export const getTemplate = (name) => GALLERY_TEMPLATES[name] || GALLERY_TEMPLATES.equal;

// Baut Zellen aus einem Template. columns und imageCount erforderlich.
export const buildCells = (templateName, columns, imageCount) => {
    const tpl = getTemplate(templateName);
    return tpl.build(Math.max(1, columns), Math.max(0, imageCount));
};

// ---------- Merge (Excel-artig) ----------
// Verbindet zwei Zellen zu einer Bounding-Box. Bilder von Zellen innerhalb
// der Box (außer A) werden verdrängt und in neue 1×1-Zellen appended.
// Rückgabe: neues cells-Array.
export const mergeCells = (cells, indexA, indexB, columns) => {
    if (indexA === indexB) return cells;
    const A = cells[indexA];
    const B = cells[indexB];
    if (!A || !B) return cells;
    const cols = Math.max(1, columns);

    const col = Math.min(A.col, B.col);
    const row = Math.min(A.row, B.row);
    const right = Math.max(A.col + A.colSpan, B.col + B.colSpan);
    const bottom = Math.max(A.row + A.rowSpan, B.row + B.rowSpan);
    const colSpan = right - col;
    const rowSpan = bottom - row;

    // Alle Zellen innerhalb der Bounding-Box identifizieren (außer A)
    // Referenzvergleich statt imageIndex, damit auch leere Zellen (imageIndex: null) korrekt behandelt werden
    const displaced = [];
    const kept = [];
    for (const c of cells) {
        const inside = c.col >= col && c.col + c.colSpan <= right &&
                       c.row >= row && c.row + c.rowSpan <= bottom;
        if (c === A) continue; // A wird neu platziert
        if (inside) {
            // Leere Zellen (null) gehen im Merge auf; belegte Bilder werden verdrängt
            if (c.imageIndex !== null && c.imageIndex !== undefined) displaced.push(c.imageIndex);
        } else {
            kept.push(c);
        }
    }

    // A als gemergte Zelle
    kept.push({imageIndex: A.imageIndex, col, row, colSpan, rowSpan});

    // Verdrängte Bilder in freie 1×1-Zellen appended
    for (const imgIdx of displaced) {
        const pos = findFreeCell(kept, cols, 1, 1);
        kept.push({imageIndex: imgIdx, col: pos.col, row: pos.row, colSpan: 1, rowSpan: 1});
    }

    return kept;
};

// ---------- Split (Merge rückgängig) ----------
// Teilt eine Zelle mit span > 1 in 1×1-Zellen auf. Das ursprüngliche Bild bleibt
// in der ersten Zelle (oben links), die freigewordenen Flächen werden zu LEEREN
// Zellen (imageIndex: null) — dort können per Drag & Drop andere Bilder landen.
// Arbeitet mit Array-Index (nicht imageIndex), damit auch leere Zellen (null) korrekt gesplittet werden.
export const splitCell = (cells, cellIndex, columns) => {
    const cell = cells[cellIndex];
    if (!cell || (cell.colSpan <= 1 && cell.rowSpan <= 1)) return cells;

    const result = cells.filter((_, i) => i !== cellIndex);
    for (let r = 0; r < cell.rowSpan; r++) {
        for (let c = 0; c < cell.colSpan; c++) {
            result.push({
                imageIndex: (r === 0 && c === 0) ? cell.imageIndex : null,
                col: cell.col + c, row: cell.row + r, colSpan: 1, rowSpan: 1,
            });
        }
    }
    return result;
};

// ---------- Zellen aufräumen ----------
// Entfernt Zellen deren imageIndex >= images.length (nach dem Löschen von Bildern)
export const pruneCells = (cells, imageCount) => {
    return cells.filter(c => c.imageIndex < imageCount);
};

// ---------- Hilfsfunktion: sicherstellen dass jedes Bild eine Zelle hat ----------
// Fehlende Bilder (z.B. neu hinzugefügte) bekommen freie 1×1-Zellen appended.
export const ensureAllImagesPlaced = (cells, columns, imageCount) => {
    const cols = Math.max(1, columns);
    const placed = new Set(cells.map(c => c.imageIndex));
    const result = [...cells];
    for (let i = 0; i < imageCount; i++) {
        if (!placed.has(i)) {
            const pos = findFreeCell(result, cols, 1, 1);
            result.push({imageIndex: i, col: pos.col, row: pos.row, colSpan: 1, rowSpan: 1});
        }
    }
    return result;
};

// ---------- Normalisieren: sauberes Raster garantieren ----------
// Repariert Zellen nach Spalten-Wechsel, Löschen, Split etc.:
// - ungültige/doppelte imageIndex entfernen
// - colSpan an Spaltenzahl kappen, col in gültigen Bereich schieben
// - Kollisionen mit bereits platzierten Zellen → an erste freie Stelle verschieben
// - fehlende Bilder in erste freie Lücke platzieren (nicht nur ans Ende)
// Bestehende Merges (colSpan/rowSpan > 1) bleiben erhalten, soweit sie passen.
export const normalizeCells = (cells, columns, imageCount) => {
    const cols = Math.max(1, columns);
    const result = [];
    const seen = new Set();
    for (const c of (cells || [])) {
        const isEmpty = c.imageIndex === null || c.imageIndex === undefined;
        if (!isEmpty) {
            if (typeof c.imageIndex !== 'number' || c.imageIndex < 0 || c.imageIndex >= imageCount) continue;
            if (seen.has(c.imageIndex)) continue;
            seen.add(c.imageIndex);
        }
        let col = Math.max(0, c.col || 0);
        let row = Math.max(0, c.row || 0);
        let colSpan = Math.max(1, Math.min(c.colSpan || 1, cols));
        const rowSpan = Math.max(1, c.rowSpan || 1);
        // col so verschieben, dass col + colSpan <= cols
        if (col + colSpan > cols) col = cols - colSpan;
        // Kollision → an erste freie Stelle mit gleicher Größe verschieben
        if (overlaps(result, col, row, colSpan, rowSpan)) {
            const pos = findFreeCell(result, cols, colSpan, rowSpan);
            col = pos.col;
            row = pos.row;
        }
        result.push({imageIndex: isEmpty ? null : c.imageIndex, col, row, colSpan, rowSpan});
    }
    // Fehlende Bilder: zuerst in leere (null) Zellen, dann in freie Lücken
    for (let i = 0; i < imageCount; i++) {
        if (!seen.has(i)) {
            const emptyCell = result.find(c => c.imageIndex === null);
            if (emptyCell) {
                emptyCell.imageIndex = i;
            } else {
                const pos = findFreeCell(result, cols, 1, 1);
                result.push({imageIndex: i, col: pos.col, row: pos.row, colSpan: 1, rowSpan: 1});
            }
            seen.add(i);
        }
    }
    return result;
};
