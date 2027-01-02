'use strict';
/**
 * seen.js - the page "Signals": what the car sends of the things a cluster shows, remembered over a drive, as the page can only
 * be looked at after it. Listens only, and nothing of it is used for the car's page yet.
 *   const seen = new Seen(ctx);  seen.list -> [{ name, n, state, line(), full() }]
 */
const DA = 'de.bmw.dass.driverassistanceapplications.', N = 'de.bmw.infotainment.', NAV = N + 'navigation.guiding.Guidance';
const WANT = [
    [DA + 'TrafficSignDisplayControl', ['displayDriverAssistanceLongitudinal']], [DA + 'StatusDisplayXADAndSpeed', ['statusDisplayXAD']],
    [DA + 'DisplayDriverAssistanceLateralCoordinated', ['displayLaneMarkings', 'displaySteeringWheel', 'displayArrows', 'displayStoppingFunction']], [DA + 'DisplayDriverAssistanceLateral', ['driverAssistanceDisplayLateral']],
    [DA + 'KeepDistanceObjectsLegacy', ['keepDistanceObjects1']], [N + 'fasus.FASuS', ['statusFAS', 'displayDriverAssistenceSystemLongitudinalGuidance', 'displayDrivingAssistentSystemsMode', 'statusPDCDistanceFront2']],
    ['de.bmw.chassis.VehicleModel', ['MileageVehicle']], [N + 'KombiIF', ['statusBordcomputerAverage', 'statusBordcomputerElectricData', 'statusConsumptionAverageElectricVehicle', 'statusActiveCCMessage', 'statusDrivingStyleDisplay']],
    [N + 'checkcontrol.CheckControlMaster', ['basicList']], [N + 'vehicle.CDS', ['statusHandBrake']], ['de.bmw.dass.BeltContactSeatOccupancy', ['StatusBeltContactSeatOccupying']],
    [N + 'drivingexcitement.FES', ['statusFESVehicleDynamicSwitchHMI']], [N + 'drivingexcitement.Efficiencytainment2', ['statusOperatingModeHybrid', 'statusPowertrainHybrid', 'statusAnticipatedModeHybrid']], [N + 'lsc.LSCDataSink', ['displayChargingStatus', 'statusCharging', 'dataHighVoltageStorage', 'displayDataHighVoltageStorage']],
    ['de.bmw.powertrain.Range', ['dataRangeDisplay']], [N + 'cbs.ConditionBasedServices', ['cBSList']], [N + 'vehicle.TPMS', ['statusTyresStatus', 'statusTyreState']], [NAV, ['nextDestinationInfo', 'currentLaneGuiding'], 'Main_Instance', true],
];
const SKIP = /^(crc.*|alive?.*|length|counter|dataid)$/i, EVERY = 40, mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
/** every number, word and yes or no in a value: path -> what; not too deep, not too many */
function leaves(v, out, path, deep) {
    if (out.n >= 60 || deep > 5) return out; if (typeof v === 'number' ? isFinite(v) : typeof v === 'boolean' || typeof v === 'string') { out.n++; out.at[path || 'value'] = typeof v === 'string' ? v.slice(0, 40) : v; return out; }
    if (v && typeof v === 'object') Object.keys(v).slice(0, 60).forEach((k) => { if (!SKIP.test(k)) leaves(v[k], out, path ? path + '.' + k : k, deep + 1); }); return out;
}
class Row {
    constructor(name, secret) { this.name = name; this.secret = secret; this.n = 0; this.watch = null; this.last = -1e9; this.F = {}; }
    take(v) {
        this.n++; if (this.secret) return; const t = mono(); if (t - this.last < EVERY) return; this.last = t; const L = leaves(v, { n: 0, at: {} }, '', 0).at;
        Object.keys(L).forEach((k) => { const x = L[k], f = this.F[k] || (Object.keys(this.F).length < 80 ? this.F[k] = { now: x, all: [], lo: null, hi: null } : null); if (!f) return; f.now = x; if (f.all.length < 7 && f.all.indexOf(x) < 0) f.all.push(x); if (typeof x === 'number') { f.lo = f.lo === null ? x : Math.min(f.lo, x); f.hi = f.hi === null ? x : Math.max(f.hi, x); } });
    }
    get state() { return this.n ? 'yes' : !this.watch ? '--' : this.watch.error ? 'cannot be asked' : this.watch.available ? 'the car has it, but sent nothing' : 'not offered by the car'; }
    /** what changed during the drive first: that is what tells most */
    parts() {
        const num = (x) => (typeof x === 'number' && x % 1 ? x.toFixed(2) : String(x)), text = (f) => (f.all.length === 1 ? num(f.now) : f.all.length > 6 && f.lo !== null ? num(f.lo) + '..' + num(f.hi) : f.all.slice(0, 6).map(num).join('/')) + (f.all.length > 1 ? ' now ' + num(f.now) : '');
        return Object.keys(this.F).map((k) => ({ k, f: this.F[k] })).sort((a, b) => (b.f.all.length > 1) - (a.f.all.length > 1)).map((q) => q.k.split('.').slice(-1)[0].replace(/^(statusDisplay|display|status|disp)(?=[A-Z])/, '') + ' ' + text(q.f));
    }
    line() { return !this.n ? this.state : this.n + ' x' + (this.secret ? ', received, not shown' : '; ' + this.parts().join(', ')); }
}
class Seen {
    constructor(ctx) {
        this.list = []; WANT.forEach((w) => { const rows = w[1].map((name) => new Row(name, !!w[3])), h = {}; rows.forEach((r) => { this.list.push(r); h[r.name] = (v) => { try { r.take(v); } catch (e) { /* only for Debug */ } }; });
            try { Promise.resolve(ctx.signals.watch(w[0], w[2] || '1', h, null)).then((x) => { rows.forEach((r) => { r.watch = x; }); }, (e) => { rows.forEach((r) => { r.watch = { error: String(e) }; }); }); } catch (e) { rows.forEach((r) => { r.watch = { error: String(e) }; }); } });
    }
}
module.exports = { Seen, WANT, leaves, Row };
