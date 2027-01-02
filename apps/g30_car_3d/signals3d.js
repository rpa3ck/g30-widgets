'use strict';
/**
 * state.js - what the car broadcasts -> which parts are open and which lights are on. No drawing, testable on a PC.
 * true = open / on, false = closed / off, null = not known: a part is never said to be closed without the car saying so.
 * The turn signal and high beam readings follow Ambient Config of idrive7-apps (MIT).
 */
const DOORS = ['fl', 'fr', 'rl', 'rr'];
const NAMES = { fl: 'Front left door', fr: 'Front right door', rl: 'Rear left door', rr: 'Rear right door', bonnet: 'Bonnet', boot: 'Boot',
    wfl: 'Front left window', wfr: 'Front right window', wrl: 'Rear left window', wrr: 'Rear right window' };
const PARTS = Object.keys(NAMES);

/** A door switch's value: 1 or ..._OFFEN is open (as Ambient Config reads it), 0 or ..._GESCHLOSSEN closed. */
function open(x) {
    if (x === 1 || x === true || /(^|_)OFFEN$/.test(String(x))) return true;
    if (x === 0 || x === false || /(^|_)(GESCHLOSSEN|ZU)$/.test(String(x))) return false;
    return null;
}

/** A window: closed, in between or open (both count as open); 3 = no value. LSCDataSink and A4A have it under the same field name. */
const WINDOW = { DRD: 'f', PSD: 'f', DRDR: 'r', PSDR: 'r' };
function windowOpen(v, which) {
    const x = v && typeof v === 'object' ? v['statusPositionWindowRegulator' + which] : undefined;
    return x === 1 || x === 2 || /^(ZWISCHENSTELLUNG|FENSTER_OFFEN)$/.test(String(x)) ? true : x === 0 || x === 'FENSTER_GESCHLOSSEN' ? false : null;
}
/** Which window of the picture: DRD the driver's, PSD the passenger's, ...R behind them. */
const windowKey = (which, driverRight) => 'w' + WINDOW[which] + ((which[0] === 'D') === !driverRight ? 'l' : 'r');

/** DoorsWindowsRoofMirrors.CentralLockingSystemAndPanelStatus. fields: app.json config.fields, null = not known yet. */
function panels(v, fields, driverRight) {
    const s = {}, d = driverRight ? 'r' : 'l', p = driverRight ? 'l' : 'r', o = v && typeof v === 'object' ? v : {};
    s['f' + d] = open(o.statusDoorSwitchDRD); s['f' + p] = open(o.statusDoorSwitchPSD);
    s['r' + d] = open(o.statusDoorSwitchDRDR); s['r' + p] = open(o.statusDoorSwitchPSDR);
    PARTS.filter((k) => DOORS.indexOf(k) < 0).forEach((k) => { const f = fields && fields[k]; s[k] = f ? open(o[f]) : null; });
    return s;
}

/** Light.StatusFunctionsIndicators -> 'left' | 'right' | 'both' | 'off' | null (nothing sent). Lock and alarm flashes: off. */
const TURN_NO = { 1: 'both', 6: 'both', 7: 'left', 8: 'right', 9: 'left', 10: 'right', 12: 'both', 13: 'both', 16: 'both', 18: 'left', 19: 'right',
    20: 'left', 21: 'right', 22: 'left', 23: 'right', 24: 'both', 25: 'both' };
const CONTROL_NO = { 1: 'left', 3: 'left', 2: 'right', 4: 'right', 8: 'both' };
const sideOf = (s) => (/BEIDSEITIG/.test(s) ? 'both' : /RECH/.test(s) ? 'right' : /(^|_)LINK/.test(s) ? 'left' : null);
function turn(v) {
    const x = v && typeof v === 'object' ? v.activeFunctionIndicateDirection : undefined;
    if (x === undefined || x === null) return null;
    if (typeof x === 'number') return TURN_NO[x] || 'off';
    if (/AUS$|^BLINKEN$|ANKUEND|QUITT|DWA|REVERS|UEBERFALL/.test(x)) return 'off';
    if (/WARN|CRASH/.test(x)) return 'both';
    const c = v.controlIndicateDirection;
    return (typeof c === 'number' ? CONTROL_NO[c] : typeof c === 'string' ? sideOf(c) : null) || sideOf(x) || 'off';
}

/** Vehicle2.statusLightStatus: the main beam (or the flasher), the dipped beam */
const lamp = (x) => (x === 'EIN' || x === 1 ? true : x === 'AUS' || x === 0 ? false : null);
const high = (v) => lamp(v && v.statusMainBeam_headlightFlasher), head = (v) => lamp(v && v.statusDippedBeam);

/** TrafficSignDisplayControl.displaySpeedLimitAndNoPassingRestriction, what the cluster shows -> { n, mph, sure } or null: no limit, or not certain what
 * is meant. The list of signals does not say how the number is scaled. As it is, it is a limit such as 50; in steps of 5 it would be 10, and only
 * 20 and 25 could be either: those count only once a number has come that proves it (30 or more). proof: kept by the caller */
