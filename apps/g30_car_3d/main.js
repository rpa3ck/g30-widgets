'use strict';
/**
 * My G30 - the car in 3D, full screen. The car is drawn by car.wasm in this app (g3d.js); floor, road and text are drawing
 * commands for the head unit's graphics chip. Reads only. Every value goes through clean.js; every piece runs in a guard.
 */
const mgu = require('./kit/mgu');
const { Recorder, makePicture, dropPicture } = require('./kit/record');
const G = require('./kit/gauges');
const Clean = require('./clean');
const { read } = require('./read');
const { Car3D } = require('./g3d');

const LOOK = {
    day: { back: '#c5cdd3', ink: '#14212e', soft: '#4b5b69', gauge: '#0b6fd0', regen: '#0d8a57', warn: '#b34700', ring: '#ffffff', shadow: 0.5, floor: '#dfe4e8', m: ['#4ba3dc', '#1b3f86', '#d3202c'] },
    night: { back: '#0f1c2b', ink: '#e6edf3', soft: '#93a5b6', gauge: '#4ea8ff', regen: '#37cf8d', warn: '#ffab3d', ring: '#0f1c2b', shadow: 0.75, floor: '#182a3d', m: ['#81c4ff', '#3c6fd1', '#f0333f'] },
};
const NAMES = { fl: 'Front left door', fr: 'Front right door', rl: 'Rear left door', rr: 'Rear right door', bonnet: 'Bonnet', boot: 'Boot', wfl: 'Front left window', wfr: 'Front right window', wrl: 'Rear left window', wrr: 'Rear right window' };
const TYRE = { fl: 'Front left', fr: 'Front right', rl: 'Rear left', rr: 'Rear right' }, DOORS = ['fl', 'fr', 'rl', 'rr'], WINS = ['wfl', 'wfr', 'wrl', 'wrr'];
const VIEWS = { Front: [122, 17, 10.6], Left: [180, 10, 11.4], Rear: [248, 18, 10.6], Right: [0, 10, 11.4], Above: [180, 80, 12.8] };
const SEE = { fl: [158, 20], rl: [212, 20], fr: [22, 20], rr: [-32, 20], bonnet: [118, 34], boot: [250, 27], wfl: [160, 15], wrl: [200, 15], wfr: [20, 15], wrr: [-20, 15] };
const AT = { fl: ['fl', [-0.9, -0.1, 0.72]], fr: ['fr', [0.9, -0.1, 0.72]], rl: ['rl', [-0.9, -1, 0.76]], rr: ['rr', [0.9, -1, 0.76]], bonnet: ['bonnet', [0, 2.1, 0.84]], boot: ['boot', [0, -2.48, 0.88]], wfl: ['fl', [-0.74, 0.05, 1.16]], wfr: ['fr', [0.74, 0.05, 1.16]], wrl: ['rl', [-0.74, -0.78, 1.18]], wrr: ['rr', [0.74, -0.78, 1.18]] };
const DEMO = {
    parked: { gear: 'P', charge: 72 }, door: { gear: 'P', charge: 72, parts: { rl: 1 } }, all: { gear: 'P', charge: 72, parts: { fl: 1, fr: 1, rl: 1, rr: 1, bonnet: 1, boot: 1, wfl: 1, wfr: 1, wrl: 1, wrr: 1 } },
    electric: { gear: 'D', mode: 'D', step: 8, speed: 36, power: 38, charge: 64 }, regen: { gear: 'D', mode: 'D', step: 5, speed: 25, power: -46, charge: 65 }, sport: { gear: 'D', mode: 'M', step: 3, speed: 45, rpm: 2900, oil: 41, power: 12, charge: 22 }, reverse: { gear: 'R', speed: 4, power: 6, charge: 72 }, night: { gear: 'D', mode: 'D', step: 4, speed: 20, power: -18, charge: 58 },
    nodata: null, junk: { gear: 'Q', speed: NaN, charge: 65535, outside: 999, tyres: { fl: 6553 }, trip: 7, road: 5 },
}, TURNING = ['parked', 'door', 'electric', 'regen', 'sport', 'reverse', 'night', 'all'];
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; }, plural = (n, w) => (n === 1 ? 'a ' + w : n + ' ' + w + 's'), list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

