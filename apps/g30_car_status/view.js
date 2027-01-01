'use strict';
/** view.js - stacks the car's pre-rendered layers (car.pics, made by tools/render_layers.py) and writes the text line. */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { layers, summary } = require('./state');
let pics = null;

/** car.pics: 4 bytes length of the index, the index (JSON), the layers' premultiplied RGBA, deflated. */
function load() {
    if (pics) return pics;
    const b = fs.readFileSync(path.join(__dirname, 'car.pics')), n = b.readUInt32LE(0);
    const index = JSON.parse(b.toString('utf8', 4, 4 + n)), d = zlib.inflateSync(b.slice(4 + n));
    Object.keys(index.layers).forEach((k) => { const l = index.layers[k]; l.d = d.slice(l.at, l.at + l.n); });
    return (pics = index);
}

const key = (s) => layers(s).join() + '|' + summary(s).text + '|' + summary(s).sub;

/** cv: a plain Canvas of 768 x 512. */
function draw(cv, t, s, o) {
    const p = load(), m = summary(s);
    cv.clear([0, 0, 0, 0]);
    layers(s).forEach((n) => { const l = p.layers[n]; cv.drawPicture(l.d, l.w, l.h, l.x, l.y, l.w, l.h, 1); });
    if (o && o.text === false) return m;
    const col = { ok: t.text, warn: t.warn, dim: t.dim }[m.tone];
    cv.text(m.text, 70, 420, 32, col, { font: 'bold' });
    if (m.sub) cv.text(m.sub, 698, 420, 26, t.dim, { font: 'bold', align: 'right' });
    return m;
}

/** The small widget's text cells. */
function cells(s, big, demo) {
    const m = summary(s);
    return { Title: [big ? '' : demo ? 'Demo' : 'My car', 'Text'], TextRecordings: [big ? '' : m.text, 'Text'], TextCam: [big ? '' : m.sub, 'Text'] };
}

module.exports = { draw, cells, key, load };
