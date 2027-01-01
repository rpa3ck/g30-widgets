'use strict';
/**
 * g3d.js - the 3D car inside the app: car.wasm (native/car.c) draws it on the processor, no graphics chip or system access.
 *   const car = new Car3D(__dirname);  car.look({ day: 1 });  car.pose({ fl: 1, wfl: 0.5, boot: 0 }, wheelDegrees);
 *   car.view(yaw, pitch, dist, shift);  const px = car.render({ x, y, w, h }, outW, outH, samples)   // premultiplied RGBA
 *   car.project(part, [x, y, z]) -> [x, y] of 0..1 on the 1920 x 720 screen
 */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const SCREEN = { w: 1920, h: 720 }, ROUGH = [0.015, 0.06, 0.16, 0.32, 0.6, 1];
const ease = (x) => x * x * (3 - 2 * x), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// 3 x 4 matrices, by rows
const mul = (a, b) => { const o = new Float32Array(12); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0); return o; };
const move = (x, y, z) => new Float32Array([1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]);
const turn = (axis, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return new Float32Array(axis === 'z' ? [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0] : [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]); };
const apply = (m, p) => [0, 4, 8].map((r) => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2] + m[r + 3]);

/* the room: the same lights as viewer/car3d.js studio() */
const step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const PANELS = [[[0, 0, 1], [0, 1, 0], [1.15, 0.28], [1.9, 2, 2.1]], [norm([-1, 0.35, 0.32]), [0, 0, 1], [0.16, 0.9], [0.95, 1, 1.1]], [norm([1, 0.45, 0.32]), [0, 0, 1], [0.16, 0.9], [0.95, 1, 1.1]], [norm([0, 1, 0.35]), [1, 0, 0], [0.8, 0.15], [0.8, 0.85, 0.95]], [norm([0, -1, 0.4]), [1, 0, 0], [0.8, 0.15], [0.7, 0.75, 0.85]]].map((p) => p.concat([cross(p[0], p[1])]));
function studio(d, r, day, o) {
    const s = 0.05 + r * 1.1, up = d[2] * 0.5 + 0.5, a = step(0.35, 1, up), b = step(0.38, 0.95, up), h = Math.exp(-Math.pow(d[2] / (0.12 + r), 2)), q = 1 / (1 + r * 2);
    for (let i = 0; i < 3; i++) { const n = [0.012, 0.016, 0.024][i] * (1 - a) + [0.075, 0.095, 0.13][i] * a, g = [0.16, 0.17, 0.18][i] * (1 - b) + [0.62, 0.67, 0.74][i] * b; o[i] = n + (g - n) * day + [0.05, 0.065, 0.09][i] * h; }
    PANELS.forEach((p) => { const k = dot(d, p[0]); if (k <= 0.02) return; const e = step(p[2][0] + s, p[2][0] - s, Math.abs(dot(d, p[1]) / k)) * step(p[2][1] + s, p[2][1] - s, Math.abs(dot(d, p[4]) / k)) * q; for (let i = 0; i < 3; i++) o[i] += p[3][i] * e; });
}

const TAIL = '271Mtl';      // the rear lamps' material in the model
const TWO = [[-0.25, -0.25], [0.25, 0.25]], JIT = [[-0.25, -0.375], [0.375, 0.125], [0.125, -0.125], [-0.375, 0.375], [-0.125, 0.25], [0.25, 0.4375], [0.4375, -0.4375], [-0.4375, 0.0625]];   // where in a pixel each pass looks

const PITCH = [3, 12, 22, 34, 56, 81], YAWS = 48, BANDS = 4;     // view.pics's steps; a still picture's bands

