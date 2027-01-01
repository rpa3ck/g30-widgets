'use strict';
/** view.js - draws the widget picture (big size) and the text lines (small size). */
const { mode, engineOn } = require('./state');
const GO = '#2fd57a';
const has = (v) => typeof v === 'number' && isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const fmt = {
    temp: (c, u) => (has(c) ? Math.round(u === 'metric' ? c : c * 1.8 + 32) + (u === 'metric' ? ' °C' : ' °F') : '--'),
    dist: (km, u) => (has(km) ? Math.round(u === 'metric' ? km : km / 1.609344) + (u === 'metric' ? ' km' : ' mi') : '--'),
    pct: (v) => (has(v) ? String(Math.round(Math.abs(v))) : '--'),
};

/** What to show, as plain data: the same for the big picture, the small text and the tests. */
function model(d, now, units, cfg) {
    const m = mode(d, now, cfg), warm = (cfg && cfg.warmOilC) || 70;
    const charge = { label: 'Charge', value: has(d.charge) ? fmt.pct(d.charge) + ' %' : '--' };
    const range = { label: 'Total range', value: fmt.dist(d.rangeKm, units) };
    const engine = { label: 'Engine', value: engineOn(d) ? fmt.temp(has(d.oil) ? d.oil : d.coolant, units) : has(d.rpm) ? 'Off' : '--' };
    if (m === 'nodata') return { mode: m, title: 'Waiting for the car', tone: 'dim', big: '--', unit: '', bar: null, foot: [charge, range] };
    if (m === 'parked') return { mode: m, title: 'Parked', tone: 'text', big: fmt.pct(d.charge), unit: '% charge', bar: { kind: 'fill', v: has(d.charge) ? d.charge / 100 : null, tone: has(d.charge) && d.charge < 15 ? 'warn' : 'go' }, foot: [range, engine] };
    if (m === 'cold') {
        const t = fmt.temp(d.oil, units).split(' ');
        return { mode: m, title: 'Engine warming up', tone: 'warn', big: t[0], unit: t[1] + ' oil', bar: { kind: 'fill', v: clamp(d.oil / warm, 0, 1), tone: 'warn' }, foot: [charge, range] };
    }
    const p = d.power, regen = has(p) && p < 0;
    return { mode: m, title: regen ? 'Regen' : engineOn(d) ? 'Engine on' : has(p) && p > 0 ? 'Electric' : 'Ready', tone: regen ? 'go' : 'text',
        big: fmt.pct(p), unit: regen ? '% regen' : '% e-power', bar: { kind: 'centre', v: has(p) ? clamp(p / 100, -1, 1) : null }, foot: [charge, engine, range] };
}

/** cv: 384 x 256 units. BMW's layout crops and fades the edges, so everything stays inside `safe`. */
function draw(cv, t, d, now, o) {
    const m = model(d, now, o.units, o.cfg), col = { text: t.text, dim: t.dim, warn: t.warn, go: GO };
    const sx = o.safe[0], sy = o.safe[1], x0 = Math.round(cv.w * sx), x1 = cv.w - x0, y0 = Math.round(cv.h * sy), w = x1 - x0;
    cv.clear([0, 0, 0, 0]);
    cv.text(m.title, x0, y0 + 18, 19, col[m.tone], { font: 'bold' });
    if (d.demo) cv.text('Demo', x1, y0 + 18, 14, t.warn, { font: 'bold', align: 'right' });
    const big = m.big === '--' ? t.dim : m.tone === 'dim' ? t.dim : col[m.tone];
    const bw = cv.text(m.big, x0, y0 + 86, 68, big, { font: 'num' });
    cv.text(m.unit, x0 + bw + 9, y0 + 86, 21, t.dim, { font: 'bold' });
    const by = y0 + 101, bh = 11;
    if (m.bar) {
        cv.roundRect(x0, by, w, bh, bh / 2, t.track);
        if (m.bar.kind === 'fill') {
            if (has(m.bar.v) && m.bar.v > 0) cv.roundRect(x0, by, Math.max(bh, w * m.bar.v), bh, bh / 2, col[m.bar.tone]);
        } else {
            const mid = x0 + w / 2, len = has(m.bar.v) ? Math.abs(m.bar.v) * w / 2 : 0;
            if (len > 1) cv.roundRect(m.bar.v > 0 ? mid : mid - len, by, len, bh, Math.min(bh, len) / 2, m.bar.v > 0 ? t.accent2 : GO);
            cv.fillRect(mid - 1, by - 3, 2, bh + 6, t.text);
        }
    }
    const n = m.foot.length;
    m.foot.forEach((f, i) => {
        const align = i === 0 ? 'left' : i === n - 1 ? 'right' : 'center', x = i === 0 ? x0 : i === n - 1 ? x1 : (x0 + x1) / 2;
        cv.text(f.label, x, y0 + 137, 14, t.dim, { font: 'bold', align });
        cv.text(f.value, x, y0 + 162, 22, f.value === '--' ? t.dim : t.text, { font: 'bold', align });
    });
    return m;
}

/** The small widget's cells (ASCII, about 20 characters a line). */
function cells(d, now, units, cfg, big) {
    const m = model(d, now, units, cfg), ascii = (s) => s.replace(/ °/g, ' ');
    return {
        Title: [big ? '' : d.demo ? 'Demo' : 'Smart Glance', 'Text'],
        TextRecordings: [big ? '' : m.title, 'Text'],
        TextCam: [big ? '' : ascii((m.big + ' ' + m.unit).trim()), 'Text'],
        TimeElapsed: [big ? '' : m.foot[0].label + ' ' + ascii(m.foot[0].value), 'Text'],
        TimeRemaining: [big ? '' : m.foot[1].label + ' ' + ascii(m.foot[1].value), 'Text'],
    };
}

module.exports = { draw, model, cells, fmt };
