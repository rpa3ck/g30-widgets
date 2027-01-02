'use strict';
/** read.js - the car's signals -> raw state for clean.js, which checks every value. Scalings as in idrive7-apps (kit/runtime/car.js). */
const S = require('./signals3d');
const V2 = 'de.bmw.infotainment.vehicle.Vehicle2', CDS = 'de.bmw.infotainment.vehicle.CDS';
const { conditionOf } = require('./kit/condition');
const n = (v, k) => (v && typeof v[k] === 'number' ? v[k] : null), lin = (x, f, o, bad) => (x === null || x >= bad ? null : x * f + o);
const STAGE = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };
/** g1..g10 by name, 3..12 by number -> 1..; anything else null */
const step = (x) => { const m = /^G(\d+)$/.exec(String(x)); return m ? Number(m[1]) : typeof x === 'number' && x >= 3 && x <= 12 ? x - 2 : null; };
/** DataPowerTrain2's selection (this car sends only that one): P, R, N or the gear engaged, names or numbers -> { gear, step } */
const PICK = { 1: 'N', 2: 'R', 3: 'P', N: 'N', R: 'R', P: 'P' };
const picked = (x) => { const m = typeof x === 'number' && x >= 5 && x <= 13 ? x - 4 : (/^_([1-9])$/.exec(String(x)) || [])[1]; return m ? { gear: 'D', step: Number(m) } : PICK[x] ? { gear: PICK[x], step: null } : null; };
const first = (v, key, deep) => { if (!v || typeof v !== 'object' || deep > 3) return null; if (!Array.isArray(v) && typeof v[key] === 'number') return v; for (const x of Array.isArray(v) ? v : Object.keys(v).map((k) => v[k])) { const r = first(x, key, (deep || 0) + 1); if (r) return r; } return null; };

