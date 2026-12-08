window.TPMSWidgets = window.TPMSWidgets || {};

window.TPMSWidgets.chartModal = Object.freeze((function () {
    const WHEEL_PALETTE = new Array(
        '#0066cc', '#dc2626', '#16a34a', '#d97706',
        '#7c3aed', '#0891b2', '#db2777', '#4f46e5',
        '#059669', '#ea580c', '#2563eb', '#9333ea'
    );

    let modalBackdrop = null;
    let state = null;
    let loadSeq = 0;
    let escHandler = null;
    let moveHandler = null;
    let upHandler = null;

    function fmtTime(unixSec) {
        if (state && state.ctx && typeof state.ctx.formatTime === 'function') {
            return state.ctx.formatTime(unixSec);
        }
        const d = new Date(unixSec * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' +
               pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    }

    function toLocalInputStr(unixSec) {
        const d = new Date(unixSec * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
               'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }

    function parseLocalInputSec(valStr) {
        const ms = Date.parse(valStr);
        return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
    }

    function close() {
        ++loadSeq;
        if (escHandler) { document.removeEventListener('keydown', escHandler); escHandler = null; }
        if (moveHandler) { window.removeEventListener('mousemove', moveHandler); moveHandler = null; }
        if (upHandler) { window.removeEventListener('mouseup', upHandler); upHandler = null; }
        if (modalBackdrop && modalBackdrop.parentNode) modalBackdrop.parentNode.removeChild(modalBackdrop);
        modalBackdrop = null;
        state = null;
    }

    function resolveUnitWheels(unit, ctx, focusWheel) {
        let analyzed = null;
        if (unit && window.TPMSAdapter && typeof window.TPMSAdapter.analyzeUnit === 'function') {
            analyzed = window.TPMSAdapter.analyzeUnit(unit, ctx, 2);
        }
        const wheels = new Array();
        let lowLim = null;
        let highLim = null;
        let tempLim = null;

        if (analyzed && Array.isArray(analyzed.vehicles)) {
            analyzed.vehicles.forEach(veh => {
                (veh.axes || new Array()).forEach(ax => {
                    (ax.wheels || new Array()).forEach(w => {
                        const key = veh.vNum + '_' + w.axisNum + '_' + w.wheelNum;
                        const label = (analyzed.vehicles.length > 1 ? ('ТС#' + veh.vehIdx + ' ') : '') + w.posLabel;
                        wheels.push({
                            key: key,
                            label: label,
                            vNum: veh.vNum,
                            vehIdx: veh.vehIdx,
                            axisNum: w.axisNum,
                            wheelNum: w.wheelNum,
                            wheel: w,
                            color: WHEEL_PALETTE.at(wheels.length % WHEEL_PALETTE.length),
                            enabled: true
                        });
                        if (lowLim === null && w.lowLim !== null && w.lowLim !== undefined) lowLim = w.lowLim;
                        if (highLim === null && w.highLim !== null && w.highLim !== undefined) highLim = w.highLim;
                        if (tempLim === null && w.tempLim !== null && w.tempLim !== undefined) tempLim = w.tempLim;
                    });
                });
            });
        }

        if (!wheels.length && focusWheel && focusWheel.wheel) {
            const fw = focusWheel.wheel;
            const key = (focusWheel.vNum || 1) + '_' + (focusWheel.axisNum || fw.axisNum || 1) + '_' + (focusWheel.wheelNum || fw.wheelNum || 1);
            wheels.push({
                key: key,
                label: fw.posLabel || 'Шина 1',
                vNum: focusWheel.vNum || 1,
                vehIdx: focusWheel.vehIdx || 1,
                axisNum: focusWheel.axisNum || fw.axisNum || 1,
                wheelNum: focusWheel.wheelNum || fw.wheelNum || 1,
                wheel: fw,
                color: WHEEL_PALETTE.at(0),
                enabled: true
            });
            lowLim = fw.lowLim !== undefined ? fw.lowLim : null;
            highLim = fw.highLim !== undefined ? fw.highLim : null;
            tempLim = fw.tempLim !== undefined ? fw.tempLim : null;
        }

        if (focusWheel && focusWheel.wheel) {
            const targetKey = (focusWheel.vNum || 1) + '_' + (focusWheel.axisNum || focusWheel.wheel.axisNum || 1) + '_' + (focusWheel.wheelNum || focusWheel.wheel.wheelNum || 1);
            wheels.forEach(item => { item.enabled = (item.key === targetKey); });
            if (focusWheel.wheel.lowLim !== null && focusWheel.wheel.lowLim !== undefined) lowLim = focusWheel.wheel.lowLim;
            if (focusWheel.wheel.highLim !== null && focusWheel.wheel.highLim !== undefined) highLim = focusWheel.wheel.highLim;
            if (focusWheel.wheel.tempLim !== null && focusWheel.wheel.tempLim !== undefined) tempLim = focusWheel.wheel.tempLim;
        }

        if (tempLim === null) tempLim = 85;
        return { wheels: wheels, lowLim: lowLim, highLim: highLim, tempLim: tempLim };
    }

    function updateZoomButton() {
        const btn = document.getElementById('wcm-btn-reset-zoom');
        if (!btn || !state) return;
        const isZoomed = (state.viewMinT > state.fullMinT) || (state.viewMaxT < state.fullMaxT);
        btn.style.display = isZoomed ? 'inline-block' : 'none';
    }

    function resetZoom() {
        if (!state) return;
        state.viewMinT = state.fullMinT;
        state.viewMaxT = state.fullMaxT;
        state.dragCanvasId = null;
        state.dragStartX = null;
        state.dragCurX = null;
        updateZoomButton();
        drawAllCharts(-1);
    }

    function applyZoomSelection() {
        if (!state || !state.dragCanvasId) return;
        const canvas = document.getElementById(state.dragCanvasId);
        const x1 = state.dragStartX;
        const x2 = state.dragCurX;
        state.dragCanvasId = null;
        state.dragStartX = null;
        state.dragCurX = null;

        if (!canvas || x1 === null || x2 === null || state.viewMaxT <= state.viewMinT) {
            drawAllCharts(-1);
            return;
        }
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(300, Math.floor(rect.width));
        const padL = 52, padR = 52;
        const plotW = w - padL - padR;

        const c1 = Math.max(padL, Math.min(padL + plotW, Math.min(x1, x2)));
        const c2 = Math.max(padL, Math.min(padL + plotW, Math.max(x1, x2)));

        if (c2 - c1 >= 8 && plotW > 0) {
            const span = state.viewMaxT - state.viewMinT;
            const nextMin = Math.floor(state.viewMinT + ((c1 - padL) / plotW) * span);
            const nextMax = Math.ceil(state.viewMinT + ((c2 - padL) / plotW) * span);
            if (nextMax - nextMin >= 5) {
                state.viewMinT = nextMin;
                state.viewMaxT = nextMax;
            }
        }
        updateZoomButton();
        drawAllCharts(-1);
    }

    function zoomByWheel(ev, canvas) {
        if (!state || !state.timeline.length || state.viewMaxT <= state.viewMinT) return;
        ev.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const padL = 52, padR = 52;
        const plotW = Math.max(1, rect.width - padL - padR);
        const relX = Math.max(0, Math.min(1, (ev.clientX - rect.left - padL) / plotW));

        const span = state.viewMaxT - state.viewMinT;
        const factor = ev.deltaY < 0 ? 0.72 : 1.38;
        const nextSpan = Math.max(10, Math.min(state.fullMaxT - state.fullMinT, Math.round(span * factor)));
        const anchorT = state.viewMinT + relX * span;

        let nextMin = Math.round(anchorT - relX * nextSpan);
        let nextMax = nextMin + nextSpan;
        if (nextMin < state.fullMinT) { nextMin = state.fullMinT; nextMax = Math.min(state.fullMaxT, nextMin + nextSpan); }
        if (nextMax > state.fullMaxT) { nextMax = state.fullMaxT; nextMin = Math.max(state.fullMinT, nextMax - nextSpan); }

        state.viewMinT = nextMin;
        state.viewMaxT = nextMax;
        updateZoomButton();
        drawAllCharts(-1);
    }

    function openUnified(opts) {
        close();
        const ctx = opts.ctx;
        const unit = opts.unit || (ctx && Array.isArray(ctx.units) ? ctx.units.find(u => Number(u.id) === Number(opts.unitId)) : null);
        const unitId = unit ? unit.id : opts.unitId;
        const unitName = (unit && unit.nm) ? unit.nm : (opts.unitName || ('ID ' + unitId));
        const st = (ctx && typeof ctx.getUnitState === 'function') ? ctx.getUnitState(unitId) : null;
        const workTime = Number((st && st.workTime) || opts.workTime || 0);

        const resolved = resolveUnitWheels(unit, ctx, opts.focusWheel || null);
        const nowSec = Math.floor(Date.now() / 1000);
        const defaultTo = workTime > 0 ? workTime : nowSec;
        const defaultFrom = defaultTo - 86400;

        state = {
            ctx: ctx,
            unit: unit,
            unitId: unitId,
            unitName: unitName,
            wheels: resolved.wheels,
            lowLim: resolved.lowLim,
            highLim: resolved.highLim,
            tempLim: resolved.tempLim,
            showSpeed: true,
            hasSpeedData: false,
            timeline: new Array(),
            fullMinT: defaultFrom,
            fullMaxT: defaultTo,
            viewMinT: defaultFrom,
            viewMaxT: defaultTo,
            dragCanvasId: null,
            dragStartX: null,
            dragCurX: null
        };

        modalBackdrop = document.createElement('div');
        modalBackdrop.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.62); z-index:1800; display:flex; justify-content:center; align-items:center; padding:12px;';
        modalBackdrop.onclick = (e) => { if (e.target === modalBackdrop) close(); };

        const card = document.createElement('div');
        card.id = 'wcm-modal-card';
        card.style.cssText = 'background:#fff; width:100%; max-width:1120px; max-height:94vh; border-radius:8px; box-shadow:0 10px 30px rgba(0,0,0,0.3); display:flex; flex-direction:column; overflow:hidden;';

        const hdr = document.createElement('div');
        hdr.style.cssText = 'padding:12px 16px; background:#f8fafc; border-bottom:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center; gap:10px;';
        const title = document.createElement('div');
        title.style.cssText = 'font-size:15px; font-weight:bold; color:#1e293b;';
        title.textContent = 'Графики СКДШ (Давление, Скорость и Температура): ' + unitName;

        const btnClose = document.createElement('button');
        btnClose.type = 'button'; btnClose.textContent = 'Закрыть';
        btnClose.style.cssText = 'background:#fff; color:#475569; border:1px solid #cbd5e1; padding:5px 12px; font-size:13px;';
        btnClose.onclick = close;
        hdr.appendChild(title); hdr.appendChild(btnClose);

        const ctrlBar = document.createElement('div');
        ctrlBar.style.cssText = 'padding:9px 16px; background:#fff; border-bottom:1px solid #e2e8f0; display:flex; gap:10px; align-items:center; flex-wrap:wrap; justify-content:space-between;';

        const leftDates = document.createElement('div');
        leftDates.style.cssText = 'display:flex; gap:8px; align-items:center; flex-wrap:wrap; font-size:13px;';
        const lblFrom = document.createElement('span'); lblFrom.textContent = 'С:'; lblFrom.style.fontWeight = 'bold';
        const inpFrom = document.createElement('input'); inpFrom.type = 'datetime-local'; inpFrom.id = 'wcm-dt-from'; inpFrom.value = toLocalInputStr(defaultFrom);
        inpFrom.style.cssText = 'padding:4px 7px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px;';

        const lblTo = document.createElement('span'); lblTo.textContent = 'По:'; lblTo.style.fontWeight = 'bold';
        const inpTo = document.createElement('input'); inpTo.type = 'datetime-local'; inpTo.id = 'wcm-dt-to'; inpTo.value = toLocalInputStr(defaultTo);
        inpTo.style.cssText = 'padding:4px 7px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px;';

        const btnBuild = document.createElement('button');
        btnBuild.type = 'button'; btnBuild.id = 'wcm-btn-build'; btnBuild.textContent = 'Сформировать';
        btnBuild.style.cssText = 'background:#0066cc; color:#fff; padding:5px 12px; font-size:13px; font-weight:bold;';
        btnBuild.onclick = () => loadAndDraw();

        const btnResetZoom = document.createElement('button');
        btnResetZoom.type = 'button'; btnResetZoom.id = 'wcm-btn-reset-zoom'; btnResetZoom.textContent = 'Сбросить масштаб';
        btnResetZoom.style.cssText = 'display:none; background:#fff; color:#dc2626; border:1px solid #dc2626; padding:4px 10px; font-size:12px; font-weight:bold;';
        btnResetZoom.onclick = () => resetZoom();

        leftDates.appendChild(lblFrom); leftDates.appendChild(inpFrom);
        leftDates.appendChild(lblTo); leftDates.appendChild(inpTo);
        leftDates.appendChild(btnBuild); leftDates.appendChild(btnResetZoom);

        const btnExcel = document.createElement('button');
        btnExcel.type = 'button'; btnExcel.id = 'wcm-btn-excel'; btnExcel.textContent = 'Выгрузить в Excel (.xlsx)';
        btnExcel.style.cssText = 'background:#16a34a; color:#fff; padding:5px 12px; font-size:13px; font-weight:bold;';
        btnExcel.onclick = () => exportToExcel();

        ctrlBar.appendChild(leftDates); ctrlBar.appendChild(btnExcel);

        const sensorsBar = document.createElement('div');
        sensorsBar.id = 'wcm-sensors-bar';
        sensorsBar.style.cssText = 'padding:8px 16px; background:#f8fafc; border-bottom:1px solid #e2e8f0; display:flex; gap:8px; align-items:center; flex-wrap:wrap; font-size:12px;';
        renderSensorsControls(sensorsBar);

        const body = document.createElement('div');
        body.style.cssText = 'padding:10px 16px; overflow-y:auto; display:flex; flex-direction:column; gap:8px;';

        const topHintRow = document.createElement('div');
        topHintRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;';
        const statusEl = document.createElement('div'); statusEl.id = 'wcm-status'; statusEl.style.cssText = 'font-size:12px; color:#475569; font-weight:bold;';
        const hintEl = document.createElement('div'); hintEl.style.cssText = 'font-size:11px; color:#64748b;';
        hintEl.textContent = 'Зум: выделите мышью участок или крутите колесо мыши над графиком (двойной клик — сброс)';
        topHintRow.appendChild(statusEl); topHintRow.appendChild(hintEl);

        const pTitle = document.createElement('div');
        pTitle.style.cssText = 'font-size:12px; font-weight:bold; color:#1e293b; display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px;';
        const minTxt = state.lowLim !== null ? (state.lowLim.toFixed(2) + ' bar') : 'не задан';
        const maxTxt = state.highLim !== null ? (state.highLim.toFixed(2) + ' bar') : 'не задан';
        pTitle.innerHTML = '<span>1. Давление в шинах (bar) и скорость (км/ч)</span><span style="font-weight:normal; color:#475569;">Пороги P: Мин <b>' + minTxt + '</b> • Макс <b>' + maxTxt + '</b></span>';

        const pWrap = document.createElement('div');
        pWrap.style.cssText = 'position:relative; width:100%; height:235px; border:1px solid #cbd5e1; border-radius:6px; background:#fff; user-select:none;';
        const pCanvas = document.createElement('canvas'); pCanvas.id = 'wcm-canvas-press';
pCanvas.style.cssText = 'width:100%; height:100%; display:block; cursor:crosshair;';
pWrap.appendChild(pCanvas);
const tTitle = document.createElement('div');
tTitle.style.cssText = 'font-size:12px; font-weight:bold; color:#1e293b; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:2px;';
const tLeft = document.createElement('span'); tLeft.textContent = '2. Температура в шинах (°C)';
const tRight = document.createElement('span'); tRight.style.cssText = 'font-weight:normal; color:#475569; display:inline-flex; align-items:center; gap:6px;';
tRight.appendChild(document.createTextNode('Порог перегрева (°C):'));
const inpTempLim = document.createElement('input');
inpTempLim.type = 'number'; inpTempLim.step = '1'; inpTempLim.value = String(state.tempLim);
inpTempLim.style.cssText = 'width:56px; padding:2px 5px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px; font-weight:bold;';
inpTempLim.onchange = () => {
if (!state) return;
const v = Number(inpTempLim.value);
state.tempLim = Number.isFinite(v) ? v : null;
drawAllCharts(-1);
};
tRight.appendChild(inpTempLim);
tTitle.appendChild(tLeft); tTitle.appendChild(tRight);
const tWrap = document.createElement('div');
tWrap.style.cssText = 'position:relative; width:100%; height:205px; border:1px solid #cbd5e1; border-radius:6px; background:#fff; user-select:none;';
const tCanvas = document.createElement('canvas'); tCanvas.id = 'wcm-canvas-temp';
tCanvas.style.cssText = 'width:100%; height:100%; display:block; cursor:crosshair;';
tWrap.appendChild(tCanvas);
const hoverBar = document.createElement('div');
hoverBar.id = 'wcm-hover-bar';
hoverBar.style.cssText = 'min-height:22px; padding:4px 10px; background:#f1f5f9; border:1px solid #e2e8f0; border-radius:4px; font-size:12px; color:#1e293b;';
hoverBar.textContent = 'Наведите курсор на любой график для просмотра значений по всем активным датчикам.';
body.appendChild(topHintRow);
body.appendChild(pTitle);
body.appendChild(pWrap);
body.appendChild(tTitle);
body.appendChild(tWrap);
body.appendChild(hoverBar);
card.appendChild(hdr);
card.appendChild(ctrlBar);
card.appendChild(sensorsBar);
card.appendChild(body);
modalBackdrop.appendChild(card);
document.body.appendChild(modalBackdrop);
escHandler = (e) => { if (e.key === 'Escape') close(); };
moveHandler = (e) => {
if (!state || !state.dragCanvasId) return;
const c = document.getElementById(state.dragCanvasId);
if (!c) return;
const r = c.getBoundingClientRect();
state.dragCurX = e.clientX - r.left;
drawAllCharts(-1);
};
upHandler = () => { if (state && state.dragCanvasId) applyZoomSelection(); };
document.addEventListener('keydown', escHandler);
window.addEventListener('mousemove', moveHandler);
window.addEventListener('mouseup', upHandler);
bindCanvasEvents(pCanvas);
bindCanvasEvents(tCanvas);
loadAndDraw();
}function renderSensorsControls(bar) {
        if (!bar || !state) return;
        bar.innerHTML = '';

        const lbl = document.createElement('span');
        lbl.style.cssText = 'font-weight:bold; color:#334155;';
        lbl.textContent = 'Датчики:';
        bar.appendChild(lbl);

        const btnAll = document.createElement('button');
        btnAll.type = 'button'; btnAll.textContent = 'Все';
        btnAll.style.cssText = 'background:#fff; color:#0066cc; border:1px solid #0066cc; padding:2px 7px; font-size:11px; border-radius:3px;';
        btnAll.onclick = () => {
            state.wheels.forEach(w => { w.enabled = true; });
            renderSensorsControls(bar);
            drawAllCharts(-1);
        };

        const btnNone = document.createElement('button');
        btnNone.type = 'button'; btnNone.textContent = 'Снять все';
        btnNone.style.cssText = 'background:#fff; color:#64748b; border:1px solid #cbd5e1; padding:2px 7px; font-size:11px; border-radius:3px;';
        btnNone.onclick = () => {
            state.wheels.forEach(w => { w.enabled = false; });
            renderSensorsControls(bar);
            drawAllCharts(-1);
        };
        bar.appendChild(btnAll);
        bar.appendChild(btnNone);

        state.wheels.forEach(wItem => {
            const wLbl = document.createElement('label');
            wLbl.style.cssText = 'display:inline-flex; align-items:center; gap:4px; cursor:pointer; background:#fff; border:1px solid #cbd5e1; border-radius:4px; padding:2px 7px; user-select:none;';
            const chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.checked = wItem.enabled;
            chk.onchange = () => {
                wItem.enabled = chk.checked;
                drawAllCharts(-1);
            };
            const dot = document.createElement('span');
            dot.style.cssText = 'display:inline-block; width:10px; height:10px; border-radius:50%; background:' + wItem.color + ';';
            wLbl.appendChild(chk);
            wLbl.appendChild(dot);
            wLbl.appendChild(document.createTextNode(wItem.label));
            bar.appendChild(wLbl);
        });

        const spdLbl = document.createElement('label');
        spdLbl.style.cssText = 'display:inline-flex; align-items:center; gap:4px; cursor:pointer; background:#eff6ff; border:1px solid #93c5fd; border-radius:4px; padding:2px 8px; margin-left:auto; font-weight:bold; color:#1d4ed8; user-select:none;';
        const spdChk = document.createElement('input');
        spdChk.type = 'checkbox';
        spdChk.checked = state.showSpeed;
        spdChk.onchange = () => {
            state.showSpeed = spdChk.checked;
            drawAllCharts(-1);
        };
        spdLbl.appendChild(spdChk);
        spdLbl.appendChild(document.createTextNode('Скорость (км/ч)'));
        bar.appendChild(spdLbl);
    }

    async function loadAndDraw() {
        if (!state) return;
        const mySeq = ++loadSeq;
        const statusEl = document.getElementById('wcm-status');
        const btnBuild = document.getElementById('wcm-btn-build');

        const fromSec = parseLocalInputSec(document.getElementById('wcm-dt-from')?.value);
        const toSec = parseLocalInputSec(document.getElementById('wcm-dt-to')?.value);
        if (!fromSec || !toSec || fromSec >= toSec) {
            if (statusEl) { statusEl.style.color = '#dc2626'; statusEl.textContent = 'Ошибка: укажите корректный интервал дат (С должно быть меньше По).'; }
            return;
        }
        if (btnBuild) btnBuild.disabled = true;
        if (statusEl) { statusEl.style.color = '#475569'; statusEl.textContent = 'Загрузка сообщений из Wialon за выбранный период...'; }

        try {
            const ctx = state.ctx;
            let msgs = new Array();
            let rawTotalCount = 0;

            if (window.TPMSWidgets && window.TPMSWidgets.loader) {
                msgs = await window.TPMSWidgets.loader.loadIntervalAll({
                    ctx: ctx,
                    unitId: state.unitId,
                    timeFrom: fromSec,
                    timeTo: toSec,
                    isCancelled: () => (mySeq !== loadSeq),
                    onProgress: (loaded, target, rawTot) => {
                        rawTotalCount = rawTot;
                        if (statusEl && mySeq === loadSeq) {
                            statusEl.textContent = 'Загружено ' + loaded + ' из ' + target + ' сообщений...';
                        }
                    }
                });
            } else {
                await ctx.auth.callApi('messages/unload', {}).catch(() => {});
                const res = await ctx.auth.callApi('messages/load_interval', {
                    itemId: state.unitId, timeFrom: fromSec, timeTo: toSec, flags: 0, flagsMask: 0, loadCount: 10000
                });
                msgs = (res && Array.isArray(res.messages)) ? res.messages : new Array();
                rawTotalCount = (res && typeof res.count === 'number') ? res.count : msgs.length;
            }
            if (mySeq !== loadSeq || !state) return;

            const timeline = new Array();
            let foundSpeed = false;

            for (let i = 0; i < msgs.length; i++) {
                const m = msgs.at(i);
                if (!m || !m.t || !m.p) continue;
                if (ctx && ctx.isServiceMessage && ctx.isServiceMessage(m)) continue;

                let speed = null;
                if (m.pos && typeof m.pos.s === 'number' && Number.isFinite(m.pos.s) && m.pos.s >= 0) {
                    speed = Math.round(m.pos.s * 10) / 10;
                    foundSpeed = true;
                } else if (Object.prototype.hasOwnProperty.call(m.p, 'speed')) {
                    const spRaw = Number(Reflect.get(m.p, 'speed'));
                    if (Number.isFinite(spRaw) && spRaw >= 0) { speed = Math.round(spRaw * 10) / 10; foundSpeed = true; }
                }

                const byWheel = {};
                let hasAnyWheel = false;

                state.wheels.forEach(wItem => {
                    let bar = null;
                    let tempC = null;
                    if (window.TPMSAdapter && typeof window.TPMSAdapter.extractWheelPoint === 'function') {
                        const pt = window.TPMSAdapter.extractWheelPoint(m.p, wItem.wheel);
                        if (pt) { bar = pt.bar; tempC = pt.tempC; }
                    } else {
                        const pKey = 'param' + wItem.vNum + wItem.axisNum + wItem.wheelNum;
                        const tKey = 'param9' + wItem.vNum + wItem.axisNum + wItem.wheelNum;
                        if (Object.prototype.hasOwnProperty.call(m.p, pKey)) {
                            const rawP = Number(Reflect.get(m.p, pKey));
                            if (Number.isFinite(rawP) && rawP > 0) bar = Math.round((rawP / 100000) * 100) / 100;
                        }
                        if (Object.prototype.hasOwnProperty.call(m.p, tKey)) {
                            const rawT = Number(Reflect.get(m.p, tKey));
                            if (Number.isFinite(rawT) && rawT > 0) tempC = Math.round((rawT - 273.15) * 10) / 10;
                        }
                    }
                    if (bar !== null || tempC !== null) {
                        hasAnyWheel = true;
                        Reflect.set(byWheel, wItem.key, { bar: bar, tempC: tempC });
                    }
                });

                if (hasAnyWheel || speed !== null) {
                    timeline.push({ t: m.t, speed: speed, byWheel: byWheel });
                }
            }

            timeline.sort((a, b) => a.t - b.t);
            state.timeline = timeline;
            state.hasSpeedData = foundSpeed;
            state.fullMinT = timeline.length ? timeline.at(0).t : fromSec;
            state.fullMaxT = timeline.length ? timeline.at(timeline.length - 1).t : toSec;
            if (state.fullMaxT <= state.fullMinT) state.fullMaxT = state.fullMinT + 60;
            state.viewMinT = state.fullMinT;
            state.viewMaxT = state.fullMaxT;
            state.dragCanvasId = null;
            updateZoomButton();

            const cutNote = (rawTotalCount > msgs.length) ? (' (показаны первые ' + msgs.length + ' из ' + rawTotalCount + ')') : '';
            if (!timeline.length) {
                if (statusEl) { statusEl.style.color = '#d97706'; statusEl.textContent = 'За выбранный период нет рабочих пакетов СКДШ.'; }
            } else {
                if (statusEl) { statusEl.style.color = '#16a34a'; statusEl.textContent = 'Построено по ' + timeline.length + ' пакетам' + cutNote + (foundSpeed ? ' • скорость доступна' : ' • данных скорости нет'); }
            }
            drawAllCharts(-1);
        } catch (err) {
            if (mySeq === loadSeq && statusEl) { statusEl.style.color = '#dc2626'; statusEl.textContent = 'Ошибка загрузки: ' + err.message; }
        } finally {
            if (mySeq === loadSeq && btnBuild) btnBuild.disabled = false;
        }
    }    function drawSingleChart(canvasId, mode, hoverIdx) {
        const canvas = document.getElementById(canvasId);
        if (!canvas || !state) return;
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(300, Math.floor(rect.width));
        const h = Math.max(160, Math.floor(rect.height));
        canvas.width = w * dpr; canvas.height = h * dpr;

        const g = canvas.getContext('2d');
        g.scale(dpr, dpr); g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);

        if (!state.timeline.length || state.viewMaxT <= state.viewMinT) {
            g.fillStyle = '#94a3b8'; g.font = '13px Arial, sans-serif'; g.textAlign = 'center';
            g.fillText('Нет данных за выбранный период', w / 2, h / 2);
            return;
        }

        const padL = 52, padR = 52, padT = 16, padB = 28;
        const plotW = w - padL - padR, plotH = h - padT - padB;
        const spanT = (state.viewMaxT - state.viewMinT) || 1;
        const activeWheels = state.wheels.filter(item => item.enabled);

        let minY = Infinity, maxY = -Infinity;
        let maxSpeed = 0;

        state.timeline.forEach(pt => {
            if (pt.t < state.viewMinT || pt.t > state.viewMaxT) return;
            if (mode === 'press' && state.showSpeed && pt.speed !== null && pt.speed > maxSpeed) {
                maxSpeed = pt.speed;
            }
            activeWheels.forEach(wItem => {
                const rec = Reflect.get(pt.byWheel, wItem.key);
                if (!rec) return;
                const val = (mode === 'press') ? rec.bar : rec.tempC;
                if (val !== null && val !== undefined) {
                    if (val < minY) minY = val;
                    if (val > maxY) maxY = val;
                }
            });
        });

        if (mode === 'press') {
            if (state.lowLim !== null && state.lowLim < minY) minY = state.lowLim;
            if (state.highLim !== null && state.highLim > maxY) maxY = state.highLim;
        } else if (state.tempLim !== null && state.tempLim > maxY) {
            maxY = state.tempLim;
        }

        if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
            minY = (mode === 'press') ? 0 : 10;
            maxY = (mode === 'press') ? 10 : 90;
        }
        if (minY === maxY) { minY = Math.max(0, minY - 1); maxY = maxY + 1; }
        const spanY = (maxY - minY) || 1;
        minY = (mode === 'press') ? Math.max(0, minY - spanY * 0.1) : (minY - spanY * 0.1);
        maxY = maxY + spanY * 0.1;

        const getX = (t) => padL + ((t - state.viewMinT) / spanT) * plotW;
        const getY = (val) => padT + plotH - ((val - minY) / (maxY - minY)) * plotH;

        g.strokeStyle = '#e2e8f0'; g.lineWidth = 1; g.fillStyle = '#64748b'; g.font = '11px Arial, sans-serif'; g.textAlign = 'right';
        for (let i = 0; i <= 4; i++) {
            const val = minY + ((maxY - minY) * i) / 4, y = getY(val);
            g.beginPath(); g.moveTo(padL, y); g.lineTo(w - padR, y); g.stroke();
            g.fillText(mode === 'press' ? val.toFixed(1) : String(Math.round(val)), padL - 6, y + 4);
        }

        if (mode === 'press' && state.showSpeed && state.hasSpeedData) {
            const spdCeiling = Math.max(20, Math.ceil(maxSpeed / 10) * 10);
            g.fillStyle = '#64748b'; g.textAlign = 'left';
            for (let i = 0; i <= 4; i++) {
                const sVal = (spdCeiling * i) / 4;
                const sy = padT + plotH - (i / 4) * plotH;
                g.fillText(String(Math.round(sVal)), w - padR + 6, sy + 4);
            }
        }

        g.textAlign = 'center'; g.fillStyle = '#64748b';
        for (let i = 0; i <= 4; i++) {
            const tVal = Math.round(state.viewMinT + (spanT * i) / 4), x = getX(tVal), d = new Date(tVal * 1000);
            const lbl = String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + ' ' +
                        String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
            g.fillText(lbl, x, h - 8);
        }

        const drawLimitLine = (val, color, label) => {
            if (val === null || val === undefined) return;
            const y = getY(val);
            if (y < padT || y > padT + plotH) return;
            g.save(); g.strokeStyle = color; g.setLineDash([5, 4]); g.lineWidth = 1.4;
            g.beginPath(); g.moveTo(padL, y); g.lineTo(w - padR, y); g.stroke();
            g.fillStyle = color; g.textAlign = 'left';
            g.fillText(label, padL + 6, y - 3);
            g.restore();
        };

        if (mode === 'press') {
            drawLimitLine(state.highLim, '#dc2626', 'Макс: ' + (state.highLim !== null ? state.highLim.toFixed(2) : '') + ' bar');
            drawLimitLine(state.lowLim, '#d97706', 'Мин: ' + (state.lowLim !== null ? state.lowLim.toFixed(2) : '') + ' bar');
        } else {
            drawLimitLine(state.tempLim, '#dc2626', 'Порог T: ' + state.tempLim + ' °C');
        }

        g.save();
        g.beginPath(); g.rect(padL, padT, plotW, plotH); g.clip();

        if (mode === 'press' && state.showSpeed && state.hasSpeedData) {
            const spdCeiling = Math.max(20, Math.ceil(maxSpeed / 10) * 10);
            g.strokeStyle = 'rgba(100, 116, 139, 0.55)';
            g.lineWidth = 1.5;
            g.beginPath();
            let started = false;
            state.timeline.forEach(pt => {
                if (pt.speed === null) return;
                const x = getX(pt.t);
                const y = padT + plotH - (pt.speed / spdCeiling) * plotH;
                if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
            });
            g.stroke();
        }

        activeWheels.forEach(wItem => {
            g.strokeStyle = wItem.color;
            g.lineWidth = 1.8;
            g.beginPath();
            let started = false;
            state.timeline.forEach(pt => {
                const rec = Reflect.get(pt.byWheel, wItem.key);
                if (!rec) return;
                const val = (mode === 'press') ? rec.bar : rec.tempC;
                if (val === null || val === undefined) return;
                const x = getX(pt.t), y = getY(val);
                if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
            });
            g.stroke();
        });

        if (state.dragStartX !== null && state.dragCurX !== null) {
            const xA = Math.max(padL, Math.min(padL + plotW, Math.min(state.dragStartX, state.dragCurX)));
            const xB = Math.max(padL, Math.min(padL + plotW, Math.max(state.dragStartX, state.dragCurX)));
            g.fillStyle = 'rgba(0, 102, 204, 0.16)';
            g.fillRect(xA, padT, xB - xA, plotH);
            g.strokeStyle = '#0066cc'; g.lineWidth = 1;
            g.strokeRect(xA, padT, xB - xA, plotH);
        }
        g.restore();

        if (hoverIdx >= 0 && hoverIdx < state.timeline.length && state.dragStartX === null) {
            const hp = state.timeline.at(hoverIdx), hx = getX(hp.t);
            if (hx >= padL && hx <= padL + plotW) {
                g.save(); g.strokeStyle = '#94a3b8'; g.setLineDash([3, 3]);
                g.beginPath(); g.moveTo(hx, padT); g.lineTo(hx, padT + plotH); g.stroke();
                g.restore();
            }
        }
    }

    function drawAllCharts(hoverIdx) {
        drawSingleChart('wcm-canvas-press', 'press', hoverIdx);
        drawSingleChart('wcm-canvas-temp', 'temp', hoverIdx);
    }

    function bindCanvasEvents(canvas) {
        canvas.onmousedown = (ev) => {
            if (ev.button !== 0 || !state || !state.timeline.length) return;
            const rect = canvas.getBoundingClientRect();
            state.dragCanvasId = canvas.id;
            state.dragStartX = ev.clientX - rect.left;
            state.dragCurX = state.dragStartX;
            drawAllCharts(-1);
        };
        canvas.onmousemove = (ev) => {
            if (!state || state.dragStartX !== null || !state.timeline.length) return;
            const hoverBar = document.getElementById('wcm-hover-bar');
            const rect = canvas.getBoundingClientRect();
            const padL = 52, padR = 52, plotW = Math.max(1, rect.width - padL - padR);
            if (ev.clientX - rect.left < padL || ev.clientX - rect.left > padL + plotW) {
                drawAllCharts(-1);
                return;
            }
            const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left - padL) / plotW));
            const targetT = state.viewMinT + ratio * (state.viewMaxT - state.viewMinT);

            let bestIdx = 0, bestDiff = Infinity;
            for (let i = 0; i < state.timeline.length; i++) {
                const diff = Math.abs(state.timeline.at(i).t - targetT);
                if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
            }
            const pt = state.timeline.at(bestIdx);
            drawAllCharts(bestIdx);

            if (hoverBar) {
                const parts = new Array('<b>' + fmtTime(pt.t) + '</b>');
                if (state.showSpeed && pt.speed !== null) parts.push('Скорость: <b>' + pt.speed + ' км/ч</b>');
                state.wheels.filter(w => w.enabled).forEach(wItem => {
                    const rec = Reflect.get(pt.byWheel, wItem.key);
                    if (!rec) return;
                    const pStr = rec.bar !== null ? (rec.bar.toFixed(2) + 'b') : '-';
                    const tStr = rec.tempC !== null ? (rec.tempC.toFixed(1) + '°') : '-';
                    parts.push('<span style="color:' + wItem.color + '; font-weight:bold;">' + wItem.label + ':</span> ' + pStr + ' / ' + tStr);
                });
                hoverBar.innerHTML = parts.join(' &nbsp;|&nbsp; ');
            }
        };
        canvas.onmouseleave = () => {
            if (!state || state.dragStartX !== null) return;
            drawAllCharts(-1);
        };
canvas.ondblclick = () => resetZoom();
canvas.addEventListener('wheel', (ev) => zoomByWheel(ev, canvas), { passive: false });
}
function exportToExcel() {
        if (!state || !state.timeline.length) { alert('Нет данных для выгрузки в Excel.'); return; }
        if (!window.TPMSWidgets || !window.TPMSWidgets.xlsx) { alert('Модуль xlsx_exporter.js не подключен в index.html.'); return; }

        const activeWheels = state.wheels.filter(w => w.enabled);
        if (!activeWheels.length) { alert('Выберите хотя бы один датчик для выгрузки.'); return; }

        const visiblePts = state.timeline.filter(p => p.t >= state.viewMinT && p.t <= state.viewMaxT);
        const exportPts = visiblePts.length ? visiblePts : state.timeline;

        const headers = new Array('Дата и время');
        const colWidths = new Array(20);
        const seriesSpecs = new Array();
        const secondSeriesSpecs = new Array();

        activeWheels.forEach(wItem => {
            const hexCol = wItem.color.replace('#', '');
            const pColIdx = headers.length;
            headers.push(wItem.label + ' Давление, bar');
            colWidths.push(18);
            seriesSpecs.push({ colIdx: pColIdx, color: hexCol, dashed: false });

            const tColIdx = headers.length;
            headers.push(wItem.label + ' Температура, °C');
            colWidths.push(18);
            secondSeriesSpecs.push({ colIdx: tColIdx, color: hexCol, dashed: false });
        });

        if (state.lowLim !== null) {
            seriesSpecs.push({ colIdx: headers.length, color: 'D97706', dashed: true });
            headers.push('Мин. давление, bar');
            colWidths.push(18);
        }
        if (state.highLim !== null) {
            seriesSpecs.push({ colIdx: headers.length, color: 'DC2626', dashed: true });
            headers.push('Макс. давление, bar');
            colWidths.push(18);
        }
        if (state.tempLim !== null) {
            secondSeriesSpecs.push({ colIdx: headers.length, color: 'DC2626', dashed: true });
            headers.push('Порог перегрева, °C');
            colWidths.push(18);
        }
        if (state.hasSpeedData) {
            headers.push('Скорость, км/ч');
            colWidths.push(16);
        }

        const rows = exportPts.map(pt => {
            const r = new Array(fmtTime(pt.t));
            activeWheels.forEach(wItem => {
                const rec = Reflect.get(pt.byWheel, wItem.key);
                r.push(rec && rec.bar !== null ? rec.bar : '');
                r.push(rec && rec.tempC !== null ? rec.tempC : '');
            });
            if (state.lowLim !== null) r.push(state.lowLim);
            if (state.highLim !== null) r.push(state.highLim);
            if (state.tempLim !== null) r.push(state.tempLim);
            if (state.hasSpeedData) r.push(pt.speed !== null ? pt.speed : '');
            return r;
        });

        const safeUnit = state.unitName.replace(/[^a-zA-Z0-9а-яА-Я_-]/g, '_');
        window.TPMSWidgets.xlsx.downloadSheetWithChart({
            filename: 'tpms_charts_' + safeUnit + '_' + new Date().toISOString().slice(0, 10) + '.xlsx',
            title: 'Графики СКДШ — ' + state.unitName,
            headers: headers,
            colWidths: colWidths,
            seriesSpecs: seriesSpecs,
            secondSeriesSpecs: secondSeriesSpecs,
            rows: rows
        });
    }function open(meta) {
if (!meta) return;
openUnified({
ctx: meta.ctx,
unit: meta.unit || null,
unitId: meta.unitId,
unitName: meta.unitName,
workTime: meta.workTime,
focusWheel: meta.wheel ? meta : null
});
}
function openUnit(unit, ctx) {
if (!unit) return;
openUnified({
ctx: ctx,
unit: unit,
unitId: unit.id,
unitName: unit.nm || ('ID ' + unit.id),
focusWheel: null
});
}
return { open: open, openUnit: openUnit, close: close };
})());