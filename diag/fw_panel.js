window.TPMSDiag = window.TPMSDiag || {};

window.TPMSDiag.fwPanel = Object.freeze((function () {
    const FW_CMD_NAME = '_PM_FW_UPD';
    const CMD_DEF_NAME = '_PM_AUTO';
    let isBusy = false;

    function fmtTime(sec) {
        if (!sec) return '—';
        const d = new Date(sec * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' +
               pad(d.getHours()) + ':' + pad(d.getMinutes());
    }

    async function removeNamedCommandDefs(ctx, unitId, targetName) {
        const res = await ctx.auth.callApi('core/search_item', { id: unitId, flags: 524289 });
        const cmds = (res && res.item && Array.isArray(res.item.cmds)) ? res.item.cmds : new Array();
        for (let i = 0; i < cmds.length; i++) {
            const c = cmds.at(i);
            if (c && c.n === targetName) {
                await ctx.auth.callApi('unit/update_command_definition', { itemId: unitId, id: c.id, callMode: 'delete' }).catch(() => {});
            }
        }
    }

    async function createFreshFwCommand(ctx, unitId) {
        await removeNamedCommandDefs(ctx, unitId, FW_CMD_NAME);
        const created = await ctx.auth.callApi('unit/update_command_definition', {
            itemId: unitId, id: 0, callMode: 'create', n: FW_CMD_NAME, c: 'snd_fw', l: 'tcp', p: '', a: 0
        });
        if (Array.isArray(created) && created.length > 1 && created.at(1) && created.at(1).id) {
            return { id: created.at(1).id, name: FW_CMD_NAME };
        }
        const res2 = await ctx.auth.callApi('core/search_item', { id: unitId, flags: 524289 });
        const cmds2 = (res2 && res2.item && Array.isArray(res2.item.cmds)) ? res2.item.cmds : new Array();
        const found2 = cmds2.find(c => c && c.n === FW_CMD_NAME);
        if (!found2) throw new Error('Не удалось создать команду прошивки в Wialon.');
        return { id: found2.id, name: found2.n };
    }

    async function ensureTextCommandDef(ctx, unitId) {
        const res = await ctx.auth.callApi('core/search_item', { id: unitId, flags: 524289 });
        const cmds = (res && res.item && Array.isArray(res.item.cmds)) ? res.item.cmds : new Array();
        const ex = cmds.find(c => c && c.n === CMD_DEF_NAME && c.c === 'custom_msg');
        if (ex) {
            if (ex.l !== 'tcp' || Number(ex.a) !== 1) {
                await ctx.auth.callApi('unit/update_command_definition', {
                    itemId: unitId, id: ex.id, callMode: 'update', n: ex.n, c: 'custom_msg', l: 'tcp', p: '', a: 1
                });
            }
            return ex.name || CMD_DEF_NAME;
        }
        await ctx.auth.callApi('unit/update_command_definition', {
            itemId: unitId, id: 0, callMode: 'create', n: CMD_DEF_NAME, c: 'custom_msg', l: 'tcp', p: '', a: 1
        });
        return CMD_DEF_NAME;
    }

    async function uploadCfgUniversal(ctx, unitId, cmdDefId, blob, fileName) {
        if (window.WialonTransport && typeof window.WialonTransport.uploadUnitCfgFile === 'function') {
            return window.WialonTransport.uploadUnitCfgFile(ctx.auth, unitId, cmdDefId, blob, fileName);
        }
        const sid = await ctx.auth.getSid();
        const fd = new FormData();
        fd.append('sid', sid);
        fd.append('svc', 'unit/upload_cfg');
        fd.append('params', JSON.stringify({ itemId: unitId, id: cmdDefId }));
        fd.append('file', blob, fileName);
        const resp = await fetch(ctx.auth.getBaseUrl() + '/wialon/ajax.html', { method: 'POST', body: fd });
        const upData = await resp.json();
        if (upData && upData.error) throw new Error('upload_cfg код ' + upData.error);
        return { ok: true, mode: 'fetch' };
    }

    async function batchUpdateFirmware(itemsToUpdate, fwId, timeoutSec, ctx, onProgress, onDone) {
        if (isBusy || !ctx || !ctx.auth) return;
        const store = window.TPMSFirmwareStore;
        const guard = window.TPMSDiag.fwGuard;
        if (!store || !guard) {
            alert('Не подключены модули firmware_store.js или diag/fw_guard.js.');
            return;
        }
        if (!itemsToUpdate.length) {
            alert('Отметьте галочками объекты Pulse Mining для обновления прошивки.');
            return;
        }

        let fwObj = null;
        try {
            fwObj = await store.getFirmwareBlob(fwId);
        } catch (err) {
            alert('Ошибка чтения прошивки из базы сайта: ' + err.message);
            return;
        }

        const targetVer = String(fwObj.version || store.guessVersionFromName(fwObj.fileName) || '').trim();
        const dangerUnits = new Array();
        itemsToUpdate.forEach(it => {
            const risk = guard.checkSensorResetRisk(it.curFw, targetVer);
            if (risk.willReset) {
                dangerUnits.push((it.unit.nm || ('ID ' + it.unit.id)) + ' (' + (it.curFw || 'нет FW') + ' -> ' + (targetVer || '?') + ')');
            }
        });

        let msg = 'Будет запущено обновление прошивки «' + fwObj.fileName + '» (версия ' + (targetVer || '?') + ') для ' + itemsToUpdate.length + ' ТС.\n\n';
        if (dangerUnits.length > 0) {
            msg += 'ВНИМАНИЕ! Переход затрагивает прошивку 1.5.0+ — монитор PM СБРОСИТ прописанные датчики на объектах:\n• ' +
                   dangerUnits.join('\n• ') +
                   '\n\nПеред отправкой прошивки программа автоматически сохранит слепки датчиков в постоянную базу.\nПродолжить?';
        } else {
            msg += 'Обе прошивки младше 1.5.0 — датчики сохранятся. Продолжить?';
        }
        if (!confirm(msg)) return;

        isBusy = true;
        let okCount = 0;
        let errCount = 0;
        const errDetails = new Array();

        for (let i = 0; i < itemsToUpdate.length; i++) {
            const it = itemsToUpdate.at(i);
            const uName = it.unit.nm || ('ID ' + it.unit.id);
            if (onProgress) onProgress('[' + (i + 1) + '/' + itemsToUpdate.length + '] ' + uName + ': снятие слепка датчиков и отправка FW...');

            try {
                await guard.createPreUpdateSnapshot(it.unit, ctx, targetVer, fwObj.fileName);
                const cmdDef = await createFreshFwCommand(ctx, it.unit.id);
                await uploadCfgUniversal(ctx, it.unit.id, cmdDef.id, fwObj.blob, fwObj.fileName);

                await ctx.auth.callApi('unit/exec_cmd', {
                    itemId: it.unit.id,
                    commandName: cmdDef.name,
                    linkType: 'tcp',
                    param: '',
                    timeout: Number(timeoutSec) || 43200
                });
                okCount++;
            } catch (err) {
                errCount++;
                const detail = uName + ': ' + err.message;
                errDetails.push(detail);
                if (onProgress) onProgress('Ошибка на ' + detail, true);
            }
        }

        isBusy = false;
        if (onDone) onDone(okCount, errCount, errDetails);
    }
    async function restoreSensorsFromSnapshot(snapshot, ctx, statusEl, rerenderFn) {
        if (isBusy || !ctx || !ctx.auth) return;
        const guard = window.TPMSDiag.fwGuard;
        const sensArr = Array.isArray(snapshot.sensors) ? snapshot.sensors : new Array();
        const cmds = guard.buildRestoreCommands(snapshot);
        if (!cmds.length) {
            alert('В этом слепке нет сохранённых ID датчиков (0 шт.). Попробуйте восстановить из архива Wialon.');
            return;
        }
        if (!confirm('Отправить на «' + snapshot.unitName + '» команды восстановления ' + sensArr.length + ' датчиков + save?')) return;

        isBusy = true;
        if (statusEl) {
            statusEl.style.color = '#0052a3';
            statusEl.textContent = 'Отправка пакета восстановления датчиков (' + cmds.length + ' команд) на ' + snapshot.unitName + '...';
        }

        try {
            const cmdName = await ensureTextCommandDef(ctx, snapshot.unitId);
            for (let i = 0; i < cmds.length; i++) {
                await ctx.auth.callApi('unit/exec_cmd', {
                    itemId: snapshot.unitId,
                    commandName: cmdName,
                    linkType: 'tcp',
                    param: cmds.at(i),
                    timeout: 43200
                });
            }
            await guard.markSnapshotRestored(snapshot.id);
            if (statusEl) {
                statusEl.style.color = '#16a34a';
                statusEl.textContent = 'Пакет восстановления датчиков (' + sensArr.length + ' шт. + save) успешно отправлен на ' + snapshot.unitName + '.';
            }
        } catch (err) {
            if (statusEl) {
                statusEl.style.color = '#dc2626';
                statusEl.textContent = 'Ошибка восстановления датчиков: ' + err.message;
            }
        } finally {
            isBusy = false;
            if (typeof rerenderFn === 'function') rerenderFn();
        }
    }

    async function renderSnapshotsSection(container, ctx) {
        if (!container) return;
        const guard = window.TPMSDiag && window.TPMSDiag.fwGuard;
        if (!guard) {
            container.innerHTML = '<div style="background:#fef2f2; color:#b91c1c; padding:12px; border-radius:6px;">Ошибка: модуль diag/fw_guard.js не загружен.</div>';
            return;
        }

        const snapshots = await guard.listSnapshots();
        container.innerHTML = '';

        const box = document.createElement('div');
        box.style.cssText = 'background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:14px 16px; box-shadow:0 1px 4px rgba(0,0,0,0.06); display:flex; flex-direction:column; gap:10px;';

        const topRow = document.createElement('div');
        topRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;';
        const title = document.createElement('div');
        title.style.cssText = 'font-size:14px; font-weight:bold; color:#1e293b;';
        const pendingCnt = snapshots.filter(s => s.status === 'pending_restore').length;
        title.textContent = 'Журнал слепков датчиков перед прошивкой PM' + (pendingCnt > 0 ? (' (требуют восстановления: ' + pendingCnt + ')') : '');

        const btnGrp = document.createElement('div');
        btnGrp.style.cssText = 'display:flex; gap:8px; flex-wrap:wrap; align-items:center;';

        const btnExp = document.createElement('button');
        btnExp.type = 'button';
        btnExp.textContent = 'Экспорт слепков (.json)';
        btnExp.style.cssText = 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:5px 10px; font-size:12px;';
        btnExp.onclick = () => guard.exportSnapshotsJson();

        const inpImp = document.createElement('input');
        inpImp.type = 'file';
        inpImp.accept = '.json';
        inpImp.style.display = 'none';
        inpImp.onchange = async () => {
            if (!inpImp.files || !inpImp.files.length) return;
            try {
                const n = await guard.importSnapshotsJson(inpImp.files.item(0));
                alert('Импортировано слепков: ' + n);
                renderSnapshotsSection(container, ctx);
            } catch (err) {
                alert('Ошибка импорта файла слепков: ' + err.message);
            }
            inpImp.value = '';
        };

        const btnImp = document.createElement('button');
        btnImp.type = 'button';
        btnImp.textContent = 'Импорт слепков';
        btnImp.style.cssText = 'background:#fff; color:#334155; border:1px solid #cbd5e1; padding:5px 10px; font-size:12px;';
        btnImp.onclick = () => inpImp.click();

        btnGrp.appendChild(btnExp);
        btnGrp.appendChild(btnImp);
        btnGrp.appendChild(inpImp);
        topRow.appendChild(title);
        topRow.appendChild(btnGrp);

        const stEl = document.createElement('div');
        stEl.style.cssText = 'font-size:12px; font-weight:bold;';

        const tWrap = document.createElement('div');
        tWrap.style.cssText = 'overflow-x:auto; border:1px solid #e2e8f0; border-radius:4px; max-height:420px;';
        const table = document.createElement('table');
        table.style.cssText = 'width:100%; border-collapse:collapse; font-size:12px; text-align:left;';

        const thead = document.createElement('thead');
        thead.style.cssText = 'background:#f0f4f8; border-bottom:2px solid #d0d7de;';
        const trH = document.createElement('tr');
        new Array('Дата слепка', 'Объект', 'Переход FW', 'Датчики в слепке', 'Текущее состояние в Wialon', 'Действие').forEach(h => {
            const th = document.createElement('th');
            th.style.cssText = 'padding:8px 10px; white-space:nowrap; color:#334155;';
            th.textContent = h;
            trH.appendChild(th);
        });
        thead.appendChild(trH);
        table.appendChild(thead);
        const tbody = document.createElement('tbody');
        if (!snapshots.length) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 6;
            td.style.cssText = 'padding:16px; text-align:center; color:#888;';
            td.textContent = 'Сохранённых слепков пока нет. Они создаются автоматически перед каждым обновлением прошивки PM.';
            tr.appendChild(td);
            tbody.appendChild(tr);
        } else {
            const unitsArr = (ctx && Array.isArray(ctx.units)) ? ctx.units : new Array();
            snapshots.forEach(snap => {
                const tr = document.createElement('tr');
                const unit = unitsArr.find(u => u && u.id === snap.unitId) || null;
                const st = (ctx && ctx.getUnitState && unit) ? ctx.getUnitState(unit.id) : { workParams: {}, fwVersion: '' };
                const liveFw = String((st && st.fwVersion) || '').trim();
                const liveSensors = guard.extractSensorsFromParams((st && st.workParams) || {});
                const sensList = Array.isArray(snap.sensors) ? snap.sensors : new Array();

                const fwUpdatedNow = Boolean(snap.targetFw && liveFw && liveFw === snap.targetFw);
                const sensorsWipedNow = Boolean(sensList.length > 0 && liveSensors.length === 0);
                const needUrgentRestore = Boolean(snap.status === 'pending_restore' && (fwUpdatedNow || sensorsWipedNow));

                tr.style.cssText = 'border-bottom:1px solid #e2e8f0;' + (needUrgentRestore ? ' background:#fff7ed;' : '');

                const tdDate = document.createElement('td');
                tdDate.style.cssText = 'padding:7px 10px; white-space:nowrap;';
                tdDate.textContent = fmtTime(snap.createdAt);

                const tdUnit = document.createElement('td');
                tdUnit.style.cssText = 'padding:7px 10px; font-weight:bold; color:#1e293b;';
                tdUnit.textContent = snap.unitName || ('ID ' + snap.unitId);

                const tdFw = document.createElement('td');
                tdFw.style.cssText = 'padding:7px 10px; font-family:monospace;';
                tdFw.textContent = (snap.oldFw || '?') + ' -> ' + (snap.targetFw || snap.targetFileName || '?');

                const tdSens = document.createElement('td');
                tdSens.style.cssText = 'padding:7px 10px; max-width:260px;';
                if (sensList.length > 0) {
                    tdSens.textContent = sensList.length + ' шт.: ' + sensList.map(s => s.posLabel + '=' + s.hexId).join(', ');
                } else {
                    tdSens.style.color = '#dc2626';
                    tdSens.textContent = '0 датчиков в слепке';
                }

                const tdLive = document.createElement('td');
                tdLive.style.cssText = 'padding:7px 10px; font-size:11px;';
                if (snap.status === 'restored') {
                    tdLive.style.color = '#16a34a';
                    tdLive.style.fontWeight = 'bold';
                    tdLive.textContent = '✔ Датчики восстановлены (' + fmtTime(snap.restoredAt) + ')';
                } else if (snap.status === 'safe_no_reset') {
                    tdLive.style.color = '#475569';
                    tdLive.textContent = 'Сброс не требовался (< 1.5.0)';
                } else if (needUrgentRestore) {
                    tdLive.style.color = '#c2410c';
                    tdLive.style.fontWeight = 'bold';
                    tdLive.textContent = '⚠ FW обновилась (' + (liveFw || '?') + '), датчики сброшены! Готово к восстановлению';
                } else {
                    tdLive.style.color = '#0052a3';
                    tdLive.textContent = 'Ожидает прошивки (сейчас FW: ' + (liveFw || '-') + ', датчиков: ' + liveSensors.length + ')';
                }

                const tdAct = document.createElement('td');
                tdAct.style.cssText = 'padding:7px 10px; white-space:nowrap; display:flex; gap:6px;';
                if (sensList.length > 0) {
                    const btnRest = document.createElement('button');
                    btnRest.type = 'button';
                    btnRest.textContent = 'Восстановить датчики';
                    btnRest.style.cssText = 'background:' + (needUrgentRestore ? '#ea580c' : '#16a34a') + '; color:#fff; padding:4px 9px; font-size:11px; font-weight:bold;';
                    btnRest.onclick = () => restoreSensorsFromSnapshot(snap, ctx, stEl, () => renderSnapshotsSection(container, ctx));
                    tdAct.appendChild(btnRest);
                }
                const btnDel = document.createElement('button');
                btnDel.type = 'button';
                btnDel.textContent = '×';
                btnDel.title = 'Удалить запись слепка';
                btnDel.style.cssText = 'background:#fff; color:#94a3b8; border:1px solid #cbd5e1; padding:3px 7px; font-size:11px;';
                btnDel.onclick = async () => {
                    if (!confirm('Удалить слепок для «' + (snap.unitName || snap.unitId) + '»?')) return;
                    await guard.deleteSnapshot(snap.id);
                    renderSnapshotsSection(container, ctx);
                };
                tdAct.appendChild(btnDel);

                tr.appendChild(tdDate);
                tr.appendChild(tdUnit);
                tr.appendChild(tdFw);
                tr.appendChild(tdSens);
                tr.appendChild(tdLive);
                tr.appendChild(tdAct);
                tbody.appendChild(tr);
            });
        }

        table.appendChild(tbody);
        tWrap.appendChild(table);
        box.appendChild(topRow);
        box.appendChild(stEl);
        box.appendChild(tWrap);
        container.appendChild(box);
    }

    return {
        batchUpdateFirmware: batchUpdateFirmware,
        renderSnapshotsSection: renderSnapshotsSection
    };
})());
