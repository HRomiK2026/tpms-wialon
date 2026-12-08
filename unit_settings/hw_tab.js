window.TPMSUnitSettings = window.TPMSUnitSettings || {};

window.TPMSUnitSettings.hwTab = Object.freeze((function () {
    const CMD_DEF_NAME = '_PM_AUTO';
    const FW_CMD_NAME = '_PM_FW_UPD';

    function fmtErr(err) {
        const msg = String((err && err.message) || err || '');
        const m = msg.match(/код\s*(\d+)/i);
        if (m && window.WialonTransport && typeof window.WialonTransport.formatWialonError === 'function') {
            return window.WialonTransport.formatWialonError(m[1], msg);
        }
        return msg;
    }

    function getSavedReqTime(unitId) {
        const v = Number(localStorage.getItem('tpms_hw_last_req_' + unitId) || 0);
        return v > 0 ? v : (Math.floor(Date.now() / 1000) - 43200);
    }

    function setSavedReqTime(unitId, sec) {
        try { localStorage.setItem('tpms_hw_last_req_' + unitId, String(sec)); } catch (e) {}
    }

    async function getUnitCommands(ctx, unitId) {
        const res = await ctx.auth.callApi('core/search_item', { id: unitId, flags: 524289 });
        const item = (res && res.item) ? res.item : {};
        const rawCmds = item.cml || item.cmds || {};
        if (Array.isArray(rawCmds)) {
            return rawCmds.map((c, idx) => (c && typeof c === 'object') ? Object.assign({}, c, { id: Number(c.id) || (idx + 1) }) : null).filter(Boolean);
        }
        return Object.keys(rawCmds).map(k => {
            const c = Reflect.get(rawCmds, k);
            return (c && typeof c === 'object') ? Object.assign({}, c, { id: Number(c.id) || Number(k) || 0 }) : null;
        }).filter(Boolean);
    }

    async function removeNamedCommandDefs(ctx, unitId, targetName) {
        const cmds = await getUnitCommands(ctx, unitId);
        for (let i = cmds.length - 1; i >= 0; i--) {
            const c = cmds.at(i);
            if (c && c.n === targetName && Number(c.id) > 0) {
                await ctx.auth.callApi('unit/update_command_definition', { itemId: unitId, id: Number(c.id), callMode: 'delete' }).catch(() => {});
            }
        }
    }

    async function ensureSingleFwCommand(ctx, unitId) {
        if (window.WialonTransport && typeof window.WialonTransport.ensureFwCommand === 'function') {
            return window.WialonTransport.ensureFwCommand(ctx.auth, unitId, FW_CMD_NAME);
        }
        return { id: 1, name: FW_CMD_NAME };
    }

    async function ensureSingleTcpCommandDef(ctx, unitId) {
        if (window.WialonTransport && typeof window.WialonTransport.ensureTcpCustomCommand === 'function') {
            return window.WialonTransport.ensureTcpCustomCommand(ctx.auth, unitId, CMD_DEF_NAME);
        }
        return CMD_DEF_NAME;
    }

    function pushJournalEntry(unitId, unitName, cmdText) {
        try {
            const rawJ = localStorage.getItem('tpms_pm_cmd_journal_v1');
            const parsedJ = rawJ ? JSON.parse(rawJ) : new Array();
            const journal = Array.isArray(parsedJ) ? parsedJ : new Array();
            const nowSec = Math.floor(Date.now() / 1000);
            journal.unshift({
                id: String(nowSec) + '_' + String(Math.random()).slice(2, 7),
                unitId: unitId, unitName: unitName, sentSec: nowSec, timeoutSec: 3600,
                cmdText: cmdText, status: 'queued', replyText: '', replySec: 0
            });
            localStorage.setItem('tpms_pm_cmd_journal_v1', JSON.stringify(journal.slice(0, 120)));
        } catch (e) {}
    }

    async function sendTcpBatch(ctx, unit, cmdList, statusEl, onConnUpdate) {
        if (!ctx || !ctx.auth || !unit || !cmdList.length) return false;
        const uId = unit.id;
        const uName = unit.nm || ('ID ' + uId);
        const tr = window.WialonTransport;

        if (tr && typeof tr.checkUnitOnline === 'function') {
            const conn = await tr.checkUnitOnline(ctx.auth, uId);
            if (typeof onConnUpdate === 'function') onConnUpdate(conn);
            if (!conn.online) {
                if (statusEl) {
                    statusEl.style.color = '#64748b';
                    statusEl.textContent = '⚪ Объект не на связи — отправка TCP-команд недоступна, дождитесь выхода ТС на связь.';
                }
                return false;
            }
        }

        setSavedReqTime(uId, Math.floor(Date.now() / 1000) - 15);
        if (statusEl) {
            statusEl.style.color = '#0052a3';
            statusEl.textContent = 'Отправка по TCP (' + cmdList.length + ' ком.): ' + cmdList.join(' ; ') + '...';
        }
        try {
            const cmdName = await ensureSingleTcpCommandDef(ctx, uId);
            const tout = (tr && tr.CMD_TIMEOUT_SEC) ? tr.CMD_TIMEOUT_SEC : 3600;
            for (let i = 0; i < cmdList.length; i++) {
                const txt = cmdList.at(i);
                if (tr && typeof tr.execTcpCustomCommand === 'function') {
                    await tr.execTcpCustomCommand(ctx.auth, uId, cmdName, txt, tout);
                } else {
                    await ctx.auth.callApi('unit/exec_cmd', {
                        itemId: uId, commandName: cmdName, linkType: 'tcp', param: '', timeout: tout
                    });
                }
                pushJournalEntry(uId, uName, txt);
            }
            if (statusEl) {
                statusEl.style.color = '#15803d';
                statusEl.textContent = 'Поставлено в TCP-очередь Wialon (' + cmdList.length + ' ком.): ' + cmdList.join(' ; ');
            }
            return true;
        } catch (err) {
            if (statusEl) {
                statusEl.style.color = '#dc2626';
                statusEl.textContent = 'Ошибка отправки: ' + fmtErr(err);
            }
            return false;
        }
    }
    async function fetchRecentReplies(ctx, unitId, sinceSec) {
        const nowSec = Math.floor(Date.now() / 1000) + 120;
        await ctx.auth.callApi('messages/unload', {}).catch(() => {});
        const res = await ctx.auth.callApi('messages/load_interval', {
            itemId: unitId, timeFrom: Math.max(0, sinceSec), timeTo: nowSec, flags: 0, flagsMask: 0, loadCount: 3000
        });
        let msgs = (res && Array.isArray(res.messages)) ? res.messages : new Array();
        const total = (res && typeof res.count === 'number') ? res.count : msgs.length;
        if (msgs.length === 0 && total > 0) {
            const mRes = await ctx.auth.callApi('messages/get_messages', { indexFrom: 0, indexTo: Math.min(total, 3000) - 1 });
            if (Array.isArray(mRes)) msgs = mRes;
        }
        const replies = new Array();
        msgs.forEach(m => {
            if (!m || !m.t || !m.p) return;
            if (Object.prototype.hasOwnProperty.call(m.p, 'param32703')) {
                const t = String(Reflect.get(m.p, 'param32703')).trim();
                if (t) replies.push({ t: m.t, text: t });
            }
        });
        return replies;
    }

    function buildWheelModel(analyzed) {
        const p = (analyzed.state && analyzed.state.workParams) ? analyzed.state.workParams : {};
        const rows = new Array();
        analyzed.vehicles.forEach(veh => {
            let idxCounter = 0;
            veh.axes.forEach(ax => {
                ax.wheels.forEach(w => {
                    const wIdx = idxCounter++;
                    const vN = veh.vNum;
                    const aN = ax.axisNum;
                    const wN = w.wheelNum;
                    const refRaw = Reflect.get(p, 'param3' + vN + aN + wN);
                    const tmpLimRaw = Reflect.get(p, 'param7' + vN + aN + wN);
                    const minRaw = Reflect.get(p, 'param10' + vN + aN + wN);
                    const maxRaw = Reflect.get(p, 'param11' + vN + aN + wN);
                    const snrRaw = Reflect.get(p, 'param12' + vN + aN + wN);

                    const refBarNum = (refRaw !== undefined && Number.isFinite(Number(refRaw)) && Number(refRaw) > 0)
                        ? Math.round((Number(refRaw) / 100000) * 100) / 100
                        : null;
                    const maxPctNum = (maxRaw !== undefined && Number.isFinite(Number(maxRaw))) ? Number(maxRaw) : null;
                    const minPctNum = (minRaw !== undefined && Number.isFinite(Number(minRaw))) ? Number(minRaw) : null;
                    const tmpLimC = (tmpLimRaw !== undefined && Number.isFinite(Number(tmpLimRaw)) && Number(tmpLimRaw) > 0)
                        ? Math.round(Number(tmpLimRaw) - 273.15)
                        : null;

                    rows.push({
                        vehIdx: veh.vehIdx,
                        wheelIdx: wIdx,
                        posLabel: 'ТС#' + veh.vehIdx + ' ' + w.posLabel,
                        origHex: (w.hexId && w.hexId !== '-') ? w.hexId : '',
                        pressBar: w.pressBar !== null ? (w.pressBar.toFixed(2) + ' bar') : '—',
                        tempC: w.tempC !== null ? (Math.round(w.tempC) + ' °C') : '—',
                        origRef: refBarNum !== null ? String(refBarNum) : '',
                        origMax: maxPctNum !== null ? String(maxPctNum) : '',
                        origMin: minPctNum !== null ? String(minPctNum) : '',
                        origTempLim: tmpLimC !== null ? String(tmpLimC) : '',
                        snr: snrRaw !== undefined ? String(snrRaw) : '—',
                        status: w.status
                    });
                });
            });
        });
        return rows;
    }

    async function populateFwSelect(selDb, selMode, pcWrap) {
        if (!selDb) return;
        const prev = selDb.value;
        selDb.innerHTML = '';
        const list = (window.TPMSFirmwareStore) ? await window.TPMSFirmwareStore.listFirmwares() : new Array();
        const availList = list.filter(x => x.available);
        if (!availList.length) {
            const o = document.createElement('option');
            o.value = '';
            o.textContent = '— В базе нет прошивок (нажмите «Библиотека...») —';
            selDb.appendChild(o);
            if (selMode && pcWrap && !prev) {
                selMode.value = 'pc';
                selDb.style.display = 'none';
                pcWrap.style.display = 'inline-flex';
            }
            return;
        }
        availList.forEach(it => {
            const o = document.createElement('option');
            o.value = it.id;
            const badge = it.isLatest ? '[Актуальная] ' : '';
            o.textContent = badge + it.fileName + (it.version ? (' (FW: ' + it.version + ')') : '');
            selDb.appendChild(o);
        });
        if (prev && availList.some(x => x.id === prev)) selDb.value = prev;
        if (selMode && pcWrap) {
            selMode.value = 'db';
            selDb.style.display = 'inline-block';
            pcWrap.style.display = 'none';
        }
    }

    async function sendFirmwareFromCard(ctx, unit, mode, fwId, fileObj, saveToDb, statusEl, onAfterSent) {
        let uploadBlob = null;
        let uploadFileName = '';
        try {
            if (mode === 'db') {
                if (!fwId || !window.TPMSFirmwareStore) {
                    throw new Error('Выберите прошивку из базы сайта или переключитесь на «Файл с ПК».');
                }
                const fwObj = await window.TPMSFirmwareStore.getFirmwareBlob(fwId);
                uploadBlob = fwObj.blob;
                uploadFileName = fwObj.fileName;
            } else {
                if (!fileObj) throw new Error('Выберите файл прошивки с ПК.');
                uploadBlob = fileObj;
                uploadFileName = fileObj.name;
                if (saveToDb && window.TPMSFirmwareStore) {
                    await window.TPMSFirmwareStore.saveFilesToBrowser(new Array(fileObj), {});
                }
            }
        } catch (prepErr) {
            if (statusEl) { statusEl.style.color = '#dc2626'; statusEl.textContent = 'Ошибка файла прошивки: ' + prepErr.message; }
            return;
        }

        const guard = window.TPMSDiag && window.TPMSDiag.fwGuard;
        const store = window.TPMSFirmwareStore;
        if (guard && unit) {
            const st = ctx.getUnitState ? ctx.getUnitState(unit.id) : { fwVersion: '' };
            const targetVer = store ? store.guessVersionFromName(uploadFileName) : '';
            const risk = guard.checkSensorResetRisk(st.fwVersion, targetVer);
            if (risk.willReset) {
                const okGo = confirm('ВНИМАНИЕ!\n' + risk.reason + '\n\nПеред отправкой будет автоматически сохранён слепок датчиков (доступен для восстановления во вкладке «Диагностика»). Продолжить?');
                if (!okGo) return;
            }
            await guard.createPreUpdateSnapshot(unit, ctx, targetVer, uploadFileName);
        }

        if (statusEl) {
            statusEl.style.color = '#0052a3';
            statusEl.textContent = 'Загрузка прошивки "' + uploadFileName + '" на сервер Wialon...';
        }
        try {
            const cmdDef = await ensureSingleFwCommand(ctx, unit.id);
            if (window.WialonTransport && typeof window.WialonTransport.uploadUnitCfgFile === 'function') {
                await window.WialonTransport.uploadUnitCfgFile(ctx.auth, unit.id, cmdDef, uploadBlob, uploadFileName);
            } else {
                const sid = await ctx.auth.getSid();
                const fd = new FormData();
                fd.append('sid', sid);
                fd.append('svc', 'unit/upload_cfg');
                fd.append('params', JSON.stringify({ itemId: unit.id, id: cmdDef.id }));
                fd.append('file', uploadBlob, uploadFileName);
                const resp = await fetch(ctx.auth.getBaseUrl() + '/wialon/ajax.html', { method: 'POST', body: fd });
                const upData = await resp.json();
                if (upData && upData.error) throw new Error('upload_cfg код ' + upData.error);
            }

            await ctx.auth.callApi('unit/exec_cmd', {
                itemId: unit.id, commandName: cmdDef.name, linkType: 'tcp', param: '', timeout: 3600
            });
            pushJournalEntry(unit.id, unit.nm || ('ID ' + unit.id), 'snd_fw (TCP): ' + uploadFileName);
            if (statusEl) {
                statusEl.style.color = '#15803d';
                statusEl.textContent = 'Прошивка "' + uploadFileName + '" загружена и поставлена в TCP-очередь (слепок датчиков сохранён).';
            }
            if (typeof onAfterSent === 'function') onAfterSent();
        } catch (err) {
            if (statusEl) {
                statusEl.style.color = '#dc2626';
                statusEl.textContent = 'Ошибка прошивки: ' + fmtErr(err);
            }
        }
    }
    function render(container, unit, ctx, analyzed, onRefreshUnit) {
        if (!container) return;
        container.innerHTML = '';

        const connBar = document.createElement('div');
        connBar.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:7px 12px; margin-bottom:10px; font-size:12px;';
        const connText = document.createElement('span');
        connText.style.fontWeight = 'bold';
        connText.style.color = '#475569';
        connText.textContent = 'Проверка TCP-связи с объектом...';

        const btnCheckConn = document.createElement('button');
        btnCheckConn.type = 'button';
        btnCheckConn.textContent = '↻ Обновить статус связи';
        btnCheckConn.style.cssText = 'background:#fff; color:#334155; border:1px solid #cbd5e1; padding:3px 9px; font-size:11px; border-radius:4px; cursor:pointer;';

        connBar.appendChild(connText);
        connBar.appendChild(btnCheckConn);

        const applyConnState = (conn) => {
            if (conn && conn.online) {
                connBar.style.background = '#f0fdf4';
                connBar.style.borderColor = '#86efac';
                connText.style.color = '#15803d';
                connText.textContent = '🟢 Объект на связи (TCP активен) — отправка команд доступна';
            } else {
                connBar.style.background = '#f8fafc';
                connBar.style.borderColor = '#cbd5e1';
                connText.style.color = '#64748b';
                connText.textContent = '⚪ Объект не на связи — отправка TCP-команд недоступна, дождитесь выхода ТС на связь';
            }
        };

        const refreshConnNow = async () => {
            if (!window.WialonTransport || typeof window.WialonTransport.checkUnitOnline !== 'function') return;
            btnCheckConn.disabled = true;
            const st = await window.WialonTransport.checkUnitOnline(ctx.auth, unit.id);
            applyConnState(st);
            btnCheckConn.disabled = false;
        };
        btnCheckConn.onclick = refreshConnNow;

        const statusEl = document.createElement('div');
        statusEl.style.cssText = 'font-size:12px; font-weight:bold; min-height:18px; margin-bottom:10px;';

        const topActionBar = document.createElement('div');
        topActionBar.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; background:#dcfce7; border:1px solid #86efac; border-radius:6px; padding:10px 12px; margin-bottom:12px;';

        const leftBtns = document.createElement('div');
        leftBtns.style.cssText = 'display:flex; gap:8px; flex-wrap:wrap; align-items:center;';

        const btnReqHw = document.createElement('button');
        btnReqHw.type = 'button';
        btnReqHw.textContent = 'Запросить настройки с оборудования';
        btnReqHw.style.cssText = 'background:#fff; color:#14532d; border:1px solid #16a34a; padding:6px 12px; font-size:12px; font-weight:bold;';

        const btnChkReply = document.createElement('button');
        btnChkReply.type = 'button';
        btnChkReply.textContent = 'Проверить ответы (param32703)';
        btnChkReply.style.cssText = 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:6px 11px; font-size:12px; font-weight:bold;';

        const btnSendHw = document.createElement('button');
        btnSendHw.type = 'button';
        btnSendHw.textContent = 'Отправить новые параметры на оборудование';
        btnSendHw.style.cssText = 'background:#15803d; color:#fff; padding:6px 14px; font-size:12px; font-weight:bold;';

        leftBtns.appendChild(btnReqHw);
        leftBtns.appendChild(btnChkReply);
        leftBtns.appendChild(btnSendHw);

        const diagBtns = document.createElement('div');
        diagBtns.style.cssText = 'display:flex; gap:6px; flex-wrap:wrap; align-items:center;';

        const mkDiagBtn = (label, bg, cmds, confirmMsg) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.style.cssText = 'background:' + bg + '; color:#fff; padding:5px 10px; font-size:11px; font-weight:bold;';
            b.onclick = () => {
                if (confirmMsg && !confirm(confirmMsg)) return;
                sendTcpBatch(ctx, unit, cmds, statusEl, applyConnState);
            };
            return b;
        };

        diagBtns.appendChild(mkDiagBtn('save', '#16a34a', new Array('save'), ''));
        diagBtns.appendChild(mkDiagBtn('reset', '#0284c7', new Array('reset'), 'Отправить команду перезагрузки монитора СКДШ (reset)?'));
        diagBtns.appendChild(mkDiagBtn('format + confirm', '#dc2626', new Array('format', 'format confirm'), 'Выполнить 2-шаговое форматирование памяти PM (format + format confirm)?\nНастройки и датчики сохранятся.'));

        topActionBar.appendChild(leftBtns);
        topActionBar.appendChild(diagBtns);
        container.appendChild(connBar);
        container.appendChild(topActionBar);
        container.appendChild(statusEl);
        refreshConnNow();

        const repliesBox = document.createElement('div');
        repliesBox.style.cssText = 'display:none; background:#fff; border:1px solid #86efac; border-radius:6px; padding:8px 12px; margin-bottom:12px; font-size:12px; font-family:monospace; color:#14532d; max-height:130px; overflow-y:auto;';
        container.appendChild(repliesBox);

        const fwCard = document.createElement('div');
        fwCard.style.cssText = 'background:#fff; border:1px solid #bbf7d0; border-radius:6px; padding:10px 12px; margin-bottom:12px; display:flex; flex-direction:column; gap:8px; font-size:12px;';

        const fwTop = document.createElement('div');
        fwTop.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;';
        const fwLbl = document.createElement('div');
        fwLbl.style.cssText = 'font-weight:bold; color:#166534;';
        const curFw = analyzed.state.fwVersion || 'нет данных';
        const curProg = (analyzed.state.updateProgress !== null && analyzed.state.updateProgress !== undefined) ? (' | Прогресс FW: ' + analyzed.state.updateProgress + '%') : '';
        fwLbl.textContent = 'Обновление прошивки Pulse Mining (текущая FW: ' + curFw + curProg + ')';

        const fwRightBtns = document.createElement('div');
        fwRightBtns.style.cssText = 'display:flex; gap:6px; flex-wrap:wrap;';

        const btnLib = document.createElement('button');
        btnLib.type = 'button';
        btnLib.textContent = 'Библиотека прошивок...';
        btnLib.style.cssText = 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:4px 10px; font-size:11px; font-weight:bold;';

        const btnDelFw = document.createElement('button');
        btnDelFw.type = 'button';
        btnDelFw.textContent = 'Удалить команду FW';
        btnDelFw.style.cssText = 'background:#fff; color:#64748b; border:1px solid #cbd5e1; padding:4px 9px; font-size:11px;';
        btnDelFw.onclick = async () => {
            try {
                await removeNamedCommandDefs(ctx, unit.id, FW_CMD_NAME);
                statusEl.style.color = '#15803d';
                statusEl.textContent = 'Временная команда FW удалена с объекта.';
            } catch (e) {
                statusEl.style.color = '#dc2626';
                statusEl.textContent = 'Ошибка удаления команды FW: ' + fmtErr(e);
            }
        };

        fwRightBtns.appendChild(btnLib);
        fwRightBtns.appendChild(btnDelFw);
        fwTop.appendChild(fwLbl);
        fwTop.appendChild(fwRightBtns);

        const fwRow = document.createElement('div');
        fwRow.style.cssText = 'display:flex; gap:8px; align-items:center; flex-wrap:wrap;';

        const selFwMode = document.createElement('select');
        selFwMode.style.cssText = 'padding:5px 8px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px; font-weight:bold; background:#fff;';
        new Array({ v: 'db', t: 'Из базы сайта' }, { v: 'pc', t: 'Файл с ПК' }).forEach(m => {
            const o = document.createElement('option'); o.value = m.v; o.textContent = m.t; selFwMode.appendChild(o);
        });

        const selFwDb = document.createElement('select');
        selFwDb.style.cssText = 'padding:5px 8px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px; min-width:220px; background:#fff;';

        const pcWrap = document.createElement('div');
        pcWrap.style.cssText = 'display:none; gap:6px; align-items:center; flex-wrap:wrap;';
        const inpFwFile = document.createElement('input');
        inpFwFile.type = 'file';
        inpFwFile.style.cssText = 'font-size:12px; padding:3px; border:1px solid #cbd5e1; border-radius:4px;';

        const lblSaveDb = document.createElement('label');
        lblSaveDb.style.cssText = 'display:inline-flex; align-items:center; gap:4px; font-size:11px; color:#475569; cursor:pointer;';
        const chkSaveDb = document.createElement('input');
        chkSaveDb.type = 'checkbox';
        chkSaveDb.checked = true;
        lblSaveDb.appendChild(chkSaveDb);
        lblSaveDb.appendChild(document.createTextNode('Сохранить в базу сайта'));
        pcWrap.appendChild(inpFwFile);
        pcWrap.appendChild(lblSaveDb);

        selFwMode.onchange = () => {
            const isDb = (selFwMode.value === 'db');
            selFwDb.style.display = isDb ? 'inline-block' : 'none';
            pcWrap.style.display = isDb ? 'none' : 'inline-flex';
        };

        const btnFlash = document.createElement('button');
        btnFlash.type = 'button';
        btnFlash.textContent = 'Загрузить и прошить (TCP)';
        btnFlash.style.cssText = 'background:#d97706; color:#fff; padding:6px 12px; font-size:12px; font-weight:bold;';
        btnFlash.onclick = async () => {
btnFlash.disabled = true;
const fObj = (inpFwFile.files && inpFwFile.files.length > 0) ? inpFwFile.files.item(0) : null;
await sendFirmwareFromCard(ctx, unit, selFwMode.value, selFwDb.value, fObj, chkSaveDb.checked, statusEl, () => {
populateFwSelect(selFwDb, selFwMode, pcWrap);
});
btnFlash.disabled = false;
};
btnLib.onclick = () => {
if (window.TPMSWidgets && window.TPMSWidgets.firmwareModal) {
window.TPMSWidgets.firmwareModal.open(() => populateFwSelect(selFwDb, selFwMode, pcWrap));
} else {
alert('Модуль firmware_modal.js не подключен в index.html.');
}
};
fwRow.appendChild(selFwMode);
fwRow.appendChild(selFwDb);
fwRow.appendChild(pcWrap);
fwRow.appendChild(btnFlash);
fwCard.appendChild(fwTop);
fwCard.appendChild(fwRow);
container.appendChild(fwCard);
populateFwSelect(selFwDb, selFwMode, pcWrap);const sysCard = document.createElement('div');
        sysCard.style.cssText = 'background:#fff; border:1px solid #bbf7d0; border-radius:6px; padding:10px 12px; margin-bottom:12px; font-size:12px;';
        const sysTitle = document.createElement('div');
        sysTitle.style.cssText = 'font-weight:bold; color:#166534; margin-bottom:8px;';
        sysTitle.textContent = 'Общие настройки блока СКДШ, трекера, ТКВЧ, CAN J1939 и экрана (оставьте пустым, чтобы не менять)';
        sysCard.appendChild(sysTitle);

        const sysGrid = document.createElement('div');
        sysGrid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fit, minmax(215px, 1fr)); gap:8px;';

        const mkSysInput = (lblTxt, ph, type) => {
            const box = document.createElement('div');
            box.style.cssText = 'display:flex; flex-direction:column; gap:2px;';
            const l = document.createElement('label');
            l.style.cssText = 'font-size:11px; font-weight:bold; color:#334155;';
            l.textContent = lblTxt;
            const inp = document.createElement('input');
            inp.type = type || 'text';
            inp.placeholder = ph;
            inp.style.cssText = 'padding:4px 7px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px;';
            box.appendChild(l);
            box.appendChild(inp);
            sysGrid.appendChild(box);
            return inp;
        };

        const mkSysSelect = (lblTxt, opts) => {
            const box = document.createElement('div');
            box.style.cssText = 'display:flex; flex-direction:column; gap:2px;';
            const l = document.createElement('label');
            l.style.cssText = 'font-size:11px; font-weight:bold; color:#334155;';
            l.textContent = lblTxt;
            const sel = document.createElement('select');
            sel.style.cssText = 'padding:4px 7px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px; background:#fff;';
            opts.forEach(it => { const o = document.createElement('option'); o.value = it.v; o.textContent = it.t; sel.appendChild(o); });
            box.appendChild(l);
            box.appendChild(sel);
            sysGrid.appendChild(box);
            return sel;
        };

        const inpTimeout = mkSysInput('Таймаут датчиков (мин):', 'tpms timeout', 'number');
        const selWarn58 = mkSysSelect('Предупреждение 5/8 (ТС#0):', new Array({ v: '', t: '— Не менять —' }, { v: '1', t: '1 - Включить' }, { v: '0', t: '0 - Выключить' }));
        const selLeak = mkSysSelect('Детект утечек (ТС#0):', new Array({ v: '', t: '— Не менять —' }, { v: '1', t: '1 - Включить' }, { v: '0', t: '0 - Выключить' }));
        const inpLayoutHex = mkSysInput('Своя схема ТС#0 (hex32):', 'напр. 0000003F', 'text');
        const selSync = mkSysSelect('Синхронизация времени:', new Array({ v: '', t: '— Не менять —' }, { v: 'GPS', t: 'GPS' }, { v: 'WIALON', t: 'WIALON' }, { v: 'SNTP', t: 'SNTP' }, { v: 'OFF', t: 'OFF' }));
        const inpSntp = mkSysInput('SNTP сервер (для SNTP):', 'pool.ntp.org', 'text');
        const inpTz = mkSysInput('Часовой пояс (мин от UTC):', 'напр. 180', 'number');
        const inpHdop = mkSysInput('Макс. HDOP GPS:', 'напр. 4.2', 'number');
        const inpTrkPer = mkSysInput('Период трека (мин):', 'track period', 'number');
        const selTrkEvt = mkSysSelect('Запись по событиям:', new Array({ v: '', t: '— Не менять —' }, { v: 'SENSOR', t: 'SENSOR' }, { v: 'ALARM', t: 'ALARM' }, { v: 'OFF', t: 'OFF' }));
        const selTkphSpd = mkSysSelect('Скорость для ТКВЧ:', new Array({ v: '', t: '— Не менять —' }, { v: 'GPS', t: 'GPS' }, { v: 'J1939', t: 'J1939' }));
        const selUiClock = mkSysSelect('Экран часов UI:', new Array({ v: '', t: '— Не менять —' }, { v: '1', t: '1 - Включить' }, { v: '0', t: '0 - Выключить' }));
        const inpCanCcvs = mkSysInput('CAN SA скорости (CCVS):', 'адрес dec (0..255)', 'number');
        const inpCanVd = mkSysInput('CAN SA пробега (VD):', 'адрес dec (0..255)', 'number');
        const inpCanHrs = mkSysInput('CAN SA моточасов (HOURS):', 'адрес dec (0..255)', 'number');
        const selCanTire = mkSysSelect('CAN выдача TIRE:', new Array({ v: '', t: '— Не менять —' }, { v: '1', t: '1 - Разрешить' }, { v: '0', t: '0 - Запретить' }));
        const selCanVpvds = mkSysSelect('CAN выдача VPVDS:', new Array({ v: '', t: '— Не менять —' }, { v: '1', t: '1 - Разрешить' }, { v: '0', t: '0 - Запретить' }));

        sysCard.appendChild(sysGrid);
        container.appendChild(sysCard);

        const wheelRows = buildWheelModel(analyzed);
        const editors = new Array();

        const tWrap = document.createElement('div');
        tWrap.style.cssText = 'background:#fff; border:1px solid #bbf7d0; border-radius:6px; overflow-x:auto;';
        const table = document.createElement('table');
        table.style.cssText = 'width:100%; border-collapse:collapse; font-size:12px; text-align:left;';

        const thead = document.createElement('thead');
        thead.style.cssText = 'background:#dcfce7; border-bottom:2px solid #86efac;';
        const trH = document.createElement('tr');
        new Array('Колесо', 'Индекс', 'HEX ID датчика', 'Давление', 'Темп.', 'Опорн. (bar)', 'Макс. (+%)', 'Мин. (-%)', 'Порог T (°C)', 'SNR').forEach(h => {
            const th = document.createElement('th');
            th.style.cssText = 'padding:7px 8px; white-space:nowrap; color:#14532d;';
            th.textContent = h;
            trH.appendChild(th);
        });
        thead.appendChild(trH);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        if (!wheelRows.length) {
            const tr = document.createElement('tr'), td = document.createElement('td');
            td.colSpan = 10;
            td.style.cssText = 'padding:16px; text-align:center; color:#64748b;';
            td.textContent = 'Схема колёс Layout пока не получена из Wialon. Укажите свою схему выше (hex32) или дождитесь пакета.';
            tr.appendChild(td);
            tbody.appendChild(tr);
        } else {
            const mkCellInp = (val, ph, wPx, isHex) => {
                const inp = document.createElement('input');
                inp.type = isHex ? 'text' : 'number';
                if (!isHex) inp.step = '0.1';
                if (isHex) { inp.maxLength = 8; inp.style.textTransform = 'uppercase'; }
                inp.value = val;
                inp.placeholder = ph;
                inp.style.cssText = 'width:' + wPx + 'px; padding:4px 6px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px; background:#fff;' + (isHex ? ' font-family:monospace; font-weight:bold; text-transform:uppercase;' : '');
                return inp;
            };

            wheelRows.forEach(r => {
                const tr = document.createElement('tr');
                tr.style.cssText = 'border-bottom:1px solid #e2e8f0;' + (r.status === 'crit' ? ' background:#fef2f2;' : '');

                const inpHex = mkCellInp(r.origHex, 'HEX ID', 82, true);
                const inpRef = mkCellInp(r.origRef, 'bar', 64, false);
                const inpMax = mkCellInp(r.origMax, '+%', 56, false);
                const inpMin = mkCellInp(r.origMin, '-%', 56, false);
                const inpTmp = mkCellInp(r.origTempLim, '°C', 60, false);

                editors.push({ row: r, inpHex: inpHex, inpRef: inpRef, inpMax: inpMax, inpMin: inpMin, inpTmp: inpTmp });

                const tdPos = document.createElement('td'); tdPos.style.cssText = 'padding:6px 8px; font-weight:bold; white-space:nowrap;'; tdPos.textContent = r.posLabel;
                const tdIdx = document.createElement('td'); tdIdx.style.cssText = 'padding:6px 8px; color:#64748b;'; tdIdx.textContent = '#' + r.wheelIdx;
                const tdHex = document.createElement('td'); tdHex.style.cssText = 'padding:5px 8px;'; tdHex.appendChild(inpHex);
                const tdPrs = document.createElement('td'); tdPrs.style.cssText = 'padding:6px 8px; white-space:nowrap;'; tdPrs.textContent = r.pressBar;
                const tdTmp = document.createElement('td'); tdTmp.style.cssText = 'padding:6px 8px; white-space:nowrap;'; tdTmp.textContent = r.tempC;
                const tdRef = document.createElement('td'); tdRef.style.cssText = 'padding:5px 8px;'; tdRef.appendChild(inpRef);
                const tdMax = document.createElement('td'); tdMax.style.cssText = 'padding:5px 8px;'; tdMax.appendChild(inpMax);
                const tdMin = document.createElement('td'); tdMin.style.cssText = 'padding:5px 8px;'; tdMin.appendChild(inpMin);
                const tdTlm = document.createElement('td'); tdTlm.style.cssText = 'padding:5px 8px;'; tdTlm.appendChild(inpTmp);
                const tdSnr = document.createElement('td'); tdSnr.style.cssText = 'padding:6px 8px; white-space:nowrap; font-size:11px; color:#475569;'; tdSnr.textContent = r.snr;

                tr.appendChild(tdPos); tr.appendChild(tdIdx); tr.appendChild(tdHex); tr.appendChild(tdPrs); tr.appendChild(tdTmp);
                tr.appendChild(tdRef); tr.appendChild(tdMax); tr.appendChild(tdMin); tr.appendChild(tdTlm); tr.appendChild(tdSnr);
                tbody.appendChild(tr);
            });
        }

        table.appendChild(tbody);
        tWrap.appendChild(table);
        container.appendChild(tWrap);

        let lastPollSec = getSavedReqTime(unit.id);

        btnReqHw.onclick = async () => {
            const readCmds = new Array('tpms timeout', 'tpms 5/8 0', 'tpms leakage 0', 'sync', 'timezone', 'gps hdop', 'track period', 'track event', 'tkph speed', 'ui screen clock');
            wheelRows.forEach(r => {
                readCmds.push('sensor ' + r.vehIdx + ' ' + r.wheelIdx);
                if (!r.origRef) readCmds.push('tpms ref ' + r.vehIdx + ' ' + r.wheelIdx);
            });
            lastPollSec = Math.floor(Date.now() / 1000) - 10;await sendTcpBatch(ctx, unit, readCmds, statusEl, applyConnState);
};
btnChkReply.onclick = async () => {
btnChkReply.disabled = true;
statusEl.style.color = '#0052a3';
statusEl.textContent = 'Чтение ответов блока из param32703 в Wialon...';
try {
const since = Math.min(lastPollSec, getSavedReqTime(unit.id));
const replies = await fetchRecentReplies(ctx, unit.id, since);
repliesBox.style.display = 'block';
if (!replies.length) {
repliesBox.textContent = 'Новых ответов в param32703 пока нет. Дождитесь выхода блока на связь по TCP и нажмите ещё раз.';
} else {
repliesBox.innerHTML = '';
replies.slice(-15).reverse().forEach(rep => {
const line = document.createElement('div');
line.textContent = '[' + ctx.formatTime(rep.t) + '] ' + rep.text;
repliesBox.appendChild(line);
});
if (window.TPMSUnitSettings && window.TPMSUnitSettings.replyParser) {
const applied = window.TPMSUnitSettings.replyParser.applyRepliesToForm(replies, {
inpTimeout: inpTimeout, selWarn58: selWarn58, selLeak: selLeak,
selSync: selSync, inpSntp: inpSntp, inpTz: inpTz, inpHdop: inpHdop,
inpTrkPer: inpTrkPer, selTrkEvt: selTrkEvt, selTkphSpd: selTkphSpd, selUiClock: selUiClock
}, editors);
if (applied > 0) {
statusEl.style.color = '#15803d';
statusEl.textContent = 'Распознано и подставлено в форму значений: ' + applied;
btnChkReply.disabled = false;
return;
}
}
}
statusEl.textContent = '';
} catch (e) {
statusEl.style.color = '#dc2626';
statusEl.textContent = 'Ошибка чтения ответов: ' + fmtErr(e);
} finally {
btnChkReply.disabled = false;
}
};
btnSendHw.onclick = async () => {
const cmds = new Array();
try {
if (inpTimeout.value.trim()) cmds.push('tpms timeout ' + Number(inpTimeout.value.trim()));
if (selWarn58.value !== '') cmds.push('tpms 5/8 0 ' + selWarn58.value);
if (selLeak.value !== '') cmds.push('tpms leakage 0 ' + selLeak.value);
if (inpLayoutHex.value.trim()) cmds.push('tpms layout custom 0 ' + inpLayoutHex.value.trim().toUpperCase());
if (selSync.value !== '') {
if (selSync.value === 'SNTP') {
if (!inpSntp.value.trim()) throw new Error('Укажите адрес SNTP сервера.');
cmds.push('sync SNTP ' + inpSntp.value.trim());
} else {
cmds.push('sync ' + selSync.value);
}
}
if (inpTz.value.trim()) cmds.push('timezone ' + Number(inpTz.value.trim()));
if (inpHdop.value.trim()) cmds.push('gps hdop ' + Number(inpHdop.value.trim()));
if (inpTrkPer.value.trim()) cmds.push('track period ' + Number(inpTrkPer.value.trim()));
if (selTrkEvt.value !== '') cmds.push('track event ' + selTrkEvt.value);
if (selTkphSpd.value !== '') cmds.push('tkph speed ' + selTkphSpd.value);
if (selUiClock.value !== '') cmds.push('ui screen clock ' + selUiClock.value);
if (inpCanCcvs.value.trim()) cmds.push('j1939 source CCVS ' + Number(inpCanCcvs.value.trim()));
if (inpCanVd.value.trim()) cmds.push('j1939 source VD ' + Number(inpCanVd.value.trim()));
if (inpCanHrs.value.trim()) cmds.push('j1939 source HOURS ' + Number(inpCanHrs.value.trim()));
if (selCanTire.value !== '') cmds.push('j1939 permit TIRE ' + selCanTire.value);
if (selCanVpvds.value !== '') cmds.push('j1939 permit VPVDS ' + selCanVpvds.value);
editors.forEach(ed => {
const r = ed.row;
const newHex = ed.inpHex.value.trim().toUpperCase();
if (newHex !== r.origHex) {
if (!/^[0-9A-F]{1,8}$/.test(newHex)) throw new Error('Некорректный HEX ID на ' + r.posLabel + ': ' + newHex);
cmds.push('sensor ' + r.vehIdx + ' ' + r.wheelIdx + ' ' + newHex);
}
const newRef = ed.inpRef.value.trim();
if (newRef !== r.origRef && newRef !== '') {
const pa = Math.round(Number(newRef) * 100000);
if (!Number.isFinite(pa) || pa <= 0) throw new Error('Некорректное давление на ' + r.posLabel);
cmds.push('tpms ref ' + r.vehIdx + ' ' + r.wheelIdx + ' ' + pa);
}
const newMax = ed.inpMax.value.trim();
if (newMax !== r.origMax && newMax !== '') cmds.push('tpms max ' + r.vehIdx + ' ' + r.wheelIdx + ' ' + Number(newMax));
const newMin = ed.inpMin.value.trim();
if (newMin !== r.origMin && newMin !== '') cmds.push('tpms min ' + r.vehIdx + ' ' + r.wheelIdx + ' ' + Number(newMin));
const newTmp = ed.inpTmp.value.trim();
if (newTmp !== r.origTempLim && newTmp !== '') {
const tk = Math.round((Number(newTmp) + 273.15) * 100) / 100;
if (!Number.isFinite(tk) || tk <= 0) throw new Error('Некорректная температура на ' + r.posLabel);
cmds.push('tpms temperature ' + r.vehIdx + ' ' + r.wheelIdx + ' ' + tk);
}
});
} catch (valErr) {
statusEl.style.color = '#dc2626';
statusEl.textContent = 'Ошибка проверки: ' + valErr.message;
return;
}
if (!cmds.length) {
statusEl.style.color = '#475569';
statusEl.textContent = 'Нет изменённых параметров для отправки на оборудование.';
return;
}
cmds.push('save');
await sendTcpBatch(ctx, unit, cmds, statusEl, applyConnState);
};
}
return { render: render };
})());