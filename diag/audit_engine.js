window.TPMSDiag = window.TPMSDiag || {};

window.TPMSDiag.auditEngine = Object.freeze((function () {

    function evaluateUnit(unit, ctx, offlineHours, latestFwObj) {
        const analyzed = (window.TPMSAdapter && typeof window.TPMSAdapter.analyzeUnit === 'function')
            ? window.TPMSAdapter.analyzeUnit(unit, ctx, offlineHours)
            : null;

        const st = analyzed ? analyzed.state : ((ctx && ctx.getUnitState) ? ctx.getUnitState(unit.id) : { workParams: {}, workTime: 0, fwVersion: '', updateProgress: null });
        const customFields = analyzed ? analyzed.customFields : {};
        const proto = analyzed ? analyzed.protocol : 'unknown';
        const vehicles = analyzed ? analyzed.vehicles : new Array();
        const typeName = (customFields['Тип ТС'] || '').trim() || 'Не указан';

        const nowSec = Math.floor(Date.now() / 1000);
        const isOffline = !st.workTime || ((nowSec - st.workTime) > (offlineHours || 2) * 3600);

        const curFw = String(st.fwVersion || '').trim();
        const targetFw = (latestFwObj && latestFwObj.version) ? String(latestFwObj.version).trim() : '';
        const guard = window.TPMSDiag.fwGuard;

        let fwStatus = 'na';
        let fwNote = '—';
        let resetRisk = null;

        if (proto === 'pulse_mining') {
            if (!targetFw) {
                fwStatus = curFw ? 'ok' : 'unknown';
                fwNote = curFw ? ('FW: ' + curFw + ' (эталон в базе не задан)') : 'Версия FW не получена';
            } else if (!curFw) {
                fwStatus = 'unknown';
                fwNote = 'Нет данных param32700 (эталон: ' + targetFw + ')';
                if (guard) resetRisk = guard.checkSensorResetRisk('', targetFw);
            } else {
                const cmp = guard ? guard.compareVersions(curFw, targetFw) : null;
                if (cmp !== null) {
                    if (cmp < 0) {
                        fwStatus = 'outdated';
                        fwNote = 'Устарела: ' + curFw + ' -> ' + targetFw;
                        if (guard) resetRisk = guard.checkSensorResetRisk(curFw, targetFw);
                    } else if (cmp === 0) {
                        fwStatus = 'ok';
                        fwNote = 'Актуальна (' + curFw + ')';
                    } else {
                        fwStatus = 'ok';
                        fwNote = 'Новее эталона (' + curFw + ' > ' + targetFw + ')';
                    }
                } else if (curFw !== targetFw) {
                    fwStatus = 'outdated';
                    fwNote = 'Отличается: ' + curFw + ' -> ' + targetFw;
                    if (guard) resetRisk = guard.checkSensorResetRisk(curFw, targetFw);
                } else {
                    fwStatus = 'ok';
                    fwNote = 'Актуальна (' + curFw + ')';
                }
            }
        } else if (proto === 'mielta_m3') {
            fwNote = 'Mielta M3';
        } const hwProblems = new Array();
        let lostSensors = 0;
        let warnSensors = 0;
        let weakSignalSensors = 0;
        let emptySlots = 0;
        let totalSensors = 0;

        vehicles.forEach(veh => {
            veh.axes.forEach(ax => {
                ax.wheels.forEach(w => {
                    totalSensors++;
                    if (w.idHex === '-' && w.pressBar === null) {
                        emptySlots++;
                        hwProblems.push(w.posLabel + ': не прописан датчик');
                        return;
                    }
                    const alertsList = w.alerts || new Array();
                    const hasLost = alertsList.some(a => a.bit === 3);
                    const hasLeak = alertsList.some(a => a.bit === 4);
                    const hasWarn = alertsList.some(a => a.bit === 5 || a.bit === 7);

                    if (hasLost || w.pressBar === null) {
                        lostSensors++;
                        hwProblems.push(w.posLabel + ' (' + w.idHex + '): таймаут связи с датчиком');
                    }
                    if (hasLeak) {
                        lostSensors++;
                        hwProblems.push(w.posLabel + ' (' + w.idHex + '): утечка воздуха');
                    }
                    if (hasWarn) {
                        warnSensors++;
                        alertsList.filter(a => a.bit === 5 || a.bit === 7).forEach(a => {
                            hwProblems.push(w.posLabel + ' (' + w.idHex + '): ' + a.text.toLowerCase());
                        });
                    }
                    if (w.snrVal !== null) {
                        const minGood = (w.protocol === 'mielta_m3') ? 15 : 5;
                        if (w.snrVal < minGood) {
                            weakSignalSensors++;
                            hwProblems.push(w.posLabel + ': слабый сигнал (' + w.snrVal + ')');
                        }
                    }
                });
            });
        });

        let diagStatus = 'ok';
        if (isOffline) diagStatus = 'offline';
        else if (lostSensors > 0 || emptySlots > 0) diagStatus = 'hw_crit';
        else if (warnSensors > 0 || weakSignalSensors > 0) diagStatus = 'hw_warn';
        else if (fwStatus === 'outdated') diagStatus = 'fw_outdated';
        else if (!vehicles.length) diagStatus = 'no_layout';

        return {
            unit: unit,
            state: st,
            protocol: proto,
            customFields: customFields,
            typeName: typeName,
            isOffline: isOffline,
            curFw: curFw,
            targetFw: targetFw,
            fwStatus: fwStatus,
            fwNote: fwNote,
            resetRisk: resetRisk,
            diagStatus: diagStatus,
            totalSensors: totalSensors,
            lostSensors: lostSensors,
            lowBatSensors: warnSensors,
            weakSignalSensors: weakSignalSensors,
            emptySlots: emptySlots,
            hwProblems: hwProblems
        };
    }

    function runFleetAudit(units, ctx, offlineHours, latestFwObj) {
        const list = (units || new Array()).slice().sort((a, b) => (a.nm || '').toLowerCase().localeCompare((b.nm || '').toLowerCase(), 'ru', { numeric: true }));
        return list.map(u => evaluateUnit(u, ctx, offlineHours, latestFwObj));
    }

    return {
        evaluateUnit: evaluateUnit,
        runFleetAudit: runFleetAudit
    };
})());