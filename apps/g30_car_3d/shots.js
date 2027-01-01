'use strict';
/**
 * shots.js - ready-made pictures of the closed car (shots.pics, made on a PC by tools/pack_shots.py), so that turning it and
 * driving cost the head unit next to nothing. They are read and unpacked off the main thread, a few at a time.
 *   const shots = new Shots(dir, log, changed);  shots.get('day', ['turn', 12]) -> { p (for Recorder.picture), box } or null while it loads
 */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { makePicture, dropPicture } = require('./kit/record');
const KEEP = 6 << 20;                       // bytes of unpacked pictures at most; those not shown for longest go

class Shots {
    constructor(dir, log, changed) {
        this.fd = fs.openSync(path.join(dir, 'shots.pics'), 'r'); const a = Buffer.alloc(4); fs.readSync(this.fd, a, 0, 4, 0); const n = a.readUInt32LE(0); if (!(n > 0 && n < 1 << 20)) throw new Error('shots.pics is damaged');
        const b = Buffer.alloc(n); fs.readSync(this.fd, b, 0, n, 4); this.list = JSON.parse(b.toString('utf8')); this.from = 4 + n;
        ['day', 'night'].forEach((k) => { if (this.list[k].turn.length !== 180 || this.list[k].turn.some((e) => !e)) throw new Error('shots.pics is not complete'); });
        this.log = log; this.changed = changed; this.have = new Map(); this.queue = []; this.busy = 0; this.bytes = 0; this.clock = 0; this.bad = 0; this.keep = KEEP;
    }
    entry(look, key) { return key.reduce((o, k) => (o ? o[k] : undefined), this.list[look]); }
    /** the picture if it is here; else null, and it is fetched (first: before all that wait) */
    get(look, key, later) {
        const id = look + '/' + key.join('/'), h = this.have.get(id); if (h) { if (!h.p) return null; h.used = ++this.clock; return h; } const e = this.entry(look, key); if (!e) return null;
        const i = this.queue.findIndex((q) => q.id === id); if (i >= 0) { if (!later && i) this.queue.unshift(this.queue.splice(i, 1)[0]); } else this.queue[later ? 'push' : 'unshift']({ id, e, key }); this.next(); return null;
    }
    /** a picture of the turn at once, for a finger on the car: unpacked here and now from packed bytes kept in memory (packs()). null: not in memory yet */
    now(look, i) {
        const id = look + '/turn/' + i, h = this.have.get(id); if (h && h.p) { h.used = ++this.clock; return h; } const z = this.packed && this.packed.look === look && this.packed.list[i]; if (!z) return null;
        const e = this.list[look].turn[i], d = zlib.inflateSync(z); if (d.length !== 768 + e.w * e.h * 2) throw new Error('size'); return this.add(id, e, d, () => this.pixels(d, e));
    }
    /** reads the whole turn of this look, still packed (about 10 MB), off the main thread and one after the other; the other look's goes */
    packs(look) {
        if (this.packed && this.packed.look === look) return; const P = this.packed = { look, list: [] }, all = this.list[look].turn;
        const one = (i) => { if (this.packed !== P || i >= all.length) return; const e = all[i], z = Buffer.allocUnsafe(e.n); fs.read(this.fd, z, 0, e.n, this.from + e.at, (err, got) => { if (!err && got === e.n) P.list[i] = z; one(i + 1); }); }; one(0);
    }
    add(id, e, d, load) { const h = { p: makePicture(e.w, e.h, load), box: { x: e.box[0], y: e.box[1], w: e.box[2], h: e.box[3] }, used: ++this.clock, n: d.length }; this.have.set(id, h); this.bytes += h.n; this.trim(); return h; }
    /** only what is asked for from now on: the rest of the queue is forgotten */
    forget() { this.queue = []; }
    next() {
        while (this.busy < 2 && this.queue.length) {
            const q = this.queue.shift(), e = q.e, z = Buffer.allocUnsafe(e.n); this.busy++; this.have.set(q.id, { p: null, used: ++this.clock, n: 0 });
            const end = (err, px, load) => { this.busy--; if (err) { const w = this.have.get(q.id); if (w && !w.p) this.have.delete(q.id); if (++this.bad === 1) this.log.warn('shots.pics: ' + (err.message || err)); if (this.bad > 20) this.queue = []; } else { const h = this.have.get(q.id); if (!(h && h.p)) { this.add(q.id, e, px, load); this.changed(); } }      // (now() may have been quicker)
                this.next(); };
            fs.read(this.fd, z, 0, e.n, this.from + e.at, (err, got) => { if (err || got !== e.n) return end(err || new Error('short')); return zlib.inflate(z, (er, d) => { if (er) return end(er); try { const turn = q.key[0] === 'turn'; if (d.length !== (turn ? 768 + e.w * e.h * 2 : e.w * e.h * 4)) throw new Error('size'); return end(null, d, turn ? () => this.pixels(d, e) : () => d); } catch (x) { return end(x); } }); });
        }
    }
    /** 256 colours -> premultiplied RGBA, only when the picture goes to the renderer: packed it takes half the memory */
    pixels(d, e) {
        const n = e.w * e.h, pal = new Uint32Array(256), buf = this.room && this.room.byteLength >= n * 4 ? this.room : (this.room = new ArrayBuffer(n * 5)), o = new Uint32Array(buf, 0, n), a = 768 + n; for (let i = 0; i < 256; i++) pal[i] = d[i * 3] | d[i * 3 + 1] << 8 | d[i * 3 + 2] << 16;
        for (let i = 0; i < n; i++) { const t = d[a + i]; if (t === 255) o[i] = (pal[d[768 + i]] | 0xff000000) >>> 0; else if (t) { const c = pal[d[768 + i]]; o[i] = (Math.min(t, c & 255) | Math.min(t, c >> 8 & 255) << 8 | Math.min(t, c >> 16 & 255) << 16 | t << 24) >>> 0; } else o[i] = 0; } return Buffer.from(buf, 0, n * 4);      // (one room for all: the kit copies it at once)
    }
    trim() { if (this.bytes <= this.keep) return; const a = Array.from(this.have).filter((x) => x[1].p).sort((x, y) => x[1].used - y[1].used); for (const [id, h] of a) { if (this.bytes <= this.keep * 0.9 || h.used > this.clock - 12) break; this.have.delete(id); this.bytes -= h.n; dropPicture(h.p); } }
}
module.exports = { Shots };