function limit(v, proof) {
    const o = v && typeof v === 'object' ? v : {}, n = o.displaySpeedLimit, u = o.displaySpeedLimitUnit, mph = u === 1 || u === 'MPH'; if (!mph && u !== 0 && u !== 'KM_H') return null;
    if (o.invalidFlag !== 0 && o.invalidFlag !== false || typeof n !== 'number' || !isFinite(n) || n % 5 || n < 20 || n > 130) return null; if (n >= 30) proof.ok = true; if (!proof.ok) return null;
    const st = o.displaySymbolStyle; return { n, mph, sure: !(typeof st === 'number' ? st % 2 === 1 : /UNSURE/.test(String(st))) };
}
/** StatusDisplayXADAndSpeed.statusDisplaySpeed: the speed on the cluster's dial -> km/h or null */
function dial(v) { const x = v && v.displayedValueSpeed, u = v && v.unitSpeed; return typeof x !== 'number' || !isFinite(x) || x < 0 || x > 330 ? null : u === 0 || u === 'UNIT_KMH' ? x : u === 1 || u === 'UNIT_MPH' ? x * 1.609344 : null; }

/** FES.displaySportPowertrain: engine and motor together, as iDrive's own sport displays have it. Seen on other cars as kW around 2047; anything that cannot be that -> null */
function power(v) { const x = v && v.displaySportPowerPowertrain; return typeof x === 'number' && isFinite(x) && x >= 1847 && x <= 2447 ? Math.max(0, x - 2047) : null; }
/** FES.statusActualValueTorque2: the engine's torque in Nm (half a Nm a step, 0 at 2047) */
function torque(v) { const x = v && v.actualValueTorqueCrankshaft; return typeof x === 'number' && isFinite(x) && x >= 0 && x < 4095 ? x * 0.5 - 1023.5 : null; }
/** FES.statusFESVehicleDynamicSwitchHMI: the driving mode's name, '' when it is not known */
const MODES = { 1: 'Sport', 2: 'Sport Plus', 3: 'Sport Individual', 4: 'Comfort', 5: 'Comfort Plus', 6: 'Comfort Individual', 7: 'Eco Pro', 8: 'Eco Pro Plus', 9: 'Eco Pro Individual', 10: 'Adaptive', 15: 'Sport', 16: 'Sport Individual', 17: 'Hybrid', 18: 'Hybrid Eco Pro', 19: 'Hybrid Comfort', 20: 'Electric', 21: 'Electric Individual', 22: 'Battery Control', 23: 'Sport Plus', 28: 'XtraBoost' };
const MODE_NO = { SPORT_DYNAMIC: 1, SPORT_EXPERT: 2, SPORT_INDIVIDUAL: 3, COMFORT: 4, COMFORT_PLUS: 5, COMFORT_INDIVIDUAL: 6, ECO_PRO_EFFICIENT: 7, ECO_PRO_PLUS: 8, ECO_PRO_INDIVIDUAL: 9, ADAPTIVE: 10, PHEV_SPORT_STANDARD: 15, PHEV_SPORT_INDIVIDUAL: 16, PHEV_HYBRID_STANDARD: 17, PHEV_HYBRID_ECO: 18, PHEV_HYBRID_COMFORT: 19, PHEV_ELECTRIC_STANDARD: 20, PHEV_ELECTRIC_INDIVIDUAL: 21, PHEV_BATTERYCONTROL: 22, PHEV_SPORT_PLUS: 23, BOOST: 28 };
function driveMode(v) { const name = (x) => MODES[typeof x === 'string' ? MODE_NO[x] : x] || ''; return v && typeof v === 'object' ? name(v.displayModeDrivingExperience) || name(v.actualValueModeDrivingExperience) : ''; }

