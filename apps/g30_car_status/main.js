'use strict';
/**
 * Car Status - a picture of the car with its doors, windows, bonnet, boot and lights as they are.
 * Listens only to what the car broadcasts: no diagnostic requests, nothing written to the car.
 */
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const { Canvas } = require('./kit/canvas');
const { conditionOf } = require('./kit/condition');
const S = require('./state');
const view = require('./view');

const PAGES = ['Car', 'Debug'];
const DEMO = [{}, { fl: true }, { fl: true, fr: true, turn: 'both' }, { boot: true }, { bonnet: true, head: true }, { wfl: true, wfr: true, wrl: true, wrr: true }, { turn: 'left' }, { high: true }];
const SHUT = { fl: false, fr: false, rl: false, rr: false };

mgu.run({
    async start(ctx) {
        const cfg = ctx.spec.config || {}, sw = ctx.spec.startWidget, log = ctx.log;
        const raw = {}, errors = [];
        let doors = null, lights = { turn: null, high: null }, condition, page = 0;

        const error = (s) => { errors.push(s); while (errors.length > 3) errors.shift(); log.warn(s); };
        const listen = (iface, fields) => {
            const h = {};
            Object.keys(fields).forEach((f) => {
                raw[f] = {};
                h[f] = (v) => {
                    const s = JSON.stringify(v), r = raw[f];
                    if (s !== r.s) { r.s = s; r.t = Date.now(); log.info(f + ': ' + s); }     // each change in the log: how a new field is found
                    try { fields[f](v); } catch (e) { error(f + ': ' + e.message); }
                };
            });
            ctx.signals.watch(iface, '1', h, log).then((s) => { if (s.error) error(iface.split('.').pop() + ': ' + s.error); }, (e) => error(iface.split('.').pop() + ': ' + e));
        };
        const onCondition = (v) => { const n = conditionOf(v && v.statusConditionVehicle); if (n !== undefined) condition = n; };
        listen('de.bmw.body.DoorsWindowsRoofMirrors', { CentralLockingSystemAndPanelStatus: (v) => { doors = v; } });
        listen('de.bmw.body.Light', { StatusFunctionsIndicators: (v) => { lights.turn = S.turn(v); }, LampExterior2: () => {} });
        listen('de.bmw.infotainment.vehicle.Vehicle2', { statusLightStatus: (v) => { lights.high = S.high(v); } });
        listen('de.bmw.infrastructure.VehicleCondition', { VehicleCondition: onCondition, vehicleConditionNoCrc: onCondition });

        const demo = () => ctx.settings.get('demo') === 'on';
        const state = () => (demo() ? Object.assign({}, SHUT, DEMO[Math.floor(Date.now() / 4000) % DEMO.length])
            : Object.assign(S.panels(doors, cfg.fields, ctx.settings.get('wheel') === 'right'), lights));

        /* ---- home-screen widget: drawn again only when something changed ---- */
        const pic = {}, sent = {};
        ctx.widget.onChange(() => { Object.keys(sent).forEach((k) => delete sent[k]); });
        ctx.widget.loop(2, (inst) => {
            if (condition >= 1 && condition <= 3) return null;          // locked and left: draw nothing, let the car sleep
            const s = state(), c = view.cells(s, inst.big, demo()), was = sent[inst.spawnId] || (sent[inst.spawnId] = {});
            Object.keys(c).forEach((k) => { if (was[k] !== c[k][0]) { was[k] = c[k][0]; ctx.widget.set(inst.spawnId, k, c[k][0], c[k][1]); } });
            if (!inst.big) return null;                                 // the small size shows no picture
            const p = pic[inst.spawnId] || (pic[inst.spawnId] = { cv: new Canvas(sw.size[0] * sw.scale, sw.size[1] * sw.scale) }), k = view.key(s) + ctx.settings.get('theme');
            if (p.key !== k) { view.draw(p.cv, ctx.theme(), s); p.key = k; }
            return p.cv;
        });

        /* ---- full-screen app ---- */
        ctx.ui.onClick('BTN_PAGE', () => { page = (page + 1) % PAGES.length; });
        if (ctx.onTab) ctx.onTab((i) => { page = i; });
        ctx.loop('MAIN', 4, () => {
            const cv = ctx.canvas(1600, 520), t = ctx.theme(), s = state(), m = S.summary(s);
            cv.clear(t.bg);
            G.frame(cv, t, PAGES, page, [demo() && { text: 'Demo' }]);
            if (page === 0) {
                cv.text(m.text, 60, 110, 40, { ok: t.text, warn: t.warn, dim: t.dim }[m.tone], { font: 'bold' });
                if (m.sub) cv.text(m.sub, 60, 150, 26, t.dim, { font: 'bold' });
                S.PARTS.forEach((k, i) => {
                    const x = i < 6 ? 60 : 800, y = 215 + (i < 6 ? i : i - 6) * 50, v = s[k];
                    cv.text(S.NAMES[k], x, y, 26, t.dim, { font: 'bold' });
                    cv.text(v === null || v === undefined ? '--' : v ? 'Open' : 'Closed', x + 560, y, 26, v ? t.warn : v === false ? t.text : t.dim, { font: 'bold', align: 'right' });
                });
            } else {
                let y = 74;
                cv.text('Version ' + ctx.spec.version + '   vehicle state ' + (condition === undefined ? '--' : condition), 24, y, 20, t.text, { font: 'bold' });
                Object.keys(raw).forEach((f) => {
                    const r = raw[f], x = r.s || '--';
                    y += 30;
                    cv.text(f + (r.t ? '   changed ' + Math.round((Date.now() - r.t) / 1000) + ' s ago' : ''), 24, y, 18, r.s ? t.text : t.dim, { font: 'bold', literal: true });
                    for (let i = 0; i < Math.min(x.length, 165 * 5); i += 165) { y += 19; cv.text(x.slice(i, i + 165), 40, y, 15, t.dim, { font: 'label', literal: true }); }
                });
                errors.forEach((e, i) => cv.text(e.slice(0, 150), 24, y + 26 + i * 19, 16, t.warn, { font: 'label', literal: true }));
            }
            return ctx.ui.image('MAIN_GFX', cv);
        });
    },
});
