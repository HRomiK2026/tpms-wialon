window.TPMSDiag = window.TPMSDiag || {};

window.TPMSDiag.fwGuard = Object.freeze((function () {
    const DB_NAME = 'tpms_fw_snapshots_db_v1';
    const STORE_NAME = 'snapshots';
    const LS_BACKUP_KEY = 'tpms_fw_snapshots_ls_v1';
    const DB_VER = 1;

    function parseSemver(verStr) {
        const clean = String(verStr || '').trim().replace(/^v/i, '').replace(/[_\-]/g, '.');
        const m = clean.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
        if (!m) return null;
        return {
            major: parseInt(m[1], 10),
            minor: parseInt(m[2], 10),
            patch: m[3] !== undefined ? parseInt(m[3], 10) : 0,
            raw: m[0]
        };
    }

    function compareVersions(vA, vB) {
        const a = parseSemver(vA);
        const b = parseSemver(vB);
        if (!a || !b) return null;
        if (a.major !== b.major) return a.major > b.major ? 1 : -1;
        if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
        if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
        return 0;
    }

    function isBefore150(verStr) {
        const cmp = compareVersions(verStr, '1.5.0');
        if (cmp === null) return null;
        return cmp < 0;
    }

    function checkSensorResetRisk(currentFw, targetFw) {
        const curOld = isBefore150(currentFw);
        const tgtOld = isBefore150(targetFw);

        if (curOld === true && tgtOld === true) {
            return {
                willReset: false,
                level: 'safe',
                reason: 'Обе прошивки младше 1.5.0 (' + (currentFw || '?') + ' -> ' + (targetFw || '?') + ') — датчики в мониторе PM сохранятся.'
            };
        }
        if (curOld === null || tgtOld === null) {
            return {
                willReset: true,
                level: 'warn',
                reason: 'Не удалось точно определить обе версии FW (' + (currentFw || 'нет данных') + ' -> ' + (targetFw || 'неизвестно') + ') — возможен сброс датчиков! Создан слепок.'
            };
        }
        return {
            willReset: true,
            level: 'danger',
            reason: 'Переход (' + currentFw + ' -> ' + targetFw + ') затрагивает ветку 1.5.0+ — монитор PM сбросит все прописанные датчики! Обязательно восстановите их из слепка после прошивки.'
        };
    }

    function decodeLayoutAxes(layoutRaw) {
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

    function getWheelNames(cnt) {
        if (cnt === 2) return new Array('Л', 'П');
        if (cnt === 4) return new Array('ЛН', 'ЛВ', 'ПВ', 'ПН');
        if (cnt === 6) return new Array('Л1', 'Л2', 'Л3', 'П3', 'П2', 'П1');
        const arr = new Array();
        for (let i = 1; i <= cnt; i++) arr.push('К' + i);
        return arr;
    }

    function formatIdLittleEndian(rawVal) {
        if (rawVal === undefined || rawVal === null) return '';
        if (typeof rawVal === 'string') {
            const s = rawVal.trim().toUpperCase();
            return (s && s !== '0' && s !== '-') ? s : '';
        }
        const n = Number(rawVal);
        if (!Number.isFinite(n) || n === 0) return '';
        const u = (n >>> 0);
        const b0 = (u & 255).toString(16).padStart(2, '0');
        const b1 = ((u >>> 8) & 255).toString(16).padStart(2, '0');
        const b2 = ((u >>> 16) & 255).toString(16).padStart(2, '0');
        const b3 = ((u >>> 24) & 255).toString(16).padStart(2, '0');
        const full = (b0 + b1 + b2 + b3).toUpperCase();
        return full.endsWith('00') ? full.slice(0, 6) : full;
    }

    function extractSensorsFromParams(params) {
        const p = params || {};
        const sensors = new Array();

        for (let v = 1; v <= 5; v++) {
            const key = 'param4' + v + '00';
            if (!Object.prototype.hasOwnProperty.call(p, key)) continue;
            const axes = decodeLayoutAxes(Reflect.get(p, key));
            if (!axes.length) continue;

            let wheelIdx = 0;
            axes.forEach(ax => {
                const names = getWheelNames(ax.wheelsCount);
                for (let w = 1; w <= ax.wheelsCount; w++) {
                    const idx = wheelIdx++;
                    const rawId = Reflect.get(p, 'param1' + v + ax.axisNum + w);
                    const hexId = formatIdLittleEndian(rawId);
                    if (hexId) {
                        sensors.push({
                            vehIdx: v - 1,
                            wheelIdx: idx,
                            posLabel: (v > 1 ? ('ТС' + v + ' ') : '') + ax.axisNum + names.at(w - 1),
                            hexId: hexId
                        });
                    }
                }
            });
        }
        return sensors;
    }
    function openDb() {
        return new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error('IndexedDB недоступен.'));
                return;
            }
            const req = window.indexedDB.open(DB_NAME, DB_VER);
            req.onupgradeneeded = (ev) => {
                const db = ev.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('Ошибка открытия базы слепков.'));
        });
    }

    function syncToLocalStorageFallback(list) {
        try {
            localStorage.setItem(LS_BACKUP_KEY, JSON.stringify(list.slice(0, 150)));
        } catch (e) {}
    }

    function readFromLocalStorageFallback() {
        try {
            const arr = JSON.parse(localStorage.getItem(LS_BACKUP_KEY) || '[]');
            return Array.isArray(arr) ? arr : new Array();
        } catch (e) {
            return new Array();
        }
    }

    async function listSnapshots() {
        try {
            const db = await openDb();
            const list = await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).getAll();
                req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : new Array());
                req.onerror = () => reject(req.error);
            });
            list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            return list;
        } catch (e) {
            const fb = readFromLocalStorageFallback();
            fb.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            return fb;
        }
    }

    async function saveSnapshotRecord(rec) {
        const all = await listSnapshots();
        const filtered = all.filter(x => x.id !== rec.id);
        filtered.unshift(rec);
        syncToLocalStorageFallback(filtered);

        try {
            const db = await openDb();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                const req = tx.objectStore(STORE_NAME).put(rec);
                req.onsuccess = () => resolve(true);
                req.onerror = () => reject(req.error);
            });
        } catch (e) {}
        return rec;
    }

    async function findSensorsInHistory(unitId, ctx, daysBack) {
        if (!ctx || !ctx.auth) return new Array();
        const nowSec = Math.floor(Date.now() / 1000);
        const fromSec = nowSec - (Number(daysBack) || 7) * 86400;
        try {
            await ctx.auth.callApi('messages/unload', {}).catch(() => {});
            const res = await ctx.auth.callApi('messages/load_interval', {
                itemId: unitId,
                timeFrom: fromSec,
                timeTo: nowSec,
                flags: 0,
                flagsMask: 0,
                loadCount: 2000
            });
            let msgs = (res && Array.isArray(res.messages)) ? res.messages : new Array();
            const total = (res && typeof res.count === 'number') ? res.count : msgs.length;
            if (msgs.length === 0 && total > 0) {
                const mRes = await ctx.auth.callApi('messages/get_messages', { indexFrom: 0, indexTo: Math.min(total, 2000) - 1 });
                if (Array.isArray(mRes)) msgs = mRes;
            }
            for (let i = msgs.length - 1; i >= 0; i--) {
                const m = msgs.at(i);
                if (!m || !m.p) continue;
                const found = extractSensorsFromParams(m.p);
                if (found.length > 0) return found;
            }
        } catch (e) {}
        return new Array();
    }

    async function createPreUpdateSnapshot(unit, ctx, targetFw, targetFileName) {
        const st = (ctx && ctx.getUnitState)
            ? ctx.getUnitState(unit.id)
            : { workParams: (unit && unit.lmsg && unit.lmsg.p) || {}, fwVersion: '', workTime: 0 };
        const p = st.workParams || {};
        let sensors = extractSensorsFromParams(p);
        if (!sensors.length) {
            sensors = await findSensorsInHistory(unit.id, ctx, 7);
        }

        const curFw = String(st.fwVersion || '').trim();
        const risk = checkSensorResetRisk(curFw, targetFw);
        const nowSec = Math.floor(Date.now() / 1000);

        const rec = {
            id: 'snap_' + unit.id + '_' + nowSec + '_' + String(Math.random()).slice(2, 6),
            unitId: unit.id,
            unitName: unit.nm || ('ID ' + unit.id),
            createdAt: nowSec,
            workTimeAtSnap: st.workTime || 0,
            oldFw: curFw,
            targetFw: String(targetFw || '').trim(),
            targetFileName: String(targetFileName || '').trim(),
            willReset: risk.willReset,
            riskReason: risk.reason,
            sensors: sensors,
            status: risk.willReset ? 'pending_restore' : 'safe_no_reset',
            restoredAt: 0
        };

        await saveSnapshotRecord(rec);
        return rec;
    }

    async function markSnapshotRestored(snapId) {
        const all = await listSnapshots();
        const found = all.find(x => x.id === snapId);
        if (!found) return;
        found.status = 'restored';
        found.restoredAt = Math.floor(Date.now() / 1000);
        await saveSnapshotRecord(found);
    }

    async function deleteSnapshot(snapId) {
        const all = await listSnapshots();
        const next = all.filter(x => x.id !== snapId);
        syncToLocalStorageFallback(next);
        try {
            const db = await openDb();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                const req = tx.objectStore(STORE_NAME).delete(snapId);
                req.onsuccess = () => resolve(true);
                req.onerror = () => reject(req.error);
            });
        } catch (e) {}
    }

    function buildRestoreCommands(snapshot) {
        const cmds = new Array();
        const list = (snapshot && Array.isArray(snapshot.sensors)) ? snapshot.sensors : new Array();
        list.forEach(s => {
            if (s && s.hexId) {
                cmds.push('sensor ' + Number(s.vehIdx) + ' ' + Number(s.wheelIdx) + ' ' + String(s.hexId).toUpperCase());
            }
        });
        if (cmds.length > 0) {
            cmds.push('save');
        }
        return cmds;
    }

    async function recoverSensorsFromWialonHistory(unit, ctx, daysBack) {
        if (!unit || !ctx || !ctx.auth) throw new Error('Нет подключения к Wialon.');
        const foundSensors = await findSensorsInHistory(unit.id, ctx, daysBack || 14);
        if (!foundSensors.length) {
            throw new Error('В истории Wialon за последние ' + (daysBack || 14) + ' дн. не найдено пакетов с прописанными ID датчиков.');
        }
        const now = Math.floor(Date.now() / 1000);
        const rec = {
            id: 'hist_' + unit.id + '_' + now + '_' + String(Math.random()).slice(2, 6),
            unitId: unit.id,
            unitName: unit.nm || ('ID ' + unit.id),
            createdAt: now,
            workTimeAtSnap: 0,
            oldFw: '',
            targetFw: '',
            targetFileName: 'Из архива Wialon',
            willReset: true,
            riskReason: 'Восстановлено из архивного сообщения Wialon.',
            sensors: foundSensors,
            status: 'pending_restore',
            restoredAt: 0
        };
        await saveSnapshotRecord(rec);
        return rec;
    }

    async function exportSnapshotsJson() {
        const all = await listSnapshots();
        const json = JSON.stringify({ exportedAt: Math.floor(Date.now() / 1000), snapshots: all }, null, 2);
        const blob = new Blob(new Array(json), { type: 'application/json;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'pm_sensors_snapshots_' + new Date().toISOString().slice(0, 10) + '.json';
        a.click();
    }

    async function importSnapshotsJson(file) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const list = (parsed && Array.isArray(parsed.snapshots)) ? parsed.snapshots : new Array();
        let count = 0;
        for (let i = 0; i < list.length; i++) {
            const it = list.at(i);
            if (it && it.id && it.unitId && Array.isArray(it.sensors)) {
                await saveSnapshotRecord(it);
                count++;
            }
        }
        return count;
    }

    return {
        parseSemver: parseSemver,
        compareVersions: compareVersions,
        checkSensorResetRisk: checkSensorResetRisk,
        extractSensorsFromParams: extractSensorsFromParams,
        listSnapshots: listSnapshots,
        createPreUpdateSnapshot: createPreUpdateSnapshot,
        markSnapshotRestored: markSnapshotRestored,
        deleteSnapshot: deleteSnapshot,
        buildRestoreCommands: buildRestoreCommands,
        recoverSensorsFromWialonHistory: recoverSensorsFromWialonHistory,
        exportSnapshotsJson: exportSnapshotsJson,
        importSnapshotsJson: importSnapshotsJson
    };
})());
