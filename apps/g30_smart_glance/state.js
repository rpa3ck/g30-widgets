'use strict';
/**
 * state.js - what the car broadcasts -> what the widget shows. No drawing, no car access, so it is testable on a PC.
 * Rule: a value that is missing, invalid or not understood is null (shown as "--"), never a guess.
 */
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const within = (v, lo, hi) => (num(v) !== null && v >= lo && v <= hi ? v : null);
const STAGES = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };
const ENGINE_RPM = 400;            // below this the engine is stopping (a hybrid leaves its last value behind)
const STANDING_MS = 60000;         // without a selector position: parked after standing this long

/** Raw structs of the signals -> plain values. */
const decode = {
    speed(v) { const k = num(v && v.speedVehicleCentreOfGravity); return k === null ? null : within(k * 0.015625, 0, 400); },
    rpm(v) { const k = num(v && v.actualValueRPMEngineCrankshaft); return k === null ? null : within(k * 0.25, 0, 12000); },
    temp(raw) { const k = within(raw, 0, 254); return k === null ? null : k - 48; },
    stage(v) { return (v && STAGES[v.statusActualStageDrive]) || null; },
    rangeKm(v) { return within(v && v.range, 0, 4094); },
    /** the cluster's eDRIVE needle: shares (%) of the most electric drive and the most recuperation */
    needle(v) {
        const e = first(v, 'displayActualValuePowerRelativeDrivingElectric');
        const d = within(e && e.displayActualValuePowerRelativeDrivingElectric, 0, 100), r = within(e && e.displayActualValuePowerRelativeRecuperation, 0, 100);
        if (d === null && r === null) return null;
        return (d || 0) - (r || 0);
    },
    charge(v, cfg) {
        if (!cfg || !cfg.chargeField) return null;
        const e = first(v, cfg.chargeField), k = num(e && e[cfg.chargeField]);
        return k === null ? null : within(k * (cfg.chargeFactor || 1), 0, 100);
    },
};

/** The struct holding `key`: the value itself, or the first entry of a list in it. */
function first(v, key, depth) {
    if (!v || typeof v !== 'object') return null;
    if (!Array.isArray(v) && key in v) {
        const x = v[key];
        return x && typeof x === 'object' ? first(x, key, (depth || 0) + 1) : v;
    }
    if ((depth || 0) > 3) return null;
    for (const x of Array.isArray(v) ? v : Object.values(v)) { const r = first(x, key, (depth || 0) + 1); if (r) return r; }
    return null;
}

const engineOn = (d) => num(d.rpm) !== null && d.rpm >= ENGINE_RPM;

/** 'nodata' | 'parked' | 'cold' (engine on, oil not warm) | 'drive' */
function mode(d, now, cfg) {
    if (num(d.speed) === null && num(d.rpm) === null && num(d.power) === null && !d.stage && num(d.rangeKm) === null) return 'nodata';
    const moving = num(d.speed) !== null && d.speed > 1;
    if (engineOn(d) && num(d.oil) !== null && d.oil < ((cfg && cfg.warmOilC) || 70)) return 'cold';
    if (!moving && !engineOn(d)) {
        if (d.stage === 'P') return 'parked';
        if (!d.stage && d.standSince && now - d.standSince > STANDING_MS) return 'parked';
    }
    return 'drive';
}

/** Demo drive: the same fields as live, including charge, so a preview is the layout with every value known. */
const DEMO = {
    parked: { speed: 0, rpm: 0, oil: 31, coolant: 34, stage: 'P', power: 0, charge: 72, rangeKm: 512 },
    electric: { speed: 58, rpm: 0, oil: 31, coolant: 34, stage: 'D', power: 38, charge: 64, rangeKm: 498 },
    regen: { speed: 41, rpm: 0, oil: 31, coolant: 34, stage: 'D', power: -46, charge: 65, rangeKm: 499 },
    cold: { speed: 72, rpm: 1900, oil: 41, coolant: 58, stage: 'D', power: 12, charge: 22, rangeKm: 431 },
    warm: { speed: 104, rpm: 2100, oil: 96, coolant: 91, stage: 'D', power: 0, charge: 21, rangeKm: 418 },
    nodata: {},
};
const ORDER = ['parked', 'electric', 'regen', 'cold', 'warm'];
function demo(which, now) {
    const k = DEMO[which] ? which : ORDER[Math.floor(now / 5000) % ORDER.length];
    return Object.assign({ demo: true }, DEMO[k]);
}

module.exports = { decode, mode, demo, engineOn, first, DEMO, STANDING_MS };
