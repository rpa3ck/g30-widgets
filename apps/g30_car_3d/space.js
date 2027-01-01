'use strict';
/** space.js - where things of the car are on the screen: the camera tools/layers.py draws with, and the hinges. No drawing. */
const HINGE = { fl: ['z', [-0.87, 0.8, 0], -58], fr: ['z', [0.87, 0.8, 0], 58], rl: ['z', [-0.88, -0.345, 0], -52], rr: ['z', [0.88, -0.345, 0], 52], bonnet: ['x', [0, 0.86, 0.95], 38], boot: ['x', [0, -1.95, 1.07], -58] };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], ease = (x) => x * x * (3 - 2 * x), F = 360 / Math.tan(14 * Math.PI / 180);
class Space {
    constructor() { this.open = {}; this.view(48, 17, 10.6); }
    /** zoom, cx, cy: how much larger, and where on the screen the middle is */
    view(yaw, pitch, dist, zoom, cx, cy) {
        this.f = F * (zoom || 1); this.cx = cx || 1056; this.cy = cy || 404;
        const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180, f = this.fwd = [-Math.cos(y) * Math.cos(p), -Math.sin(y) * Math.cos(p), -Math.sin(p)], r = this.right = [-Math.sin(y), Math.cos(y), 0];
        this.up = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]; this.eye = [-f[0] * dist, -f[1] * dist, 0.55 - f[2] * dist];
    }
    /** a point (metres; x to the car's right, y ahead, z up) -> the screen's pixels, null behind the camera */
    toScreen(q) { const d = [q[0] - this.eye[0], q[1] - this.eye[1], q[2] - this.eye[2]], z = dot(d, this.fwd); return z > 0.1 ? [this.cx + dot(d, this.right) * this.f / z, this.cy - dot(d, this.up) * this.f / z] : null; }
    /** the same for a point on a door or lid that is open this far (open: part -> 0..1) */
    project(part, q) {
        const h = HINGE[part], o = Number(this.open[part]) || 0; if (!h || !o) return this.toScreen(q); const a = h[2] * ease(Math.min(1, Math.max(0, o))) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), d = [q[0] - h[1][0], q[1] - h[1][1], q[2] - h[1][2]];
        const t = h[0] === 'z' ? [c * d[0] - s * d[1], s * d[0] + c * d[1], d[2]] : [d[0], c * d[1] - s * d[2], s * d[1] + c * d[2]]; return this.toScreen([t[0] + h[1][0], t[1] + h[1][1], t[2] + h[1][2]]);
    }
}
module.exports = { Space };
