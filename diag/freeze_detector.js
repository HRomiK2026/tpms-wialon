window.TPMSDiag = window.TPMSDiag || {};

window.TPMSDiag.freezeDetector = Object.freeze((function () {
    const CMD_DEF_NAME = '_PM_AUTO';
    const JOURNAL_KEY = 'tpms_pm_cmd_journal_v1';
    let scanSeq = 0;
    let isScanning = false;
    let lastResults = new Array();

    function loadJournal() {
        try {
            const raw = localStorage.getItem(JOURNAL_KEY);
            const arr = raw ? JSON.parse(raw) : new Array();
            return Array.isArray(arr) ? arr : new Array();
        } catch (e) {
            return new Array();
        }
    }

    function saveJournal(list) {
        try {
            localStorage.setItem(JOURNAL_KEY, JSON.stringify(list.slice(0, 120)));
        } catch (e) {}
    }

    function getPendingOpsSummary() {
        const nowSec = Math.floor(Date.now() / 1000);
        const list = loadJournal();
        let changed = false;

        list.forEach(it => {
            if (it && it.status === 'queued' && (nowSec > (Number(it.sentSec) + Number(it.timeoutSec || 43200)))) {
                it.status = 'expired';
                changed = true;
            }
        });
        if (changed) saveJournal(list);

        const queuedList = list.filter(it => it && it.status === 'queued');
        const expiredList = list.filter(it => it && it.status === 'expired');
        return {
            queuedList: queuedList,
            expiredList: expiredList,
            allJournal: list
        };
    }

    async function syncJournalWithWialon(ctx) {
        if (!ctx || !ctx.auth) return getPendingOpsSummary();
        const summary = getPendingOpsSummary();
        const activeItems = summary.queuedList.concat(summary.expiredList);
        if (!activeItems.length) return summary;

        const byUnit = new Map();
        activeItems.forEach(e => {
            if (!byUnit.has(e.unitId)) byUnit.set(e.unitId, new Array());
            byUnit.get(e.unitId).push(e);
        });

        const nowSec = Math.floor(Date.now() / 1000) + 120;
        const journal = summary.allJournal;
        let updated = 0;

        for (const [unitId, entries] of byUnit.entries()) {
            let minSent = Infinity;
            entries.forEach(e => { if (e.sentSec < minSent) minSent = e.sentSec; });
            if (!Number.isFinite(minSent) || (nowSec - minSent) > 14 * 86400) continue;

            try {
                await ctx.auth.callApi('messages/unload', {}).catch(() => {});
                const res = await ctx.auth.callApi('messages/load_interval', {
                    itemId: unitId, timeFrom: Math.max(0, minSent - 30), timeTo: nowSec, flags: 0, flagsMask: 0, loadCount: 3000
                });
                let msgs = (res && Array.isArray(res.messages)) ? res.messages : new Array();
                const total = (res && typeof res.count === 'number') ? res.count : msgs.length;
                if (msgs.length === 0 && total > 0) {
                    const mRes = await ctx.auth.callApi('messages/get_messages', { indexFrom: 0, indexTo: Math.min(total, 3000) - 1 });
                    if (Array.isArray(mRes)) msgs = mRes;
                }

                const replies = new Array();
                const fwList = new Array();
                msgs.forEach(m => {
                    if (!m || !m.t || !m.p) return;
                    if (Object.prototype.hasOwnProperty.call(m.p, 'param32703')) {
                        const t = String(Reflect.get(m.p, 'param32703')).trim();
                        if (t) replies.push({ t: m.t, text: t });
                    }
                    if (Object.prototype.hasOwnProperty.call(m.p, 'param32700')) {
                        const f = String(Reflect.get(m.p, 'param32700')).trim();
                        if (f) fwList.push({ t: m.t, fw: f });
                    }
                });

                entries.forEach(e => {
                    if (String(e.cmdText || '').startsWith('snd_fw')) {
                        const fm = fwList.find(f => f.t >= e.sentSec);
                        if (fm && e.status !== 'confirmed') {
                            e.status = 'confirmed';
                            e.replyText = 'FW: ' + fm.fw;
                            e.replySec = fm.t;
                            updated++;
                        }
                    } else {
                        const rm = replies.find(r => r.t >= e.sentSec - 5);
                        if (rm && e.status !== 'confirmed') {
                            e.status = 'confirmed';
                            e.replyText = rm.text;
                            e.replySec = rm.t;
                            updated++;
                        }
                    }
                });
            } catch (e) {}
        }

        if (updated > 0) saveJournal(journal);
        return getPendingOpsSummary();
    }
    function isPmUnit(unit, ctx) {
        const st = (ctx && ctx.getUnitState)
            ? ctx.getUnitState(unit.id)
            : { workParams: (unit && unit.lmsg && unit.lmsg.p) || {} };
        const p = st.workParams || {};
        return Object.keys(p).some(k => /^param4[1-5]00$/.test(k) || /^param[1-5][1-8][1-6]$/.test(k));
    }

    function buildWheelSignature(params) {
        if (!params) return '';
        const keys = Object.keys(params)
            .filter(k => /^param(?:[1-5]|9[1-5]|2[1-5])[1-8][1-6]$/.test(k))
            .sort();
        if (!keys.length) return '';

        let hasLivePress = false;
        const parts = new Array();
        for (let i = 0; i < keys.length; i++) {
            const k = keys.at(i);
            const val = Number(Reflect.get(params, k));
            if (Number.isFinite(val)) {
                if (/^param[1-5][1-8][1-6]$/.test(k) && val > 0) hasLivePress = true;
                parts.push(k + ':' + val);
            }
        }
        return hasLivePress ? parts.join('|') : '';
    }

    function analyzeMessagesForFreeze(msgs, minPackets, minHours) {
        const workPts = new Array();
        for (let i = 0; i < msgs.length; i++) {
            const m = msgs.at(i);
            if (!m || !m.t || !m.p) continue;
            const sig = buildWheelSignature(m.p);
            if (sig) workPts.push({ t: Number(m.t), sig: sig });
        }

        if (!workPts.length) {
            return { status: 'no_work_msgs', workCount: 0, streakCount: 0, streakHours: 0, freezeStartSec: 0, lastMsgSec: 0 };
        }

        const latest = workPts.at(workPts.length - 1);
        let streakCount = 1;
        let oldestInStreak = latest;

        for (let i = workPts.length - 2; i >= 0; i--) {
            const cur = workPts.at(i);
            if (cur.sig === latest.sig) {
                streakCount++;
                oldestInStreak = cur;
            } else {
                break;
            }
        }

        const streakHours = Math.round(((latest.t - oldestInStreak.t) / 3600) * 10) / 10;
        const isFrozen = (streakCount >= minPackets && streakHours >= minHours);

        return {
            status: isFrozen ? 'frozen' : 'ok',
            workCount: workPts.length,
            streakCount: streakCount,
            streakHours: streakHours,
            freezeStartSec: oldestInStreak.t,
            lastMsgSec: latest.t
        };
    }

    async function ensureTcpCommandDef(ctx, unitId) {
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

    function appendToCommandJournal(unitId, unitName, cmdText, timeoutSec) {
        const list = loadJournal();
        const nowSec = Math.floor(Date.now() / 1000);
        list.unshift({
            id: String(nowSec) + '_' + String(Math.random()).slice(2, 7),
            unitId: unitId,
            unitName: unitName,
            sentSec: nowSec,
            timeoutSec: timeoutSec,
            cmdText: cmdText,
            status: 'queued',
            replyText: '',
            replySec: 0
        });
        saveJournal(list);
    }

    async function sendFormatMemoryTcp(unit, ctx, timeoutSec, statusEl) {
        if (!unit || !ctx || !ctx.auth) return;
        const uName = unit.nm || ('ID ' + unit.id);
        const tSec = Number(timeoutSec) || 86400;

        if (!confirm('Отправить на «' + uName + '» по TCP двухшаговую команду форматирования памяти PM:\n1. format\n2. format confirm\n\nНастройки и датчики при форматировании файлового хранилища сохраняются. Продолжить?')) {
            return;
        }

        if (statusEl) {
            statusEl.style.color = '#0052a3';
            statusEl.textContent = 'Отправка format + format confirm по TCP на ' + uName + '...';
        }

        try {
            const cmdName = await ensureTcpCommandDef(ctx, unit.id);
            await ctx.auth.callApi('unit/exec_cmd', {
                itemId: unit.id, commandName: cmdName, linkType: 'tcp', param: 'format', timeout: tSec
            });
            appendToCommandJournal(unit.id, uName, 'format', tSec);

            await ctx.auth.callApi('unit/exec_cmd', {
                itemId: unit.id, commandName: cmdName, linkType: 'tcp', param: 'format confirm', timeout: tSec
            });
            appendToCommandJournal(unit.id, uName, 'format confirm', tSec);

            if (statusEl) {
                statusEl.style.color = '#16a34a';
                statusEl.textContent = 'Команды «format» и «format confirm» поставлены в TCP-очередь для ' + uName + ' (записано в общий журнал).';
            }
        } catch (err) {
            if (statusEl) {
                statusEl.style.color = '#dc2626';
                statusEl.textContent = 'Ошибка отправки команд форматирования на ' + uName + ': ' + err.message;
            }
        }
    }
    async function runScan(ctx, opts, onProgress) {
        const mySeq = ++scanSeq;
        isScanning = true;
        lastResults = new Array();

        const windowHours = Number(opts.windowHours) || 24;
        const minPackets = Number(opts.minPackets) || 200;
        const minHours = Number(opts.minHours) || 12;

        const allUnits = (ctx && Array.isArray(ctx.units)) ? ctx.units : new Array();
        const pmUnits = allUnits
            .filter(u => isPmUnit(u, ctx))
            .sort((a, b) => (a.nm || '').toLowerCase().localeCompare((b.nm || '').toLowerCase(), 'ru', { numeric: true }));

        const nowSec = Math.floor(Date.now() / 1000);
        const fromSec = nowSec - windowHours * 3600;

        for (let i = 0; i < pmUnits.length; i++) {
            if (mySeq !== scanSeq) break;
            const u = pmUnits.at(i);
            const uName = u.nm || ('ID ' + u.id);
            if (onProgress) {
                onProgress('Проверка ' + (i + 1) + ' из ' + pmUnits.length + ': ' + uName + '...');
            }

            try {
                await ctx.auth.callApi('messages/unload', {}).catch(() => {});
                const res = await ctx.auth.callApi('messages/load_interval', {
                    itemId: u.id, timeFrom: fromSec, timeTo: nowSec, flags: 0, flagsMask: 0, loadCount: 5000
                });
                if (mySeq !== scanSeq) break;

                let msgs = (res && Array.isArray(res.messages)) ? res.messages : new Array();
                const total = (res && typeof res.count === 'number') ? res.count : msgs.length;
                if (msgs.length === 0 && total > 0) {
                    const mRes = await ctx.auth.callApi('messages/get_messages', { indexFrom: 0, indexTo: Math.min(total, 5000) - 1 });
                    if (mySeq !== scanSeq) break;
                    if (Array.isArray(mRes)) msgs = mRes;
                }

                const info = analyzeMessagesForFreeze(msgs, minPackets, minHours);
                lastResults.push({ unit: u, unitName: uName, info: info });
            } catch (err) {
                lastResults.push({ unit: u, unitName: uName, info: { status: 'error', errText: err.message, workCount: 0, streakCount: 0, streakHours: 0 } });
            }
        }

        if (mySeq === scanSeq) isScanning = false;
        return lastResults;
    }

    function stopScan() {
        ++scanSeq;
        isScanning = false;
    }

    function renderFreezeSection(container, ctx, onJournalChanged) {
        if (!container) return;
        container.innerHTML = '';

        const card = document.createElement('div');
        card.style.cssText = 'background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:14px 16px; box-shadow:0 1px 4px rgba(0,0,0,0.06); display:flex; flex-direction:column; gap:12px;';

        const hdr = document.createElement('div');
        hdr.style.cssText = 'font-size:14px; font-weight:bold; color:#1e293b;';
        hdr.textContent = 'Детектор зависания памяти Pulse Mining (непрерывная передача идентичных показаний колёс)';

        const ctrl = document.createElement('div');
        ctrl.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap; background:#f8fafc; border:1px solid #e2e8f0; padding:10px 12px; border-radius:5px; font-size:12px;';

        const selWin = document.createElement('select');
        selWin.style.cssText = 'padding:5px 8px; border:1px solid #cbd5e1; border-radius:4px; background:#fff;';
        new Array({ v: 12, t: 'Глубина архива: 12 ч' }, { v: 24, t: 'Глубина архива: 24 ч' }, { v: 48, t: 'Глубина архива: 48 ч' }).forEach(o => {
            const opt = document.createElement('option'); opt.value = String(o.v); opt.textContent = o.t;
            if (o.v === 24) opt.selected = true;
            selWin.appendChild(opt);
        });

        const selMinHrs = document.createElement('select');
        selMinHrs.style.cssText = 'padding:5px 8px; border:1px solid #cbd5e1; border-radius:4px; background:#fff;';
        new Array({ v: 6, t: 'Длительность залипания >= 6 ч' }, { v: 12, t: 'Длительность залипания >= 12 ч' }, { v: 24, t: 'Длительность залипания >= 24 ч' }).forEach(o => {
            const opt = document.createElement('option'); opt.value = String(o.v); opt.textContent = o.t;
            if (o.v === 12) opt.selected = true;
            selMinHrs.appendChild(opt);
        });

        const selMinPkts = document.createElement('select');
        selMinPkts.style.cssText = 'padding:5px 8px; border:1px solid #cbd5e1; border-radius:4px; background:#fff;';
        new Array({ v: 100, t: 'Подряд пакетов >= 100' }, { v: 200, t: 'Подряд пакетов >= 200' }, { v: 500, t: 'Подряд пакетов >= 500' }).forEach(o => {
            const opt = document.createElement('option'); opt.value = String(o.v); opt.textContent = o.t;
            if (o.v === 200) opt.selected = true;
            selMinPkts.appendChild(opt);
        });

        const btnRun = document.createElement('button');
        btnRun.type = 'button';
        btnRun.textContent = 'Запустить проверку архива PM';
        btnRun.style.cssText = 'background:#0066cc; color:#fff; padding:6px 14px; font-size:12px; font-weight:bold;';

        const btnStop = document.createElement('button');
        btnStop.type = 'button';
        btnStop.textContent = 'Остановить';
        btnStop.style.cssText = 'background:#fff; color:#dc2626; border:1px solid #fca5a5; padding:5px 10px; font-size:12px;';
        btnStop.onclick = () => { stopScan(); stLine.textContent = 'Проверка остановлена пользователем.'; };

        ctrl.appendChild(selWin);
        ctrl.appendChild(selMinHrs);
        ctrl.appendChild(selMinPkts);
        ctrl.appendChild(btnRun);
        ctrl.appendChild(btnStop);

        const stLine = document.createElement('div');
        stLine.style.cssText = 'font-size:12px; font-weight:bold; color:#0052a3;';
        stLine.textContent = 'Нажмите «Запустить проверку архива PM», чтобы проверить технику на застывшие показания в памяти монитора.';

        const tWrap = document.createElement('div');
        tWrap.style.cssText = 'overflow-x:auto; border:1px solid #e2e8f0; border-radius:4px;';

        const drawTable = (rows) => {
            tWrap.innerHTML = '';
            const table = document.createElement('table');
            table.style.cssText = 'width:100%; border-collapse:collapse; font-size:12px; text-align:left;';
            const thead = document.createElement('thead');
            thead.style.cssText = 'background:#f0f4f8; border-bottom:2px solid #d0d7de;';
            const trH = document.createElement('tr');
            new Array('Объект PM', 'Диагноз памяти', 'Рабочих пакетов', 'Серия одинаковых подряд', 'Начало залипания -> Последний пакет', 'Лечение (TCP)').forEach(h => {
                const th = document.createElement('th'); th.style.cssText = 'padding:8px 10px; white-space:nowrap; color:#334155;'; th.textContent = h; trH.appendChild(th);
            });
            thead.appendChild(trH); table.appendChild(thead);

            const tbody = document.createElement('tbody');
            const sorted = rows.slice().sort((a, b) => (a.info.status === 'frozen' ? -1 : 1) - (b.info.status === 'frozen' ? -1 : 1));
            sorted.forEach(r => {
                const tr = document.createElement('tr');
                const isFrz = (r.info.status === 'frozen');
                tr.style.cssText = 'border-bottom:1px solid #e2e8f0;' + (isFrz ? ' background:#fef2f2;' : '');

                const td1 = document.createElement('td'); td1.style.cssText = 'padding:7px 10px; font-weight:bold;'; td1.textContent = r.unitName;
                const td2 = document.createElement('td'); td2.style.cssText = 'padding:7px 10px; white-space:nowrap;';
                const b = document.createElement('span');
                if (isFrz) { b.style.cssText = 'background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5; padding:2px 8px; border-radius:4px; font-weight:bold;'; b.textContent = 'Зависла память PM'; }
                else if (r.info.status === 'no_work_msgs') { b.style.cssText = 'background:#f1f5f9; color:#64748b; padding:2px 8px; border-radius:4px;'; b.textContent = 'Нет рабочих пакетов'; }
                else if (r.info.status === 'error') { b.style.cssText = 'background:#fef3c7; color:#92400e; padding:2px 8px; border-radius:4px;'; b.textContent = 'Ошибка чтения'; }
                else { b.style.cssText = 'background:#f0fdf4; color:#15803d; border:1px solid #bbf7d0; padding:2px 8px; border-radius:4px;'; b.textContent = 'Норма (обновляется)'; }
                td2.appendChild(b);

                const td3 = document.createElement('td'); td3.style.cssText = 'padding:7px 10px;'; td3.textContent = String(r.info.workCount || 0);
                const td4 = document.createElement('td'); td4.style.cssText = 'padding:7px 10px; font-weight:bold; color:' + (isFrz ? '#b91c1c' : '#334155') + ';';
                td4.textContent = r.info.streakCount ? (r.info.streakCount + ' шт. (' + r.info.streakHours + ' ч)') : '—';

                const td5 = document.createElement('td'); td5.style.cssText = 'padding:7px 10px; font-size:11px; color:#475569;';
                td5.textContent = (r.info.freezeStartSec && r.info.lastMsgSec && ctx.formatTime)
                    ? (ctx.formatTime(r.info.freezeStartSec) + ' -> ' + ctx.formatTime(r.info.lastMsgSec))
                    : (r.info.errText || '—');

                const td6 = document.createElement('td'); td6.style.cssText = 'padding:7px 10px; white-space:nowrap;';
                const btnFmt = document.createElement('button');
                btnFmt.type = 'button';
                btnFmt.textContent = 'Форматировать память (TCP)';
btnFmt.style.cssText = 'background:' + (isFrz ? '#dc2626' : '#fff') + '; color:' + (isFrz ? '#fff' : '#475569') + '; border:1px solid ' + (isFrz ? '#dc2626' : '#cbd5e1') + '; padding:4px 9px; font-size:11px; font-weight:bold;';
btnFmt.onclick = async () => {
await sendFormatMemoryTcp(r.unit, ctx, 86400, stLine);
if (typeof onJournalChanged === 'function') onJournalChanged();
};
td6.appendChild(btnFmt);
tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3); tr.appendChild(td4); tr.appendChild(td5); tr.appendChild(td6);
tbody.appendChild(tr);
});
table.appendChild(tbody);
tWrap.appendChild(table);
};
btnRun.onclick = async () => {
btnRun.disabled = true;
const res = await runScan(
ctx,
{ windowHours: selWin.value, minHours: selMinHrs.value, minPackets: selMinPkts.value },
(msg) => { stLine.style.color = '#0052a3'; stLine.textContent = msg; }
);
btnRun.disabled = false;
const frzCnt = res.filter(x => x.info.status === 'frozen').length;
stLine.style.color = frzCnt > 0 ? '#dc2626' : '#16a34a';
stLine.textContent = 'Проверка завершена (проверено ТС PM: ' + res.length + '). Выявлено зависаний памяти: ' + frzCnt + '.';
drawTable(res);
};
if (lastResults.length > 0) drawTable(lastResults);
card.appendChild(hdr);
card.appendChild(ctrl);
card.appendChild(stLine);
card.appendChild(tWrap);
container.appendChild(card);
}
return {
getPendingOpsSummary: getPendingOpsSummary,
syncJournalWithWialon: syncJournalWithWialon,
renderFreezeSection: renderFreezeSection,
sendFormatMemoryTcp: sendFormatMemoryTcp
};
})());