/** For Debug: what came by during a drive, in short, as the page can only be looked at after it. Each returns a function(value) -> text */
const LIGHT = ['', 'SCHLECHTWETTER_C1', 'SCHLECHTWETTER_C2', 'STADT_V', 'SAE', 'H_10_LANDSTRASSE_C', 'H_8_AUTOBAHN_E3', 'H_6_AUTOBAHN_E2', 'H_5_AUTOBAHN_E1', 'H_4_AUTOBAHN_E', 'H_10_VARIANTE_1', 'H_10_VARIANTE_2', 'FAILSAFE_LICHTVERTEILUNG', 'STANDBY_BLENDFREIES_FERNLICHT', 'BLENDFREIES_FERNLICHT', 'VOLLES_FERNLICHT_LICHTHUPE', 'FERNLICHT_MODUS_2', 'FERNLICHT_MODUS_3', 'BLENDFREIES_FERNLICHT_DIMMUNG_1', 'BLENDFREIES_FERNLICHT_DIMMUNG_2', 'FERNLICHT_DIMMUNG_1', 'FERNLICHT_DIMMUNG_2', 'MATRIX_FERNLICHT', 'LICHTVERTEILUNG_23', 'LICHTVERTEILUNG_24'];
const few = (set, x) => { if (x !== undefined && x !== null && set.size < 24) set.add(x); return Array.from(set).sort((a, b) => a - b).join(' '); };
/** Light.LampExterior2: the light distribution of each headlight (14 glare-free high beam, 22 matrix high beam, 3 town, 5 country, 6 to 9 motorway) */
function lightSeen() { const seen = new Set(), no = (x) => { const i = LIGHT.indexOf(x); return i > 0 ? i : x; }; return (v) => { const o = v || {}, l = no(o.controlLightDistributionLowBeamLeftHand), r = no(o.controlLightDistributionLowBeamRightHand); few(seen, r); return 'now ' + l + ' / ' + r + ', main beam ' + o.controlFunctionMainBeam + '; seen ' + few(seen, l); }; }
/** numbers of these fields: how often they came and from where to where; none: what means nothing there */
function rangeSeen(fields) { const R = {}; let n = 0; return (v) => { const o = v || {}; n++; return n + ' x; ' + Object.keys(fields).map((k) => { const q = fields[k], x = o[q[0]]; if (typeof x === 'number' && isFinite(x) && x !== q[1]) { const r = R[k] || (R[k] = [x, x]); r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); } return k + ' ' + (R[k] ? R[k][0] + '-' + R[k][1] : '--'); }).join(', '); }; }

/** Guidance.currentRoad: its texts in a row ("A 8", "Main Street"); icons and anything odd are left out. '' = no name. */
function road(v) {
    const e = v && typeof v === 'object' ? v.elements : null, a = Array.isArray(e) ? e : [];
    return a.map((x) => (x && typeof x.text === 'string' ? x.text : x && x.icon && typeof x.icon.text === 'string' ? x.icon.text : '')).map((t) => t.trim()).filter(Boolean).join(' ').slice(0, 80);
}
/** NavigationStatus.currentLocation: only the street and the town are taken, no house number, no coordinates. */
function address(v) {
    const a = v && v.valid !== false && v.address, t = (x) => (x && x.valid !== false && typeof x.text === 'string' ? x.text.trim().slice(0, 80) : '');
    return { street: a ? t(a.street) : '', city: a ? t(a.city) : '' };
}
const place = (name, at) => { const r = name || at.street; return r ? r + (at.city ? ', ' + at.city : '') : at.city; };

/** The layers to stack, far to near. Unknown parts are drawn closed; the text says what is known. */
function layers(s) {
    const door = (d) => d + '_' + (s[d] ? 'o' : 'c') + (s['w' + d] ? 'd' : 'u'), l = s.turn === 'left' || s.turn === 'both', r = s.turn === 'right' || s.turn === 'both';
    const out = ['shadow', door('rr'), door('fr'), s.boot ? 'boot_o' : 'boot_c', 'body', door('rl'), door('fl'), s.bonnet ? 'bonnet_o' : 'bonnet_c'];
    [['l', l], ['r', r]].forEach(([k, on]) => {
        if (on) { out.push('turn_' + k); if (!s['f' + k]) out.push('mirror_' + k); } else if (s.high) out.push('high_' + k); else if (s.head) out.push('head_' + k);
    });
    return out;
}

/** { text, tone: 'ok' | 'warn' | 'dim', sub } */
function summary(s) {
    const on = PARTS.filter((k) => s[k]), doors = on.filter((k) => DOORS.indexOf(k) >= 0), wins = on.filter((k) => k[0] === 'w');
    const sub = s.turn === 'both' ? 'Hazards on' : s.turn === 'left' ? 'Left indicator' : s.turn === 'right' ? 'Right indicator' : s.high ? 'High beams on' : s.head ? 'Headlights on' : '';
    if (on.length === 1) return { text: NAMES[on[0]] + ' open', tone: 'warn', sub };
    if (on.length) {
        const bits = [], kinds = (doors.length ? 1 : 0) + (wins.length ? 1 : 0) + (s.boot ? 1 : 0) + (s.bonnet ? 1 : 0);
        if (kinds > 2) return { text: on.length + ' things open', tone: 'warn', sub };
        if (doors.length) bits.push(doors.length + (doors.length === 1 ? ' door' : ' doors'));
        if (s.boot) bits.push(bits.length ? 'boot' : 'Boot');
        if (s.bonnet) bits.push(bits.length ? 'bonnet' : 'Bonnet');
        if (wins.length) bits.push(wins.length + (wins.length === 1 ? ' window' : ' windows'));
        return { text: bits.join(', ') + ' open', tone: 'warn', sub };
    }
    if (DOORS.every((k) => s[k] === false)) return { text: 'All doors closed', tone: 'ok', sub };
    return { text: 'Waiting for the car', tone: 'dim', sub };
}

module.exports = { power, torque, driveMode, MODES, lightSeen, rangeSeen, few, limit, dial, road, address, place, panels, windowOpen, windowKey, WINDOWS: Object.keys(WINDOW), turn, high, head, open, layers, summary, NAMES, PARTS, DOORS };
