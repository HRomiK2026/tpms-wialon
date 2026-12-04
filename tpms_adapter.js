window.TPMSAdapter = Object.freeze((function () {
    const PSI_TO_BAR = 0.0689476;

    function getUnitCustomFields(unit) {
        const map = {};
        const flds = (unit && unit.flds) ? Object.values(unit.flds) : new Array();
        flds.forEach(f => {
            if (f && f.n) {
                const name = String(f.n).trim();
                const val = String(f.v || '').trim();
                if (!Object.prototype.hasOwnProperty.call(map, name) || (!map[name] && val)) {
                    map[name] = val;
                }
            }
        });
        return map;
    }

    function parseLayoutFormula(formulaStr) {
        const clean = String(formulaStr || '').trim();
        if (!clean) return new Array();
        const parts = clean.split(/[\-\/\s,;]+/).map(x => parseInt(x, 10)).filter(n => Number.isFinite(n) && n > 0 && n <= 8);
        const axes = new Array();
        parts.forEach((cnt, idx) => {
            axes.push({ axisNum: idx + 1, wheelsCount: cnt });
        });
        return axes;
    }

    function decodePmLayoutHex(layoutRaw) {
        const num = Number(layoutRaw);
        if (!Number.isFinite(num) || num <= 0) return new Array();
        const hex = (num >>> 0).toString(16).toUpperCase().padStart(8, '0');
        const axes = new Array();
        for (let i = 0; i < hex.length; i++) {
            const cnt = parseInt(hex.charAt(i), 16);
            if (cnt > 0) axes.push({ axisNum: axes.length + 1, wheelsCount: cnt });
        }
        return axes;
    }

    function getWheelShortNames(cnt) {
        if (cnt === 2) return new Array('Л', 'П');
        if (cnt === 4) return new Array('ЛН', 'ЛВ', 'ПВ', 'ПН');
        if (cnt === 6) return new Array('Л1', 'Л2', 'Л3', 'П3', 'П2', 'П1');
        const arr = new Array();
        for (let i = 1; i <= cnt; i++) arr.push('К' + i);
        return arr;
    }

    function formatIdLittleEndian(rawVal) {
        if (rawVal === undefined || rawVal === null) return '-';
        if (typeof rawVal === 'string') return rawVal.trim().toUpperCase() || '-';
        const n = Number(rawVal);
        if (!Number.isFinite(n) || n === 0) return '-';
        const u = (n >>> 0);
        const b0 = (u & 255).toString(16).padStart(2, '0');
        const b1 = ((u >>> 8) & 255).toString(16).padStart(2, '0');
        const b2 = ((u >>> 16) & 255).toString(16).padStart(2, '0');
        const b3 = ((u >>> 24) & 255).toString(16).padStart(2, '0');
        const full = (b0 + b1 + b2 + b3).toUpperCase();
        return full.endsWith('00') ? full.slice(0, 6) : full;
    }

    function detectProtocolId(params) {
        const p = params || {};
        const keys = Object.keys(p);
        for (let i = 0; i < keys.length; i++) {
            const k = keys.at(i);
            if (/^param4[1-5]00$/.test(k) || /^param[1-5][1-8][1-6]$/.test(k)) return 'pulse_mining';
        }
        for (let i = 0; i < keys.length; i++) {
            const k = keys.at(i);
            if (/^(psi|sn|alarm)[0-9]_\d+$/.test(k)) return 'mielta_m3';
        }
        return 'unknown';
    }

    function detectBestMieltaUnitIdx(params) {
        const p = params || {};
        let bestIdx = 0;
        let bestScore = -1;
        for (let idx = 0; idx <= 9; idx++) {
            let score = 0;
            const prefix = 'psi' + idx + '_';
            Object.keys(p).forEach(k => {
                if (k.startsWith(prefix)) {
                    const v = Number(Reflect.get(p, k));
                    if (Number.isFinite(v) && v > 0 && v < 255) score += 10;
                    else score += 1;
                }
            });
            if (score > bestScore && score > 0) {
                bestScore = score;
                bestIdx = idx;
            }
        }
        return bestIdx;
    }

    function getTireLimitsConfig(customFields) {
        const cfg = window.TPMSConfig || {};
        const tireSize = customFields['Типоразмер шин'] || '';
        const tireMap = cfg.tireLimits || {};
        const def = cfg.defaultLimits || { minPct: 15, maxPct: 25, nomBar: 6.5 };
        if (tireSize && Object.prototype.hasOwnProperty.call(tireMap, tireSize)) {
            return tireMap[tireSize];
        }
        return def;
    }

    function resolveLayoutAxes(protoId, params, customFields, mieltaUnitIdx) {
        if (customFields['Колёсная схема']) {
            const byCustom = parseLayoutFormula(customFields['Колёсная схема']);
            if (byCustom.length > 0) return byCustom;
        }
        if (protoId === 'pulse_mining') {
            const byPm = decodePmLayoutHex(Reflect.get(params, 'param4100'));
            if (byPm.length > 0) return byPm;
        }
        const cfg = window.TPMSConfig || {};
        const unitType = customFields['Тип ТС'] || '';
        const typeLayouts = cfg.typeLayouts || {};
        if (unitType && Object.prototype.hasOwnProperty.call(typeLayouts, unitType)) {
            const byType = parseLayoutFormula(typeLayouts[unitType]);
            if (byType.length > 0) return byType;
        }
        if (protoId === 'mielta_m3') {
            const axes = new Array();
            const axisBases = new Array(16, 32, 48, 64);
            axisBases.forEach((base, idx) => {
                const c1 = 'sn' + mieltaUnitIdx + '_' + (base + 1);
                const c2 = 'sn' + mieltaUnitIdx + '_' + (base + 2);
                const c3 = 'sn' + mieltaUnitIdx + '_' + (base + 3);
                const c4 = 'sn' + mieltaUnitIdx + '_' + (base + 4);
                const hasInner = Object.prototype.hasOwnProperty.call(params, c2) || Object.prototype.hasOwnProperty.call(params, c3);
                const hasOuter = Object.prototype.hasOwnProperty.call(params, c1) || Object.prototype.hasOwnProperty.call(params, c4);
                if (hasInner) axes.push({ axisNum: idx + 1, wheelsCount: 4 });
                else if (hasOuter) axes.push({ axisNum: idx + 1, wheelsCount: 2 });
            });
            if (axes.length > 0) return axes;
        }
        return new Array();
    }
    function getMieltaPosCode(axisNum, wheelsCount, wheelIdxZero) {
        const base = axisNum * 16;
        if (wheelsCount === 2) {
            return wheelIdxZero === 0 ? (base + 1) : (base + 4);
        }
        if (wheelsCount === 4) {
            return base + 1 + wheelIdxZero;
        }
        return base + 1 + wheelIdxZero;
    }

    function analyzePulseMining(unit, state, params, customFields, tireCfg, offlineHours) {
        const protos = window.TPMSProtocols || {};
        const pmCfg = protos.pulse_mining || {};
        const alertBits = pmCfg.alertBits || new Array();
        const vehicles = new Array();
        let hasCrit = false;
        let hasWarn = false;
        const allIssues = new Array();

        for (let v = 1; v <= 5; v++) {
            const key = 'param4' + v + '00';
            let axes = new Array();
            if (v === 1) {
                axes = resolveLayoutAxes('pulse_mining', params, customFields, 0);
            } else if (Object.prototype.hasOwnProperty.call(params, key)) {
                axes = decodePmLayoutHex(Reflect.get(params, key));
            }
            if (!axes.length) continue;

            const vehObj = { vNum: v, vehIdx: v - 1, axes: new Array() };
            axes.forEach(ax => {
                const names = getWheelShortNames(ax.wheelsCount);
                const axObj = { axisNum: ax.axisNum, wheelsCount: ax.wheelsCount, wheels: new Array() };

                for (let w = 1; w <= ax.wheelsCount; w++) {
                    const posLabel = ax.axisNum + names.at(w - 1);
                    const pKey = 'param' + v + ax.axisNum + w;
                    const tKey = 'param9' + v + ax.axisNum + w;
                    const rawPress = Reflect.get(params, pKey);
                    const rawTemp = Reflect.get(params, tKey);
                    const rawId = Reflect.get(params, 'param1' + v + ax.axisNum + w);
                    const rawAlert = Reflect.get(params, 'param2' + v + ax.axisNum + w);
                    const rawRef = Reflect.get(params, 'param3' + v + ax.axisNum + w);
                    const rawMinPct = Reflect.get(params, 'param10' + v + ax.axisNum + w);
                    const rawMaxPct = Reflect.get(params, 'param11' + v + ax.axisNum + w);
                    const rawSnr = Reflect.get(params, 'param12' + v + ax.axisNum + w);

                    const pressBar = (rawPress !== undefined && Number.isFinite(Number(rawPress)) && Number(rawPress) > 0)
                        ? (Math.round((Number(rawPress) / 100000) * 100) / 100) : null;
                    const tempC = (rawTemp !== undefined && Number.isFinite(Number(rawTemp)) && Number(rawTemp) > 0)
                        ? (Math.round((Number(rawTemp) - 273.15) * 10) / 10) : null;

                    const hiddenRef = (rawRef !== undefined && Number.isFinite(Number(rawRef)) && Number(rawRef) > 0)
                        ? (Number(rawRef) / 100000) : tireCfg.nomBar;
                    const minPct = Number.isFinite(Number(rawMinPct)) ? Number(rawMinPct) : tireCfg.minPct;
                    const maxPct = Number.isFinite(Number(rawMaxPct)) ? Number(rawMaxPct) : tireCfg.maxPct;
                    const lowLim = hiddenRef ? (Math.round(hiddenRef * (1 - minPct / 100) * 100) / 100) : null;
                    const highLim = hiddenRef ? (Math.round(hiddenRef * (1 + maxPct / 100) * 100) / 100) : null;

                    const idHex = formatIdLittleEndian(rawId);
                    const snrVal = (rawSnr !== undefined && Number.isFinite(Number(rawSnr))) ? Number(rawSnr) : null;

                    const alerts = new Array();
                    const mask = Number(rawAlert);
                    if (Number.isFinite(mask) && mask > 0) {
                        const u = (mask >>> 0);
                        alertBits.forEach(b => { if ((u & (1 << b.bit)) !== 0) alerts.push(b); });
                    }

                    let wStatus = 'ok';
                    if (idHex === '-' && pressBar === null) {
                        wStatus = 'empty';
                    } else {
                        if (alerts.some(a => a.sev === 'crit')) { wStatus = 'crit'; hasCrit = true; }
                        else if (alerts.some(a => a.sev === 'warn')) { wStatus = 'warn'; hasWarn = true; }
                        else if (lowLim !== null && highLim !== null && pressBar !== null) {
                            if (pressBar < lowLim || pressBar > highLim) {
                                wStatus = 'crit';
                                hasCrit = true;
                                alerts.push({ bit: -1, text: 'Давление вне нормы (' + lowLim.toFixed(2) + '..' + highLim.toFixed(2) + ' bar)', sev: 'crit' });
                            }
                        }
                    }

                    alerts.forEach(al => { allIssues.push(posLabel + ': ' + al.text); });
                    axObj.wheels.push({
                        protocol: 'pulse_mining',
                        pKey: pKey, tKey: tKey,
                        vNum: v, axisNum: ax.axisNum, wheelNum: w,
                        posLabel: posLabel, pressBar: pressBar, tempC: tempC,
                        lowLim: lowLim, highLim: highLim, minPct: minPct, maxPct: maxPct,
                        idHex: idHex, snrVal: snrVal, alerts: alerts, status: wStatus
                    });
                }
                vehObj.axes.push(axObj);
            });
            vehicles.push(vehObj);
        }

        return { vehicles: vehicles, hasCrit: hasCrit, hasWarn: hasWarn, allIssues: allIssues };
    }

    function analyzeMieltaM3(unit, state, params, customFields, tireCfg) {
        const protos = window.TPMSProtocols || {};
        const mCfg = protos.mielta_m3 || {};
        const alarmMap = mCfg.alarmCodes || {};
        const mIdx = detectBestMieltaUnitIdx(params);
        const axes = resolveLayoutAxes('mielta_m3', params, customFields, mIdx);

        const vehicles = new Array();
        let hasCrit = false;
        let hasWarn = false;
        const allIssues = new Array();

        if (!axes.length) return { vehicles: vehicles, hasCrit: false, hasWarn: false, allIssues: allIssues };

        const vehObj = { vNum: 1, vehIdx: 0, axes: new Array() };
        axes.forEach(ax => {
            const names = getWheelShortNames(ax.wheelsCount);
            const axObj = { axisNum: ax.axisNum, wheelsCount: ax.wheelsCount, wheels: new Array() };

            for (let w = 1; w <= ax.wheelsCount; w++) {
                const posLabel = ax.axisNum + names.at(w - 1);
                const code = getMieltaPosCode(ax.axisNum, ax.wheelsCount, w - 1);
                const suffix = mIdx + '_' + code;

                const pKey = 'psi' + suffix;
                const tKey = 'temp' + suffix;
                const rawPsi = Reflect.get(params, pKey);
                const rawTemp = Reflect.get(params, tKey);
                const rawSn = Reflect.get(params, 'sn' + suffix);
                const rawAlarm = Reflect.get(params, 'alarm' + suffix);
                const rawRef = Reflect.get(params, 'ref' + suffix);
                const rawRfq = Reflect.get(params, 'rfq' + suffix);
                const rawTout = Reflect.get(params, 'tout' + suffix);

                const numPsi = Number(rawPsi);
                const pressBar = (rawPsi !== undefined && Number.isFinite(numPsi) && numPsi > 0 && numPsi < 255)
                    ? (Math.round(numPsi * PSI_TO_BAR * 100) / 100) : null;

                const numTemp = Number(rawTemp);
                const tempC = (rawTemp !== undefined && Number.isFinite(numTemp) && numTemp > -128 && numTemp < 200)
                    ? (Math.round(numTemp * 10) / 10) : null;

                const numRef = Number(rawRef);
                const hiddenRef = (rawRef !== undefined && Number.isFinite(numRef) && numRef > 0 && numRef < 255)
                    ? (numRef * PSI_TO_BAR) : tireCfg.nomBar;

                const minPct = tireCfg.minPct;
                const maxPct = tireCfg.maxPct;
                const lowLim = hiddenRef ? (Math.round(hiddenRef * (1 - minPct / 100) * 100) / 100) : null;
                const highLim = hiddenRef ? (Math.round(hiddenRef * (1 + maxPct / 100) * 100) / 100) : null;

                const idHex = (rawSn !== undefined && rawSn !== null && String(rawSn).trim() !== '' && String(rawSn) !== '0')
                    ? String(rawSn).trim().toUpperCase() : '-';

                const numRfq = Number(rawRfq);
                const snrVal = (rawRfq !== undefined && Number.isFinite(numRfq) && numRfq !== 128) ? numRfq : null;

                const alerts = new Array();
                const alCode = Number(rawAlarm);
                if (Number.isFinite(alCode) && alCode > 0) {
                    if (Object.prototype.hasOwnProperty.call(alarmMap, alCode)) {
                        alerts.push(alarmMap[alCode]);
                    } else {
                        alerts.push({ bit: -1, text: 'Тревога монитора (код ' + alCode + ')', sev: 'crit' });
                    }
                }
                const numTout = Number(rawTout);
                if (Number.isFinite(numTout) && numTout >= 15 && numTout < 255 && !alerts.some(a => a.bit === 5)) {
                    alerts.push({ bit: 5, text: 'Нет связи с датчиком (' + numTout + ' мин)', sev: 'crit' });
                }

                let wStatus = 'ok';
                if (idHex === '-' && pressBar === null) {
                    wStatus = 'empty';
                } else {
                    if (alerts.some(a => a.sev === 'crit')) { wStatus = 'crit'; hasCrit = true; }
                    else if (alerts.some(a => a.sev === 'warn')) { wStatus = 'warn'; hasWarn = true; }
                    else if (lowLim !== null && highLim !== null && pressBar !== null) {
                        if (pressBar < lowLim || pressBar > highLim) {
                            wStatus = 'crit';
hasCrit = true;
alerts.push({ bit: -1, text: 'Давление вне нормы (' + lowLim.toFixed(2) + '..' + highLim.toFixed(2) + ' bar)', sev: 'crit' });
}
}
}
alerts.forEach(al => { allIssues.push(posLabel + ': ' + al.text); });
axObj.wheels.push({
protocol: 'mielta_m3',
pKey: pKey, tKey: tKey,
vNum: 1, axisNum: ax.axisNum, wheelNum: w,
posLabel: posLabel, pressBar: pressBar, tempC: tempC,
lowLim: lowLim, highLim: highLim, minPct: minPct, maxPct: maxPct,
idHex: idHex, snrVal: snrVal, alerts: alerts, status: wStatus
});
}
vehObj.axes.push(axObj);
});
vehicles.push(vehObj);
return { vehicles: vehicles, hasCrit: hasCrit, hasWarn: hasWarn, allIssues: allIssues };
}
function analyzeUnit(unit, ctx, offlineHours) {
const st = (ctx && ctx.getUnitState)
? ctx.getUnitState(unit.id)
: { workParams: (unit && unit.lmsg && unit.lmsg.p) || {}, workTime: (unit && unit.lmsg && unit.lmsg.t) || 0, fwVersion: '' };
const p = st.workParams || {};
const nowSec = Math.floor(Date.now() / 1000);
const isOffline = !st.workTime || ((nowSec - st.workTime) > (offlineHours || 2) * 3600);
const customFields = getUnitCustomFields(unit);
const tireCfg = getTireLimitsConfig(customFields);
const protoId = detectProtocolId(p);
let parsed = { vehicles: new Array(), hasCrit: false, hasWarn: false, allIssues: new Array() };
if (protoId === 'mielta_m3') {
parsed = analyzeMieltaM3(unit, st, p, customFields, tireCfg);
} else {
parsed = analyzePulseMining(unit, st, p, customFields, tireCfg, offlineHours);
}
let summaryStatus = 'ok';
if (isOffline) summaryStatus = 'offline';
else if (parsed.hasCrit) summaryStatus = 'crit';
else if (parsed.hasWarn) summaryStatus = 'warn';
else if (!parsed.vehicles.length) summaryStatus = 'nodata';
return {
unit: unit,
state: st,
protocol: protoId,
customFields: customFields,
vehicles: parsed.vehicles,
summaryStatus: summaryStatus,
allIssues: parsed.allIssues
};
}
function extractWheelPoint(msgParams, wheelMeta) {
if (!msgParams || !wheelMeta) return null;
const pKey = wheelMeta.pKey || ('param' + wheelMeta.vNum + wheelMeta.axisNum + wheelMeta.wheelNum);
const tKey = wheelMeta.tKey || ('param9' + wheelMeta.vNum + wheelMeta.axisNum + wheelMeta.wheelNum);
if (!Object.prototype.hasOwnProperty.call(msgParams, pKey)) return null;
const rawP = Number(Reflect.get(msgParams, pKey));
if (!Number.isFinite(rawP) || rawP <= 0) return null;
let bar = null;
let tempC = null;
if (wheelMeta.protocol === 'mielta_m3') {
if (rawP >= 255) return null;
bar = Math.round(rawP * PSI_TO_BAR * 100) / 100;
if (Object.prototype.hasOwnProperty.call(msgParams, tKey)) {
const rawT = Number(Reflect.get(msgParams, tKey));
if (Number.isFinite(rawT) && rawT > -128 && rawT < 200) {
tempC = Math.round(rawT * 10) / 10;
}
}
} else {
bar = Math.round((rawP / 100000) * 100) / 100;
if (Object.prototype.hasOwnProperty.call(msgParams, tKey)) {
const rawT = Number(Reflect.get(msgParams, tKey));
if (Number.isFinite(rawT) && rawT > 0) {
tempC = Math.round((rawT - 273.15) * 10) / 10;
}
}
}
return { bar: bar, tempC: tempC };
}
return {
analyzeUnit: analyzeUnit,
extractWheelPoint: extractWheelPoint,
getUnitCustomFields: getUnitCustomFields
};
})());