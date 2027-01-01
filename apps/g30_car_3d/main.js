'use strict';
/**
 * My G30 - the car in 3D, full screen. Turning it and driving show ready-made pictures (shots.js); open doors and other views
 * are drawn by car.wasm in this app (g3d.js); floor, road and text are drawing
 * commands for the head unit's graphics chip. Reads only. Every value goes through clean.js; every piece runs in a guard.
 */
const mgu = require('./kit/mgu');
const { Recorder, makePicture, dropPicture } = require('./kit/record');
const G = require('./kit/gauges');
const Clean = require('./clean');
const { read } = require('./read');
const { Car3D, BANDS } = require('./g3d');
const { Shots } = require('./shots');

const LOOK = {
    day: { back: '#c5cdd3', ink: '#14212e', soft: '#4b5b69', gauge: '#0b6fd0', regen: '#0d8a57', warn: '#b34700', ring: '#ffffff', shadow: 0.5, floor: '#dfe4e8', m: ['#4ba3dc', '#1b3f86', '#d3202c'] },
    night: { back: '#0f1c2b', ink: '#e6edf3', soft: '#93a5b6', gauge: '#4ea8ff', regen: '#37cf8d', warn: '#ffab3d', ring: '#0f1c2b', shadow: 0.75, floor: '#182a3d', m: ['#81c4ff', '#3c6fd1', '#f0333f'] },
};
const NAMES = { fl: 'Front left door', fr: 'Front right door', rl: 'Rear left door', rr: 'Rear right door', bonnet: 'Bonnet', boot: 'Boot', wfl: 'Front left window', wfr: 'Front right window', wrl: 'Rear left window', wrr: 'Rear right window' };
const TYRE = { fl: 'Front left', fr: 'Front right', rl: 'Rear left', rr: 'Rear right' }, DOORS = ['fl', 'fr', 'rl', 'rr'], WINS = ['wfl', 'wfr', 'wrl', 'wrr'];
const VIEWS = { Front: [122, 17, 10.6], Left: [180, 17, 10.6], Rear: [248, 17, 10.6], Right: [0, 17, 10.6], Above: [180, 80, 12.8] };
const SEE = { fl: 158, rl: 212, fr: 22, rr: -32, bonnet: 112, boot: 250, wfl: 160, wrl: 200, wfr: 20, wrr: -20 };      // from where an open part is seen best
const AT = { fl: ['fl', [-0.9, -0.1, 0.72]], fr: ['fr', [0.9, -0.1, 0.72]], rl: ['rl', [-0.9, -1, 0.76]], rr: ['rr', [0.9, -1, 0.76]], bonnet: ['bonnet', [0, 2.1, 0.84]], boot: ['boot', [0, -2.48, 0.88]], wfl: ['fl', [-0.74, 0.05, 1.16]], wfr: ['fr', [0.74, 0.05, 1.16]], wrl: ['rl', [-0.74, -0.78, 1.18]], wrr: ['rr', [0.74, -0.78, 1.18]] };
const DEMO = {
    parked: { gear: 'P', charge: 72 }, door: { gear: 'P', charge: 72, parts: { rl: 1 } }, all: { gear: 'P', charge: 72, parts: { fl: 1, fr: 1, rl: 1, rr: 1, bonnet: 1, boot: 1, wfl: 1, wfr: 1, wrl: 1, wrr: 1 } },
    electric: { gear: 'D', mode: 'D', step: 8, speed: 36, power: 38, charge: 64 }, regen: { gear: 'D', mode: 'D', step: 5, speed: 25, power: -46, charge: 65 }, sport: { gear: 'D', mode: 'M', step: 3, speed: 45, rpm: 2900, oil: 41, power: 12, charge: 22 }, reverse: { gear: 'R', speed: 4, power: 6, charge: 72 }, night: { gear: 'D', mode: 'D', step: 4, speed: 20, power: -18, charge: 58 },
    nodata: null, junk: { gear: 'Q', speed: NaN, charge: 65535, outside: 999, tyres: { fl: 6553 }, trip: 7, road: 5 },
}, TURNING = ['parked', 'door', 'electric', 'regen', 'sport', 'reverse', 'night', 'all'];
const COLUMN = 84;     // the width of BMW's back column (kit/display.js HMI.left)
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
        const car = guard('3D car', () => new Car3D(__dirname)), input = read(ctx, () => { fed = true; }); let arrived = false, shots = guard('pictures', () => new Shots(__dirname, log, () => { arrived = true; }));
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
        const TABLE = [17, 10.6], STEP = 2, TURN = 360 / STEP, WHEEL = 4, grid = (y) => 122 + Math.round((y - 122) / STEP) * STEP;      // the ready-made turn: its height, distance and steps
        const cam = { yaw: 122, pitch: 17, dist: 10.6, shift: 0.1 }, goal = { yaw: 122, pitch: 17, dist: 10.6, shift: 0.1 }, now_ = {}, aim = {};
        Object.keys(NAMES).forEach((k) => { now_[k] = 0; }); let spin = false, shifting = false, view = 'Front', hand = -1e9, wheel = 0, road = 0, bay = 1, power = 0, charge = 0, scene = '';
        const look = (y, p, d) => { goal.yaw = y + Math.round((cam.yaw - y) / 360) * 360; goal.pitch = p; goal.dist = d; };
        function follow() {
            const on = opened(), key = on.join() + '|' + rolling() + '|' + v.low.join(); if (key === scene) return; scene = key;
            if (mono() - hand < 8000 && !v.driving) return;
            if (on.length && !rolling() && onTable(goal) && !closed() && on.every((k) => Math.abs(((goal.yaw - SEE[k]) % 360 + 540) % 360 - 180) <= 56)) return;      // one more, or one less, and all that is open is in sight: the view stays
            view = ''; goal.shift = 0.1;                                  // (all at the height of the ready-made turn: the car turns on sharp pictures, then the part opens)
            if (!on.length && v.low.length && !rolling()) look({ fl: 150, fr: 30, rl: 206, rr: -26 }[v.low[0]], ...TABLE);
            else if (!on.length) { if (rolling()) look(250, 33, 13.6); else { view = 'Front'; look(...VIEWS.Front); } } else if (on.length === 1) look(SEE[on[0]], ...TABLE);
            else if (on.every((k) => /l$/.test(k))) look(184, ...TABLE); else if (on.every((k) => /r$/.test(k))) look(-4, ...TABLE); else look(138, 30, 12);
        }
        const near = (o, k, to, dt, rate) => { const d = to - o[k]; if (Math.abs(d) < 0.002) { const c = o[k] !== to; o[k] = to; return c; } o[k] += d * (1 - Math.exp(-dt * rate)); return true; };
        const M = { bay: 1, power: 0, charge: 0, beam: 0 };
        advance.n = 0; let preparing = false;
        /* how much of one processor core drawing may take, so the map, music and the rest of iDrive keep theirs: the setting "Processor use".
         * frame: ms between frames at least; share: after each frame a pause, so that drawing is this part of the time; move: the same for the second or so in which the view flies or a door swings; slow: ms a
         * moving picture may take before it is made smaller, quick: under this, larger again; best: the finest it gets (LEVELS). */
        const USE = { low: { name: 'Low', frame: 50, share: 0.35, move: 0.5, slow: 17, quick: 8, best: 2 }, medium: { name: 'Medium', frame: 32, share: 0.6, move: 0.85, slow: 17, quick: 8, best: 0 }, high: { name: 'High', frame: 32, share: 0.9, move: 0.95, slow: 24, quick: 10, best: 0 } };
        const use = () => USE[settings.get('processor')] || USE.medium, load = { next: 0, at: 0, cpu: 0, n: 0, kind: '', use: null, took: 0, seen: {} };
        const closed = () => Object.keys(now_).every((k) => now_[k] === 0), onTable = (o) => o.pitch === TABLE[0] && o.dist === TABLE[1] && o.shift === 0.1;
        const SNAP = { yaw: 0.15, pitch: 0.1, dist: 0.01, shift: 0.0006 };      // closer than this is there: nobody sees the rest, and a sharp picture can come
        /** moves everything on by dt seconds: the view flies to where it should be, doors and windows swing. true when something moved */
        function advance(dt) {
            let c = false, r = false; const byHand = !!drag || mono() - hand < 600, table = !!shots && onTable(cam) && onTable(goal) && closed(), rate = drag ? 30 : byHand ? 16 : table ? 5 : 3.6, away = Object.keys(SNAP).some((k) => cam[k] !== goal[k]);
            // one after the other: closed, the view goes first and then things open; to a closed car's view only once all is closed
            const first = !byHand && away && closed(), last = !byHand && away && !closed() && !opened().length;
            preparing = false; if (first) { if (onTable(cam) && onTable(goal) && ++advance.n % 2) ready_(goal); } else if (!(away && !last) && !ready_(cam)) preparing = true; else Object.keys(now_).forEach((k) => { const to = v.parts[k] || 0; if (now_[k] !== to) { now_[k] = now_[k] < to ? Math.min(to, now_[k] + dt / 0.9) : Math.max(to, now_[k] - dt / 0.7); c = true; } });
            if (!last) Object.keys(SNAP).forEach((k) => { if (cam[k] === goal[k]) return; const d = goal[k] - cam[k], go = k === 'yaw' && table ? Math.max(Math.abs(d) * (1 - Math.exp(-dt * rate)), dt * 45) : 0; if (go) cam.yaw += Math.sign(d) * Math.min(Math.abs(d), go); else near(cam, k, goal[k], dt, rate); if (Math.abs(cam[k] - goal[k]) < (go ? STEP / 2 : SNAP[k])) cam[k] = goal[k]; c = true; });      // (never slower than the pictures change)
            r = near(M, 'bay', rolling() ? 0 : 1, dt, 5) || r; r = near(M, 'power', rolling() && v.power !== null ? v.power / 100 : 0, dt, 6) || r; r = near(M, 'charge', v.charge === null ? 0 : v.charge / 100, dt, 3) || r;
            r = near(M, 'beam', v.lamps && v.lamps.high ? 1 : v.lamps && v.lamps.head ? 0.6 : 0, dt, 8) || r;
            if (rolling() && v.speed) { const way = v.speed * 0.447 * dt * 0.35 * (v.back ? -1 : 1); road = (road + way + 300) % 300; wheel = (wheel - way / 0.34 * 180 / Math.PI) % 360; r = true; spin = true; } else spin = false;
            shifting = c; return c || r;
        }

        /* ---- the car's picture: a ready-made one where there is one (closed: a whole turn, the views, driving). Anything else is drawn
         * here as it moves (the view flying, doors and windows), quickly at first and sharpened band by band when it rests. Lamps and wheels that differ from it are small pictures on top, kept.
         * A scene: { key, kind, name, look, cam, pic: { p, box }, own, step, over } ---- */
        const AREA = { x: 370, y: 80, w: 1550, h: 640 }, PASSES = 8, ALL = PASSES * BANDS, LEVELS = [[1, 3], [1, 2], [1, 1], [0.75, 1], [0.55, 1]], pool = [], FADE = 180;      // LEVELS: [size, passes] while moving, best first
        const STILLS = Object.assign({ Drive: [250, 33, 13.6] }, VIEWS, Object.keys(SEE).reduce((o, k) => { o[k] = [SEE[k]].concat(TABLE); return o; }, {})), AMBER = [1.2, 0.09, 0], white = (k) => (k ? [k * 2.4, k * 2.7, k * 3.1] : null), base = (look) => (look === 'night' ? 0.5 : 0);      // base: how bright the lamps are in the pictures
        let level = 3, cur = null, old = null, fadeAt = -1e9, cost = 0, band = 0, broken = !car, shown = 0, missing = 0, quiet = 0, swingMs = 0, tidyMs = 0, rough = 0;
        function make(px, w, h, box) {
            const n = px.length; let b = pool.filter((q) => !q.used && q.b.length >= n && q.b.length <= n * 2).sort((q, o) => q.b.length - o.b.length)[0];      // (used again and again: new ones would pile up)
            if (!b) { b = { b: Buffer.allocUnsafe(Math.ceil(n * 1.15 / 65536) * 65536) }; if (n < 65536) b.b = Buffer.allocUnsafe(n); pool.push(b); for (let i = 0; i < pool.length && pool.filter((q) => !q.used).length > 4; i++) if (!pool[i].used && pool[i] !== b) pool.splice(i--, 1); }
            b.b.set(px); b.used = true; return { q: b, p: makePicture(w, h, () => b.b.slice(0, n)), box };
        }
        const drop = (o) => { if (o && o.q) { o.q.used = false; dropPicture(o.p); } };
        const gone = (S, but) => { if (!S || S === but) return; drop(S.pic); (S.mine || []).forEach(drop); gone(S.base, but); };
        const place = () => { const c = (cur && cur.cam) || cam; car.view(c.yaw, c.pitch, c.dist, c.shift); car.cy = 404; };
        /** gets car.wasm ready to draw scene S, lamps as in the ready-made pictures or as given */
        function ready(S, lamps) { car.look({ day: S.look === 'night' ? 0 : 1 }); const c = S.cam; car.view(c.yaw, c.pitch, c.dist, c.shift); car.cy = 404; car.pose(S.parts, S.wheel || 0); const k = base(S.look); car.lamps(Object.assign({ l: white(k), r: white(k), tail: k > 0 }, lamps)); }
        /** which scene belongs on the screen now */
        function wanted() {
            const look = v.night ? 'night' : 'day', shut = closed(), c = { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, shift: cam.shift };
            if (shots && shifting && goal.shift === 0.1 && (shut || !opened().length)) { const name = Object.keys(STILLS).find((n) => STILLS[n][1] === goal.pitch && STILLS[n][2] === goal.dist && Math.abs(((goal.yaw - STILLS[n][0]) % 360 + 540) % 360 - 180) < 0.05); if (name) shots.get(look, ['still', name], true); }      // where the flight ends
            if (shots && shut && cam.shift === 0.1) {
                const name = cam.yaw === goal.yaw && Object.keys(STILLS).find((n) => { const q = STILLS[n]; return q[1] === cam.pitch && q[2] === cam.dist && Math.abs(((cam.yaw - q[0]) % 360 + 540) % 360 - 180) < 0.05; });
                if (name) return { key: look + name, kind: 'still', name, look, cam: c, shot: ['still', name] };
                if (onTable(cam)) { const n = Math.round((cam.yaw - 122) / STEP), i = ((n % TURN) + TURN) % TURN; c.yaw = 122 + n * STEP; return { key: look + 'turn' + i, kind: 'turn', i, look, cam: c, shot: ['turn', i] }; }
            }
            return { key: ['live', look, c.yaw.toFixed(2), c.pitch.toFixed(2), c.dist.toFixed(2), c.shift.toFixed(3), JSON.stringify(now_)].join(), kind: 'live', look, cam: c };
        }
        /** the picture of scene S; false while it is still being read */
        function develop(S, t) {
            S.parts = Object.assign({}, now_); S.step = 0; S.over = []; S.mine = []; S.made = {}; S.spun = false; S.wheel = wheel;
            if (S.shot) {
                if (S.kind === 'turn' && drag) shots.forget();      // (what the finger has already passed is not worth reading)
                let h = (S.kind === 'turn' && shots.now(S.look, S.i)) || shots.get(S.look, S.shot);
                if (S.kind === 'turn') { const dir = goal.yaw > cam.yaw ? 1 : -1; for (let d = 1; d <= 2; d++) shots.get(S.look, ['turn', (S.i + d * dir + TURN) % TURN], true);
                    for (let d = 1; !h && d <= 6; d++) [d, -d].forEach((o) => { const i = (S.i + o + TURN) % TURN, q = !h && shots.have.get(S.look + '/turn/' + i); if (q && q.p) { h = q; S.cam.yaw += o * STEP; S.near = true; S.key += 'near'; } }); }      // the nearest one that is here, for now
                if (!h) { if (!missing) missing = t; if (t - missing > 2500) { log.warn('pictures are not readable: drawing the car here'); shots = null; missing = 0; } return false; }
                missing = 0; S.pic = { p: h.p, box: h.box }; return true;
            }
            // the view rests and a door or window moves: only its place is drawn anew, over the picture from before it moved (S.base)
            const B = cur && (cur.base || cur), still = B && B.look === S.look && ['yaw', 'pitch', 'dist', 'shift'].every((k) => B.cam[k] === S.cam[k]);
            if (shifting && still && !B.near) {
                const keys = Object.keys(now_).filter((k) => now_[k] !== B.parts[k] || (v.parts[k] || 0) !== B.parts[k]);
                if (plan && plan.key === planKey(S.cam, S.look, keys) && plan.done) { const t0 = mono(); ready(S); const q = car.swing(plan); if (!plan.pic) { plan.pic = make(plan.back, plan.w, plan.h, plan.box); plan.back = null; } S.pic = q ? make(q.px, q.w, q.h, q.box) : null; S.mid = plan.pic; S.base = B; S.moving = true; swingMs = swingMs ? swingMs * 0.7 + (mono() - t0) * 0.3 : mono() - t0; return true; }
            }
            if (shifting) rough++;
            const L = LEVELS[shifting ? level : Math.min(level, 2)], t0 = mono(); ready(S); const box = car.bounds(AREA), w = Math.round(box.w * L[0]), h = Math.round(box.h * L[0]);
            S.pic = make(car.quick(box, w, h, L[1]), w, h, box); S.moving = shifting; if (shifting) { const ms = mono() - t0; cost = cost ? cost * 0.7 + ms * 0.3 : ms; if (++develop.n % 6 === 0) { if (cost > use().slow && level < LEVELS.length - 1) { level++; cost = 0; } else if (cost < use().quick && level > use().best) { level--; cost = 0; } } }
            return true;
        }
        develop.n = 0;
        /* what stands still behind the parts about to move, drawn once and a strip at a time: while the view still turns there */
        let plan = null; const spent = [], clear = () => { for (let i = spent.length - 1; i >= 0; i--) if (!(cur && cur.mid === spent[i]) && !(old && old.mid === spent[i])) drop(spent.splice(i, 1)[0]); }; const planKey = (c, look, keys) => [look, ((c.yaw % 360) + 360).toFixed(1) % 360, c.pitch, c.dist, c.shift, keys.slice().sort().join(), Object.keys(now_).filter((k) => keys.indexOf(k) < 0).map((k) => now_[k]).join()].join('|');
        function ready_(to) {
            if (broken || !cur || drag) return true; const B = cur.base || cur, keys = Object.keys(now_).filter((k) => now_[k] !== (v.parts[k] || 0) || (now_[k] !== (B.parts || {})[k] && B.parts)); if (!keys.some((k) => now_[k] !== (v.parts[k] || 0))) return true;
            const look = v.night ? 'night' : 'day', c = { yaw: to.yaw, pitch: to.pitch, dist: to.dist, shift: to.shift }, key = planKey(c, look, keys); if (plan && plan.key === key && plan.done) return true;
            return guard('swing', () => {
                const S = { look, cam: c, parts: Object.assign({}, now_), wheel }, at = (f) => keys.reduce((o, k) => { const q = [(B.parts || {})[k] || 0, now_[k], v.parts[k] || 0], lo = Math.min(...q); o[k] = lo + (Math.max(...q) - lo) * f; return o; }, Object.assign({}, now_)); ready(S);
                if (!plan || plan.key !== key) { const box = car.sweep([0, 0.25, 0.5, 0.75, 1].map(at), keys, AREA); if (!box) return true; if (plan && plan.pic) spent.push(plan.pic); plan = car.plan(box, keys); plan.key = key; ready(S); }
                car.pose(at(0.5), wheel); const done = car.behind(plan); return done;
            }) !== false;
        }
        /** lamps that are not as in the picture, and turning wheels: small pictures on top. true when they changed. (Drawing one uses the
         * same memory as band(): a sharper picture that was under way starts again.) */
        function patches(S, t) {
            const L = v.lamps || {}, k = L.high ? 1 : L.head ? 0.5 : 0, b = base(S.look), blink = Math.floor(t / 400) % 2 === 0, amber = (s) => blink && (L.turn === s || L.turn === 'both'), want = { turn: {}, brake: null, wheel: null }; if (spin) S.spun = true;
            ['l', 'r'].forEach((s) => { const key = (amber(s === 'l' ? 'left' : 'right') ? 'a' : '') + 'w' + k; if (key !== 'w' + b) want.turn[s] = key; }); const tail = 'b' + (L.brake === true ? 1 : 0) + 't' + (k > 0 ? 1 : 0); if (tail !== 'b0t' + (b > 0 ? 1 : 0)) want.brake = tail;
            if (S.spun) want.wheel = String(((Math.round(wheel / WHEEL) % 18) + 18) % 18);          // (a wheel looks the same every fifth of a turn)
            const over = [], ours = S.name && shots && shots.entry(S.look, ['patch', S.name]);
            ['wheel', 'turn', 'brake'].forEach((kind) => {
                const keyOf = (s) => (kind === 'turn' ? want.turn[s] : want[kind]); if (kind === 'turn' ? !(want.turn.l || want.turn.r) : !want[kind]) return;
                if (ours && (ours[kind] || kind !== 'wheel')) { Object.keys(ours[kind] || {}).forEach((s) => { const key = keyOf(s); if (!key) return; const h = shots.get(S.look, ['patch', S.name, kind, s, key]), id = kind + s; if (h) S.made[id] = h; if (S.made[id]) over.push(S.made[id]); }); return; }
                if (!S.made[kind]) { ready(S); if (!S.picks) { car.forget(); S.picks = true; } S.made[kind] = car.spots(S.base ? AREA : S.pic.box, kind).filter((s) => { car.render(s, s.w, s.h, 1); return car.seen(s); }); car.pick(S.made[kind]); S.made[kind].forEach((s) => { s.by = {}; s.side = s.draws.some((d) => car.car.draws[d].m.kind === 'lamp_l') ? 'l' : 'r'; }); }
                S.made[kind].forEach((s) => { const key = keyOf(s.side); if (!key) return; if (!s.by[key]) {
                    ready(S, kind === 'turn' ? { [s.side]: white(k), ['a' + s.side]: key[0] === 'a' ? AMBER : null } : kind === 'brake' ? { brake: L.brake === true, tail: k > 0 } : {}); if (kind === 'wheel') car.pose(S.parts, Number(key) * WHEEL); s.by[key] = make(car.spot(s, 4), s.w, s.h, s); S.mine.push(s.by[key]); if (S.step < ALL) S.step = 0; } over.push(s.by[key]); });
            });
            const same = over.length === S.over.length && over.every((o, i) => o.p === S.over[i].p); S.over = over; return !same;
        }
        /** the right scene, its small pictures and, when nothing else goes on, a sharper picture. true: draw the screen */
        function picture(t) {
            if (broken) return false; let fresh = false; const W = wanted(); if (shots && !v.driving) shots.packs(W.look);
            if (!cur || W.key !== cur.key) {
                if (develop(W, t) && !(cur && cur.key === W.key)) {
                    const still = cur && Math.abs(((cur.cam.yaw - W.cam.yaw) % 360 + 540) % 360 - 180) < 0.2 && Math.abs(cur.cam.pitch - W.cam.pitch) < 0.2 && Math.abs(cur.cam.dist - W.cam.dist) < 0.02 && Math.abs(cur.cam.shift - W.cam.shift) < 0.001, same = still && !shifting && (cur.kind === 'live' || cur.kind === 'turn' || cur.look !== W.look);      // (two directions faded into each other look like a ghost)
                                    gone(old, W.base); old = same ? cur : null; if (same) fadeAt = t; else if (W.base !== cur) { if (cur && W.base && cur.base === W.base) cur.base = null; gone(cur); }      // at rest the sharp picture comes over the quick one
                    cur = W; fresh = true; shown++; quiet = t; if (W.name) patches.ahead = W;
                }
            }
            clear(); if (!cur) return false; if (old && t - fadeAt > FADE) { gone(old); old = null; fresh = true; } if (old || shifting) { quiet = t; fresh = true; }
            const S = cur; if (!(S.kind === 'turn' && shifting) && !(S.moving && shifting)) fresh = patches(S, t) || fresh;
            if (!preparing && t - quiet > 120 && !S.name && S.kind !== 'turn' && S.step < ALL && W.key === S.key) {                     // no ready-made sharp picture of this: made here
                const t0 = mono(), B = S.sharp || (ready(S), car.bounds(AREA)); S.sharp = B; ready(S); car.band(B, S.step++); const n = S.step / BANDS;
                if (n === 2 && S.kind === 'live' || n === PASSES) { const px = make(car.mean(B.w, B.h, n), B.w, B.h, B); drop(S.pic); S.pic = px; gone(S.base); S.base = null; S.mid = null; fresh = true; } const ms = mono() - t0; band = band ? band * 0.8 + ms * 0.2 : ms;
            } else if (shots && t - quiet > 400 && patches.ahead && !shots.queue.length) {           // what comes next, read while nothing moves: the wheels and lamps of this view, some of the turn to both sides
                const A = patches.ahead, ask = (k) => shots.get(A.look, k, true), P = shots.entry(A.look, ['patch', A.name]) || {}; patches.ahead = null; Object.keys(P).forEach((kind) => Object.keys(P[kind]).forEach((s) => Object.keys(P[kind][s]).forEach((key) => ask(['patch', A.name, kind, s, key]))));      // (the turn itself needs no reading ahead: shots.now())
            }
            return fresh;
        }
        /* pictures on their way to the renderer leave much behind that Node clears up late, and memory is shared by all apps: cleared
         * once when things come to rest, where the moment it takes is not seen */
        let sweep = null; try { require('v8').setFlagsFromString('--expose_gc'); sweep = require('vm').runInNewContext('gc'); } catch (e) { sweep = null; }
        let tidied = 0;
        function tidy(t) { if (typeof sweep !== 'function' || shown - tidied < 8 || shifting || spin || old || t - quiet < 1500 || settling() || (shots && (shots.busy || shots.queue.length))) return; tidied = shown; const t0 = mono(); guard('tidy', () => sweep()); tidyMs = mono() - t0; if (shots && shots.keep > 4e6 && process.memoryUsage().rss > 165 * 1048576) { shots.keep = 4e6; shots.trim(); } }      // (the limit is 192 MB)
        const settling = () => !!(cur && !cur.name && cur.kind !== 'turn' && cur.step < ALL);      // (the turn's pictures are as sharp as it gets)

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
        /** a shape without dents, cut into strips straight across: far quicker than sr.fill() alone */
        const round = (pts, c) => { if (pts.length % 2) pts.push(pts[pts.length - 1]); sr.fill(pts, c, true); };
        /** the headlamps' light on the ground: rounded shapes one in another, so it fades softly outwards and ahead */
        function beams(C) {
            const from = 2.3, far = (M.bay > 0.5 ? 1.9 : 7) * (0.7 + 0.5 * M.beam), n = 14, c = '#ffffff', a = (v.night ? 0.024 : 0.06) * Math.min(1, M.beam + 0.3);
            [-0.68, 0.68].forEach((x) => { for (let i = 1; i <= n; i++) {
                const k = i / n, len = far * k, wide = 0.1 + far * 0.27 * k * k, pts = [P(x - 0.05 - 0.13 * k, from), P(x + 0.05 + 0.13 * k, from)];
                for (let j = 0; j <= 12; j++) { const t = j / 12 * Math.PI; pts.push(P(x * (1 + 0.2 * k) + Math.cos(t) * wide, from + len * (0.72 + 0.28 * Math.sin(t)))); }
                if (pts.every((p) => p[0] > -1500 && p[0] < 3000 && p[1] > -300 && p[1] < 1500)) round(pts, mix(c, a));
            } });
        }
        function ground(C) {
            for (let i = 0; i < 22; i++) { const g = 0.72 - i * 0.04, pts = []; for (let k = 0; k < 32; k++) { const t = k / 32 * 2 * Math.PI, e = 0.45, cx = Math.cos(t), sy = Math.sin(t); pts.push(P(Math.sign(cx) * Math.pow(Math.abs(cx), e) * (0.78 + g * 0.9), Math.sign(sy) * Math.pow(Math.abs(sy), e) * (2.2 + g))); } round(pts, mix('#000000', C.shadow * 0.018 * (1 + i * 0.28))); }
            if (M.beam > 0.02) guard('beams', () => beams(C));
            if (M.bay > 0.02) { [1, -1].forEach((s) => line(s, 1, mix(C.ink, 0.26 * M.bay))); if (M.charge > 0.004) [1, -1].forEach((s) => line(s, M.charge, mix(C.gauge, M.bay))); }
        }
        function lanes(C) {
            if (M.bay < 0.98) {
                for (let y = -12 - road % 3; y < 16; y += 3) { const a = Math.min(1, Math.max(0, (14 - Math.abs(y)) / 9)) * 0.32 * (1 - M.bay); if (a > 0.01) [-1.75, 1.75].forEach((x) => { const q = [P(x - 0.05, y), P(x + 0.05, y), P(x + 0.05, y + 1.4), P(x - 0.05, y + 1.4)]; if (q.every((p) => p[0] > -2000 && p[1] > 60)) sr.quad(q, mix(C.ink, a)); }); }
                if (M.power > 0.01) strip(2.55, 2.55 + M.power * 6.5, C.gauge); else if (M.power < -0.01) strip(-2.6, -2.6 + M.power * 3.4, C.regen);
            }
        }
        /** part of the screen, recorded again only when its key changes */
        const layers = {}; let rev = 0;
        function layer(name, key, run) { let L = layers[name]; if (!L || L.key !== key || L.r.w !== pl.w || L.r.h !== pl.h) { const was = sr; L = layers[name] = { key, r: new Recorder(pl.w, pl.h) }; sr = L.r; try { L.out = guard(name, run); } finally { sr = was; } if (failed[name]) L.key = null; } sr.append(L.r); return L.out; }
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
            const f = [[val(v.charge), '%', 'Charge', v.charge !== null && v.charge < 15 ? C.warn : C.ink], [val(v.range === null ? null : v.range * 1.609344), 'km', 'Petrol range', C.ink]];      // (statusRangeTankStatus: the range that comes with the tank's level)
            if (v.driving) f.push(v.cold ? [val(v.oil), '°C', 'Oil', C.warn] : [val(v.power === null ? null : Math.abs(v.power)), '%', v.power < 0 ? 'Regen' : 'Electric power', v.power < 0 ? C.regen : v.power > 0 ? C.gauge : C.ink]);
            let x = X; f.forEach((q) => { const w = text(q[0], x, 640, 46, q[3]); let e = w; if (q[0] !== '--') e += 6 + text(q[1], x + w + 6, 640, 25, C.soft); x += Math.max(e, text(q[2], x, 674, 24, C.soft)) + 40; });
        }
        function right(C, away) {
            const R = pl.w - 48, top = [v.locked === null ? '' : v.locked ? 'Locked' : 'Unlocked', v.outside === null ? '' : Math.round(v.outside) + ' °C outside' + (v.outside <= 3 ? ', ice possible' : '')].filter(Boolean);
            let y = 138; if (top.length) text(top.join('    '), R, y, 26, C.soft, { align: 'right' }); if (away) return;
            const gal = (x) => (x / 3.785).toFixed(1), rows = (v.driving ? [['This drive', v.trip.mi, 'mi', (x) => x.toFixed(x < 100 ? 1 : 0)], ['Time', v.trip.min, 'min'], ['On electric', v.trip.ev, '%'], ['Average', v.trip.mpg, 'mpg']] : [['Fuel', v.fuel, 'gal', gal], ['12 V battery', v.v12, '%'], ['Cabin', v.cabin, '°C']]).filter((r) => r[1] !== null);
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
                if (a.length === 1 && (q === 'l' ? x - wide < 620 : x + wide > 1530)) { const m = a[0], y = Math.max(150, Math.min(T - 34, m.y - 64)); let lx = Math.min(1530 - m.w, Math.max(620, m.x - m.w / 2)); above.forEach((o) => { if (lx < o[1] + 24 && o[0] < lx + m.w + 24) lx = m.x > (o[0] + o[1]) / 2 ? o[1] + 24 : o[0] - 24 - m.w; }); above.push([lx, lx + m.w]); put(m, lx, y, Math.min(lx + m.w - 8, Math.max(lx + 8, m.x)), y + 12); return; }
                const at = q === 'l' ? Math.max(584 + wide, x) : Math.min(pl.w - 48 - wide, x); let y = 176; a.forEach((m) => { m.ly = Math.max(y, m.y - 54); y = m.ly + 46; }); const over = y - 46 - 560; if (over > 0) a.forEach((m, i) => { m.ly = Math.max(176 + i * 46, m.ly - over); });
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
            cv.text('Version ' + ctx.spec.version + (broken ? '   3D off' : '   3D ' + Math.round(LEVELS[level][0] * 100) + ' % x ' + LEVELS[level][1] + ': ' + cost.toFixed(0) + ' ms, door ' + swingMs.toFixed(0) + ' ms, rough ' + rough + '; pictures ' + (shots ? shots.have.size + ' here, ' + Math.round(shots.bytes / 1048576) + ' MB' : 'off') + '; ' + Math.round(process.memoryUsage().rss / 1048576) + ' MB in all, tidy ' + tidyMs.toFixed(0) + ' ms; band ' + band.toFixed(0) + ' ms, frame ' + load.took.toFixed(0) + ' ms'), 24, 62, 17, C.text, { font: 'bold', literal: true });
            // the three levels side by side: what each really did; a tap chooses one
            Object.keys(USE).forEach((k, i) => { const U = USE[k], x = 24 + i * 518, on = use() === U, L = load.seen[U.name] || {}, say = (q) => (L[q] ? Math.round(L[q].fps) + ' fps, ' + Math.round(L[q].cpu) + ' %' : '--');
                cv.roundRect(x, 74, 506, 54, 8, on ? G.withAlpha(C.accent, 0.35) : G.withAlpha(C.text, 0.08)); cv.text('Processor use: ' + U.name, x + 12, 95, 18, C.text, { font: 'bold', literal: true });
                cv.text('Turning ' + say('turning') + '    Driving ' + say('driving') + '    Still ' + (L.still ? Math.round(L.still.cpu) + ' %' : '--'), x + 12, 118, 16, C.text, { font: 'label', literal: true }); cv.target(x, 74, 506, 54, () => { if (settings.set) settings.set('processor', k, 'user'); else settings.values.processor = k; changed = true; }, 'use-' + k, 8); });
            Object.keys(input.raw).forEach((f, i) => { const r = input.raw[f], x = Math.floor(i / 18) * 800 + 24, yy = 148 + (i % 18) * 20.5; cv.text(f.slice(0, 34), x, yy, 15, r.s ? C.text : C.dim, { font: 'bold', literal: true }); cv.text((r.s || (!r.w ? '--' : r.w.error ? 'cannot be asked' : r.w.available ? '-- (the car has it, but sends nothing)' : '-- (the car does not offer it now)')).slice(0, 74), x + 262, yy, 13, C.dim, { font: 'label', literal: true }); });
            problems.slice(-2).forEach((e, i) => cv.text(e.slice(0, 160), 24, 506 + i * 17, 14, C.warn, { font: 'label', literal: true }));
        }

        /* ---- the iDrive knob: the header's tabs, the switch, the views, then the car itself, which it turns (only parked) ---- */
        let knobBar = null, knobAt = -1e9;
        const level_ = () => { if (shots && closed()) { goal.pitch = TABLE[0]; goal.dist = TABLE[1]; goal.shift = 0.1; } };      // closed, it turns at the height of the ready-made pictures
        const turn = (deg) => { level_(); goal.yaw = grid(goal.yaw + deg); if (Math.abs(deg) < 1) goal.yaw = grid(goal.yaw + Math.sign(deg) * STEP); goal.pitch = Math.min(goal.pitch, 40); hand = mono(); view = ''; changed = true; };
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
            if (drag.moved && !v.driving) { if (!drag.way) { drag.way = Math.abs(y - drag.y0) > Math.abs(x - drag.x0) * 2 ? 'tilt' : 'turn'; if (drag.way === 'turn') level_(); } goal.yaw -= (x - drag.x) * 0.22; if (drag.way === 'tilt' || !closed() || !shots) goal.pitch = Math.min(80, Math.max(4, goal.pitch + (y - drag.y) * 0.15)); hand = mono(); view = ''; }
            drag.x = x; drag.y = y; changed = true;
            if (phase === 3) { if (drag.way === 'turn') goal.yaw = grid(goal.yaw); if (!drag.moved) { const h = hits.find((q) => x >= q[0] && x < q[0] + q[2] && y >= q[1] && y < q[1] + q[3]); if (h) h[4](); } drag = null; } return true;
        }));
        ui.onClick('BTN_PAGE', () => { page = 1 - page; changed = true; }); if (ctx.onTab) ctx.onTab((i) => { page = i; changed = true; });

        /* ---- every display refresh; draws only when something changed ---- */
        let last = mono(), minute = -1, lastDebug = 0, lastRead = -1e9;
        ctx.loop('MAIN', 30, () => {
            const t = mono(); if (t < load.next - 4) return load.next - t; if (input.asleep()) { last = t; load.at = 0; return 250; }
            const done = guard('frame', frame), took = mono() - t, U = use(), wait = Math.max((drag && drag.moved && U !== USE.low && cur && cur.kind === 'turn' ? 16 : U.frame) - 1, took / (shifting && cur && cur.kind === 'live' ? U.move : U.share)); if (load.use !== U) { load.use = U; load.at = 0; cost = 0; level = Math.max(level, U.best); changed = true; } load.next = t + wait; if (shifting || spin) load.took = load.took * 0.9 + took * 0.1; measure(t, shifting ? 'turning' : spin ? 'driving' : 'still');
            return Promise.resolve(done).then(() => (moving || preparing || spin || old || arrived || settling() ? Math.max(0, load.next - mono()) : 50));
        });
        /** frames a second and how much of one processor core the app really takes, for each level and what it was doing; for Debug */
        function measure(t, kind) {
            if (page !== 0) { load.at = 0; return; } if (load.kind !== kind) load.at = 0; load.n++; if (load.at && t - load.at < 1000) return; const c = process.cpuUsage(), sum = c.user + c.system;
            if (load.at) { const L = load.seen[load.use.name] || (load.seen[load.use.name] = {}), o = L[kind], f = load.n * 1000 / (t - load.at), p = (sum - load.cpu) / 10 / (t - load.at); L[kind] = o ? { fps: o.fps * 0.6 + f * 0.4, cpu: o.cpu * 0.6 + p * 0.4 } : { fps: f, cpu: p }; }
            load.at = t; load.cpu = sum; load.n = 0; load.kind = kind;
        }
        let moving = false;
        function frame() {
            const t = mono(), dt = Math.min(0.25, (t - last) / 1000); last = t;
            const cyc = settings.get('demo') === 'on' && settings.get('demoState') === 'cycle', m = new Date().getMinutes(); if (m !== minute) { minute = m; changed = true; }
            if (changed || ((fed || cyc || v.gear === null) && t - lastRead > 100)) { lastRead = t;                                       // the car sends much that changes nothing on the screen
                fed = false; update(); follow(); const near = (k, x) => (k === 'speed' || k === 'rpm' ? undefined : typeof x === 'number' ? Math.round(x * 10) / 10 : x), now = JSON.stringify([v, note], near);
                if (now !== seen) { seen = now; changed = true; }
            }
            const cv = ctx.canvas(1600, 520), T = ctx.theme();
            if (page === 1) { if (!changed && t - lastDebug < 1000) return undefined; lastDebug = t; changed = false; cv.clear(T.bg); G.frame(cv, T, ['Car', 'Debug'], 1, [settings.get('demo') === 'on' && { text: 'Demo' }]); debug(cv, T); cv.scroll = false; return ui.image('MAIN_GFX', cv); }
            const moved = advance(dt); moving = moved; arrived = false; const C = v.night ? LOOK.night : LOOK.day; let redraw = changed || moved;
            if (!broken) { const p = guard('3D car', () => picture(t)); place(); tidy(t); if (failed['3D car'] >= 5) { broken = true; redraw = true; log.error('3D car off'); } redraw = redraw || !!p; }
            if (cv.place !== pl) redraw = true; if (!redraw) return undefined; if (changed) rev++; changed = false; pl = cv.place;
            cv.clear(C.back); G.frame(cv, T, ['Car', 'Debug'], 0, [settings.get('demo') === 'on' && { text: 'Demo' }]);
            if (!(pl && pl.full)) { cv.text(note ? note.h : 'My G30', 60, 120, 40, C.ink, { font: 'bold' }); cv.text('The 3D view needs the GPU renderer and the full-screen layout.', 60, 170, 26, C.soft, { font: 'label' }); return ui.image('MAIN_GFX', cv); }
            if (!sr || sr.w !== pl.w || sr.h !== pl.h) sr = new Recorder(pl.w, pl.h); sr.reset(); sr.fillRect(0, 80, pl.w, pl.h - 80, C.back); sr.fillRect(0, 80, COLUMN - pl.x, pl.h - 80, '#000000');   // (BMW's back column shows through the top of this; black as it is, down to the bottom)
            let away = false;
            const at = (cur ? cur.key : '') + v.night, put = (o) => sr.picture(o.p, o.box.x - pl.x, o.box.y - pl.y, o.box.w, o.box.h, 0), paint = (S) => {
                if (S.base) { const c = S.mid.box, X = c.x - pl.x, Y = c.y - pl.y; [[0, 0, pl.w, Y], [0, Y + c.h, pl.w, pl.h - Y - c.h], [0, Y, X, c.h], [X + c.w, Y, pl.w - X - c.w, c.h]].forEach((q) => { if (!(q[2] > 0 && q[3] > 0)) return; sr.clip(q[0], q[1], q[2], q[3]); put(S.base.pic); S.base.over.forEach(put); }); sr.noclip(); put(S.mid); }      // all but the place drawn anew, what stands still there, and then what moves
                if (S.pic) put(S.pic); S.over.forEach(put); };
            if (broken) text('The 3D car could not be shown. The rest still works.', 1060, 400, 28, C.soft, { align: 'center' });
            else if (cur) {
                layer('floor', [at, M.beam.toFixed(2), M.bay.toFixed(2), M.charge.toFixed(3)].join(), () => ground(C)); guard('road', () => lanes(C)); if (old) { paint(old); sr.alpha(Math.min(1, (t - fadeAt) / FADE)); }
                paint(cur); if (old) sr.alpha(1); away = layer('labels', at + rev, () => labels(C)) || false;
            }
            layer('left side', rev, () => left(C)); layer('right side', rev + '' + away, () => right(C, away)); layer('controls', rev, () => controls(C));
            cv.xf(1, 0, 0).append(sr).xf(); guard('knob places', () => places(cv)); return ui.image('MAIN_GFX', cv);
        }
        log.info('My G30 started' + (broken ? ' without the 3D car' : ''));
    },
});