/** read(ctx, changed) -> { s, parts(), lamps, raw, asleep() } */
function read(ctx, changed) {
    const cfg = ctx.spec.config || {}, log = ctx.log, s = { tyres: {}, want: {}, trip: {} }, lamps = { turn: null, high: null, head: null, brake: null }, raw = {}, wins = {};
    let gearA = null, gearB = null; const gears = () => { const g = gearA || gearB; s.gear = g ? g.gear : null; s.step = g ? g.step : null; };
    let doors = null, cond, road = '', at = { street: '', city: '' };
    // the car names doors and windows by driver and passenger: which side the driver sits on is the setting, or what the car says, or config.driverRight
    const SHOWN = 'statusFESVehicleDynamicSwitchHMI';      // (not on Debug: the page Signals has it)
    let side = null; const steering = (v) => { const x = v && v.typeSteering; if (x === 1 || x === 'LINKSLENKER') side = 'left'; else if (x === 2 || x === 'RECHTSLENKER') side = 'right'; };
    const right = () => { const w = ctx.settings.get('wheel'); return (w === 'left' || w === 'right' ? w : side || (cfg.driverRight ? 'right' : 'left')) === 'right'; };
    // secret: what came is never shown, only what secret(value) says about it; pollMs: also asked for that often, for what a car may not send by itself
    // quiet: only for Debug, and often; the screen need not hear of it
    const listen = (iface, fields, secret, instance, pollMs, quiet) => {
        const h = {};
        Object.keys(fields).forEach((f) => {
            if (f === SHOWN) { h[f] = (v) => { try { fields[f](v); } catch (e) { /* not readable */ } changed(); }; return; }
            raw[f] = {};
            h[f] = (v) => {
                const r = raw[f]; r.t = Date.now();
                try { r.s = secret ? (typeof secret === 'function' ? secret(v) : 'received, not shown') : JSON.stringify(v, (k, x) => (/^(crc|aliv)/i.test(k) ? undefined : x)) || '--'; } catch (e) { r.s = 'not readable'; }
                try { fields[f](v); } catch (e) { r.s = 'not readable'; log.warn(f + ' not readable'); }
                if (!quiet) changed();
            };
        });
        const bad = (e) => log.warn(iface.split('.').pop() + ': ' + e);
        try { Promise.resolve(ctx.signals.watch(iface, instance || '1', h, log, pollMs ? { pollMs } : undefined)).then((w) => { Object.keys(fields).forEach((f) => { if (raw[f]) raw[f].w = w; }); if (w && w.error) bad(w.error); }, bad); } catch (e) { bad(e); }
    };
    listen('de.bmw.infotainment.navigation.guiding.Guidance', { currentRoad: (v) => { road = S.road(v); } }, true, 'Main_Instance');
    listen('de.bmw.infotainment.navigation.navigationstatus.NavigationStatus', { currentLocation: (v) => { at = S.address(v); } }, (v) => { const a = S.address(v); return 'received, not shown: town ' + (a.city ? 'yes' : 'no') + ', street ' + (a.street ? 'yes' : 'no'); }, '1', 30000);
    listen('de.bmw.body.DoorsWindowsRoofMirrors', { CentralLockingSystemAndPanelStatus: (v) => { doors = v; } });
    listen('de.bmw.body.Light', { StatusFunctionsIndicators: (v) => { lamps.turn = S.turn(v); },
        LampExterior: (v) => { const b = v && v.controlFunctionBrakeLight; lamps.brake = b === 2 || b === 'ON_BL' ? true : b === 1 || b === 'OFF_BL' ? false : null; } });
    listen(V2, { statusVehiclePartType: steering, statusLightStatus: (v) => { lamps.high = S.high(v); lamps.head = S.head(v); }, statusCarSpeed2: (v) => { const k = lin(n(v, 'speedVehicleCentreOfGravity'), 0.015625, 0, 65535); s.speed = k === null ? null : k / 1.609344; } });
    // the speed and the speed limit as the cluster has them; on Debug in short, for their messages are long
    const DA = 'de.bmw.dass.driverassistanceapplications.', proof = {}, limits = new Set(); let top = 0; listen(DA + 'StatusDisplayXADAndSpeed', { statusDisplaySpeed: (v) => { s.dial = S.dial(v); } }, (v) => { if (!v) return '--'; if (v.displayedValueSpeed > top) top = v.displayedValueSpeed; return 'speed ' + Math.round(v.displayedValueSpeed * 10) / 10 + ', unit ' + v.unitSpeed + ', highest ' + Math.round(top); });
    listen(DA + 'TrafficSignDisplayControl', { displaySpeedLimitAndNoPassingRestriction: (v) => { s.limit = S.limit(v, proof); } }, (v) => (v ? 'limit ' + v.displaySpeedLimit + ', unit ' + v.displaySpeedLimitUnit + ', invalid ' + v.invalidFlag + ', style ' + v.displaySymbolStyle + '; seen ' + S.few(limits, v.displaySpeedLimit) : '--'));
    // the headlights, only looked at on Debug so far: which light they make, and the lights of others the camera sees (the high beam leaves those out)
    const none = () => {}, CAM = 'de.bmw.sensors.objects.RecogFrontCameraLightDetection', obj = (i) => S.rangeSeen({ x: ['XPositionObject' + i, 255], y: ['YPositionObject' + i, 255], wide: ['WidthObject' + i, 255], far: ['DistanceObject' + i, 127], kind: ['ClassObject' + i, 15] });
    listen('de.bmw.body.Light', { LampExterior2: none }, S.lightSeen(), '1', 0, true); listen(CAM, { controlHighBeamAssistant: none }, S.rangeSeen({ beam: ['controlHighBeam', 3], cars: ['numberVehicles', 15], why: ['reasonSwitchOffHighBeam', 65535] }), '1', 0, true);
    [1, 2].forEach((i) => listen(CAM, { ['mainBeamAssistantDataObject' + i]: none }, obj(i), '1', 0, true));
    // power: of the whole drive, and for cars without it the engine's own from its torque; the driving mode
    listen('de.bmw.infotainment.drivingexcitement.FES', { displaySportPowertrain: (v) => { s.kw = S.power(v); }, statusActualValueTorque2: (v) => { s.torque = S.torque(v); }, statusFESVehicleDynamicSwitchHMI: (v) => { s.dmode = S.driveMode(v); } });
    listen(CDS, { statusEngineSpeed2: (v) => { s.rpm = lin(n(v, 'actualValueRPMEngineCrankshaft'), 0.25, 0, 65535); }, statusEngineTemperature: (v) => { s.oil = lin(n(v, 'temperatureEngineOilDrive'), 1, -48, 255); }, statusBattery2: (v) => { s.v12 = n(v, 'conditionBatteryChargingCondition'); } });
    listen('de.bmw.infrastructure.VehicleInformation', { statusGearboxDrive: (v) => { gearA = (v && STAGE[v.statusActualStageDrive]) ? { gear: STAGE[v.statusActualStageDrive], step: step(v.statusActualGearDrive) } : null; gears(); }, DataPowerTrain2: (v) => { gearB = v ? picked(v.statusGearSelectionDrive) : null; gears(); }, VehicleType: steering });
    // S and M: two signals have it, and not every car sends both. null: this one does not say; then the other counts, and with neither it is D
    const PROGRAM = { 0: 'D', 1: 'S', 2: 'M', DUNKELSCHALTUNG: 'D', S_MINUS_PROGRAMM: 'S', M_MINUS_PROGRAMM: 'M' }, program = [null, null], mode = (i, x) => { program[i] = PROGRAM[x] || null; s.mode = program.indexOf('M') >= 0 ? 'M' : program.indexOf('S') >= 0 ? 'S' : 'D'; };
    listen('de.bmw.powertrain.Powertrain', { dataDisplayGearboxSecure: (v) => mode(0, v && v.dummy2) }); listen('de.bmw.infotainment.misc.MDrive', { dataDisplayGearbox: (v) => mode(1, v && v.displayProgramGearbox) });
    listen('de.bmw.infotainment.KombiIF', { statusRangeTankStatus: (v) => { const r = n(v, 'range'); s.range = r === null || r >= 4095 ? null : r / 1.609344; const f = n(v, 'fluidLevelFuelTank'); s.fuel = f === null || f >= 255 ? null : f; },
        statusBordcomputerTravelData: (v) => { const h = n(v, 'rideDurationHours'), m = n(v, 'rideDurationMinutes'), w = n(v, 'wayPassed'); const ok = h !== null && m !== null && h <= 99 && m <= 59;      // (hundreds of hours: that is not this drive)
            s.trip = { min: ok ? h * 60 + m : null, mi: !ok || w === null || w >= 65535 ? null : w / 1.609344 }; }, displayRangeElectricVehicle: (v) => { const r = n(v, 'displayRangeElectricVehicle'); s.erange = r === null || r >= 4093 ? null : r / 1.609344; } });
    listen('de.bmw.infotainment.drivingexcitement.Efficiencytainment2', { statusPowerRelativHybrid: (v) => { const D = 'displayActualValuePowerRelativeDrivingElectric', R = 'displayActualValuePowerRelativeRecuperation', e = first(v, D) || first(v, R), d = e ? n(e, D) : null, r = e ? n(e, R) : null; s.power = (d === null && r === null) || d > 100 || r > 100 ? null : (d || 0) - (r || 0); },
        statusChargeOfBatteryHybrid: (v) => { const c = first(v, 'displayChargingConditionHighVoltageStorage'); s.charge = c && cfg.chargeFactor ? c.displayChargingConditionHighVoltageStorage * cfg.chargeFactor : null; } });
    // 0.1 a step in the car's own unit: bar, psi or kPa, told apart by size (as M Vitals of idrive7-apps does) -> psi
    const tyre = (x) => { if (x === null || x <= 0 || x >= 65532) return null; const p = x * 0.1; return p >= 1 && p <= 5 ? p * 14.5038 : p >= 7 && p < 60 ? p : p >= 100 && p <= 600 ? p * 0.145038 : null; }, W = { fl: 'FLH', fr: 'FRH', rl: 'RLH', rr: 'RRH' };
    listen('de.bmw.infotainment.vehicle.TPMS', { statusTyrePressure: (v) => { Object.keys(W).forEach((k) => { s.tyres[k] = tyre(n(v, 'actualValuePressureTyre' + W[k])); }); }, statusTargetTyrePressure: (v) => { Object.keys(W).forEach((k) => { s.want[k] = tyre(n(v, 'targetPressureTyre' + W[k])); }); } }, false, '1', 60000);
    listen('de.bmw.infrastructure.EnvironmentalInformation', { ExteriorTemperature: (v) => { s.outside = lin(n(v, 'temperatureExterior'), 0.5, -40, 255); } });
    const win = (pre) => S.WINDOWS.reduce((h, w) => { h[pre + w] = (v) => { const o = S.windowOpen(v, w); if (o !== null) wins[w] = o; }; return h; }, {});
    listen('de.bmw.infotainment.lsc.LSCDataSink', Object.assign(win('positionWindowRegulator'), { displayConditionHybrid: () => {}, dataRangeDisplay: () => {} }));     // (the last two only for Debug: what they count in is not known yet)
    listen('de.bmw.infotainment.vehicle.A4A', win('statusA4AWindowRegulator'));
    const onCond = (v) => { const c = conditionOf(v && v.statusConditionVehicle); if (c !== undefined) cond = c; };
    listen('de.bmw.infrastructure.VehicleCondition', { VehicleCondition: onCond, vehicleConditionNoCrc: onCond });
    return { s, lamps, raw, dayNight: null, asleep: () => cond >= 1 && cond <= 3, listen,
        state: () => Object.assign({}, s, { road: road || at.street, city: at.city }),
        parts: () => { const p = S.panels(doors, cfg.fields, right()); Object.keys(wins).forEach((w) => { p[S.windowKey(w, right())] = wins[w]; }); return p; } };
}
module.exports = { read };
