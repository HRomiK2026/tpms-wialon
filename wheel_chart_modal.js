window.TPMSWidgets = window.TPMSWidgets || {};

window.TPMSWidgets.chartModal = Object.freeze((function () {
    let modalBackdrop = null;
    let currentMeta = null;
    let currentPoints = new Array();
    let fullMinT = 0;
    let fullMaxT = 0;
    let viewMinT = 0;
    let viewMaxT = 0;
    let dragStartX = null;
    let dragCurX = null;
    let loadSeq = 0;
    let escHandler = null;
    let moveHandler = null;
    let upHandler = null;

    function fmtTime(unixSec) {
        if (currentMeta && currentMeta.ctx && typeof currentMeta.ctx.formatTime === 'function') {
            return currentMeta.ctx.formatTime(unixSec);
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
        currentMeta = null;
        currentPoints = new Array();
        dragStartX = null;
        dragCurX = null;
    }

    function updateZoomButton() {
        const btn = document.getElementById('wcm-btn-reset-zoom');
        if (!btn) return;
        const isZoomed = (viewMinT > fullMinT) || (viewMaxT < fullMaxT);
        btn.style.display = isZoomed ? 'inline-block' : 'none';
    }

    function resetZoom() {
        viewMinT = fullMinT;
        viewMaxT = fullMaxT;
        dragStartX = null;
        dragCurX = null;
        updateZoomButton();
        drawChart(-1);
    }
    function applyZoomSelection() {
        const canvas = document.getElementById('wcm-canvas');
        const x1 = dragStartX;
        const x2 = dragCurX;
        dragStartX = null;
        dragCurX = null;

        if (!canvas || x1 === null || x2 === null || viewMaxT <= viewMinT) {
            drawChart(-1);
            return;
        }
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(300, Math.floor(rect.width));
        const padL = 52, padR = 20;
        const plotW = w - padL - padR;

        const c1 = Math.max(padL, Math.min(padL + plotW, Math.min(x1, x2)));
        const c2 = Math.max(padL, Math.min(padL + plotW, Math.max(x1, x2)));

        if (c2 - c1 >= 8 && plotW > 0) {
            const span = viewMaxT - viewMinT;
            const nextMin = Math.floor(viewMinT + ((c1 - padL) / plotW) * span);
            const nextMax = Math.ceil(viewMinT + ((c2 - padL) / plotW) * span);
            if (nextMax - nextMin >= 5) {
                viewMinT = nextMin;
                viewMaxT = nextMax;
            }
        }
        updateZoomButton();
        drawChart(-1);
    }

    function open(meta) {
        if (!meta || !meta.wheel) return;
        close();
        currentMeta = meta;

        const nowSec = Math.floor(Date.now() / 1000);
        const defaultTo = (meta.workTime && meta.workTime > 0) ? meta.workTime : nowSec;
        const defaultFrom = defaultTo - 86400;

        modalBackdrop = document.createElement('div');
        modalBackdrop.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.6); z-index:1800; display:flex; justify-content:center; align-items:center; padding:16px;';
        modalBackdrop.onclick = (e) => { if (e.target === modalBackdrop) close(); };

        const card = document.createElement('div');
        card.style.cssText = 'background:#fff; width:100%; max-width:960px; max-height:92vh; border-radius:8px; box-shadow:0 10px 30px rgba(0,0,0,0.3); display:flex; flex-direction:column; overflow:hidden;';

        const hdr = document.createElement('div');
        hdr.style.cssText = 'padding:14px 18px; background:#f8fafc; border-bottom:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center; gap:10px;';
        const title = document.createElement('div');
        title.style.cssText = 'font-size:15px; font-weight:bold; color:#1e293b;';
        title.textContent = 'График давления: ' + meta.unitName + ' • ТС #' + meta.vehIdx + ' • ' + meta.wheel.posLabel + ' [' + meta.wheel.idHex + ']';

        const btnClose = document.createElement('button');
        btnClose.type = 'button'; btnClose.textContent = 'Закрыть';
        btnClose.style.cssText = 'background:#fff; color:#475569; border:1px solid #cbd5e1; padding:5px 12px; font-size:13px;';
        btnClose.onclick = close;
        hdr.appendChild(title); hdr.appendChild(btnClose);

        const ctrlBar = document.createElement('div');
        ctrlBar.style.cssText = 'padding:10px 18px; background:#fff; border-bottom:1px solid #e2e8f0; display:flex; gap:10px; align-items:center; flex-wrap:wrap; justify-content:space-between;';

        const leftDates = document.createElement('div');
        leftDates.style.cssText = 'display:flex; gap:8px; align-items:center; flex-wrap:wrap; font-size:13px;';
        const lblFrom = document.createElement('span'); lblFrom.textContent = 'С:'; lblFrom.style.fontWeight = 'bold';
        const inpFrom = document.createElement('input'); inpFrom.type = 'datetime-local'; inpFrom.id = 'wcm-dt-from'; inpFrom.value = toLocalInputStr(defaultFrom);
        inpFrom.style.cssText = 'padding:5px 8px; border:1px solid #cbd5e1; border-radius:4px; font-size:13px;';

        const lblTo = document.createElement('span'); lblTo.textContent = 'По:'; lblTo.style.fontWeight = 'bold';
        const inpTo = document.createElement('input'); inpTo.type = 'datetime-local'; inpTo.id = 'wcm-dt-to'; inpTo.value = toLocalInputStr(defaultTo);
        inpTo.style.cssText = 'padding:5px 8px; border:1px solid #cbd5e1; border-radius:4px; font-size:13px;';

        const btnBuild = document.createElement('button');
        btnBuild.type = 'button'; btnBuild.id = 'wcm-btn-build'; btnBuild.textContent = 'Сформировать';
        btnBuild.style.cssText = 'background:#0066cc; color:#fff; padding:6px 14px; font-size:13px; font-weight:bold;';
        btnBuild.onclick = () => loadAndDraw();

        const btnResetZoom = document.createElement('button');
        btnResetZoom.type = 'button'; btnResetZoom.id = 'wcm-btn-reset-zoom'; btnResetZoom.textContent = 'Сбросить масштаб';
        btnResetZoom.style.cssText = 'display:none; background:#fff; color:#dc2626; border:1px solid #dc2626; padding:5px 11px; font-size:13px; font-weight:bold;';
        btnResetZoom.onclick = () => resetZoom();

        leftDates.appendChild(lblFrom); leftDates.appendChild(inpFrom);
        leftDates.appendChild(lblTo); leftDates.appendChild(inpTo);
        leftDates.appendChild(btnBuild); leftDates.appendChild(btnResetZoom);

        const btnExcel = document.createElement('button');
        btnExcel.type = 'button'; btnExcel.id = 'wcm-btn-excel'; btnExcel.textContent = 'Выгрузить в Excel (.xlsx)';
        btnExcel.style.cssText = 'background:#16a34a; color:#fff; padding:6px 14px; font-size:13px; font-weight:bold;';
        btnExcel.onclick = () => exportToExcel();

        ctrlBar.appendChild(leftDates); ctrlBar.appendChild(btnExcel);

        const body = document.createElement('div');
        body.style.cssText = 'padding:14px 18px; overflow-y:auto; display:flex; flex-direction:column; gap:10px;';

        const topHintRow = document.createElement('div');
        topHintRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;';
        const statusEl = document.createElement('div'); statusEl.id = 'wcm-status'; statusEl.style.cssText = 'font-size:13px; color:#475569; font-weight:500;';
        const hintEl = document.createElement('div'); hintEl.style.cssText = 'font-size:12px; color:#64748b;';
        hintEl.textContent = 'Выделите мышью участок на графике для приближения (двойной клик — сброс)';
        topHintRow.appendChild(statusEl); topHintRow.appendChild(hintEl);

        const canvasWrap = document.createElement('div'); canvasWrap.style.cssText = 'position:relative; width:100%; height:320px; border:1px solid #e2e8f0; border-radius:6px; background:#fff; user-select:none;';
        const canvas = document.createElement('canvas'); canvas.id = 'wcm-canvas'; canvas.style.cssText = 'width:100%; height:100%; display:block; cursor:crosshair;';
        const hoverBadge = document.createElement('div'); hoverBadge.id = 'wcm-hover-badge';
        hoverBadge.style.cssText = 'display:none; position:absolute; top:10px; right:12px; background:rgba(30,41,59,0.92); color:#fff; padding:6px 10px; border-radius:4px; font-size:12px; pointer-events:none;';
        canvasWrap.appendChild(canvas); canvasWrap.appendChild(hoverBadge);

        const limitsInfo = document.createElement('div'); limitsInfo.style.cssText = 'font-size:12px; color:#475569; display:flex; gap:16px; flex-wrap:wrap;';
        const w = meta.wheel;
        const minTxt = (w.lowLim !== null && w.lowLim !== undefined) ? (w.lowLim.toFixed(2) + ' bar') : 'не задан';
        const maxTxt = (w.highLim !== null && w.highLim !== undefined) ? (w.highLim.toFixed(2) + ' bar') : 'не задан';
        limitsInfo.innerHTML = '<span>Мин. разрешённое: <b>' + minTxt + '</b></span><span>Макс. разрешённое: <b>' + maxTxt + '</b></span><span id="wcm-points-count">Точек: 0</span>';

        body.appendChild(topHintRow); body.appendChild(canvasWrap); body.appendChild(limitsInfo);
        card.appendChild(hdr); card.appendChild(ctrlBar); card.appendChild(body);
        modalBackdrop.appendChild(card); document.body.appendChild(modalBackdrop);

        escHandler = (e) => { if (e.key === 'Escape') close(); };
        moveHandler = (e) => {
            if (dragStartX === null) return;
            const r = canvas.getBoundingClientRect();
            dragCurX = e.clientX - r.left;
            drawChart(-1);
        };
        upHandler = () => { if (dragStartX !== null) applyZoomSelection(); };

        document.addEventListener('keydown', escHandler);
        window.addEventListener('mousemove', moveHandler);
        window.addEventListener('mouseup', upHandler);

        bindCanvasEvents(canvas);
        loadAndDraw();
    }
    async function loadAndDraw() {
        if (!currentMeta) return;
        const mySeq = ++loadSeq;
        const statusEl = document.getElementById('wcm-status');
        const btnBuild = document.getElementById('wcm-btn-build');
        const countEl = document.getElementById('wcm-points-count');

        const fromSec = parseLocalInputSec(document.getElementById('wcm-dt-from')?.value);
        const toSec = parseLocalInputSec(document.getElementById('wcm-dt-to')?.value);
        if (!fromSec || !toSec || fromSec >= toSec) {
            if (statusEl) { statusEl.style.color = '#dc2626'; statusEl.textContent = 'Ошибка: укажите корректный интервал дат (С должно быть меньше По).'; }
            return;
        }
        if (btnBuild) btnBuild.disabled = true;
        if (statusEl) { statusEl.style.color = '#475569'; statusEl.textContent = 'Загрузка сообщений за выбранный период...'; }

        try {
            const ctx = currentMeta.ctx;
            let msgs = new Array();
            let rawTotalCount = 0;

            if (window.TPMSWidgets && window.TPMSWidgets.loader) {
                msgs = await window.TPMSWidgets.loader.loadIntervalAll({
                    ctx: ctx,
                    unitId: currentMeta.unitId,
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
                    itemId: currentMeta.unitId, timeFrom: fromSec, timeTo: toSec, flags: 0, flagsMask: 0, loadCount: 10000
                });
                msgs = (res && Array.isArray(res.messages)) ? res.messages : new Array();
                rawTotalCount = (res && typeof res.count === 'number') ? res.count : msgs.length;
            }
            if (mySeq !== loadSeq) return;

            const pKey = 'param' + currentMeta.vNum + currentMeta.axisNum + currentMeta.wheelNum;
            const tKey = 'param9' + currentMeta.vNum + currentMeta.axisNum + currentMeta.wheelNum;
            const pts = new Array();

            for (let i = 0; i < msgs.length; i++) {
                const m = msgs.at(i);
                if (!m || !m.t || !m.p) continue;
                if (ctx.isServiceMessage && ctx.isServiceMessage(m)) continue;

                if (window.TPMSAdapter && typeof window.TPMSAdapter.extractWheelPoint === 'function') {
                    const pt = window.TPMSAdapter.extractWheelPoint(m.p, currentMeta.wheel);
                    if (pt && pt.bar !== null) pts.push({ t: m.t, bar: pt.bar, tempC: pt.tempC });
                    continue;
                }

                if (!Object.prototype.hasOwnProperty.call(m.p, pKey)) continue;
                const rawP = Number(Reflect.get(m.p, pKey));
                if (!Number.isFinite(rawP) || rawP <= 0) continue;
                const bar = Math.round((rawP / 100000) * 100) / 100;

                let tempC = null;
                if (Object.prototype.hasOwnProperty.call(m.p, tKey)) {
                    const rawT = Number(Reflect.get(m.p, tKey));
                    if (Number.isFinite(rawT) && rawT > 0) tempC = Math.round((rawT - 273.15) * 10) / 10;
                }
                pts.push({ t: m.t, bar: bar, tempC: tempC });
            }

            pts.sort((a, b) => a.t - b.t);
            currentPoints = pts;
            fullMinT = pts.length ? pts.at(0).t : fromSec;
            fullMaxT = pts.length ? pts.at(pts.length - 1).t : toSec;
            if (fullMaxT <= fullMinT) fullMaxT = fullMinT + 60;
            viewMinT = fullMinT;
            viewMaxT = fullMaxT;
            dragStartX = null;
            dragCurX = null;
            updateZoomButton();

            if (countEl) countEl.textContent = 'Точек: ' + pts.length;
            const cutNote = (rawTotalCount > msgs.length) ? (' (показаны первые ' + msgs.length + ' из ' + rawTotalCount + ')') : '';
            if (!pts.length) {
                if (statusEl) { statusEl.style.color = '#d97706'; statusEl.textContent = 'За выбранный период нет рабочих показаний давления по этому колесу.'; }
            } else {
                if (statusEl) { statusEl.style.color = '#16a34a'; statusEl.textContent = 'График построен (' + pts.length + ' измерений' + cutNote + ').'; }
            }
            drawChart(-1);
        } catch (err) {
            if (mySeq === loadSeq && statusEl) { statusEl.style.color = '#dc2626'; statusEl.textContent = 'Ошибка загрузки: ' + err.message; }
        } finally {
            if (mySeq === loadSeq && btnBuild) btnBuild.disabled = false;
        }
    }


    function drawChart(hoverIdx) {
        const canvas = document.getElementById('wcm-canvas');
        if (!canvas || !currentMeta) return;
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(300, Math.floor(rect.width));
        const h = Math.max(200, Math.floor(rect.height));
        canvas.width = w * dpr; canvas.height = h * dpr;

        const g = canvas.getContext('2d');
        g.scale(dpr, dpr); g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);

        if (!currentPoints.length || viewMaxT <= viewMinT) {
            g.fillStyle = '#94a3b8'; g.font = '14px Arial, sans-serif'; g.textAlign = 'center';
            g.fillText('Нет данных для построения графика', w / 2, h / 2);
            return;
        }

        const padL = 52, padR = 20, padT = 20, padB = 34;
        const plotW = w - padL - padR, plotH = h - padT - padB;
        const lowLim = currentMeta.wheel.lowLim, highLim = currentMeta.wheel.highLim;
        const spanT = (viewMaxT - viewMinT) || 1;
        const padTWin = Math.max(60, Math.floor(spanT * 0.05));

        let minY = Infinity, maxY = -Infinity;
        currentPoints.forEach(p => {
            if (p.t >= viewMinT - padTWin && p.t <= viewMaxT + padTWin) {
                if (p.bar < minY) minY = p.bar;
                if (p.bar > maxY) maxY = p.bar;
            }
        });
        if (!Number.isFinite(minY)) {
            currentPoints.forEach(p => { if (p.bar < minY) minY = p.bar; if (p.bar > maxY) maxY = p.bar; });
        }
        if (lowLim !== null && lowLim !== undefined && lowLim < minY) minY = lowLim;
        if (highLim !== null && highLim !== undefined && highLim > maxY) maxY = highLim;
        if (minY === maxY) { minY = Math.max(0, minY - 1); maxY = maxY + 1; }
        const spanY = (maxY - minY) || 1;
        minY = Math.max(0, minY - spanY * 0.1); maxY = maxY + spanY * 0.1;

        const getX = (t) => padL + ((t - viewMinT) / spanT) * plotW;
        const getY = (val) => padT + plotH - ((val - minY) / (maxY - minY)) * plotH;

        g.strokeStyle = '#e2e8f0'; g.lineWidth = 1; g.fillStyle = '#64748b'; g.font = '11px Arial, sans-serif'; g.textAlign = 'right';
        for (let i = 0; i <= 5; i++) {
            const val = minY + ((maxY - minY) * i) / 5, y = getY(val);
            g.beginPath(); g.moveTo(padL, y); g.lineTo(w - padR, y); g.stroke();
            g.fillText(val.toFixed(1), padL - 6, y + 4);
        }

        g.textAlign = 'center';
        for (let i = 0; i <= 4; i++) {
            const tVal = Math.round(viewMinT + (spanT * i) / 4), x = getX(tVal), d = new Date(tVal * 1000);
            const lbl = String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + ' ' +
                        String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
            g.fillText(lbl, x, h - 10);
        }

        const drawLimitLine = (val, color, label) => {
            if (val === null || val === undefined) return;
            const y = getY(val);
            g.save(); g.strokeStyle = color; g.setLineDash([5, 4]); g.lineWidth = 1.5;
            g.beginPath(); g.moveTo(padL, y); g.lineTo(w - padR, y); g.stroke();
            g.fillStyle = color; g.textAlign = 'left';
            g.fillText(label + ': ' + val.toFixed(2) + ' bar', padL + 6, y - 4);
            g.restore();
        };
        drawLimitLine(highLim, '#dc2626', 'Макс');
        drawLimitLine(lowLim, '#d97706', 'Мин');

        g.save();
        g.beginPath(); g.rect(padL, padT, plotW, plotH); g.clip();
        g.strokeStyle = '#0066cc'; g.lineWidth = 2; g.beginPath();
        currentPoints.forEach((p, idx) => { const x = getX(p.t), y = getY(p.bar); if (idx === 0) g.moveTo(x, y); else g.lineTo(x, y); });
        g.stroke();

        if (dragStartX !== null && dragCurX !== null) {
            const xA = Math.max(padL, Math.min(padL + plotW, Math.min(dragStartX, dragCurX)));
            const xB = Math.max(padL, Math.min(padL + plotW, Math.max(dragStartX, dragCurX)));
            g.fillStyle = 'rgba(0, 102, 204, 0.16)';
            g.fillRect(xA, padT, xB - xA, plotH);
            g.strokeStyle = '#0066cc'; g.lineWidth = 1;
            g.strokeRect(xA, padT, xB - xA, plotH);
        }
        g.restore();

        if (hoverIdx >= 0 && hoverIdx < currentPoints.length && dragStartX === null) {
            const hp = currentPoints.at(hoverIdx), hx = getX(hp.t), hy = getY(hp.bar);
            if (hx >= padL && hx <= padL + plotW) {
                g.save(); g.strokeStyle = '#94a3b8'; g.setLineDash([3, 3]);
                g.beginPath(); g.moveTo(hx, padT); g.lineTo(hx, padT + plotH); g.stroke();
                g.fillStyle = '#0066cc'; g.beginPath(); g.arc(hx, hy, 4.5, 0, Math.PI * 2); g.fill();
                g.restore();
            }
        }
    }
    function bindCanvasEvents(canvas) {
        canvas.onmousedown = (ev) => {
            if (ev.button !== 0 || !currentPoints.length) return;
            const rect = canvas.getBoundingClientRect();
            dragStartX = ev.clientX - rect.left;
            dragCurX = dragStartX;
            const badge = document.getElementById('wcm-hover-badge');
            if (badge) badge.style.display = 'none';
            drawChart(-1);
        };
        canvas.onmousemove = (ev) => {
            if (dragStartX !== null) return;
            const badge = document.getElementById('wcm-hover-badge');
            if (!currentPoints.length || !badge) return;
            const rect = canvas.getBoundingClientRect();
            const padL = 52, padR = 20, plotW = Math.max(1, rect.width - padL - padR);
            if (ev.clientX - rect.left < padL || ev.clientX - rect.left > padL + plotW) {
                badge.style.display = 'none'; drawChart(-1); return;
            }
            const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left - padL) / plotW));
            const targetT = viewMinT + ratio * (viewMaxT - viewMinT);

            let bestIdx = 0, bestDiff = Infinity;
            for (let i = 0; i < currentPoints.length; i++) {
                const diff = Math.abs(currentPoints.at(i).t - targetT);
                if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
            }
            const pt = currentPoints.at(bestIdx);
            drawChart(bestIdx);
            badge.style.display = 'block';
            badge.textContent = fmtTime(pt.t) + ' • ' + pt.bar.toFixed(2) + ' bar' + (pt.tempC !== null ? (' • ' + pt.tempC.toFixed(1) + ' °C') : '');
        };
        canvas.onmouseleave = () => {
            if (dragStartX !== null) return;
            const badge = document.getElementById('wcm-hover-badge');
            if (badge) badge.style.display = 'none';
            drawChart(-1);
        };
        canvas.ondblclick = () => resetZoom();
    }

    function exportToExcel() {
        if (!currentMeta || !currentPoints.length) { alert('Нет данных для выгрузки в Excel.'); return; }
        if (!window.TPMSWidgets || !window.TPMSWidgets.xlsx) { alert('Модуль xlsx_exporter.js не подключен в index.html.'); return; }

        drawChart(-1);
        const canvas = document.getElementById('wcm-canvas');
        const imgData = canvas ? canvas.toDataURL('image/png') : '';
        const w = currentMeta.wheel;
        const minNum = (w.lowLim !== null && w.lowLim !== undefined) ? w.lowLim : '';
        const maxNum = (w.highLim !== null && w.highLim !== undefined) ? w.highLim : '';

        const visiblePts = currentPoints.filter(p => p.t >= viewMinT && p.t <= viewMaxT);
        const exportPts = visiblePts.length ? visiblePts : currentPoints;

        const rows = exportPts.map(p => {
            let st = 'Норма';
            if (w.lowLim !== null && p.bar < w.lowLim) st = 'Низкое давление';
            else if (w.highLim !== null && p.bar > w.highLim) st = 'Высокое давление';
            return [
                fmtTime(p.t),
                p.bar,
                minNum,
                maxNum,
                p.tempC !== null ? p.tempC : '',
                st
            ];
        });

        window.TPMSWidgets.xlsx.downloadSheetWithChart({
            filename: 'tpms_pressure_' + w.posLabel + '_' + new Date().toISOString().slice(0, 10) + '.xlsx',
            title: currentMeta.unitName + ' — ТС #' + currentMeta.vehIdx + ' — ' + w.posLabel + ' [' + w.idHex + ']',
            chartDataUrl: imgData,
            headers: ['Дата и время', 'Давление, bar', 'Мин. разрешённое, bar', 'Макс. разрешённое, bar', 'Температура, °C', 'Статус'],
            colWidths: new Array(20, 15, 22, 22, 18, 20),
            rows: rows
        });
    }

    return { open: open, close: close };
})());