class Car3D {
    constructor(dir) {
        const b = fs.readFileSync(path.join(dir, 'car.pics')), n = b.readUInt32LE(0), car = JSON.parse(b.toString('utf8', 4, 4 + n)), d = zlib.inflateSync(b.slice(4 + n));
        const x = this.x = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path.join(dir, 'car.wasm'))), {}).exports, mem = x.memory.buffer;
        this.car = car; this.parts = []; car.draws.forEach((q) => { if (this.parts.indexOf(q.part) < 0) this.parts.push(q.part); });
        if (car.vertices > x.limits(0) || car.indices / 3 > x.limits(1) || car.draws.length > x.limits(2) || this.parts.length > x.limits(3) || car.textures > x.limits(4)) throw new Error('the car is too detailed for car.wasm');
        if (d.length !== car.bin + car.textures * car.ts * car.ts * 4) throw new Error('car.pics is damaged');
        const V = new Float32Array(mem, x.p_verts(), car.vertices * 9), I = new Uint32Array(mem, x.p_index(), car.indices);
        for (let i = 0, p = 0; i < car.vertices; i++, p += 24) { const o = i * 9; V[o] = d.readFloatLE(p); V[o + 1] = d.readFloatLE(p + 4); V[o + 2] = d.readFloatLE(p + 8); V[o + 3] = d.readInt8(p + 12) / 127; V[o + 4] = d.readInt8(p + 13) / 127; V[o + 5] = d.readInt8(p + 14) / 127; V[o + 6] = d[p + 15] / 255; V[o + 7] = d.readFloatLE(p + 16); V[o + 8] = d.readFloatLE(p + 20); }
        this.D = new Int32Array(mem, x.p_draws(), car.draws.length * 18); this.DF = new Float32Array(mem, x.p_draws(), car.draws.length * 18);
        car.draws.forEach((q, k) => {
            const m = car.materials[q.mat], o = k * 18, clear = m.kind === 'glass' || m.kind.indexOf('lamp') === 0, next = car.draws.slice(k + 1).find((o) => o.v > q.v), last = next ? next.v : car.vertices; q.m = m; q.clear = clear;
            for (let i = 0; i < q.n; i++) I[q.i + i] = q.v + d.readUInt16LE(car.vertices * 24 + (q.i + i) * 2);
            this.D.set([this.parts.indexOf(q.part), clear ? 2 : m.kind === 'paint' ? 1 : 0, q.v, last - q.v, q.i, q.n, m.tex, -1, q.shut === undefined || clear ? q.n : q.shut], o);
            this.DF.set([m.color[0], m.color[1], m.color[2], m.kind === 'paint' ? 0.32 : Math.max(0.06, m.rough), m.metal, 0, 0, 0, m.kind === 'glass' ? 0.42 : 0.08], o + 9);
        });
        for (let t = 0; t < car.textures; t++) new Uint8Array(mem, x.p_tex(t), car.ts * car.ts * 4).set(d.slice(car.bin + t * car.ts * car.ts * 4, car.bin + (t + 1) * car.ts * car.ts * 4));
        const lin = new Float32Array(mem, x.p_lin(), 256); for (let i = 0; i < 256; i++) lin[i] = Math.pow(i / 255, 2.2);
        const film = new Uint8Array(mem, x.p_film(), 4096); for (let i = 0; i < 4096; i++) { const q = Math.pow(i / 2047, 2) * 1.15; film[i] = Math.round(255 * Math.pow(clamp((q * (2.51 * q + 0.03)) / (q * (2.43 * q + 0.59) + 0.14), 0, 1), 1 / 2.2)); }
        this.M = new Float32Array(mem, x.p_mats(), this.parts.length * 12); this.CUT = new Float32Array(mem, x.p_cut(), this.parts.length * 3); this.dirty = new Uint8Array(mem, x.p_dirty(), this.parts.length);
        this.CAM = new Float32Array(mem, x.p_cam(), 16); this.EYE = new Float32Array(mem, x.p_eye(), 3); this.RAY = new Float32Array(mem, x.p_ray(), 9); this.out = new Uint8Array(mem, x.p_out(), x.limits(5) * 4);
        this.at = {}; this.keys = {}; this.maxPx = x.limits(5); this.views(dir); x.setup(car.draws.length); this.pose({}, 0); this.look({ day: 1 }); this.lamps({}); this.view(122, 17, 9.6, 0);
    }
    look(o) {
        if (o.day === this.dayNow) return; this.dayNow = o.day;
        const x = this.x, N = x.limits(6), L = x.limits(7), E = new Float32Array(x.memory.buffer, x.p_env(), N * N * 3 * L), c = [0, 0, 0];
        for (let l = 0; l < L; l++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let a = i / (N - 1) * 2 - 1, b = j / (N - 1) * 2 - 1; const z = 1 - Math.abs(a) - Math.abs(b); if (z < 0) { const q = (1 - Math.abs(b)) * (a < 0 ? -1 : 1); b = (1 - Math.abs(a)) * (b < 0 ? -1 : 1); a = q; } studio(norm([a, b, z]), ROUGH[l], o.day, c); E.set(c, (l * N * N + j * N + i) * 3); }
        x.day(o.day);
    }
    /** open: part -> 0..1; windows wfl, wfr, wrl, wrr. Only what moved is worked out again. */
    pose(open, wheel) {
        this.shut = ['fl', 'fr', 'rl', 'rr', 'bonnet', 'boot'].every((k) => !(Number(open[k]) > 0)) ? 1 : 0;      // (an open window shows no more than its glass does)
        const car = this.car, o = (k) => { const v = Number(open[k]); return ease(v >= 0 && v <= 1 ? v : 0); };
        this.parts.forEach((p, i) => {
            const k = p.split('_')[0], h = car.hinges[k], win = p.slice(-4) === '_win'; let m = move(0, 0, 0), key = '';
            if (k === 'wheel') { const a = car.wheels[p.slice(6)], w = Math.round((wheel || 0) * 10) / 10; key = 'w' + w; m = mul(mul(move(a[0], a[1], a[2]), turn('x', w)), move(-a[0], -a[1], -a[2])); } else if (h) { key = o(k).toFixed(4); m = mul(mul(move(h.at[0], h.at[1], h.at[2]), turn(h.axis, h.deg * o(k))), move(-h.at[0], -h.at[1], -h.at[2])); }
            let slide = 0; if (win) { slide = 0.47 * o('w' + k); key += '/' + slide.toFixed(4); this.at[p + '#'] = m; m = mul(m, move(0, 0, -slide)); }
            if (this.keys[p] === key) return;
            this.keys[p] = key; this.at[p] = m; this.M.set(m, i * 12); this.CUT.set(win ? [car.belt[k][0], car.belt[k][1], slide] : [-9, 0, 0], i * 3); this.dirty[i] = 1;
        });
    }
    /** l, r: [r, g, b] of each headlight's lenses or null (its glass shines a little with them); al, ar: of its L shapes, the
     * indicators; tail: lit; brake: lit brighter */
    lamps(o) {
        const part = (c, f) => (c ? c.map((x) => x * f) : null);
        this.car.draws.forEach((q, k) => { const i = q.m.kind, s = i.slice(-1), g = i === 'beam_l' || i === 'beam_r' ? part(o[s], 2.2) : i === 'drl_l' || i === 'drl_r' ? o['a' + s] : i === 'lamp_l' || i === 'lamp_r' ? part(o[s], 0.012) : q.m.name === TAIL && (o.tail || o.brake) ? (o.brake ? [1.5, 0.03, 0.02] : [0.35, 0.01, 0.01]) : null; this.DF.set(g || [0, 0, 0], k * 18 + 14); if (i.indexOf('drl_') === 0) this.DF.set(g ? [0, 0, 0] : q.m.color, k * 18 + 9); });      // (lit, the silver underneath is not seen)
    }
    view(yaw, pitch, dist, shift) {
        this.yaw = yaw; this.pitch = pitch; this.dist = dist; const ya = yaw * Math.PI / 180, pa = pitch * Math.PI / 180, T = [0, 0, 0.55], f = [-Math.cos(ya) * Math.cos(pa), -Math.sin(ya) * Math.cos(pa), -Math.sin(pa)], eye = T.map((v, i) => v - f[i] * dist), right = [-Math.sin(ya), Math.cos(ya), 0], up = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]];
        const F = 1 / Math.tan(14 * Math.PI / 180) * SCREEN.h / 2, cx = SCREEN.w / 2 * (1 + (shift || 0)), cy = SCREEN.h / 2; this.eye = eye; this.fwd = f; this.right = right; this.up = up; this.F = F; this.cx = cx; this.cy = cy;
    }
    /** a point in the world -> the screen's pixels */
    toScreen(p) { const d = [p[0] - this.eye[0], p[1] - this.eye[1], p[2] - this.eye[2]], z = dot(d, this.fwd); return z > 0.1 ? [this.cx + dot(d, this.right) * this.F / z, this.cy - dot(d, this.up) * this.F / z, z] : null; }
    project(part, p) { return this.toScreen(apply(this.at[part] || move(0, 0, 0), p)); }
    /** the part of the screen the car covers, in whole steps of 16 pixels, inside area {x, y, w, h} and at most 1024 a side */
    bounds(area) {
        this.camera({ x: 0, y: 0 }, 1, 1); this.x.bounds(-1); const b = new Float32Array(this.x.memory.buffer, this.x.p_box(), 4), lo = (v, a) => Math.max(a, Math.floor((v - 4) / 16) * 16), x = lo(b[0], area.x), y = lo(b[1], area.y);
        const w = Math.min(1024, area.x + area.w - x, Math.ceil((b[2] + 4 - x) / 16) * 16), h = Math.min(704, area.y + area.h - y, Math.ceil((b[3] + 4 - y) / 16) * 16);
        return w > 0 && h > 0 ? { x, y, w, h } : { x: area.x, y: area.y, w: 16, h: 16 };
    }
    /** the small places that change by themselves, by kind (wheel, turn, brake) -> [{ x, y, w, h, draws, lamp }] inside area */
    spots(area, kind) {
        const g = {}, b = new Float32Array(this.x.memory.buffer, this.x.p_box(), 4); this.camera({ x: 0, y: 0 }, 1, 1);
        this.car.draws.forEach((q, k) => {
            const is = q.part.indexOf('wheel_') === 0 ? 'wheel' : q.m.kind.indexOf('lamp_') === 0 ? 'turn' : q.m.name === TAIL ? 'brake' : '', lamp = is === 'turn'; if (is !== kind) return; this.x.bounds(k); if (!(b[2] > b[0])) return;
            const n = lamp ? q.m.kind : q.part, o = g[n] || (g[n] = { a: 1e9, b: 1e9, c: -1e9, d: -1e9, draws: [], lamp }); o.a = Math.min(o.a, b[0]); o.b = Math.min(o.b, b[1]); o.c = Math.max(o.c, b[2]); o.d = Math.max(o.d, b[3]); o.draws.push(k);
        });
        return Object.keys(g).map((n) => { const o = g[n], x = Math.max(area.x, Math.floor(o.a) - 3), y = Math.max(area.y, Math.floor(o.b) - 3); return { x, y, w: Math.min(area.x + area.w, Math.ceil(o.c) + 3) - x, h: Math.min(area.y + area.h, Math.ceil(o.d) + 3) - y, draws: o.draws, lamp: o.lamp }; }).filter((o) => o.w > 2 && o.h > 2);
    }
    /** remembers what is near each of these places, so spot() is quick; again after the view or a door moved */
    forget() { this.x.pick_none(); this.picks = 0; }
    pick(spots) { const S = new Uint8Array(this.x.memory.buffer, this.x.p_spin(), this.parts.length); this.parts.forEach((p, i) => { S[i] = p.indexOf('wheel_') === 0 ? 1 : 0; }); spots.forEach((s) => { const i = this.picks++; this.sortGlass(); this.aim(s, s.w, s.h); s.slot = this.x.pick(i, s.w, s.h, this.shut) > 0 ? i : -1; }); }
    spot(s, samples) {
        if (!(s.slot >= 0)) return this.render(s, s.w, s.h, samples); const n = s.w * s.h, x = this.x; this.aim(s, s.w, s.h);
        if (samples < 2) { x.render_pick(s.slot, s.w, s.h, 0, 0); x.smooth(s.w, s.h); } else { x.acc_start(n); for (let i = 0; i < samples; i++) { const J = samples === 2 ? TWO[i] : JIT[i % 8]; x.render_pick(s.slot, s.w, s.h, J[0], J[1]); x.acc_add(n); } x.acc_out(n, samples); }
        return this.out.subarray(0, n * 4);
    }
    /** view.pics: for each direction to look from (yaw by 360 / YAWS degrees, pitch by PITCH) which solid triangles can be seen with all closed; then the same with anything open */
    views(dir) {
        try { const b = zlib.inflateSync(fs.readFileSync(path.join(dir, 'view.pics'))), n = Math.ceil(this.car.indices / 24); if (b.length !== 2 * n * YAWS * (PITCH.length - 1)) throw new Error('size'); this.sets = b; this.setBytes = n; } catch (e) { this.sets = null; }
    }
    /** tells car.wasm which triangles are worth trying from here: only when that changed */
    list() {
        const open = !this.sets || this.dist < 10 || this.dist > 14, j = PITCH.findIndex((p, i) => i && this.pitch <= p) - 1, key = open || j < 0 || this.pitch < PITCH[0] ? 'all' + this.shut : Math.floor((((this.yaw % 360) + 360) % 360) / 360 * YAWS) % YAWS + YAWS * j + (this.shut ? 0 : YAWS * (PITCH.length - 1)); if (key === this.listed) return;
        this.listed = key; const L = new Uint32Array(this.x.memory.buffer, this.x.p_list(), this.car.indices / 3), s = this.sets, o = typeof key === 'number' ? key * this.setBytes : -1; let n = 0;
        this.car.draws.forEach((q) => { if (q.clear) return; const e = q.i + (this.shut && q.shut !== undefined ? q.shut : q.n); for (let i = q.i; i < e; i += 3) { const t = i / 3; if (o < 0 || s[o + (t >> 3)] >> (t & 7) & 1) L[n++] = i; } });
        this.x.list(n); this.tried = n;
    }
    /** the place on the screen that doors and windows pass through; steps: poses on their way, keys: which move (fl .. boot, wfl ..) */
    sweep(steps, keys, area) {
        const b = new Float32Array(this.x.memory.buffer, this.x.p_box(), 4), o = [1e9, 1e9, -1e9, -1e9], is = this.movers(keys);
        steps.forEach((s) => { if (s) this.pose(s, 0); this.camera({ x: 0, y: 0 }, 1, 1); this.car.draws.forEach((q, k) => { if (!is(q.part)) return; this.x.bounds(k); if (!(b[2] > b[0])) return; o[0] = Math.min(o[0], b[0]); o[1] = Math.min(o[1], b[1]); o[2] = Math.max(o[2], b[2]); o[3] = Math.max(o[3], b[3]); }); });
        const x = Math.max(area.x, Math.floor((o[0] - 8) / 4) * 4), y = Math.max(area.y, Math.floor((o[1] - 8) / 4) * 4), w = Math.min(1024, area.x + area.w - x, Math.ceil((o[2] + 8 - x) / 4) * 4), h = Math.min(704, area.y + area.h - y, Math.ceil((o[3] + 8 - y) / 4) * 4); return w > 0 && h > 0 ? { x, y, w, h } : null;
    }
    movers(keys) { return (p) => keys.some((k) => (k[0] === 'w' ? p === k.slice(1) + '_win' : p.split('_')[0] === k)); }
    /* a swing: of its place on the screen, what stands still is drawn once (behind(), a strip at a time -> plan.back) and then only the
     * parts that move, each time, as a picture of their own to go over it (swing()). So there is time for the full size, the full light
     * and four samples a pixel: it looks as it does at rest. pose(), view(), lamps() first. */
    plan(box, keys) { const k = Math.min(1, Math.sqrt(this.x.still_max() / 4.1 / (box.w * box.h))), w = Math.floor(box.w * k), h = Math.floor(box.h * k); return { box, w, h, keys, step: 0, strips: 8, done: false, back: Buffer.alloc(w * h * 4), id: 'swing' + (this.plans = (this.plans || 0) + 1) }; }
    only(P, which) {
        const id = P.id + which; if (this.listed === id) return; this.listed = ''; this.list(); const S = new Uint8Array(this.x.memory.buffer, this.x.p_spin(), this.parts.length), is = this.movers(P.keys); this.parts.forEach((p, i) => { S[i] = is(p) ? 1 : 0; });
        this.aim(P.box, P.w, P.h); this.x.list(this.x.narrow(P.w, P.h, which)); this.listed = id;
    }
    /** the next strip of what stands still; true when all is there. Something must be open a little, or what shows behind is left out */
    behind(P) {
        if (P.done) return true; this.only(P, 1); this.sortGlass(); const H = Math.ceil(P.h / P.strips), y = P.step * H, h = Math.min(H, P.h - y), x = this.x, k = P.box.h / P.h, glass = this.still(P.keys);
        if (h > 0) { this.aim({ x: P.box.x, y: P.box.y + y * k, w: P.box.w, h: h * k }, P.w * 2, h * 2); x.render_quick(P.w * 2, h * 2, 0, 0, 1); x.still(y * 2 * P.w * 2, P.w * 2, h * 2); x.halve(P.w * 2, h * 2); P.back.set(this.out.subarray(0, P.w * h * 4), y * P.w * 4); } glass(); P.done = ++P.step >= P.strips; return P.done;
    }
    /** leaves the glass of the moving parts out of the next picture; call what it returns to have it back */
    still(keys) { const is = this.movers(keys), n = this.car.draws.length, D = this.D, was = []; for (let k = 0; k < n; k++) { was.push(D[k * 18 + 7]); const d = D[k * 18 + 7]; if (d >= 0 && is(this.car.draws[d].part)) D[k * 18 + 7] = -1; } return () => was.forEach((d, k) => { D[k * 18 + 7] = d; }); }
    /** the moving parts as they are now -> { px, w, h, box }, null when none shows */
    swing(P) {
        const b = this.sweep([null], P.keys, P.box); if (!b) return null; const k = P.w / P.box.w, x = Math.max(0, Math.floor((b.x - P.box.x) * k)), y = Math.max(0, Math.floor((b.y - P.box.y) * k)), w = Math.min(P.w - x, Math.ceil(b.w * k) + 1), h = Math.min(P.h - y, Math.ceil(b.h * k) + 1); if (!(w > 0 && h > 0)) return null;
        this.only(P, 2); const box = { x: P.box.x + x / k, y: P.box.y + y / k, w: w / k, h: h / k }; this.aim(box, w * 2, h * 2); this.sortGlass(); this.x.still_at(x * 2, y * 2); this.x.render_quick(w * 2, h * 2, 0, 0, 2); this.x.halve(w * 2, h * 2); return { px: this.out.subarray(0, w * h * 4), w, h, box };
    }
    /** a picture for a moment (the view or a door moves): nearly the same look, several times quicker than render() */
    quick(box, w, h, samples) {
        w |= 0; h |= 0; if (!(w > 0 && h > 0 && w * h <= this.maxPx)) throw new Error('picture size'); this.aim(box, w, h); this.sortGlass(); this.list(); const n = w * h, x = this.x;
        if (!(samples > 1)) { x.render_quick(w, h, 0, 0, 0); x.smooth(w, h); } else { x.acc_start(n); for (let i = 0; i < samples; i++) { const J = samples === 2 ? TWO[i] : JIT[i % 8]; x.render_quick(w, h, J[0], J[1], 0); x.acc_add(n); } x.acc_out(n, samples); }
        return this.out.subarray(0, n * 4);
    }
    /** was it in the picture just made? (something in front may hide all of it) */
    seen(spot) { return spot.lamp || spot.draws.some((d) => this.x.seen(spot.w * spot.h, d)); }
    camera(box, sx, sy) {
        const f = this.fwd, r = this.right, u = this.up, e = this.eye, F = this.F, row = (a, k, c, o) => { const v = [0, 1, 2].map((i) => a[i] * k + f[i] * c); this.CAM.set([v[0], v[1], v[2], -dot(v, e)], o); };
        row(r, F * sx, (this.cx - box.x) * sx, 0); row(u, -F * sy, (this.cy - box.y) * sy, 4); this.CAM.set([f[0], f[1], f[2], -dot(f, e)], 12); this.EYE.set(e);
    }
    aim(box, w, h) {
        const sx = w / box.w, sy = h / box.h, f = this.fwd, r = this.right, u = this.up, F = this.F; this.camera(box, sx, sy);
        // a pixel's ray: fwd + right * (X - cx) / F - up * (Y - cy) / F, with X = box.x + x / sx
        for (let i = 0; i < 3; i++) { this.RAY[i] = f[i] + r[i] * (box.x - this.cx) / F - u[i] * (box.y - this.cy) / F; this.RAY[3 + i] = r[i] / (sx * F); this.RAY[6 + i] = -u[i] / (sy * F); }
    }
    sortGlass() {
        const e = this.eye, f = this.fwd, order = []; this.car.draws.forEach((q, k) => { if (!q.clear) return; const c = apply(this.at[q.part], q.c); order.push([dot([c[0] - e[0], c[1] - e[1], c[2] - e[2]], f), k]); }); order.sort((a, b) => b[0] - a[0]);
        for (let k = 0; k < this.car.draws.length; k++) this.D[k * 18 + 7] = k < order.length ? order[k][1] : -1;
    }
    /** still pictures, a band at a time so that no step takes long: band(box, step) for step 0 .. BANDS * passes - 1; then mean(w, h, passes) */
    band(box, step) {
        const k = step % BANDS, pass = (step - k) / BANDS, H = Math.ceil(box.h / BANDS), y = k * H, h = Math.min(H, box.h - y), x = this.x; if (step === 0) x.acc_start(box.w * box.h); if (h <= 0) return;
        const part = { x: box.x, y: box.y + y, w: box.w, h }; this.aim(part, box.w, h); this.sortGlass(); this.list(); x.big(0); x.render_quick(box.w, h, JIT[pass % 8][0], JIT[pass % 8][1], 3); x.big(200); x.acc_add_at(y * box.w, box.w * h);
    }
    mean(w, h, k) { this.x.acc_out(w * h, k); return this.out.subarray(0, w * h * 4); }
    /** box: the part of the screen to draw; w x h: the picture's size for it; samples: 1 while moving, more when still */
    render(box, w, h, samples, pass) {
        w |= 0; h |= 0; if (!(w > 0 && h > 0 && w * h <= this.maxPx)) throw new Error('picture size');
        this.aim(box, w, h); this.sortGlass();
        const n = w * h, s = clamp(samples | 0, 1, 16);
        if (pass !== undefined) this.x.render(w, h, JIT[pass % 8][0], JIT[pass % 8][1], this.shut); else if (s === 1) { this.x.render(w, h, 0, 0, this.shut); this.x.smooth(w, h); } else { this.x.acc_start(n); for (let i = 0; i < s; i++) { const J = s === 2 ? TWO[i] : JIT[i % 8]; this.x.render(w, h, J[0], J[1], this.shut); this.x.acc_add(n); } this.x.acc_out(n, s); }
        return this.out.subarray(0, n * 4);
    }
}
module.exports = { Car3D, SCREEN, PITCH, YAWS, BANDS };
