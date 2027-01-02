'use strict';
/**
 * clean.js - the only way from raw values to the screen. Anything missing, of the wrong kind or out of range becomes null
 * (shown as "--" or left out), never a number that looks real. No DOM, so it runs in Node too (tools/test_clean.js).
 */
(function (root) {
    const num = (x, lo, hi) => (typeof x === 'number' && isFinite(x) && x >= lo && x <= hi ? x : null);
    const text = (x, max) => (typeof x === 'string' ? Array.from(x.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, max || 80).join('') : '');
    const yes = (x) => (x === true ? true : x === false ? false : null);
    const obj = (x) => { try { return x && typeof x === 'object' ? x : {}; } catch (e) { return {}; } };
    const get = (o, k) => { try { return o[k]; } catch (e) { return undefined; } };
    const PARTS = ['fl', 'fr', 'rl', 'rr', 'bonnet', 'boot', 'wfl', 'wfr', 'wrl', 'wrr'], WHEELS = ['fl', 'fr', 'rl', 'rr'];

    function clean(rawState, rawParts) {
        const s = obj(rawState), p = obj(rawParts), n = (k, lo, hi) => num(get(s, k), lo, hi), v = {};
        const gear = get(s, 'gear'); v.gear = ['P', 'R', 'N', 'D'].indexOf(gear) >= 0 ? gear : null;
        v.speed = n('speed', 0, 200); v.rpm = n('rpm', 0, 9000); v.oil = n('oil', -48, 200); v.power = n('power', -100, 100);
        // the dial's speed (km/h) if it agrees with the measured one (which a dial shows a little too high), else the measured one
        const dial = n('dial', 0, 330), real = v.speed === null ? null : v.speed * 1.609344; v.kmh = dial !== null && (real === null || Math.abs(dial - real) <= 8 + real * 0.12) ? Math.round(dial) : real === null ? null : Math.round(real);
        const lim = obj(get(s, 'limit')), ln = num(get(lim, 'n'), 5, 150); v.limit = ln === null || ln % 5 ? null : { n: ln, mph: get(lim, 'mph') === true, sure: get(lim, 'sure') === true };
        v.charge = n('charge', 0, 100); v.erange = n('erange', 0, 200); v.range = n('range', 0, 1200);
        v.outside = n('outside', -50, 70); v.cabin = n('cabin', -50, 90); v.fuel = n('fuel', 0, 120); v.v12 = n('v12', 0, 100);
        v.locked = yes(get(s, 'locked')); v.charging = get(s, 'charging') === true; v.night = get(s, 'night') === true;
        v.road = text(get(s, 'road'), 80); v.city = text(get(s, 'city'), 50); 
        // the gear as the instrument cluster writes it: P, R, N, D8, S5, M3; D alone while its number is not known
        const mode = get(s, 'mode'), step = num(get(s, 'step'), 1, 9); v.shown = v.gear !== 'D' ? v.gear : (['D', 'S', 'M'].indexOf(mode) >= 0 ? mode : 'D') + (step !== null && step % 1 === 0 ? step : '');
        const t = obj(get(s, 'tyres')), w = obj(get(s, 'want')), d = obj(get(s, 'trip')); v.tyres = {}; v.want = {};
        WHEELS.forEach((k) => { v.tyres[k] = num(get(t, k), 1, 99); v.want[k] = num(get(w, k), 15, 80); });
        v.trip = { mi: num(get(d, 'mi'), 0, 9999), min: num(get(d, 'min'), 0, 5999), ev: num(get(d, 'ev'), 0, 100), mpg: num(get(d, 'mpg'), 0, 999) };
        // parts: 0..1 how far open, null not known. An unknown door is never taken for a closed one (see v.blind)
        v.parts = {}; PARTS.forEach((k) => { const x = get(p, k); v.parts[k] = x === true ? 1 : x === false ? 0 : num(x, 0, 1); });
        v.blind = WHEELS.filter((k) => v.parts[k] === null).length;
        v.silent = [v.gear, v.speed, v.rpm, v.charge, v.range, v.outside, v.v12].every((x) => x === null) && v.blind === 4;
        v.driving = v.gear !== null ? v.gear !== 'P' : v.speed !== null && v.speed > 3;      // without a gear ui.js keeps this up through short stops
        // horsepower: of the whole drive; else the engine's alone, from torque and speed (hpOf: 'all' | 'engine')
        const kw = n('kw', 0, 400), nm = n('torque', -1024, 1024), own = nm !== null && v.rpm !== null ? Math.max(0, nm * v.rpm / 9549) : null; v.hpOf = kw !== null ? 'all' : own !== null ? 'engine' : ''; v.hp = kw !== null ? kw * 1.34102 : own !== null && own <= 400 ? own * 1.34102 : null;
        v.dmode = text(get(s, 'dmode'), 24); v.top = v.kmh !== null && v.limit && v.limit.sure ? v.kmh - v.limit.n * (v.limit.mph ? 1.609344 : 1) : null;      // top: km/h above the limit
        v.back = v.gear === 'R';
        v.engine = v.rpm !== null && v.rpm > 400; v.cold = v.engine && v.oil !== null && v.oil < 70;
        v.low = WHEELS.filter((k) => v.tyres[k] !== null && v.want[k] !== null && v.tyres[k] < v.want[k] - 4);
        return v;
    }
    const api = { clean, num, text, PARTS, WHEELS };
    if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Clean = api;
})(typeof window !== 'undefined' ? window : this);
