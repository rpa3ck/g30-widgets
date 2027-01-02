'use strict';
/**
 * My G30 - the car, full screen. All of it is ready-made pictures (pics.js) laid over one another; floor lines, road and text are drawing
 * commands for the head unit's graphics chip. Reads only. Every value goes through clean.js; every piece runs in a guard.
 */
const mgu = require('./kit/mgu');
const { Recorder } = require('./kit/record');
const G = require('./kit/gauges');
const Clean = require('./clean');
const { read } = require('./read');
const { Space } = require('./space');
const { Pics } = require('./pics');
const { Seen } = require('./seen');

const LOOK = {
    day: { back: '#c5cdd3', ink: '#14212e', soft: '#4b5b69', gauge: '#0b6fd0', regen: '#0d8a57', petrol: '#b8591a', warn: '#b34700', ring: '#ffffff', shadow: 0.5, floor: '#dfe4e8', m: ['#4ba3dc', '#1b3f86', '#d3202c'] },
    night: { back: '#0f1c2b', ink: '#e6edf3', soft: '#93a5b6', gauge: '#4ea8ff', regen: '#37cf8d', petrol: '#f0934a', warn: '#ffab3d', ring: '#0f1c2b', shadow: 0.75, floor: '#182a3d', m: ['#81c4ff', '#3c6fd1', '#f0333f'] },
};
const NAMES = { fl: 'Front left door', fr: 'Front right door', rl: 'Rear left door', rr: 'Rear right door', bonnet: 'Bonnet', boot: 'Boot', wfl: 'Front left window', wfr: 'Front right window', wrl: 'Rear left window', wrr: 'Rear right window' };
const TYRE = { fl: 'Front left', fr: 'Front right', rl: 'Rear left', rr: 'Rear right' }, DOORS = ['fl', 'fr', 'rl', 'rr'], WINS = ['wfl', 'wfr', 'wrl', 'wrr'];
const VIEWS = { 'Front left': 'FL', 'Front right': 'FR', 'Rear left': 'RL', 'Rear right': 'RR' };
const AT = { fl: ['fl', [-0.9, -0.1, 0.72]], fr: ['fr', [0.9, -0.1, 0.72]], rl: ['rl', [-0.9, -1, 0.76]], rr: ['rr', [0.9, -1, 0.76]], bonnet: ['bonnet', [0, 2.1, 0.84]], boot: ['boot', [0, -2.48, 0.88]], wfl: ['fl', [-0.74, 0.05, 1.16]], wfr: ['fr', [0.74, 0.05, 1.16]], wrl: ['rl', [-0.74, -0.78, 1.18]], wrr: ['rr', [0.74, -0.78, 1.18]] };
const DEMO = {
    parked: { gear: 'P', charge: 72 }, door: { gear: 'P', charge: 72, parts: { rl: 1 } }, all: { gear: 'P', charge: 72, parts: { fl: 1, fr: 1, rl: 1, rr: 1, bonnet: 1, boot: 1, wfl: 1, wfr: 1, wrl: 1, wrr: 1 } },
    electric: { gear: 'D', mode: 'D', step: 8, speed: 36, limit: { n: 60, sure: true }, rpm: 0, kw: 34, dmode: 'Electric', power: 38, charge: 64 }, regen: { gear: 'D', mode: 'D', step: 5, speed: 25, limit: { n: 50, sure: false }, rpm: 0, kw: 0, dmode: 'Hybrid', power: -46, charge: 65 }, sport: { gear: 'D', mode: 'M', step: 3, speed: 45, limit: { n: 60, sure: true }, kw: 128, dmode: 'Sport', rpm: 2900, oil: 41, power: 12, charge: 22 }, reverse: { gear: 'R', speed: 4, power: 6, charge: 72 }, night: { gear: 'D', mode: 'D', step: 4, speed: 20, limit: { n: 30, sure: true, mph: true }, power: -18, charge: 58 },
    nodata: null, junk: { gear: 'Q', speed: NaN, charge: 65535, dial: 'x', limit: { n: 77 }, outside: 999, tyres: { fl: 6553 }, trip: 7, road: 5 },
}, TURNING = ['parked', 'door', 'electric', 'regen', 'sport', 'reverse', 'night', 'all'];
const DIAGRAM = 2;      // 1: nose up, 2: nose to the left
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
        let changed = true, fed = false, seen = '', page = 0, open_ = -1; const more = guard('signals page', () => new Seen(ctx));
        const car = new Space(), input = read(ctx, () => { fed = true; }), pics = guard('pictures', () => new Pics(__dirname, log));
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
            { const rest = guard('break', pause); note = guard('words', () => words(v)) || rest || null; }      // (counted whatever else there is to say)
            const look = settings.get('look'); v.night = look === 'night' || (look === 'auto' && (night === true || (settings.get('demo') === 'on' && demoWas === 'night')));
        }
        const wheelTime = { on: 0, last: 0, rest: 0 };      // ms at the wheel, when it was counted, ms of rest
        function pause() {
            const t = mono(), d = wheelTime.last ? Math.min(60000, t - wheelTime.last) : 0; wheelTime.last = t; if (v.driving) { wheelTime.on += d; wheelTime.rest = 0; } else { wheelTime.rest += d; if (wheelTime.rest >= 15 * 60000) wheelTime.on = 0; }
            const h = Math.floor(wheelTime.on / 3600000); return v.driving && h >= 2 && wheelTime.on % 3600000 < 5 * 60000 ? { h: 'Time for a break?', p: 'You have been driving for ' + h + ' hours.' } : null;      // (for five minutes, every hour from the second on)
        }
        const opened = () => Object.keys(NAMES).filter((k) => v.parts[k] > 0), rolling = () => v.driving && settings.get('animation') !== false;

        /* ---- camera and motion ----
         * The car is seen from four places (YAW) and, driving, from behind (DR). All closed it turns freely on ready-made pictures and
         * settles at one of the four. With something open it changes from one to the next by fading. Nothing is worked out here in 3D. */
        const YAW = { FR: 48, FL: 132, RL: 228, RR: 312 }, STEP = 2, TURN = 360 / STEP, WHEEL = 4, FRAMES = 24, SLIDE = 12, FADE = 170, grid = (y) => 122 + Math.round((y - 122) / STEP) * STEP, wrap180 = (d) => (((d % 360) + 540) % 360) - 180;
        // from far to near: the far doors, the body, the far lid, then these
        const NEAR = { FR: ['rr', 'fr', 'bonnet'], FL: ['rl', 'fl', 'bonnet'], RL: ['fl', 'rl', 'boot'], RR: ['fr', 'rr', 'boot'], DR: ['fl', 'rl', 'boot'] }, FAR = { FR: ['rl', 'fl'], FL: ['rr', 'fr'], RL: ['fr', 'rr'], RR: ['fl', 'rl'], DR: ['fr', 'rr'] }, LID = { FR: 'boot', FL: 'boot', RL: 'bonnet', RR: 'bonnet', DR: 'bonnet' };
        const cam = { yaw: 48, drive: false }, goal = { yaw: 48, drive: false }, now_ = {};
        Object.keys(NAMES).forEach((k) => { now_[k] = 0; }); let drag = null, spin = false, shifting = '', hand = -1e9, settleAt = 0, wheel = 0, road = 0, scene = '', fade = null, glide = 0;      // glide: 0 turning at the parked height .. 1 the driving view
        const DRIVE = [246, 14, 13.6, 1.5, 1076, 414], DRIVE_SIZE = (DRIVE[3] / DRIVE[2]) / (1 / 10.6);      // the driving view: direction, height, distance, zoom, middle; and how much larger the car is in it
        const nearest = (y) => { let b = null; Object.keys(YAW).forEach((k) => { const d = wrap180(YAW[k] - y); if (!b || Math.abs(d) < Math.abs(b.d)) b = { k, d }; }); return b.k; }, viewOf = (o) => (o.drive ? 'DR' : nearest(o.yaw));
        const look = (k) => { settleAt = 0; if (k === 'DR') { goal.drive = true; return; } goal.drive = false; goal.yaw = cam.yaw + wrap180(YAW[k] - cam.yaw); };
        /** how well view w shows part k: 1 as it should be seen, less where it is half hidden */
        const shows = (w, k) => { const d = k.replace(/^w/, ''); if (d === 'bonnet') return w[0] === 'F' ? 1 : 0.3; if (d === 'boot') return w[0] === 'R' ? 1 : 0.3; if (w[1].toLowerCase() === d[1]) return w[0].toLowerCase() === d[0] ? 1 : 0.95; return k[0] === 'w' ? 0.05 : 0.35; };
        function follow() {
            const on = opened(), key = on.join() + '|' + rolling() + '|' + v.low.join(); if (key === scene) return; const more = on.length > follow.n; follow.n = on.length; scene = key;
            if (rolling()) { look('DR'); return; }
            if (mono() - hand < 8000 && !more && !cam.drive && !goal.drive) return;
            if (!on.length) { look(v.low.length ? v.low[0].toUpperCase() : 'FR'); return; }
            const here = viewOf(goal), sum = (w) => on.reduce((s, k) => s + shows(w, k), 0), all = Object.keys(YAW).sort((a, b) => sum(b) - sum(a) || Math.abs(wrap180(YAW[a] - cam.yaw)) - Math.abs(wrap180(YAW[b] - cam.yaw)));
            look(!goal.drive && sum(here) > sum(all[0]) - 0.12 * on.length ? here : all[0]);      // what is open is in sight: the view stays
        }
        follow.n = 0;
        const smooth = (x) => x * x * (3 - 2 * x), near = (o, k, to, dt, rate) => { const d = to - o[k]; if (Math.abs(d) < 0.002) { const c = o[k] !== to; o[k] = to; return c; } o[k] += d * (1 - Math.exp(-dt * rate)); return true; };
        const M = { bay: 1, power: 0, beam: 0, petrol: 0, motor: 0, back: 0, show: 0 }; let movedAt = -1e9;
        /** what moves the car now: 'electric', 'petrol', 'both', 'back' (braking charges the battery), 'rest'; '' when the car does not say */
        const energy = () => { if (!v.driving || (v.rpm === null && v.power === null)) return ''; if (v.power !== null && v.power < 0) return 'back'; const m = v.power === null ? !v.engine && v.speed > 0 : v.power > 0; return v.engine ? (m ? 'both' : 'petrol') : m ? 'electric' : 'rest'; }; let run = 0;
        /* how much of one processor core drawing may take, so the map, music and the rest of iDrive keep theirs: the setting "Processor use".
         * frame: ms between frames at least; share: after each frame a pause, so that drawing is this part of the time. */
        const USE = { low: { name: 'Low', frame: 50, share: 0.35 }, medium: { name: 'Medium', frame: 32, share: 0.9 }, high: { name: 'High', frame: 24, share: 0.95 } };
        const use = () => USE[settings.get('processor')] || USE.medium, load = { next: 0, at: 0, cpu: 0, n: 0, kind: '', use: null, took: 0, seen: {} };
        const closed = () => Object.keys(now_).every((k) => now_[k] === 0), due = () => Object.keys(now_).filter((k) => now_[k] !== (v.parts[k] || 0));
        /** moves everything on by dt seconds: the car turns or its view fades to the next, then doors and windows move. true when something moved */
        function advance(dt) {
            const t = mono(); let c = '', r = false;
            if (settleAt && t > settleAt && !drag) look(nearest(goal.yaw));
            const off = goal.drive !== cam.drive || (!goal.drive && cam.yaw !== goal.yaw), closing = !opened().length && !closed();      // (first shut, then turn)
            if (fade) {
                c = 'turning'; const f = (t - fade.at) / FADE; if (f >= 1 && !fade.back) { cam.drive = goal.drive; cam.yaw = goal.yaw; fade = { at: t, back: true }; } else if (f >= 1) fade = null;
            } else if (off && !closing) {
                c = 'turning'; if (closed()) {      // the car turns to where the driving view looks from and glides into it, and back the same way; (never slower than the pictures change)
                    if (cam.drive) { cam.drive = false; cam.yaw = DRIVE[0]; glide = 1; goal.yaw = cam.yaw + wrap180(goal.yaw - cam.yaw); } if (goal.drive) goal.yaw = cam.yaw + wrap180(DRIVE[0] - cam.yaw);
                    if (goal.drive && cam.yaw === goal.yaw) { glide = Math.min(1, glide + dt / 0.34); if (glide === 1) { cam.drive = true; glide = 0; } } else if (glide > 0) glide = Math.max(0, glide - dt / 0.34); else {
                    const d = goal.yaw - cam.yaw, go = drag || t - hand < 300 ? Math.abs(d) * (1 - Math.exp(-dt * 30)) : Math.min(Math.max(Math.abs(d) * (1 - Math.exp(-dt * 5)), dt * 45), dt * 260); cam.yaw += Math.sign(d) * Math.min(Math.abs(d), go); if (Math.abs(cam.yaw - goal.yaw) < STEP / 2) cam.yaw = goal.yaw; }
                } else fade = { at: t, back: false };
            }
            const todo = !c && (!drag || closing) ? due() : []; if (!todo.length) ahead.going = false; else {
                c = 'doors'; if (ahead(todo)) { ahead.going = true; todo.forEach((k) => {
                    const d = k[0] === 'w' ? k.slice(1) : '', to = v.parts[k] || 0; if (d && now_[d] > 0 && now_[d] < 1) return;      // (a pane slides in a door that stands still)
                    now_[k] = now_[k] < to ? Math.min(to, now_[k] + dt / 0.9) : Math.max(to, now_[k] - dt / 0.75);
                }); }
            }
            { const bay = cam.drive ? 0 : 1 - smooth(glide); if (bay !== M.bay) { M.bay = bay; r = true; } }      // the bay's outline belongs to the parked views, the road lines to the driving view
            r = near(M, 'power', rolling() && v.power !== null ? v.power / 100 : 0, dt, 6) || r;
            r = near(M, 'beam', v.lamps && v.lamps.high ? 1 : v.lamps && v.lamps.head ? 0.6 : 0, dt, 8) || r;
            if (rolling() && v.speed) { const way = v.speed * 0.447 * dt * 0.35 * (v.back ? -1 : 1); road = (road + way + 300) % 300; wheel = (wheel - way / 0.34 * 180 / Math.PI) % 360; if (!picture.fast) r = true; spin = true; } else spin = false;
            // the energy diagram is there while the car moves, and 3 seconds longer, so that it does not come and go in slow traffic
            { const moves = v.driving && v.kmh !== null && v.kmh >= 2, stay = v.driving && !moves && t - movedAt < 3000; if (moves) movedAt = t; if (!v.driving) movedAt = -1e9; r = near(M, 'show', moves || stay ? 1 : 0, dt, 6) || stay || r; }
            { const e = energy(); r = near(M, 'petrol', e === 'petrol' || e === 'both' ? 1 : 0, dt, 5) || r; r = near(M, 'motor', e === 'electric' || e === 'both' ? 1 : 0, dt, 5) || r; r = near(M, 'back', e === 'back' ? 1 : 0, dt, 5) || r;
              if (e && e !== 'rest' && M.show && rolling() && use() !== USE.low) { run = (run + dt * (0.35 + 0.5 * Math.min(1, Math.abs(v.power || 30) / 60))) % 1000; r = true; } }      // (the light moves with the driving animation; on Low it stands still)
            shifting = c; return !!c || r;
        }

        /* ---- which pictures make up the car now, from the floor up ---- */
        const lookNow = () => (v.night ? 'night' : 'day'), frameOf = (x) => Math.round(Math.max(0, Math.min(1, x)) * (FRAMES - 1));
        let broken = !pics, cur = null, quiet = 0, tidyMs = 0, shown = 0;
        /** has the pictures this movement needs read from the disk; true when they are here (after half a second it starts anyway) */
        function ahead(todo) {
            const W = viewOf(cam), K = lookNow(), key = K + W + todo.map((k) => k + (v.parts[k] || 0)).join();
            if (ahead.key !== key) {
                ahead.key = key; ahead.at = mono(); const n = [W + '_body', W + '_floor']; NEAR[W].concat(FAR[W], LID[W]).forEach((p) => n.push(W + '_' + p + '_0', W + '_w' + p + '_0'));
                todo.forEach((k) => { const d = k.slice(1); if (k[0] === 'w') for (let i = 1; i < SLIDE; i++) n.push(W + '_s' + (now_[d] > 0 ? 'o' : 'c') + d + '_' + i); else for (let i = 1; i < FRAMES; i++) n.push(W + '_' + k + '_' + i, W + '_w' + k + '_' + i, W + '_floor_' + k + '_' + i); }); pics.want(K, n);
            }
            return ahead.going || pics.idle() || mono() - ahead.at > 500;
        }
        function door(a, W, d) {
            const i = frameOf(now_[d]), w = now_['w' + d]; a.push(W + '_' + d + '_' + i); if (w === undefined) return; const j = Math.round(w * SLIDE);
            if (i > 0 && i < FRAMES - 1) { if (w < 0.5) a.push(W + '_w' + d + '_' + i); } else if (j === 0) a.push(W + '_w' + d + '_' + i); else if (j < SLIDE) a.push(W + '_s' + (i ? 'o' : 'c') + d + '_' + j);
        }
        /** lamps that are not as in the pictures (by night these have the low beam and tail lamps on) */
        function lamps(W, t) {
            const L = v.lamps || {}, k = L.high ? 1 : L.head ? 0.5 : 0, n = v.night, blink = Math.floor(t / 400) % 2 === 0, a = [], lid = [], on = (s) => blink && (L.turn === (s === 'l' ? 'left' : 'right') || L.turn === 'both');
            if (W[0] === 'F') { ['l', 'r'].forEach((s) => { const key = (on(s) ? 'a' : '') + 'w' + k; if (key !== (n ? 'w0.5' : 'w0')) a.push(W + '_lamp_' + s + '_' + key); }); return { a, lid }; }      // (from the front no tail lamps, from behind no headlights)
            const tail = 'b' + (L.brake === true ? 1 : 0) + 't' + (k > 0 ? 1 : 0); if (tail !== (n ? 'b0t1' : 'b0t0')) { a.push(W + '_tail_' + tail); if (!now_.boot) lid.push(W + '_lid_' + tail); }
            ['l', 'r'].forEach((s) => { if (on(s)) { a.push(W + '_rind_' + s); if (!now_.boot) lid.push(W + '_rindlid_' + s); } }); return { a, lid };      // (the boot lid carries half of each lamp)
        }
        /** puts the list of pictures together; true when it is another one than before */
        function picture(t) {
            if (broken) return false; const W = viewOf(cam), K = lookNow(), a = [], rest = cam.drive || !glide && YAW[W] === ((cam.yaw % 360) + 360) % 360, L = rest ? lamps(W, t) : { a: [], lid: [] };
            picture.spun = cam.drive && (spin || picture.spun); // (a wheel looks the same every fifth of a turn; fast, all angles are one blurred picture, which does not flicker)
            picture.fast = v.speed !== null && v.speed > (picture.fast ? 11 : 14); const turning = picture.spun ? ['fl', 'rl'].map((k) => 'DR_wheel_' + k + '_' + (spin && picture.fast ? 'fast' : ((Math.round(wheel / WHEEL) % 18) + 18) % 18)) : [];      // (a wheel looks the same every fifth of a turn)
            const top = []; if (closed()) {
                if (glide) { const D = lamps('DR', t); top.push('DR_floor', 'DR_full', ...D.a, ...D.lid); }
                if (cam.drive) a.push('DR_floor', 'DR_full'); else {
                    const i = ((Math.round((cam.yaw - 122) / STEP) % TURN) + TURN) % TURN; a.push('turnf_' + i, 'turn_' + i);
                    if (shifting === 'turning' && !fade && !glide) { const s = goal.yaw > cam.yaw ? 1 : -1, n = []; for (let d = 1; d < 9; d++) { const j = (i + d * s + TURN) % TURN; n.push('turn_' + j, 'turnf_' + j); } pics.want(K, n); }
                }
                a.push(...turning, ...L.a, ...L.lid);
            } else {
                a.push(W + '_floor'); DOORS.forEach((d) => { const i = frameOf(now_[d]); if (i) a.push(W + '_floor_' + d + '_' + (i - 1 + i % 2)); });
                FAR[W].forEach((d) => door(a, W, d)); a.push(W + '_body', ...turning, ...L.a); door(a, W, LID[W]); NEAR[W].forEach((d) => { door(a, W, d); if (d === 'boot') a.push(...L.lid); });
            }
            const key = K + a.join() + '|' + top.join() + glide.toFixed(3); if (cur && cur.key === key) return false; cur = { key, list: a.map((n) => pics.get(K, n)).filter(Boolean), top: top.map((n) => pics.get(K, n)).filter(Boolean), g: glide ? smooth(glide) : 0, place: cam.drive + ',' + cam.yaw.toFixed(1) + ',' + glide.toFixed(3) }; quiet = t; shown++; return true;
        }
        const place = () => { const g = smooth(glide), P0 = [cam.yaw, 17, 10.6, 1, 1056, 404]; car.view(...(cam.drive ? DRIVE : glide ? P0.map((x, i) => (i ? x + (DRIVE[i] - x) * g : x)) : P0)); car.open = now_; };
        /* pictures on their way to the renderer leave much behind that Node clears up late, and memory is shared by all apps: cleared
         * once when things come to rest, where the moment it takes is not seen */
        let sweep = null; try { require('v8').setFlagsFromString('--expose_gc'); sweep = require('vm').runInNewContext('gc'); } catch (e) { sweep = null; }
        let tidied = 0;
        function tidy(t) { if (typeof sweep !== 'function' || shown - tidied < 8 || shifting || spin || t - quiet < 1500 || !pics.idle()) return; tidied = shown; const t0 = mono(); guard('tidy', () => sweep()); tidyMs = mono() - t0; }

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
        function strip(y0, y1, c) { const n = 8; for (let i = 0; i < n; i++) { const a = y0 + (y1 - y0) * i / n, b = y0 + (y1 - y0) * (i + 1) / n; sr.quad([P(-0.83, a), P(0.83, a), P(0.83, b), P(-0.83, b)], mix(c, (0.85 - 0.6 * (i + 0.5) / n) * (1 - M.bay))); } }
        /** a shape without dents, cut into strips straight across: far quicker than sr.fill() alone */
        const round = (pts, c) => { if (pts.length % 2) pts.push(pts[pts.length - 1]); sr.fill(pts, c, true); };
        /** the headlamps' light on the ground: rounded shapes one in another, so it fades softly outwards and ahead */
        function beams(C) {
            const from = 2.3, far = (7 - 5.1 * M.bay) * (0.7 + 0.5 * M.beam), n = 14, c = '#ffffff', a = (v.night ? 0.024 : 0.06) * Math.min(1, M.beam + 0.3);
            [-0.68, 0.68].forEach((x) => { for (let i = 1; i <= n; i++) {
                const k = i / n, len = far * k, wide = 0.1 + far * 0.27 * k * k, pts = [P(x - 0.05 - 0.13 * k, from), P(x + 0.05 + 0.13 * k, from)];
                for (let j = 0; j <= 12; j++) { const t = j / 12 * Math.PI; pts.push(P(x * (1 + 0.2 * k) + Math.cos(t) * wide, from + len * (0.72 + 0.28 * Math.sin(t)))); }
                if (pts.every((p) => p[0] > -1500 && p[0] < 3000 && p[1] > -300 && p[1] < 1500)) round(pts, mix(c, a));
            } });
        }
        /** the square lights up beside what is open: [side, from, to] in metres along it, from the tail's middle to the nose's */
        const ALONG = reach[reach.length - 1], Y_ = (y) => reach[7] + (y + 2.58), PLACE = { fl: [[-1, Y_(-0.42), Y_(0.78)]], fr: [[1, Y_(-0.42), Y_(0.78)]], rl: [[-1, Y_(-1.55), Y_(-0.5)]], rr: [[1, Y_(-1.55), Y_(-0.5)]], boot: [[-1, 0, 1.25], [1, 0, 1.25]], bonnet: [[-1, ALONG - 1.25, ALONG], [1, ALONG - 1.25, ALONG]] };
        const spot = (d) => { let i = 1; while (i < ring.length - 1 && reach[i] < d) i++; const a = ring[i - 1], b = ring[i], l = reach[i] - reach[i - 1], k = (d - reach[i - 1]) / l; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, (b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
        function openSides(C) {
            Object.keys(PLACE).forEach((k) => {
                const w = now_['w' + k] || 0, on = Math.max(now_[k], w); if (on < 0.01) return; const a = Math.max(now_[k], 0.55 * w) * M.bay;      // (only a window: softer)
                PLACE[k].forEach(([side, from, to]) => {
                    // it grows out of its middle as the part opens; for the bonnet and the boot that is the middle of the car
                    const lid = k === 'boot' || k === 'bonnet', g = 0.25 + 0.75 * on, mid = k === 'boot' ? from : k === 'bonnet' ? to : (from + to) / 2, d0 = mid + (from - mid) * g, d1 = mid + (to - mid) * g, n = 16;
                    [[0.15, 0.16], [0.085, 0.24], [0.042, 1]].forEach(([half, strong]) => { for (let i = 0; i < n; i++) {
                        const p = spot(d0 + (d1 - d0) * i / n), q = spot(d0 + (d1 - d0) * (i + 1) / n), u = (i + 0.5) / n, end = lid ? (k === 'boot' ? 1 - u : u) : Math.min(u, 1 - u) * 2, e = (o, m) => P((o[0] + o[2] * m) * side, o[1] + o[3] * m);
                        sr.quad([e(p, half), e(q, half), e(q, -half), e(p, -half)], mix(C.warn, a * strong * Math.min(1, end * 3.5)));
                    } });
                });
            });
        }
        function ground(C) {
            if (M.beam > 0.02) guard('beams', () => beams(C));
            if (M.bay > 0.02) { [1, -1].forEach((s) => line(s, 1, mix(C.ink, 0.26 * M.bay))); }
        }
        /** a line on both sides, fading with the distance and where there is text */
        function lines(C) {
            const clear = (q) => Math.max(0, Math.min(1, (q[0] + pl.x - 430) / 380)) * Math.max(0, Math.min(1, (Math.hypot(q[0] + pl.x - 1760, q[1] + pl.y - 170) - 190) / 230));
            [-1.9, 1.9].forEach((x) => { for (let y = -9.5; y < 26; y += y < 8 ? 0.5 : 1) { const e = y + (y < 8 ? 0.5 : 1), far = Math.max(0, 1 - Math.abs((y + e) / 2 - 1) / 21), q = [P(x - 0.045, y), P(x + 0.045, y), P(x + 0.045, e), P(x - 0.045, e)], a = Math.pow(far, 1.4) * 0.5 * (1 - M.bay) * clear(q[0]); if (a > 0.006 && q.every((p) => p[0] > -2000 && p[0] < 4000 && p[1] > 60 && p[1] < 3000)) sr.quad(q, mix(C.ink, a)); } });
        }
        function lanes(C) {
            if (M.bay < 0.98) {
                layer('lines', [pl.w, cur.place, v.night, M.bay.toFixed(2)].join(), () => lines(C));
                if (M.power > 0.01) strip(2.55, 2.55 + M.power * 3, C.gauge); else if (M.power < -0.01) strip(-2.6, -2.6 + M.power * 3, C.regen);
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
            if (v.shown && !v.driving) {
                let x = X; const m = v.shown[0], bar = (c) => { sr.quad([[x + 14, 510], [x + 24, 510], [x + 10, 560], [x, 560]], c); x += 15; };
                if (m === 'S') bar(C.m[2]); if (m === 'M') C.m.forEach(bar); if (m === 'S' || m === 'M') x += 24;
                x += text(m, x, 564, 68, C.ink, { font: m === 'S' || m === 'M' ? 'bold' : 'label' }); if (v.shown[1]) text(v.shown[1], x + 4, 564, 68, C.ink);
            }
            const f = [[val(v.charge), '%', 'Charge', v.charge !== null && v.charge < 15 ? C.warn : C.ink], [val(v.range === null ? null : v.range * 1.609344), 'km', 'Petrol range', C.ink]];      // (statusRangeTankStatus: the range that comes with the tank's level)
            if (v.driving && v.cold) f.push([val(v.oil), '°C', 'Oil', C.warn]);
            let x = X; f.forEach((q) => { const w = text(q[0], x, 640, 46, q[3]); let e = w; if (q[0] !== '--') e += 6 + text(q[1], x + w + 6, 640, 25, C.soft); x += Math.max(e, text(q[2], x, 674, 24, C.soft)) + 40; }); return x;
        }
        const speedKey = () => (v.driving ? [v.kmh, v.limit && [v.limit.n, v.limit.mph, v.limit.sure].join(), v.shown, item().join()].join('|') : '');
        /** clearly above the limit (4 km/h or more, until it is under 2 again), and only when the car is sure of the sign */
        /** the power: horsepower in steps of 5, so it stays readable, and what it comes from; braking, how much comes back */
        const item = () => {
            const e = v.rpm === null ? '' : v.engine ? 'Engine on' : 'Electric'; if (v.power !== null && v.power < 0) return [String(Math.round(-v.power)), '%', 'Regen', 'regen'];
            if (v.hp !== null && (v.hpOf === 'all' || v.engine || v.power === null)) return [String(Math.round(v.hp / 5) * 5), 'hp', v.hpOf === 'engine' ? 'Engine' : e || 'Power', e === 'Electric' ? 'gauge' : 'ink'];
            return [val(v.power), '%', v.engine ? 'Electric, engine on' : 'Electric power', v.power > 0 ? 'gauge' : 'ink'];
        };
        /** the car from above, small: battery, motor and engine, and the energy as streaks of light between them */
        const SAY = { electric: 'On electricity', petrol: 'On petrol', both: 'Engine and motor', back: 'Energy coming back', rest: 'Coasting' };
        function diagram(C, top) {
            const flat = DIAGRAM === 2, e = energy(), o = pics && pics.get(lookNow(), flat ? 'mini2' : 'mini'); if (!e || !o || !M.show) return; const s = flat ? 52 : 46, X = pl.w - 48 - (flat ? 260 : 99), Y = top;
            const at = flat ? (x, y) => [X + 124.625 - s * y, Y + 56.0 - s * x] : (x, y) => [X + 49.5 + s * x, Y + 109.75 - s * y], box = (x0, y0, x1, y1, r, c) => { const p = at(x0, y0), q = at(x1, y1); sr.roundRect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), r, c); };
            const el = Math.max(M.motor, M.back), any = Math.max(el, M.petrol), volt = M.back > 0.5 ? C.regen : C.gauge, drive = M.back > 0.5 ? C.regen : M.petrol > 0.5 ? C.petrol : C.gauge, lit = (c, a, lo, hi) => mix(a > 0.05 ? c : C.ink, lo + (hi - lo) * a);
            sr.alpha(0.55 * M.show); sr.picture(o.p, X + o.box.x, Y + o.box.y, o.box.w, o.box.h, 0); sr.alpha(M.show);
            const LEFT = [[-0.32, -0.30], [-0.32, 0.12], [-0.05, 0.50]], RIGHT = LEFT.map((q) => [-q[0], q[1]]), ENG = [[0, 1.16], [0, 0.90]], SHAFT = [[0, 0.46], [0, -1.36]], AXLE = [-1, 1].map((k) => [[0.10 * k, -1.486], [0.69 * k, -1.486]]);
            const wire = (w, c, a) => { for (let i = 1; i < w.length; i++) { const p = at(...w[i - 1]), q = at(...w[i]); sr.line(p[0], p[1], q[0], q[1], 2, lit(c, a, 0.16, 0.34)); } };
            [LEFT, RIGHT].forEach((w) => wire(w, volt, el)); wire(ENG, C.petrol, M.petrol); [SHAFT, ...AXLE].forEach((w) => wire(w, drive, any));
            // the battery in two halves beside the shaft, as full as it is; motor; engine with its four cylinders; the rear wheels that it all ends in
            const rows = 4, full = v.charge === null ? rows : v.charge / 100 * rows; for (let i = 0; i < rows; i++) { const y = -0.98 + i * 0.17, on = full > i + 0.25 || (i === 0 && full > 0); [-1, 1].forEach((k) => box(0.11 * k, y, 0.55 * k, y + 0.13, 2, on ? lit(volt, el, 0.5, 0.95) : mix(C.ink, 0.14))); }
            { const p = at(0, 0.68), r = 0.19 * s; if (el > 0.05) sr.arc(p[0], p[1], 0, r * 1.5, 0, 360, mix(volt, 0.22 * el)); sr.arc(p[0], p[1], 0, r, 0, 360, lit(volt, el, 0.42, 0.95)); sr.arc(p[0], p[1], 0, r * 0.4, 0, 360, C.back); }
            box(-0.21, 1.18, 0.21, 1.90, 3, lit(C.petrol, M.petrol, 0.36, 0.95)); for (let i = 0; i < 4; i++) { const p = at(0, 1.30 + i * 0.16); sr.arc(p[0], p[1], 0, 0.058 * s, 0, 360, C.back); } box(-0.11, -1.57, 0.11, -1.40, 2, lit(drive, any, 0.36, 0.9));
            [-1, 1].forEach((k) => box(0.70 * k, -1.81, 0.90 * k, -1.16, 3, lit(drive, any, 0.30, 0.9)));
            // a streak: bright at its head, fading behind it
            const streak = (w, c, a, way, gap, lag) => {
                if (a < 0.05) return; const len = [0]; for (let i = 1; i < w.length; i++) len.push(len[i - 1] + Math.hypot(w[i][0] - w[i - 1][0], w[i][1] - w[i - 1][1])); const all = len[len.length - 1], point = (d) => { const u = Math.max(0, Math.min(all, way < 0 ? all - d : d)); let i = 1; while (i < len.length - 1 && len[i] < u) i++; const f = (u - len[i - 1]) / (len[i] - len[i - 1]); return at(w[i - 1][0] + (w[i][0] - w[i - 1][0]) * f, w[i - 1][1] + (w[i][1] - w[i - 1][1]) * f); };
                for (let h = ((run - lag) % gap + gap) % gap; h < all + 0.5; h += gap) for (let j = 0; j < 7; j++) { const d1 = h - j * 0.07, d0 = d1 - 0.075; if (d1 <= 0 || d0 >= all) continue; const p = point(Math.max(0, d0)), q = point(Math.min(all, d1)); sr.line(p[0], p[1], q[0], q[1], 3.4 - j * 0.3, mix(j === 0 && v.night ? '#ffffff' : c, a * (1 - j / 7))); }
            };
            const back = M.back > 0.5, way = back ? -1 : 1, G = 1.15; [LEFT, RIGHT].forEach((w) => streak(w, volt, el, way, G, back ? 0.2 : 0)); streak(ENG, C.petrol, M.petrol, 1, G, 0.5); streak(SHAFT, drive, any, way, G, 0); AXLE.forEach((w) => streak(w, drive, any, way, G, 0.6));
            const c = e === 'rest' ? C.soft : e === 'back' ? C.regen : e === 'electric' ? C.gauge : C.petrol; if (flat) text(SAY[e], X + 130, Y + 144, 24, c, { align: 'center' }); else wrap(SAY[e], 28, 190, 'label').forEach((l, i, q) => text(l, X - 26, Y + 124 + (i - (q.length - 1) / 2) * 34, 28, c, { align: 'right' }));
            sr.alpha(1);
        }
        /** driving: the speed, large; the limit as its sign, paler when the car is not sure of it; the gear */
        function speed(C, px) {
            if (!v.driving) return; { const q = item(), w = text(q[0], px, 640, 46, C[q[3]]); if (q[0] !== '--') text(q[1], px + w + 6, 640, 25, C.soft); text(q[2], px, 674, 24, C.soft); } // every digit as wide as the widest: what stands beside them only moves when there is a digit more or less
            const X = 120, cell = Math.max(...'0123456789'.split('').map((d) => sr.textWidth(d, 168, { font: 'light', literal: true }))), s = v.kmh === null ? '' : String(Math.min(999, v.kmh)), w = cell * s.length;
            s.split('').forEach((d, i) => text(d, X + (i + 0.5) * cell, 545, 168, C.ink, { font: 'light', align: 'center' })); if (s) text('km/h', X + w + 12, 545, 28, C.soft);
            if (v.limit) { const x = X + w + 52, y = 462, q = String(v.limit.n), a = v.limit.sure ? 1 : 0.45; sr.arc(x, y, 0, 38, 0, 360, mix('#ffffff', a)); sr.arc(x, y, 29, 37, 0, 360, mix('#d3202c', a)); text(q, x, y + (q.length > 2 ? 10 : 12), q.length > 2 ? 28 : 34, mix('#14212e', v.limit.sure ? 1 : 0.7), { align: 'center', font: 'bold' }); if (v.limit.mph) text('mph', x + 46, y + 9, 22, C.soft); }
            // the gear beside the sign, with its stripes before it; its place is the same with or without a limit
            if (!v.shown) return; const m = v.shown[0], sport = m === 'S' || m === 'M', n = v.shown.slice(1); let x = X + Math.max(w, cell) + 52 + 38 + 40 + (v.limit && v.limit.mph ? 46 : 0);
            (m === 'S' ? [C.m[2]] : m === 'M' ? C.m : []).forEach((c) => { sr.quad([[x + 11, 502], [x + 19, 502], [x + 8, 543], [x, 543]], c); x += 13; }); if (sport) x += 16;
            x += text(m, x, 545, 54, C.ink, { font: sport ? 'bold' : 'label' }); if (n) text(n, x + 4, 545, 54, C.ink);
        }
        function right(C, away) {
            const R = pl.w - 48, top = [v.locked === null ? '' : v.locked ? 'Locked' : 'Unlocked', v.outside === null ? '' : Math.round(v.outside) + ' °C outside' + (v.outside <= 3 ? ', ice possible' : '')].filter(Boolean);
            let y = 138; if (top.length) text(top.join('    '), R, y, 26, C.soft, { align: 'right' }); if (away) return;
            const rows = (v.driving ? [['This drive', v.trip.mi === null ? null : v.trip.mi * 1.609344, 'km', (x) => x.toFixed(x < 100 ? 1 : 0)], ['Time', v.trip.min, 'min'], ['On electric', v.trip.ev, '%'], ['Average', v.trip.mpg ? 235.215 / v.trip.mpg : null, 'L/100 km', (x) => x.toFixed(1)]] : [['Fuel', v.fuel, 'L'], ['12 V battery', v.v12, '%'], ['Cabin', v.cabin, '°C']]).filter((r) => r[1] !== null);
            y = 150; rows.forEach((r) => { y += 54; text(r[0], R - 320, y, 26, C.soft); const w = text(r[2], R, y, 22, C.soft, { align: 'right' }); text(val(r[1], r[3]), R - w - 6, y, 30, C.ink, { align: 'right' }); }); return y;
        }
        function labels(C) {
            const pts = []; [-0.95, 0.95].forEach((x) => [-2.5, 2.4].forEach((y) => [0.05, 1.45].forEach((z) => pts.push(P(x, y, z))))); DOORS.forEach((k) => { if (now_[k] > 0) { const s = k[1] === 'l' ? -0.95 : 0.95, q = car.project(k, [s, k[0] === 'f' ? -0.35 : -1.4, 0.8]); if (q) pts.push([q[0] - pl.x, q[1] - pl.y]); } }); const L = Math.min(...pts.map((p) => p[0])), R = Math.max(...pts.map((p) => p[0])), T = Math.min(...pts.map((p) => p[1])), mid = P(0, 0, 0.7)[0];
            const up = (k) => v.parts[k] > 0 && now_[k] > 0.35, all = []; DOORS.forEach((k) => { const d = up(k), w = up('w' + k); if (d || w) all.push([d ? k : 'w' + k, d && w ? NAMES[k].replace(' door', '') + ' + window' : d ? NAMES[k] : NAMES['w' + k]]); }); ['bonnet', 'boot'].forEach((k) => { if (up(k)) all.push([k, NAMES[k]]); });
            const side = { l: [], r: [] }, above = []; let far = 0;
            all.forEach(([k, s]) => { const q = car.project(AT[k][0], AT[k][1]); if (!q) return; const x = q[0] - pl.x, y = q[1] - pl.y; side[x < mid ? 'l' : 'r'].push({ s, x, y, w: sr.textWidth(s, 25, { font: 'label', literal: true }) }); });
            const put = (m, x, y, ax, ay) => { [[5, mix(C.ring, 0.45)], [1.6, mix(C.ink, 0.75)]].forEach((q) => sr.line(ax, ay, m.x, m.y, q[0], q[1])); sr.arc(m.x, m.y, 0, 7.5, 0, 360, C.ink); sr.arc(m.x, m.y, 0, 5.2, 0, 360, C.ring); text(m.s, x, y, 25, C.ink); far = Math.max(far, x + m.w); };
            ['l', 'r'].forEach((q) => {
                const a = side[q].sort((m, n) => m.y - n.y); if (!a.length) return; const wide = Math.max(...a.map((m) => m.w)), x = q === 'l' ? Math.min(L, ...a.map((m) => m.x)) - 34 : Math.max(R, ...a.map((m) => m.x)) + 34;
                if (a.length === 1 && (q === 'l' ? x - wide < 620 : x + wide > 1530)) { const m = a[0], y = Math.max(150, Math.min(T - 34, m.y - 64)); let lx = Math.min(1530 - m.w, Math.max(620, m.x - m.w / 2)); above.forEach((o) => { if (lx < o[1] + 24 && o[0] < lx + m.w + 24) lx = m.x > (o[0] + o[1]) / 2 ? o[1] + 24 : o[0] - 24 - m.w; }); above.push([lx, lx + m.w]); put(m, lx, y, Math.min(lx + m.w - 8, Math.max(lx + 8, m.x)), y + 12); return; }
                const at = q === 'l' ? Math.max(540 + wide, x) : Math.min(pl.w - 48 - wide, x); let y = 176; a.forEach((m) => { m.ly = Math.max(y, m.y - 54); y = m.ly + 46; }); const over = y - 46 - 560; if (over > 0) a.forEach((m, i) => { m.ly = Math.max(176 + i * 46, m.ly - over); });
                a.forEach((m) => put(m, q === 'l' ? at - m.w : at, m.ly, at + (q === 'l' ? 10 : -10), m.ly - 9));
            });
            return far > 1550 || R > 1560;
        }
        function controls(C) {
            hits.length = 0; knobBar = null; const R = pl.w - 48;
            if (v.driving || broken) return; const at = !drag && !settleAt && !goal.drive ? viewOf(goal) : ''; let x = R; Object.keys(VIEWS).reverse().forEach((n) => { const tw = sr.textWidth(n, 26, { font: 'label', literal: true }); text(n, x, 656, 26, VIEWS[n] === at ? C.ink : C.soft, { align: 'right' }); if (VIEWS[n] === at) sr.fillRect(x - tw - 10, 678, tw + 20, 4, C.ink); hits.push([x - tw - 22, 600, tw + 44, 96, () => { hand = mono() - 400; look(VIEWS[n]); changed = true; }, 'view-' + n, [x - tw - 12, 622, tw + 24, 48]]); x -= tw + 42; });
            knobBar = [R - 150, 690, 150, 4];
            if (mono() - knobAt < 4000) text('Knob turns the car. Push it up or down to leave.', R, 604, 22, C.soft, { align: 'right' });
        }
        const pct = (x) => (x === null ? '--' : x.toFixed(0) + ' %');
        function debug(cv, C) {
            cv.text('Version ' + ctx.spec.version + (broken ? '   no pictures' : '   pictures: ' + (pics.sent ? (pics.ms / pics.sent).toFixed(0) : '--') + ' ms each, ' + pics.sent + ' sent, ' + (pics.bytes / 1048576).toFixed(1) + ' MB kept') + '; ' + Math.round(process.memoryUsage().rss / 1048576) + ' MB in all, tidy ' + tidyMs.toFixed(0) + ' ms; frame ' + load.took.toFixed(0) + ' ms', 24, 62, 17, C.text, { font: 'bold', literal: true });
            // the three levels side by side: what each really did; a tap chooses one
            Object.keys(USE).forEach((k, i) => { const U = USE[k], x = 24 + i * 518, on = use() === U, L = load.seen[U.name] || {}, say = (q) => (L[q] ? Math.round(L[q].fps) + ' fps, ' + Math.round(L[q].cpu) + ' %' : '--');
                cv.roundRect(x, 74, 506, 54, 8, on ? G.withAlpha(C.accent, 0.35) : G.withAlpha(C.text, 0.08)); cv.text('Processor use: ' + U.name, x + 12, 95, 18, C.text, { font: 'bold', literal: true });
                cv.text('Turning ' + say('turning') + '   Doors ' + say('doors') + '   Driving ' + say('driving') + '   Still ' + (L.still ? Math.round(L.still.cpu) + ' %' : '--'), x + 12, 118, 14, C.text, { font: 'label', literal: true }); cv.target(x, 74, 506, 54, () => { if (settings.set) settings.set('processor', k, 'user'); else settings.values.processor = k; changed = true; }, 'use-' + k, 8); });
            Object.keys(input.raw).forEach((f, i) => { const r = input.raw[f], x = Math.floor(i / 23) * 800 + 24, yy = 146 + (i % 23) * 16; cv.text(f.slice(0, 34), x, yy, 15, r.s ? C.text : C.dim, { font: 'bold', literal: true }); cv.text((r.s || (!r.w ? '--' : r.w.error ? 'cannot be asked' : r.w.available ? '-- (the car has it, but sends nothing)' : '-- (the car does not offer it now)')).slice(0, 74), x + 262, yy, 13, C.dim, { font: 'label', literal: true }); });
            problems.slice(-2).forEach((e, i) => cv.text(e.slice(0, 160), 24, 506 + i * 17, 14, C.warn, { font: 'label', literal: true }));
        }

        /** what came of the signals the app does not use yet; a tap on one shows all of it */
        function signals(cv, C) {
            const L = more ? more.list : []; if (open_ >= 0 && L[open_]) {
                const r = L[open_]; cv.text(r.name, 24, 84, 22, C.text, { font: 'bold', literal: true }); cv.text(r.n ? r.n + ' times' + (r.secret ? '. It holds a place, so it is not shown.' : '') : r.state, 24, 112, 17, C.dim, { font: 'label', literal: true });
                if (!r.secret) r.parts().slice(0, 57).forEach((q, i) => cv.text(q.slice(0, 62), 24 + Math.floor(i / 19) * 524, 142 + (i % 19) * 19.5, 15, C.text, { font: 'label', literal: true })); cv.target(0, 60, 1600, 460, () => { open_ = -1; changed = true; }, 'signals-back', 4); return;
            }
            cv.text('What the car sent since the app started: ' + L.filter((r) => r.n).length + ' of ' + L.length + '. Tap one to see all of it.', 24, 66, 17, C.text, { font: 'bold', literal: true });
            L.forEach((r, i) => { const x = Math.floor(i / 18) * 800 + 24, y = 96 + (i % 18) * 23.4; cv.text(r.name.slice(0, 36), x, y, 15, r.n ? C.text : C.dim, { font: 'bold', literal: true }); cv.text(r.line().slice(0, 78), x + 272, y, 13, r.n ? C.text : C.dim, { font: 'label', literal: true }); cv.target(x - 8, y - 16, 784, 23, () => { open_ = i; changed = true; }, 'signal-' + i, 4); });
        }

        /* ---- the iDrive knob: the header's tabs, the views, then the car itself, which it turns (only parked) ---- */
        let knobBar = null, knobAt = -1e9;
        /** the next view round the car; by the knob, with all closed, a free turn that settles at the nearest one */
        const step_ = (way) => { const k = Object.keys(YAW), i = k.indexOf(goal.drive ? 'FR' : viewOf(goal)); hand = mono() - 400; look(k[(i + way + 4) % 4]); changed = true; };
        let stepped = -1e9; const turn = (deg) => { if (!deg) return; if (!closed() || cam.drive) { if (mono() - stepped > 450) { stepped = mono(); step_(deg > 0 ? 1 : -1); } return; } goal.yaw = grid(goal.yaw + deg); if (Math.abs(deg) < 1) goal.yaw = grid(goal.yaw + Math.sign(deg) * STEP); hand = mono(); settleAt = hand + 900; changed = true; };
        if (ctx.onScroll) ctx.onScroll((dy) => guard('knob', () => { if (page !== 0 || v.driving || broken || !knobBar || !isFinite(dy)) return false; knobAt = mono(); turn(dy / 70 * 15); setTimeout(() => { changed = true; }, 4100); return true; }) === true);
        function places(cv) {
            const k = pl.scale, L = (b) => ({ x: (b[0] - pl.ox) / k, y: (b[1] - pl.oy) / k, w: b[2] / k, h: b[3] / k });
            hits.forEach((h) => { if (!h[5]) return; const r = L(h[6]); cv.target(r.x, r.y, r.w, r.h, h[4], h[5], 8); }); cv.scroll = knobBar ? { y: 2000, bar: L(knobBar) } : false;
        }

        /* ---- touch: turn the car (only parked), press the buttons ---- */
        if (ctx.onTouch) ctx.onTouch((phase, lx, ly) => guard('touch', () => {
            if (page !== 0 || !pl || !pl.full) return false; const x = lx * pl.scale + pl.ox, y = ly * pl.scale + pl.oy;
            if (phase === 1) { if (y < 80) return false; drag = { x, y, x0: x, y0: y, moved: false }; return true; }
            if (!drag) return false;
            if (Math.hypot(x - drag.x0, y - drag.y0) > 14) drag.moved = true;
            const wide = x - drag.x0; if (drag.moved && !v.driving && !cam.drive && !goal.drive) { hand = mono(); if (closed() && !fade) { goal.yaw -= (x - drag.x) * 0.22; settleAt = 0; } else if (!drag.done && Math.abs(wide) > 110) { drag.done = true; step_(wide < 0 ? 1 : -1); } }
            drag.x = x; drag.y = y; changed = true;
            if (phase === 3) { if (drag.moved && !drag.done && closed() && !fade && !goal.drive && !cam.drive) { hand = mono() - 400; look(nearest(goal.yaw - (Math.abs(wide) > 60 ? Math.sign(wide) * 24 : 0))); } if (!drag.moved) { const h = hits.find((q) => x >= q[0] && x < q[0] + q[2] && y >= q[1] && y < q[1] + q[3]); if (h) h[4](); } drag = null; } return true;
        }));
        ui.onClick('BTN_PAGE', () => { page = (page + 1) % 3; open_ = -1; changed = true; }); if (ctx.onTab) ctx.onTab((i) => { page = i; open_ = -1; changed = true; });

        /* ---- every display refresh; draws only when something changed ---- */
        let last = mono(), minute = -1, lastDebug = 0, lastRead = -1e9;
        ctx.loop('MAIN', 30, () => {
            const t = mono(); if (t < load.next - 4) return load.next - t; if (input.asleep()) { last = t; load.at = 0; return 250; }
            const done = guard('frame', frame), took = mono() - t, U = use(), wait = Math.max((drag && drag.moved && U !== USE.low ? 16 : !shifting && spin && picture.fast ? Math.max(48, U.frame) : U.frame) - 1, took / U.share); if (load.use !== U) { load.use = U; load.at = 0; changed = true; } load.next = t + wait; if (shifting || spin) load.took = load.took * 0.9 + took * 0.1; measure(t, shifting || (spin ? 'driving' : 'still'));
            return Promise.resolve(done).then(() => (moving || spin || settleAt ? Math.max(0, load.next - mono()) : 50));
        });
        /** frames a second and how much of one processor core the app really takes, for each level and what it was doing; for Debug */
        function measure(t, kind) {
            if (page !== 0) { load.at = 0; return; } if (load.kind !== kind) load.at = 0; load.n++; if (load.at && t - load.at < 1000) return; const c = process.cpuUsage(), sum = c.user + c.system;
            if (load.at) { const L = load.seen[load.use.name] || (load.seen[load.use.name] = {}), o = L[kind], f = load.n * 1000 / (t - load.at), p = (sum - load.cpu) / 10 / (t - load.at); L[kind] = o ? { fps: o.fps * 0.6 + f * 0.4, cpu: o.cpu * 0.6 + p * 0.4 } : { fps: f, cpu: p }; }
            load.at = t; load.cpu = sum; load.n = 0; load.kind = kind;
        }
        let moving = false, ticked = '', tick = false;      // tick: only the speed or its limit changed
        function frame() {
            const t = mono(), dt = Math.min(0.25, (t - last) / 1000); last = t;
            const cyc = settings.get('demo') === 'on' && settings.get('demoState') === 'cycle', m = new Date().getMinutes(); if (m !== minute) { minute = m; changed = true; }
            if (changed || ((fed || cyc || v.gear === null) && t - lastRead > 100)) { lastRead = t;                                       // the car sends much that changes nothing on the screen
                fed = false; update(); follow(); const near = (k, x) => (k === 'speed' || k === 'rpm' || k === 'kmh' || k === 'limit' || k === 'hp' || k === 'top' || k === 'power' ? undefined : typeof x === 'number' ? Math.round(x * 10) / 10 : x), now = JSON.stringify([v, note], near);
                if (now !== seen) { seen = now; changed = true; } if (speedKey() !== ticked) { ticked = speedKey(); tick = true; }
            }
            const cv = ctx.canvas(1600, 520), T = ctx.theme();
            if (page === 2) { if (!changed && t - lastDebug < 1000) return undefined; lastDebug = t; changed = false; cv.clear(T.bg); G.frame(cv, T, ['Car', 'Debug', 'Signals'], 2, []); guard('signals page', () => signals(cv, T)); cv.scroll = false; return ui.image('MAIN_GFX', cv); }
            if (page === 1) { if (!changed && t - lastDebug < 1000) return undefined; lastDebug = t; changed = false; cv.clear(T.bg); G.frame(cv, T, ['Car', 'Debug', 'Signals'], 1, [settings.get('demo') === 'on' && { text: 'Demo' }]); debug(cv, T); cv.scroll = false; return ui.image('MAIN_GFX', cv); }
            const moved = advance(dt); moving = moved; const C = v.night ? LOOK.night : LOOK.day; let redraw = changed || moved || tick; tick = false;
            if (!broken) { const p = guard('the car', () => picture(t)); place(); tidy(t); if (failed['the car'] >= 5) { broken = true; redraw = true; log.error('pictures off'); } redraw = redraw || !!p; }
            if (cv.place !== pl) redraw = true; if (!redraw) return undefined; if (changed) rev++; changed = false; pl = cv.place;
            cv.clear(C.back); G.frame(cv, T, ['Car', 'Debug', 'Signals'], 0, [settings.get('demo') === 'on' && { text: 'Demo' }]);
            if (!(pl && pl.full)) { cv.text(note ? note.h : 'My G30', 60, 120, 40, C.ink, { font: 'bold' }); cv.text('The car needs the GPU renderer and the full-screen layout.', 60, 170, 26, C.soft, { font: 'label' }); return ui.image('MAIN_GFX', cv); }
            if (!sr || sr.w !== pl.w || sr.h !== pl.h) sr = new Recorder(pl.w, pl.h); sr.reset(); sr.fillRect(0, 80, pl.w, pl.h - 80, C.back); sr.fillRect(0, 80, COLUMN - pl.x, pl.h - 80, '#000000');   // (BMW's back column shows through the top of this; black as it is, down to the bottom)
            let away = false;
            const at = (cur ? cur.place : '') + v.night, put = (o) => sr.picture(o.p, o.box.x - pl.x, o.box.y - pl.y, o.box.w, o.box.h, 0), f = fade ? Math.max(0, Math.min(1, (t - fade.at) / FADE)) : 1, clear = fade && !fade.back ? 1 - f : f;
            if (broken) text('The car could not be shown. The rest still works.', 1060, 400, 28, C.soft, { align: 'center' });
            else if (cur) {
                if (clear < 1) sr.alpha(clear); layer('floor', [at, M.beam.toFixed(2), M.bay.toFixed(2)].join(), () => ground(C)); if (M.bay > 0.02 && !closed()) layer('open', at + M.bay.toFixed(2) + v.night + JSON.stringify(now_), () => openSides(C)); guard('road', () => lanes(C)); if (cur.g) { const k = 1 + (DRIVE_SIZE - 1) * cur.g, cx = 1056 + 20 * cur.g, cy = 404 + 10 * cur.g; cur.list.forEach((o) => sr.picture(o.p, cx + (o.box.x - 1056) * k - pl.x, cy + (o.box.y - 404) * k - pl.y, o.box.w * k, o.box.h * k, 0)); sr.alpha(cur.g); cur.top.forEach(put); sr.alpha(1); } else cur.list.forEach(put); if (clear < 1) sr.alpha(1);
                if (shifting !== 'turning') away = layer('labels', at + JSON.stringify(now_) + rev, () => labels(C)) || false;
            }
            const px = layer('left side', rev, () => left(C)) || 420; layer('speed', speedKey() + v.night + px, () => speed(C, px)); layer('mode', v.dmode + v.night + closed(), () => { if (v.dmode && closed()) text(v.dmode, 1056 - pl.x, 138, 26, C.soft, { align: 'center' }); }); const under = layer('right side', rev + '' + away, () => right(C, away)); if (v.driving && !away && !fade) guard('diagram', () => diagram(C, Math.max(292, (under || 0) + 30))); layer('controls', rev, () => controls(C));
            cv.xf(1, 0, 0).append(sr).xf(); guard('knob places', () => places(cv)); return ui.image('MAIN_GFX', cv);
        }
        log.info('My G30 started' + (broken ? ' without the car' : ''));
    },
});
