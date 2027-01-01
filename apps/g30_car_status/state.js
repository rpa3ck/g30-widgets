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

/** Vehicle2.statusLightStatus.statusMainBeam_headlightFlasher */
function high(v) {
    const x = v && v.statusMainBeam_headlightFlasher;
    return x === 'EIN' || x === 1 ? true : x === 'AUS' || x === 0 ? false : null;
}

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

module.exports = { panels, turn, high, open, layers, summary, NAMES, PARTS, DOORS };
