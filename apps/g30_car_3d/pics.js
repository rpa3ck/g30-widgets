'use strict';
/**
 * pics.js - all pictures of the car (day.pics, night.pics; made on a PC by tools/layers.py and tools/pack_layers.py).
 *   const pics = new Pics(dir, log);  pics.get('day', 'FR_fl_12') -> { p (for Recorder.picture), box } or null: there is none, nothing of it shows
 * They stay packed; one is unpacked only on its way to the renderer, which keeps the last ones itself. want() reads the packed ones
 * ahead, off the main thread, so that a movement does not wait for the disk.
 */
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { makePicture } = require('./kit/record');
const KEEP = 20 << 20;                       // bytes of packed pictures in memory at most; those not used for longest go
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
class Pics {
    constructor(dir, log) { this.dir = dir; this.log = log; this.looks = {}; this.packed = new Map(); this.bytes = 0; this.queue = []; this.busy = 0; this.made = {}; this.ms = 0; this.sent = 0; this.bad = 0; this.room = null; this.look('day'); this.look('night'); }
    look(k) {
        if (this.looks[k]) return this.looks[k]; const fd = fs.openSync(path.join(this.dir, k + '.pics'), 'r'), a = Buffer.alloc(4); fs.readSync(fd, a, 0, 4, 0); const n = a.readUInt32LE(0); if (!(n > 0 && n < 1 << 21)) throw new Error(k + '.pics is damaged');
        const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, 4); const list = JSON.parse(b.toString('utf8')), size = fs.fstatSync(fd).size; for (let i = 0; i < 180; i++) if (!list['turn_' + i]) throw new Error(k + '.pics is not complete');
        Object.keys(list).forEach((x) => { const e = list[x]; if (!(e.length === 9 && e[0] >= 0 && 4 + n + e[0] + e[1] <= size && e[2] > 0 && e[2] <= 1024 && e[3] > 0 && e[3] <= 1024)) throw new Error(k + '.pics is damaged'); }); return (this.looks[k] = { fd, list, from: 4 + n });
    }
    has(look, name) { return !!this.looks[look].list[name]; }
    get(look, name) {
        const e = this.looks[look].list[name]; if (!e) return null; const id = look + '/' + name; let h = this.made[id];
        if (!h) h = this.made[id] = { box: { x: e[4], y: e[5], w: e[6], h: e[7] }, p: makePicture(e[2], e[3], () => this.unpack(look, name, e)) }; return h;
    }
    unpack(look, name, e) {
        const t = mono(), n = e[2] * e[3]; let z = this.take(look + '/' + name); if (!z) { z = Buffer.allocUnsafe(e[1]); const L = this.looks[look]; if (fs.readSync(L.fd, z, 0, e[1], L.from + e[0]) !== e[1]) throw new Error('short'); this.put(look + '/' + name, z); }
        const d = zlib.inflateSync(z); if (d.length !== (e[8] ? n : 768 + n * 2)) throw new Error(name + ': size'); const o = e[8] ? this.shade(d, n) : this.pixels(d, n); this.ms += mono() - t; this.sent++; return o;
    }
    out(n) { if (!this.room || this.room.byteLength < n * 4) this.room = new ArrayBuffer(Math.ceil(n * 1.2) * 4); return new Uint32Array(this.room, 0, n); }      // (one room for all: the kit copies it at once)
    pixels(d, n) {
        const o = this.out(n), pal = new Uint32Array(256), a = 768 + n; for (let i = 0; i < 256; i++) pal[i] = d[i * 3] | d[i * 3 + 1] << 8 | d[i * 3 + 2] << 16;
        for (let i = 0; i < n; i++) { const t = d[a + i]; if (t === 255) o[i] = (pal[d[768 + i]] | 0xff000000) >>> 0; else if (t) { const c = pal[d[768 + i]]; o[i] = (Math.min(t, c & 255) | Math.min(t, c >> 8 & 255) << 8 | Math.min(t, c >> 16 & 255) << 16 | t << 24) >>> 0; } else o[i] = 0; } return Buffer.from(this.room, 0, n * 4);
    }
    shade(d, n) { const o = this.out(n); for (let i = 0; i < n; i++) o[i] = (d[i] << 24) >>> 0; return Buffer.from(this.room, 0, n * 4); }
    take(id) { const z = this.packed.get(id); if (z) { this.packed.delete(id); this.packed.set(id, z); } return z; }      // (a Map keeps its order: the last used at the end)
    put(id, z) { if (this.packed.has(id)) return; this.packed.set(id, z); this.bytes += z.length; for (const [k, b] of this.packed) { if (this.bytes <= KEEP) break; this.packed.delete(k); this.bytes -= b.length; } }
    /** reads these ahead, in this order, instead of what was still waiting */
    want(look, names) { const L = this.looks[look]; this.queue = names.filter((n) => L.list[n] && !this.packed.has(look + '/' + n)).map((n) => ({ look, n })); this.next(); }
    next() {
        while (this.busy < 2 && this.queue.length) {
            const q = this.queue.shift(), L = this.looks[q.look], e = L.list[q.n], z = Buffer.allocUnsafe(e[1]); this.busy++;
            fs.read(L.fd, z, 0, e[1], L.from + e[0], (err, got) => { this.busy--; if (!err && got === e[1]) this.put(q.look + '/' + q.n, z); else if (++this.bad === 1) this.log.warn('pictures: ' + (err ? err.message : 'short')); this.next(); });
        }
    }
    idle() { return !this.busy && !this.queue.length; }
}
module.exports = { Pics };