/** What needs attention, or null. */
function words(v) {
    if (v.silent) return { h: 'No data from the car', p: 'This fills in when the car answers.' };
    const on = Object.keys(NAMES).filter((k) => v.parts[k] > 0), d = on.filter((k) => DOORS.indexOf(k) >= 0).length, w = on.filter((k) => WINS.indexOf(k) >= 0).length, lids = (v.parts.boot > 0 ? ['the boot'] : []).concat(v.parts.bonnet > 0 ? ['the bonnet'] : []);
    if (on.length) {
        const parts = [].concat(d ? plural(d, 'door') : [], w ? plural(w, 'window') : [], lids), danger = v.driving && (d > 0 || lids.length > 0), t = list(parts);
        return { h: on.length === 1 ? NAMES[on[0]] + ' is open' : parts.length > 2 ? on.length + ' things are open' : parts.length === 1 && w ? w + ' windows are open' : t[0].toUpperCase() + t.slice(1) + ' are open', p: danger ? 'Stop somewhere safe and close ' + (on.length === 1 ? 'it.' : 'them.') : '', warn: danger };
    }
    if (v.low.length) return { h: v.low.length === 1 ? TYRE[v.low[0]] + ' tyre is low' : v.low.length + ' tyres are low', p: 'It should be at ' + Math.round(v.want[v.low[0]]) + ' psi.', warn: true };
    if (v.driving && v.cold) return { h: 'Engine is warming up', p: 'Go easy until the oil reaches 70 °C.' };
    if (v.blind) return { h: v.blind === 4 ? 'Doors can\'t be read' : 'Some doors can\'t be read', p: v.driving ? '' : 'Check them before you leave.' };
    return null;
}

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        const failed = {}, problems = [];
        const guard = (name, run) => { try { const r = run(); failed[name] = 0; return r; } catch (e) { failed[name] = (failed[name] || 0) + 1; const what = name + ': ' + (e && e.message || e); if (problems.indexOf(what) < 0) { problems.push(what); while (problems.length > 6) problems.shift(); log.warn(what); } return undefined; } };
        let changed = true, fed = false, seen = '', page = 0;
        const car = guard('3D car', () => new Car3D(__dirname)), input = read(ctx, () => { fed = true; });
        let night = null; input.listen('de.bmw.infotainment.vehicle.Vehicle', { statusDayNightChangeOver: (v) => { const x = v && typeof v === 'object' ? v.dayNightChangeOver : v; if (x === 1 || x === 'TAG') night = false; else if (x === 2 || x === 'NACHT') night = true; } });
        settings.onChange(() => { changed = true; });

        /* ---- state ---- */
        let v = Clean.clean({}, {}), note = null, lastFast = -1e9, demoWas = '';
        function update() {
            let s, p, lamps;
            if (settings.get('demo') === 'on') {
                const q = settings.get('demoState'), name = q === 'cycle' ? TURNING[Math.floor(Date.now() / 6000) % TURNING.length] : q; demoWas = name;
                const d = DEMO[name]; s = d === null ? {} : Object.assign({ speed: 0, rpm: 0, oil: 31, erange: 24, range: 318, outside: 12, v12: 84, fuel: 34, locked: false, tyres: { fl: 35, fr: 35, rl: 36, rr: 36 }, want: { fl: 35, fr: 35, rl: 36, rr: 36 }, trip: { mi: 12.4, min: 24 }, road: 'Main Street', city: 'Springfield' }, d);
                p = d === null ? {} : Object.assign({}, { fl: 0, fr: 0, rl: 0, rr: 0, bonnet: 0, boot: 0, wfl: 0, wfr: 0, wrl: 0, wrr: 0 }, d && d.parts); lamps = { head: name === 'sport' || name === 'night', turn: name === 'reverse' ? 'both' : null, brake: name === 'regen' || name === 'night' };
            } else { s = input.state(); p = input.parts(); lamps = input.lamps; }
            v = guard('values', () => Clean.clean(s, p)) || Clean.clean({}, {}); v.lamps = lamps;
            const now = mono(); if (v.gear !== null) lastFast = -1e9; else if (v.driving) lastFast = now; else if (!v.silent && now - lastFast < 30000) v.driving = true;
            note = guard('words', () => words(v)) || null;
            const look = settings.get('look'); v.night = look === 'night' || (look === 'auto' && (night === true || (settings.get('demo') === 'on' && demoWas === 'night')));
        }
        const opened = () => Object.keys(NAMES).filter((k) => v.parts[k] > 0), rolling = () => v.driving && settings.get('animation') !== false;

        /* ---- camera and motion ---- */
        const cam = { yaw: 100, pitch: 13, dist: 12, shift: 0.1 }, goal = { yaw: 122, pitch: 17, dist: 10.6, shift: 0.1 }, now_ = {}, aim = {};
        Object.keys(NAMES).forEach((k) => { now_[k] = 0; }); let spin = false, view = 'Front', hand = -1e9, wheel = 0, road = 0, bay = 1, power = 0, charge = 0, scene = '';
        const look = (y, p, d) => { goal.yaw = y + Math.round((cam.yaw - y) / 360) * 360; goal.pitch = p; goal.dist = d; };
        function follow() {
            const on = opened(), key = on.join() + '|' + rolling() + '|' + v.low.join(); if (key === scene) return; scene = key;
            if (mono() - hand < 8000 && !v.driving) return;
            view = ''; goal.shift = on.length > 1 && on.some((k) => /r$/.test(k) || k === 'bonnet') ? 0.22 : 0.1;
            if (!on.length && v.low.length && !rolling()) look({ fl: 150, fr: 30, rl: 205, rr: -25 }[v.low[0]], 17, 10.8);
            else if (!on.length) { if (rolling()) look(250, 33, 13.6); else { view = 'Front'; look(...VIEWS.Front); } } else if (on.length === 1) look(...SEE[on[0]], 11.6);
            else if (on.every((k) => /l$/.test(k))) look(184, 24, 11); else if (on.every((k) => /r$/.test(k))) look(-4, 24, 11); else look(132, 44, 12.6);
        }
        const near = (o, k, to, dt, rate) => { const d = to - o[k]; if (Math.abs(d) < 0.002) { const c = o[k] !== to; o[k] = to; return c; } o[k] += d * (1 - Math.exp(-dt * rate)); return true; };
        const M = { bay: 1, power: 0, charge: 0, beam: 0 };
        /* never more than this of the processor, so the map, music and the rest of iDrive keep theirs: 30 frames a second, and after
         * each frame at least as long a pause as it took. Wheels that take longer than `wheels` ms at their simplest stand still a while. */
        const LIMIT = { frame: 32, share: 0.5, wheels: 24 }, rest = { until: 0, wait: 60000 }, load = { next: 0, at: 0, cpu: null, moving: null, still: null };
        /** moves everything on by dt seconds; what changed: 'car' (a new 3D picture), 'rest' (only the drawing commands) */
        function advance(dt) {
            let c = false, r = false; const rate = drag || mono() - hand < 400 ? 16 : 3.6;
            ['yaw', 'pitch', 'dist', 'shift'].forEach((k) => { c = near(cam, k, goal[k], dt, rate) || c; });
            Object.keys(now_).forEach((k) => { const to = v.parts[k] || 0; if (now_[k] !== to) { now_[k] = now_[k] < to ? Math.min(to, now_[k] + dt / 0.9) : Math.max(to, now_[k] - dt / 0.7); c = true; } });
            r = near(M, 'bay', rolling() ? 0 : 1, dt, 5) || r; r = near(M, 'power', rolling() && v.power !== null ? v.power / 100 : 0, dt, 6) || r; r = near(M, 'charge', v.charge === null ? 0 : v.charge / 100, dt, 3) || r;
            r = near(M, 'beam', v.lamps && v.lamps.high ? 1 : v.lamps && v.lamps.head ? 0.6 : 0, dt, 8) || r;
            if (rolling() && v.speed) { const way = v.speed * 0.447 * dt * 0.35 * (v.back ? -1 : 1); road = (road + way + 300) % 300; wheel = (wheel - way / 0.34 * 180 / Math.PI) % 360; r = true; spin = mono() > rest.until; } else spin = false;
            return c ? 'car' : r ? 'rest' : '';
        }

        /* ---- the 3D picture, one for one with the screen's pixels. While the view or a door moves: quick pictures of the car.
         * Otherwise one picture, made sharper pass by pass and kept; turning wheels and blinking lamps are small pictures on top. ---- */
        const AREA = { x: 370, y: 80, w: 1550, h: 640 }, PASSES = 8, LEVELS = [[1, 3], [1, 2], [1, 1], [0.75, 1], [0.55, 1]], pool = [];      // [size, passes] while moving, best first
        let level = 2, pic = null, still = null, spots = null, over = [], fine = 2, sharp = 0, cost = 0, small = 0, broken = !car, shown = 0;
        function make(px, w, h, box) {
            let b = pool.find((q) => q.b.length === px.length && !q.used);
            if (!b) { b = { b: Buffer.allocUnsafe(px.length) }; pool.push(b); if (pool.length > 20) { const i = pool.findIndex((q) => !q.used && q !== b); if (i >= 0) pool.splice(i, 1); } }
            b.b.set(px); b.used = true; return { q: b, p: makePicture(w, h, () => b.b), box };
        }
        const drop = (o) => { if (o) { o.q.used = false; dropPicture(o.p); } }, show = (px, w, h, box) => { const o = make(px, w, h, box); drop(pic); pic = o; shown++; };
        /** the lamps now; the kept picture has only those that stay lit, blinking and braking go on top as small pictures */
        function lights(t) {
            const L = v.lamps || {}, on = Math.floor(t / 400) % 2 === 0, amber = [1.2, 0.09, 0], l = (L.turn === 'left' || L.turn === 'both'), r = (L.turn === 'right' || L.turn === 'both'), k = L.high ? 1 : L.head ? 0.5 : 0, white = k ? [k * 2.4, k * 2.7, k * 3.1] : null, brake = L.brake === true;
            const q = lights.q, n = { steady: { l: white, r: white, tail: k > 0 }, now: { l: l && on ? amber : white, r: r && on ? amber : white, tail: k > 0, brake }, k, turn: l || r, brake, key: [k, (l || r) && on, l, r, brake].join() };
            lights.q = n; n.fresh = !q || q.key !== n.key; n.base = !q || q.k !== k; return n;
        }
        const KINDS = ['turn', 'brake', 'wheel'];                       // wheels last: theirs are never out of date
        function patches(q) {
            const t0 = mono(), free = still.n >= PASSES, want = { turn: q.turn, brake: q.brake, wheel: spin }; let drew = false; if (!spots) { spots = {}; car.forget(); } car.lamps(q.now);
            KINDS.forEach((kind) => {
                if (!want[kind]) { (spots[kind] || []).forEach((s) => { if (s.o) { drop(s.o); s.o = null; drew = true; } }); return; }
                if (!spots[kind]) { spots[kind] = car.spots(still.box, kind).filter((s) => { car.render(s, s.w, s.h, 1); return car.seen(s); }); car.pick(spots[kind]); }
                const passes = !free ? 1 : kind === 'wheel' ? fine : 4;
                spots[kind].forEach((s) => { if (s.o && kind !== 'wheel' && !q.fresh && s.passes === passes) return; drop(s.o); s.o = make(car.spot(s, passes), s.w, s.h, s); s.passes = passes; drew = true; });
            });
            over = []; KINDS.forEach((kind) => (spots[kind] || []).forEach((s) => { if (s.o) over.push(s.o); }));
            if (free && spin) { const ms = mono() - t0; small = small ? small * 0.8 + ms * 0.2 : ms; if (++patches.n % 15 === 0) { if (small > (fine > 1 ? LIMIT.wheels * 0.7 : LIMIT.wheels)) { if (fine > 1) fine--; else { rest.until = mono() + rest.wait; rest.wait = Math.min(rest.wait * 2, 600000); log.info('wheels rest: ' + small.toFixed(0) + ' ms'); } small = 0; } else if (small < 7 && fine < 4) { fine++; small = 0; } } }
            return drew;
        }
        patches.n = 0;
        function picture(moved, t) {
            if (broken) return false;
            const q = lights(t); car.look({ day: v.night ? 0 : 1 }); if (car.dayNow !== picture.day) { picture.day = car.dayNow; moved = true; }
            place(); car.pose(now_, wheel);
            if (moved || !pic) {
                const t0 = mono(), box = car.bounds(AREA), L = LEVELS[level], w = Math.round(box.w * L[0]), h = Math.round(box.h * L[0]); over.forEach(drop); over = []; spots = null; car.lamps(q.now);
                show(car.render(box, w, h, L[1]), w, h, box); const ms = mono() - t0; cost = cost ? cost * 0.8 + ms * 0.2 : ms; still = { box, n: 0 }; sharp = mono(); picture.spin = spin;
                if (shown % 12 === 0) { if (cost > 26 && level < LEVELS.length - 1) { level++; cost = 0; } else if (cost < 8 && level > 0) { level--; cost = 0; } } return true;
            }
            let fresh = false; if (q.base || picture.spin !== spin) still.n = 0; picture.spin = spin;
            if (still.n < PASSES && mono() - sharp > 60) { const B = still.box; car.lamps(q.steady); car.pass(B, B.w, B.h, still.n++); if (still.n === 4 || still.n === PASSES) { show(car.mean(B.w, B.h, still.n), B.w, B.h, B); fresh = true; } }
            // (stopped wheels keep their last small pictures until the kept picture has them)
            if (spin || q.turn || q.brake || (over.length && (still.n >= 4 || q.fresh))) fresh = patches(q) || fresh;
            return fresh;
        }
        const place = () => { car.view(cam.yaw, cam.pitch, cam.dist, cam.shift); car.cy = 404; };

        /* ---- drawing ---- */
        let sr = null, pl = null; const hits = [];
        const P = (x, y, z) => { const q = car.toScreen([x, y, z || 0]); return q ? [q[0] - pl.x, q[1] - pl.y] : [-9999, -9999]; };
        const ring = (() => { const a = []; const X = 1.34, Y = 2.92, R = 0.34; a.push([0, -Y]); for (let i = 0; i <= 6; i++) { const t = i / 6 * Math.PI / 2; a.push([X - R + Math.sin(t) * R, -Y + R - Math.cos(t) * R]); } for (let i = 1; i < 10; i++) a.push([X, -Y + R + i / 10 * (2 * Y - 2 * R)]); for (let i = 0; i <= 6; i++) { const t = i / 6 * Math.PI / 2; a.push([X - R + Math.cos(t) * R, Y - R + Math.sin(t) * R]); } a.push([0, Y]); return a; })();
        const reach = ring.reduce((a, p, i) => { a.push(i ? a[i - 1] + Math.hypot(p[0] - ring[i - 1][0], p[1] - ring[i - 1][1]) : 0); return a; }, []);
        /** the bay's line from the tail's middle round one side, up to share f of the way */
        function line(side, f, c) {
            const end = reach[reach.length - 1] * f, pts = []; for (let i = 0; i < ring.length; i++) { if (reach[i] <= end) pts.push(ring[i]); else { const a = ring[i - 1], b = ring[i], k = (end - reach[i - 1]) / (reach[i] - reach[i - 1]); pts.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); break; } }
            if (pts.length < 2) return; const out = [], inn = [];
            pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / l * 0.036, ny = -(b[0] - a[0]) / l * 0.036; out.push(P((p[0] + nx) * side, p[1] + ny)); inn.push(P((p[0] - nx) * side, p[1] - ny)); });
            sr.fill(out.concat(inn.reverse()), c, true);
        }
        const mix = (c, a) => c + ('0' + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16)).slice(-2);
        function strip(y0, y1, c) { const n = 8; for (let i = 0; i < n; i++) { const a = y0 + (y1 - y0) * i / n, b = y0 + (y1 - y0) * (i + 1) / n; sr.quad([P(-0.83, a), P(0.83, a), P(0.83, b), P(-0.83, b)], mix(c, 0.85 - 0.6 * (i + 0.5) / n)); } }
        /** the headlamps' light on the ground: rounded shapes one in another, so it fades softly outwards and ahead */
        function beams(C) {
            const from = 2.3, far = (M.bay > 0.5 ? 1.9 : 7) * (0.7 + 0.5 * M.beam), n = 14, c = '#ffffff', a = (v.night ? 0.024 : 0.06) * Math.min(1, M.beam + 0.3);
            [-0.68, 0.68].forEach((x) => { for (let i = 1; i <= n; i++) {
                const k = i / n, len = far * k, wide = 0.1 + far * 0.27 * k * k, pts = [P(x - 0.05 - 0.13 * k, from), P(x + 0.05 + 0.13 * k, from)];
                for (let j = 0; j <= 12; j++) { const t = j / 12 * Math.PI; pts.push(P(x * (1 + 0.2 * k) + Math.cos(t) * wide, from + len * (0.72 + 0.28 * Math.sin(t)))); }
                if (pts.every((p) => p[0] > -1500 && p[0] < 3000 && p[1] > -300 && p[1] < 1500)) sr.fill(pts, mix(c, a));
            } });
        }
        function floor(C) {
            for (let i = 0; i < 22; i++) { const g = 0.72 - i * 0.04, pts = []; for (let k = 0; k < 32; k++) { const t = k / 32 * 2 * Math.PI, e = 0.45, cx = Math.cos(t), sy = Math.sin(t); pts.push(P(Math.sign(cx) * Math.pow(Math.abs(cx), e) * (0.78 + g * 0.9), Math.sign(sy) * Math.pow(Math.abs(sy), e) * (2.2 + g))); } sr.fill(pts, mix('#000000', C.shadow * 0.018 * (1 + i * 0.28))); }
            if (M.beam > 0.02) guard('beams', () => beams(C));
            if (M.bay > 0.02) { [1, -1].forEach((s) => line(s, 1, mix(C.ink, 0.26 * M.bay))); if (M.charge > 0.004) [1, -1].forEach((s) => line(s, M.charge, mix(C.gauge, M.bay))); }
            if (M.bay < 0.98) {
                for (let y = -12 - road % 3; y < 16; y += 3) { const a = Math.min(1, Math.max(0, (14 - Math.abs(y)) / 9)) * 0.32 * (1 - M.bay); if (a > 0.01) [-1.75, 1.75].forEach((x) => { const q = [P(x - 0.05, y), P(x + 0.05, y), P(x + 0.05, y + 1.4), P(x - 0.05, y + 1.4)]; if (q.every((p) => p[0] > -2000 && p[1] > 60)) sr.quad(q, mix(C.ink, a)); }); }
                if (M.power > 0.01) strip(2.55, 2.55 + M.power * 6.5, C.gauge); else if (M.power < -0.01) strip(-2.6, -2.6 + M.power * 3.4, C.regen);
            }
        }
        const text = (s, x, y, size, c, o) => sr.text(s, x, y, size, c, Object.assign({ font: 'label', literal: true }, o));
        const wrap = (s, size, w, font) => { const out = []; let l = ''; String(s).split(' ').forEach((q) => { const t = l ? l + ' ' + q : q; if (l && sr.textWidth(t, size, { font, literal: true }) > w) { out.push(l); l = q; } else l = t; }); if (l) out.push(l); return out.slice(0, 2); };
        const val = (x, f) => (x === null ? '--' : f ? f(x) : String(Math.round(x)));
        function left(C) {
            const X = 128; let y = 142; const d = new Date(); text(d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2), X, y, 50, C.ink);
            if (v.road || v.city) { y += 12; wrap(v.road || v.city, 40, 460, 'label').forEach((l) => { y += 46; text(l, X, y, 40, C.ink); }); if (v.road && v.city) { y += 36; text(v.city, X, y, 26, C.soft); } }
            if (note) { y += 20; wrap(note.h, 36, 460, 'label').forEach((l) => { y += 42; text(l, X, y, 36, note.warn ? C.warn : C.ink); }); if (note.p) wrap(note.p, 25, 440, 'label').forEach((l) => { y += 34; text(l, X, y, 25, C.soft); }); }
            if (v.shown) {
                let x = X; const m = v.shown[0], bar = (c) => { sr.quad([[x + 14, 510], [x + 24, 510], [x + 10, 560], [x, 560]], c); x += 15; };
                if (m === 'S') bar(C.m[2]); if (m === 'M') C.m.forEach(bar); if (m === 'S' || m === 'M') x += 24;
                x += text(m, x, 564, 68, C.ink, { font: m === 'S' || m === 'M' ? 'bold' : 'label' }); if (v.shown[1]) text(v.shown[1], x + 4, 564, 68, C.ink);
            }
            const f = [[val(v.charge), '%', 'Charge', v.charge !== null && v.charge < 15 ? C.warn : C.ink], [val(v.erange), 'mi', 'Electric range', C.ink]];
            f.push(!v.driving ? [val(v.range), 'mi', 'Total range', C.ink] : v.cold ? [val(v.oil), '°C', 'Oil', C.warn] : [val(v.power === null ? null : Math.abs(v.power)), '%', v.power < 0 ? 'Regen' : 'Electric power', v.power < 0 ? C.regen : v.power > 0 ? C.gauge : C.ink]);
            let x = X; f.forEach((q) => { const w = text(q[0], x, 640, 46, q[3]); let e = w; if (q[0] !== '--') e += 6 + text(q[1], x + w + 6, 640, 25, C.soft); x += Math.max(e, text(q[2], x, 674, 24, C.soft)) + 40; });
        }
        function right(C, away) {
            const R = pl.w - 48, top = [v.locked === null ? '' : v.locked ? 'Locked' : 'Unlocked', v.outside === null ? '' : Math.round(v.outside) + ' °C outside' + (v.outside <= 3 ? ', ice possible' : '')].filter(Boolean);
            let y = 138; if (top.length) text(top.join('    '), R, y, 26, C.soft, { align: 'right' }); if (away) return;
            const gal = (x) => (x / 3.785).toFixed(1), rows = (v.driving ? [['This drive', v.trip.mi, 'mi', (x) => x.toFixed(x < 100 ? 1 : 0)], ['Time', v.trip.min, 'min'], ['On electric', v.trip.ev, '%'], ['Average', v.trip.mpg, 'mpg'], ['Total range', v.range, 'mi']] : [['Fuel', v.fuel, 'gal', gal], ['12 V battery', v.v12, '%'], ['Cabin', v.cabin, '°C']]).filter((r) => r[1] !== null);
            y = 150; rows.forEach((r) => { y += 54; text(r[0], R - 320, y, 26, C.soft); const w = text(r[2], R, y, 22, C.soft, { align: 'right' }); text(val(r[1], r[3]), R - w - 6, y, 30, C.ink, { align: 'right' }); });
        }
        function labels(C) {
            const pts = []; [-0.95, 0.95].forEach((x) => [-2.5, 2.4].forEach((y) => [0.05, 1.45].forEach((z) => pts.push(P(x, y, z))))); const L = Math.min(...pts.map((p) => p[0])), R = Math.max(...pts.map((p) => p[0])), T = Math.min(...pts.map((p) => p[1])), mid = P(0, 0, 0.7)[0];
            const up = (k) => v.parts[k] > 0 && now_[k] > 0.35, all = []; DOORS.forEach((k) => { const d = up(k), w = up('w' + k); if (d || w) all.push([d ? k : 'w' + k, d && w ? NAMES[k] + ' and window' : d ? NAMES[k] : NAMES['w' + k]]); }); ['bonnet', 'boot'].forEach((k) => { if (up(k)) all.push([k, NAMES[k]]); });
            const side = { l: [], r: [] }, above = []; let far = 0;
            all.forEach(([k, s]) => { const q = car.project(AT[k][0], AT[k][1]); if (!q) return; const x = q[0] - pl.x, y = q[1] - pl.y; side[x < mid ? 'l' : 'r'].push({ s, x, y, w: sr.textWidth(s, 25, { font: 'label', literal: true }) }); });
            const put = (m, x, y, ax, ay) => { [[5, mix(C.ring, 0.45)], [1.6, mix(C.ink, 0.75)]].forEach((q) => sr.line(ax, ay, m.x, m.y, q[0], q[1])); sr.arc(m.x, m.y, 0, 7.5, 0, 360, C.ink); sr.arc(m.x, m.y, 0, 5.2, 0, 360, C.ring); text(m.s, x, y, 25, C.ink); far = Math.max(far, x + m.w); };
            ['l', 'r'].forEach((q) => {
                const a = side[q].sort((m, n) => m.y - n.y); if (!a.length) return; const wide = Math.max(...a.map((m) => m.w)), x = q === 'l' ? Math.min(L, ...a.map((m) => m.x)) - 34 : Math.max(R, ...a.map((m) => m.x)) + 34;
                if (a.length === 1 && (q === 'l' ? x - wide < 620 : x + wide > 1530)) { const m = a[0], y = Math.max(150, T - 34); let lx = Math.min(1530 - m.w, Math.max(620, m.x - m.w / 2)); above.forEach((o) => { if (lx < o[1] + 24 && o[0] < lx + m.w + 24) lx = m.x > (o[0] + o[1]) / 2 ? o[1] + 24 : o[0] - 24 - m.w; }); above.push([lx, lx + m.w]); put(m, lx, y, Math.min(lx + m.w - 8, Math.max(lx + 8, m.x)), y + 12); return; }
                const at = q === 'l' ? Math.max(620 + wide, x) : Math.min(pl.w - 48 - wide, x); let y = 176; a.forEach((m) => { m.ly = Math.max(y, m.y - 54); y = m.ly + 46; }); const over = y - 46 - 560; if (over > 0) a.forEach((m, i) => { m.ly = Math.max(176 + i * 46, m.ly - over); });
                a.forEach((m) => put(m, q === 'l' ? at - m.w : at, m.ly, at + (q === 'l' ? 10 : -10), m.ly - 9));
            });
            if (!all.length && !rolling()) Object.keys(TYRE).forEach((k) => { if (v.tyres[k] === null) return; const low = v.low.indexOf(k) >= 0, p = P(k[1] === 'l' ? -1.78 : 1.78, k[0] === 'f' ? 1.49 : -1.49), hidden = p[1] > 640 || p[1] < 130 || p[0] < 640 || (p[0] > L && p[0] < R && !(p[1] > P(k[1] === 'l' ? -0.95 : 0.95, k[0] === 'f' ? 1.49 : -1.49)[1] + 6)); if (!hidden) text(Math.round(v.tyres[k]) + ' psi', p[0], p[1] + 8, low ? 32 : 26, low ? C.warn : C.soft, { align: 'center' }); });
            return far > 1550 || R > 1560;
        }
        function controls(C) {
            hits.length = 0; knobBar = null; const R = pl.w - 48, on = settings.get('animation') !== false, w = text('Driving animation', R - 90, 566, 25, C.soft, { align: 'right' });
            sr.roundRect(R - 70, 538, 70, 38, 19, on ? C.gauge : mix(C.soft, 0.55)); sr.arc(R - (on ? 19 : 51), 557, 0, 14, 0, 360, on ? '#ffffff' : C.back); hits.push([R - 90 - w - 20, 522, 110 + w, 70, () => { settings.set && settings.set('animation', !on); if (!settings.set) { settings.values.animation = !on; } changed = true; scene = ''; }, 'animation', [R - 90 - w - 14, 532, 104 + w, 50]]);
            if (v.driving || broken) return; let x = R; Object.keys(VIEWS).reverse().forEach((n) => { const tw = sr.textWidth(n, 26, { font: 'label', literal: true }); text(n, x, 656, 26, n === view ? C.ink : C.soft, { align: 'right' }); if (n === view) sr.fillRect(x - tw - 10, 678, tw + 20, 4, C.ink); hits.push([x - tw - 22, 600, tw + 44, 96, () => { view = n; hand = mono(); look(...VIEWS[n]); goal.shift = 0.1; changed = true; }, 'view-' + n, [x - tw - 12, 622, tw + 24, 48]]); x -= tw + 50; });
            const tw = text('Turn', x, 656, 26, C.soft, { align: 'right' }); hits.push([x - tw - 22, 600, tw + 44, 96, () => turn(45)]); knobBar = [x - tw - 8, 678, tw + 16, 4];
            if (mono() - knobAt < 4000) text('Knob turns the car. Push it up or down to leave.', R, 604, 22, C.soft, { align: 'right' });
        }
        const pct = (x) => (x === null ? '--' : x.toFixed(0) + ' %');
        function debug(cv, C) {
            let y = 74; cv.text('Version ' + ctx.spec.version + '   3D ' + (broken ? 'off' : Math.round(LEVELS[level][0] * 100) + ' % x ' + LEVELS[level][1] + ', ' + cost.toFixed(0) + ' ms; wheels x ' + fine + ', ' + small.toFixed(0) + ' ms; ' + shown + ' drawn; processor: ' + pct(load.moving) + ' moving, ' + pct(load.still) + ' still' + (mono() < rest.until ? '; wheels rest' : '')), 24, y, 20, C.text, { font: 'bold', literal: true });
            Object.keys(input.raw).forEach((f, i) => { const r = input.raw[f], x = (i >> 4) * 800 + 24, yy = 104 + (i % 16) * 25; cv.text(f.slice(0, 34), x, yy, 15, r.s ? C.text : C.dim, { font: 'bold', literal: true }); cv.text((r.s || '--').slice(0, 74), x + 262, yy, 13, C.dim, { font: 'label', literal: true }); });
            problems.slice(-2).forEach((e, i) => cv.text(e.slice(0, 160), 24, 506 + i * 17, 14, C.warn, { font: 'label', literal: true }));
        }

        /* ---- the iDrive knob: the header's tabs, the switch, the views, then the car itself, which it turns (only parked) ---- */
        let knobBar = null, knobAt = -1e9;
        const turn = (deg) => { goal.yaw += deg; goal.pitch = Math.min(goal.pitch, 40); hand = mono(); view = ''; changed = true; };
        if (ctx.onScroll) ctx.onScroll((dy) => guard('knob', () => { if (page !== 0 || v.driving || broken || !knobBar || !isFinite(dy)) return false; knobAt = mono(); turn(dy / 70 * 15); setTimeout(() => { changed = true; }, 4100); return true; }) === true);
        function places(cv) {
            const k = pl.scale, L = (b) => ({ x: (b[0] - pl.ox) / k, y: (b[1] - pl.oy) / k, w: b[2] / k, h: b[3] / k });
            hits.forEach((h) => { if (!h[5]) return; const r = L(h[6]); cv.target(r.x, r.y, r.w, r.h, h[4], h[5], 8); }); cv.scroll = knobBar ? { y: 2000, bar: L(knobBar) } : false;
        }

        /* ---- touch: turn the car (only parked), press the buttons ---- */
        let drag = null;
        if (ctx.onTouch) ctx.onTouch((phase, lx, ly) => guard('touch', () => {
            if (page !== 0 || !pl || !pl.full) return false; const x = lx * pl.scale + pl.ox, y = ly * pl.scale + pl.oy;
            if (phase === 1) { if (y < 80) return false; drag = { x, y, x0: x, y0: y, moved: false }; return true; }
            if (!drag) return false;
            if (Math.hypot(x - drag.x0, y - drag.y0) > 14) drag.moved = true;
            if (drag.moved && !v.driving) { goal.yaw -= (x - drag.x) * 0.22; goal.pitch = Math.min(80, Math.max(4, goal.pitch + (y - drag.y) * 0.15)); hand = mono(); view = ''; }
            drag.x = x; drag.y = y; changed = true;
            if (phase === 3) { if (!drag.moved) { const h = hits.find((q) => x >= q[0] && x < q[0] + q[2] && y >= q[1] && y < q[1] + q[3]); if (h) h[4](); } drag = null; } return true;
        }));
        ui.onClick('BTN_PAGE', () => { page = 1 - page; changed = true; }); if (ctx.onTab) ctx.onTab((i) => { page = i; changed = true; });

        /* ---- every display refresh; draws only when something changed ---- */
        let last = mono(), minute = -1, lastDebug = 0;
        ctx.loop('MAIN', 30, () => {
            const t = mono(); if (t < load.next - 4) return load.next - t; if (input.asleep()) { last = t; load.at = 0; return 250; }
            const done = guard('frame', frame), took = mono() - t, wait = Math.max(LIMIT.frame - 1, took / LIMIT.share); load.next = t + wait; measure(t, spin || moving);
            return Promise.resolve(done).then(() => (moving || spin || (still && still.n < PASSES) ? Math.max(0, load.next - mono()) : 50));
        });
        /** how much of one processor core the app really takes, for Debug */
        function measure(t, busy) {
            if (page !== 0) { load.at = 0; return; } if (load.at && load.busy !== busy) load.at = 0; if (load.at && t - load.at < 2000) return; const c = process.cpuUsage();
            if (load.at) load[busy ? 'moving' : 'still'] = (c.user + c.system - load.cpu) / 10 / (t - load.at); load.at = t; load.cpu = c.user + c.system; load.busy = busy;
        }
        let moving = false;
        function frame() {
            const t = mono(), dt = Math.min(0.25, (t - last) / 1000); last = t;
            const cyc = settings.get('demo') === 'on' && settings.get('demoState') === 'cycle', m = new Date().getMinutes(); if (m !== minute || cyc || v.gear === null) { minute = m; update(); follow(); if (!cyc) changed = changed || minute !== m; }
            if (changed || fed) {                                       // the car sends much that changes nothing on the screen
                fed = false; update(); follow(); const near = (k, x) => (k === 'speed' || k === 'rpm' ? undefined : typeof x === 'number' ? Math.round(x * 10) / 10 : x), now = JSON.stringify([v, note], near);
                if (now !== seen) { seen = now; changed = true; }
            }
            const cv = ctx.canvas(1600, 520), T = ctx.theme();
            if (page === 1) { if (!changed && t - lastDebug < 1000) return undefined; lastDebug = t; changed = false; cv.clear(T.bg); G.frame(cv, T, ['Car', 'Debug'], 1, [settings.get('demo') === 'on' && { text: 'Demo' }]); debug(cv, T); cv.scroll = false; return ui.image('MAIN_GFX', cv); }
            const moved = advance(dt); moving = !!moved; const C = v.night ? LOOK.night : LOOK.day; let redraw = changed || !!moved;
            if (!broken) { place(); const p = guard('3D car', () => picture(moved === 'car', t)); if (failed['3D car'] >= 5) { broken = true; redraw = true; log.error('3D car off'); } redraw = redraw || !!p; }
            if (cv.place !== pl) redraw = true; if (!redraw) return undefined; changed = false; pl = cv.place;
            cv.clear(C.back); G.frame(cv, T, ['Car', 'Debug'], 0, [settings.get('demo') === 'on' && { text: 'Demo' }]);
            if (!(pl && pl.full)) { cv.text(note ? note.h : 'My G30', 60, 120, 40, C.ink, { font: 'bold' }); cv.text('The 3D view needs the GPU renderer and the full-screen layout.', 60, 170, 26, C.soft, { font: 'label' }); return ui.image('MAIN_GFX', cv); }
            if (!sr || sr.w !== pl.w || sr.h !== pl.h) sr = new Recorder(pl.w, pl.h); sr.reset(); sr.fillRect(0, 80, pl.w, pl.h - 80, C.back);
            let away = false;
            if (!broken) { guard('floor', () => floor(C)); if (pic) sr.picture(pic.p, pic.box.x - pl.x, pic.box.y - pl.y, pic.box.w, pic.box.h, 0); over.forEach((o) => sr.picture(o.p, o.box.x - pl.x, o.box.y - pl.y, o.box.w, o.box.h, 0)); away = guard('labels', () => labels(C)) || false; } else text('The 3D car could not be shown. The rest still works.', 1060, 400, 28, C.soft, { align: 'center' });
            guard('left side', () => left(C)); guard('right side', () => right(C, away)); guard('controls', () => controls(C));
            cv.xf(1, 0, 0).append(sr).xf(); guard('knob places', () => places(cv)); return ui.image('MAIN_GFX', cv);
        }
        log.info('My G30 started' + (broken ? ' without the 3D car' : ''));
    },
});
