'use strict';
/**
 * Smart Glance - listens only to what the car broadcasts: no diagnostic requests, nothing written to the car.
 * Page 1: the widget, larger. Page 2 (Debug): every signal's last raw value and its age.
 */
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const { ScaledCanvas } = require('./kit/canvas');
const { conditionOf } = require('./kit/condition');
const S = require('./state');
const view = require('./view');

const V2 = 'de.bmw.infotainment.vehicle.Vehicle2', CDS = 'de.bmw.infotainment.vehicle.CDS';
const PAGES = ['Glance', 'Debug'];

mgu.run({
    async start(ctx) {
        const cfg = ctx.spec.config || {}, sw = ctx.spec.startWidget, log = ctx.log;
        const live = { speed: null, rpm: null, oil: null, coolant: null, stage: null, power: null, charge: null, rangeKm: null, standSince: 0 };
        const raw = {}, errors = [];
        let page = 0, condition;

        const error = (s) => { errors.push(new Date().toTimeString().slice(0, 8) + '  ' + s); while (errors.length > 2) errors.shift(); log.warn(s); };
        const listen = (iface, fields) => {
            const h = {};
            Object.keys(fields).forEach((f) => {
                raw[f] = { n: 0 };
                h[f] = (v) => {
                    const r = raw[f]; r.v = v; r.t = Date.now();
                    if (r.n++ === 0) log.info('first ' + f + ': ' + JSON.stringify(v));
                    try { fields[f](v); } catch (e) { error(f + ': ' + e.message); }
                };
            });
            ctx.signals.watch(iface, '1', h, log).then((s) => { if (s.error) error(iface.split('.').pop() + ': ' + s.error); }, (e) => error(iface.split('.').pop() + ': ' + e));
        };
        const onCondition = (v) => { const n = conditionOf(v && v.statusConditionVehicle); if (n !== undefined) condition = n; };

        listen(V2, {
            statusCarSpeed2: (v) => {
                live.speed = S.decode.speed(v);
                if (live.speed === null || live.speed > 1) live.standSince = 0; else if (!live.standSince) live.standSince = Date.now();
            },
            highVoltageStorageInfoToExternal: () => {},            // debug page only: format not known
        });
        listen(CDS, {
            statusEngineSpeed2: (v) => { live.rpm = S.decode.rpm(v); },
            statusEngineTemperature: (v) => { live.oil = S.decode.temp(v && v.temperatureEngineOilDrive); live.coolant = S.decode.temp(v && v.temperatureEngineDrive); },
        });
        listen('de.bmw.infrastructure.VehicleInformation', { statusGearboxDrive: (v) => { live.stage = S.decode.stage(v); } });
        listen('de.bmw.infrastructure.VehicleCondition', { VehicleCondition: onCondition, vehicleConditionNoCrc: onCondition });
        listen('de.bmw.infotainment.KombiIF', { statusRangeTankStatus: (v) => { live.rangeKm = S.decode.rangeKm(v); } });
        listen('de.bmw.infotainment.drivingexcitement.Efficiencytainment2', {
            statusPowerRelativHybrid: (v) => { live.power = S.decode.needle(v); },
            statusChargeOfBatteryHybrid: (v) => { live.charge = S.decode.charge(v, cfg); },
        });

        const data = () => (ctx.settings.get('demo') === 'on' ? S.demo(ctx.settings.get('demoState'), Date.now()) : live);
        const opts = () => ({ units: ctx.settings.get('units'), cfg, safe: sw.safe });

        /* ---- home-screen widget ---- */
        const canvases = {}, sent = {};
        ctx.widget.onChange(() => { Object.keys(sent).forEach((k) => delete sent[k]); });
        ctx.widget.loop(2, (inst) => {
            if (condition >= 1 && condition <= 3) return null;      // locked and left: draw nothing, let the car sleep
            const d = data(), c = view.cells(d, Date.now(), opts().units, cfg, inst.big), was = sent[inst.spawnId] || (sent[inst.spawnId] = {});
            Object.keys(c).forEach((k) => { if (was[k] !== c[k][0]) { was[k] = c[k][0]; ctx.widget.set(inst.spawnId, k, c[k][0], c[k][1]); } });
            if (!inst.big) return null;                             // the small size shows no picture
            const cv = canvases[inst.spawnId] || (canvases[inst.spawnId] = new ScaledCanvas(sw.size[0], sw.size[1], sw.scale));
            view.draw(cv, ctx.theme(), d, Date.now(), opts());
            return cv.canvas;
        });

        /* ---- full-screen app ---- */
        ctx.ui.onClick('BTN_PAGE', () => { page = (page + 1) % PAGES.length; });
        if (ctx.onTab) ctx.onTab((i) => { page = i; });

        const age = (r) => (!r.t ? 'never' : Math.round((Date.now() - r.t) / 1000) + ' s');
        function debug(cv, t) {
            cv.text('Version ' + ctx.spec.version + '   vehicle state ' + (condition === undefined ? '--' : condition) + '   mode ' + S.mode(live, Date.now(), cfg), 24, 78, 22, t.text, { font: 'bold' });
            let y = 108;
            Object.keys(raw).forEach((f) => {
                const r = raw[f], s = r.v === undefined ? '--' : JSON.stringify(r.v);
                cv.text(f, 24, y, 19, r.t ? t.text : t.dim, { font: 'label', literal: true });
                cv.text(age(r), 440, y, 19, t.dim, { font: 'label', align: 'right', literal: true });
                cv.text(s.slice(0, 118), 462, y, 17, t.dim, { font: 'label', literal: true });
                if (s.length > 118) cv.text(s.slice(118, 236), 462, y + 19, 17, t.dim, { font: 'label', literal: true });
                y += 36;
            });
            errors.forEach((e, i) => cv.text(e.slice(0, 130), 24, y + 8 + i * 20, 17, t.warn, { font: 'label', literal: true }));
        }
        ctx.loop('MAIN', 4, () => {
            const cv = ctx.canvas(1600, 520), t = ctx.theme(), d = data();
            cv.clear(t.bg);
            G.frame(cv, t, PAGES, page, [d.demo && { text: 'Demo' }]);
            if (page === 1) debug(cv, t);
            else {
                const m = view.model(d, Date.now(), opts().units, cfg), tone = { text: t.text, dim: t.dim, warn: t.warn, go: '#2fd57a' }[m.tone];
                cv.text(m.title, 800, 130, 40, tone, { font: 'bold', align: 'center' });
                cv.text(m.big, 800, 300, 150, m.big === '--' ? t.dim : tone, { font: 'num', align: 'center' });
                cv.text(m.unit, 800, 350, 32, t.dim, { font: 'bold', align: 'center' });
                m.foot.forEach((f, i) => {
                    const x = 1600 * (i + 1) / (m.foot.length + 1);
                    cv.text(f.label, x, 425, 24, t.dim, { font: 'bold', align: 'center' });
                    cv.text(f.value, x, 472, 40, f.value === '--' ? t.dim : t.text, { font: 'bold', align: 'center' });
                });
            }
            return ctx.ui.image('MAIN_GFX', cv);
        });
    },
});
