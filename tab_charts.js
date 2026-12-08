window.TPMSModules = window.TPMSModules || {};

window.TPMSModules.charts = Object.freeze((function () {
    let rootContainer = null;
    let currentCtx = null;
    let chartSeries = new Array();
    let fullTimeMin = 0;
    let fullTimeMax = 0;
    let viewTimeMin = 0;
    let viewTimeMax = 0;
    let hoverX = null;
    let dragStartX = null;
    let dragCurX = null;
    let reqSeq = 0;

    const COLORS = [
        '#0066cc', '#d9534f', '#28a745', '#f0ad4e',
        '#6f42c1', '#17a2b8', '#e83e8c', '#fd7e14',
        '#20c997', '#343a40', '#6610f2', '#795548',
        '#004085', '#721c24', '#155724', '#856404',
        '#008080', '#b8860b', '#4b0082', '#dc143c',
        '#2e8b57', '#4682b4'
    ];

    function onGlobalMouseMove(e) {
        if (dragStartX === null) return;
        const canvas = document.getElementById('ch-canvas');
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        dragCurX = e.clientX - rect.left;
        drawCanvas();
    }

    function onGlobalMouseUp() {
        if (dragStartX !== null) {
            applyZoomSelection();
        }
    }

    function destroy() {
        ++reqSeq;
        chartSeries = new Array();
        hoverX = null;
        dragStartX = null;
        dragCurX = null;
        window.removeEventListener('resize', drawCanvas);
        window.removeEventListener('mousemove', onGlobalMouseMove);
        window.removeEventListener('mouseup', onGlobalMouseUp);
        rootContainer = null;
    }

    function render(container, ctx) {
        rootContainer = container;
        currentCtx = ctx;
        buildLayout();
        populateUnits();
        window.addEventListener('resize', drawCanvas);
        window.addEventListener('mousemove', onGlobalMouseMove);
        window.addEventListener('mouseup', onGlobalMouseUp);
    }

    function onDataUpdated(ctx) {
        currentCtx = ctx;
        populateUnits();
    }

    function toLocalInputStr(unixSec) {
        const d = new Date(unixSec * 1000);
        const pad = (n) => (n < 10 ? '0' + n : '' + n);
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
               'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
    function buildLayout() {
        if (!rootContainer) return;
        rootContainer.innerHTML = '';

        const panel = document.createElement('div');
        panel.style.cssText = 'background:#fff; padding:16px 20px; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08);';

        const title = document.createElement('h3');
        title.style.cssText = 'margin:0 0 14px 0; font-size:16px; color:#222;';
        title.textContent = 'График показаний СКДШ за период (PP, PT, DB, AL и пороги)';

        const bar = document.createElement('div');
        bar.style.cssText = 'display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap; margin-bottom:14px; padding-bottom:14px; border-bottom:1px solid #eee;';

        const filterWrap = makeField('Быстрый поиск объекта (номер/имя):', 'input', 'ch-unit-filter', 'width:200px;');
        filterWrap.input.type = 'text';
        filterWrap.input.placeholder = 'Введите номер или имя...';
        filterWrap.input.oninput = () => populateUnits();

        const unitWrap = makeField('Объект:', 'select', 'ch-unit-select', 'min-width:230px; font-weight:bold;');
        unitWrap.input.onchange = () => syncPeriodToUnit();

        const fromWrap = makeField('Начало периода:', 'input', 'ch-time-from', '');
        fromWrap.input.type = 'datetime-local';

        const toWrap = makeField('Конец периода:', 'input', 'ch-time-to', '');
        toWrap.input.type = 'datetime-local';

        const presetWrap = document.createElement('div');
        presetWrap.style.cssText = 'display:flex; gap:4px; align-items:center;';
        [
            { label: '24ч', sec: 86400 },
            { label: '3д', sec: 259200 },
            { label: '7д', sec: 604800 }
        ].forEach(p => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = p.label;
            b.title = 'Установить период от последнего сообщения объекта';
            b.style.cssText = 'background:#f0f4f8; color:#0052a3; border:1px solid #cfe0f5; padding:6px 9px; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer;';
            b.onclick = () => syncPeriodToUnit(p.sec);
            presetWrap.appendChild(b);
        });

        const btnBuild = document.createElement('button');
        btnBuild.id = 'ch-btn-build';
        btnBuild.type = 'button';
        btnBuild.textContent = 'Сформировать график';
        btnBuild.style.cssText = 'padding:7px 16px; font-size:13px;';
        btnBuild.onclick = () => loadHistory();

        const btnResetZoom = document.createElement('button');
        btnResetZoom.id = 'ch-btn-reset-zoom';
        btnResetZoom.type = 'button';
        btnResetZoom.textContent = 'Сбросить масштаб';
        btnResetZoom.style.cssText = 'display:none; background:#fff; color:#d9534f; border:1px solid #d9534f; padding:6px 12px; border-radius:4px; font-size:13px; font-weight:bold; cursor:pointer;';
        btnResetZoom.onclick = () => resetZoom();

        bar.appendChild(filterWrap.wrap);
        bar.appendChild(unitWrap.wrap);
        bar.appendChild(fromWrap.wrap);
        bar.appendChild(toWrap.wrap);
        bar.appendChild(presetWrap);
        bar.appendChild(btnBuild);
        bar.appendChild(btnResetZoom);

        const statusRow = document.createElement('div');
        statusRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;';

        const statusEl = document.createElement('div');
        statusEl.id = 'ch-status';
        statusEl.style.cssText = 'font-size:13px; color:#666;';
        statusEl.textContent = 'Выберите объект, период и нажмите «Сформировать график».';

        const hintEl = document.createElement('div');
        hintEl.style.cssText = 'font-size:12px; color:#888;';
        hintEl.textContent = 'Подсказка: выделите мышью участок на графике для приближения (двойной клик — сброс)';

        statusRow.appendChild(statusEl);
        statusRow.appendChild(hintEl);

        const canvasWrap = document.createElement('div');
        canvasWrap.style.cssText = 'position:relative; width:100%; height:400px; border:1px solid #e0e0e0; border-radius:4px; background:#fafbfc; margin-bottom:14px; user-select:none;';

        const canvas = document.createElement('canvas');
        canvas.id = 'ch-canvas';
        canvas.style.cssText = 'display:block; width:100%; height:100%; cursor:crosshair;';
        canvas.onmousedown = (e) => {
            if (e.button !== 0 || !chartSeries.length) return;
            const rect = canvas.getBoundingClientRect();
            dragStartX = e.clientX - rect.left;
            dragCurX = dragStartX;
            drawCanvas();
        };
        canvas.onmousemove = (e) => {
            if (dragStartX !== null) return;
            const rect = canvas.getBoundingClientRect();
            hoverX = e.clientX - rect.left;
            drawCanvas();
        };
        canvas.onmouseleave = () => { hoverX = null; drawCanvas(); };
        canvas.ondblclick = () => resetZoom();
        canvasWrap.appendChild(canvas);

        const legendWrap = document.createElement('div');
        legendWrap.id = 'ch-legend';
        legendWrap.style.cssText = 'display:flex; flex-wrap:wrap; gap:8px; align-items:center;';

        panel.appendChild(title);
        panel.appendChild(bar);
        panel.appendChild(statusRow);
        panel.appendChild(canvasWrap);
        panel.appendChild(legendWrap);
        rootContainer.appendChild(panel);
    }

    function updateZoomButton() {
        const btn = document.getElementById('ch-btn-reset-zoom');
        if (!btn) return;
        const isZoomed = (viewTimeMin > fullTimeMin) || (viewTimeMax < fullTimeMax);
        btn.style.display = isZoomed ? 'inline-block' : 'none';
    }

    function resetZoom() {
        viewTimeMin = fullTimeMin;
        viewTimeMax = fullTimeMax;
        dragStartX = null;
        dragCurX = null;
        updateZoomButton();
        drawCanvas();
    }

    function applyZoomSelection() {
        const canvas = document.getElementById('ch-canvas');
        const x1 = dragStartX;
        const x2 = dragCurX;
        dragStartX = null;
        dragCurX = null;

        if (!canvas || x1 === null || x2 === null || viewTimeMax <= viewTimeMin) {
            drawCanvas();
            return;
        }
        const rect = canvas.parentElement.getBoundingClientRect();
        const w = Math.max(300, Math.floor(rect.width));
        const mLeft = 58, mRight = 20;
        const plotW = w - mLeft - mRight;

        const c1 = Math.max(mLeft, Math.min(mLeft + plotW, Math.min(x1, x2)));
        const c2 = Math.max(mLeft, Math.min(mLeft + plotW, Math.max(x1, x2)));

        if (c2 - c1 >= 8 && plotW > 0) {
            const span = viewTimeMax - viewTimeMin;
            const nextMin = Math.floor(viewTimeMin + ((c1 - mLeft) / plotW) * span);
            const nextMax = Math.ceil(viewTimeMin + ((c2 - mLeft) / plotW) * span);
            if (nextMax - nextMin >= 5) {
                viewTimeMin = nextMin;
                viewTimeMax = nextMax;
            }
        }
        updateZoomButton();
        drawCanvas();
    }

    function makeField(labelText, tag, id, extraStyle) {
        const wrap = document.createElement('div');
        wrap.style.cssText = 'display:flex; flex-direction:column; gap:4px;';
        const lbl = document.createElement('label');
        lbl.style.cssText = 'font-size:12px; font-weight:bold; color:#555;';
        lbl.textContent = labelText;
        const el = document.createElement(tag);
        el.id = id;
        el.style.cssText = 'padding:6px 9px; border:1px solid #ccc; border-radius:4px; font-size:13px; background:#fff;' + extraStyle;
        wrap.appendChild(lbl);
        wrap.appendChild(el);
        return { wrap: wrap, input: el };
    }

    function syncPeriodToUnit(spanSec) {
        const sel = document.getElementById('ch-unit-select');
        const fromEl = document.getElementById('ch-time-from');
        const toEl = document.getElementById('ch-time-to');
        if (!sel || !fromEl || !toEl || !currentCtx) return;

        const unit = (currentCtx.units || new Array()).find(u => String(u.id) === sel.value);
        const endSec = (unit && unit.lmsg && unit.lmsg.t) ? unit.lmsg.t : Math.floor(Date.now() / 1000);
        const dur = spanSec || 86400;

        toEl.value = toLocalInputStr(endSec + 60);
        fromEl.value = toLocalInputStr(endSec - dur);
    }

    function populateUnits() {
        const sel = document.getElementById('ch-unit-select');
        if (!sel || !currentCtx) return;
        const query = (document.getElementById('ch-unit-filter')?.value || '').trim().toLowerCase();
        const prevVal = sel.value;
        sel.innerHTML = '';

        const units = (currentCtx.units || new Array()).slice().sort((a, b) => {
            const na = (a.nm || '').toLowerCase();
            const nb = (b.nm || '').toLowerCase();
            return na.localeCompare(nb, 'ru', { numeric: true });
        });

        units.forEach(u => {
            const name = u.nm || ('ID ' + u.id);
            if (query && !name.toLowerCase().includes(query)) return;
            const opt = document.createElement('option');
            opt.value = String(u.id);
            opt.textContent = name;
            sel.appendChild(opt);
        });

        if (prevVal && Array.from(sel.options).some(o => o.value === prevVal)) {
            sel.value = prevVal;
        } else {
            syncPeriodToUnit(86400);
        }
    }
    function evalWialonMath(expr, params, uniqueTokens) {
        let s = expr.replace(/\s+/g, '');
        for (let i = 0; i < uniqueTokens.length; i++) {
            const tok = uniqueTokens.at(i);
            if (!Object.prototype.hasOwnProperty.call(params, tok)) return null;
            const num = Number(Reflect.get(params, tok));
            if (!Number.isFinite(num)) return null;
            s = s.split(tok).join('(' + String(num) + ')');
        }
        const allowed = '0123456789+-*/().eE';
        for (let i = 0; i < s.length; i++) {
            if (!allowed.includes(s.charAt(i))) return null;
        }
        try {
            const val = Function('"use strict"; return (' + s + ');')();
            if (typeof val === 'number' && Number.isFinite(val)) {
                return Number.isInteger(val) ? val : Math.round(val * 1000) / 1000;
            }
        } catch (e) {}
        return null;
    }

    function compileFormula(expr, minOk, maxOk) {
        const clean = (expr || '').trim();
        if (!clean) return null;
        const withoutConst = clean.replace(/\bconst([+-]?\d+(?:\.\d+)?)\b/gi, '$1');
        const tokens = withoutConst.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) || new Array();
        const uniqueTokens = Array.from(new Set(tokens)).sort((a, b) => b.length - a.length);
        if (!uniqueTokens.length) return null;

        return (p) => {
            const val = evalWialonMath(withoutConst, p, uniqueTokens);
            if (val === null || val < minOk || val > maxOk) return null;
            return val;
        };
    }

    function detectGroupAndUnit(nameLow) {
        if (/^pp(\b|\s|_)/.test(nameLow)) return { group: 'PP', unitLabel: 'bar', minOk: 0, maxOk: 35 };
        if (/^pt(\b|\s|_)/.test(nameLow)) return { group: 'PT', unitLabel: '°C', minOk: -60, maxOk: 180 };
        if (/^db(\b|\s|_)/.test(nameLow)) return { group: 'DB', unitLabel: 'dB', minOk: -150, maxOk: 150 };
        if (/^al(\b|\s|_)/.test(nameLow)) return { group: 'AL', unitLabel: '', minOk: 0, maxOk: 255 };
        return null;
    }

    function buildSensorExtractors(unit, msgs) {
        const extractors = new Array();
        const usedParams = new Set();
        const sensList = Object.values(unit.sens || {});

        sensList.sort((a, b) => (a.n || '').localeCompare((b.n || ''), 'ru', { numeric: true })).forEach(s => {
            const pExpr = (s.p || '').trim();
            const nameLow = (s.n || '').trim().toLowerCase();
            if (!pExpr || /^const[0-9.]+$/i.test(pExpr)) return;

            const meta = detectGroupAndUnit(nameLow);
            if (!meta) return;

            const getter = compileFormula(pExpr, meta.minOk, meta.maxOk);
            if (!getter) return;

            const pMatches = pExpr.match(/param\d+|psi0_\d+|temp0_\d+|rf0_\d+|alarm0_\d+/gi) || new Array();
            pMatches.forEach(pm => usedParams.add(pm.toLowerCase()));

            extractors.push({
                key: 'sens_' + s.id,
                label: s.n,
                group: meta.group,
                unitLabel: meta.unitLabel,
                getVal: getter
            });
        });

        const foundKeys = new Set();
        if (unit.lmsg && unit.lmsg.p) Object.keys(unit.lmsg.p).forEach(k => foundKeys.add(k));
        msgs.forEach(m => { if (m && m.p) Object.keys(m.p).forEach(k => foundKeys.add(k)); });

        Array.from(foundKeys).sort().forEach(k => {
            const kLow = k.toLowerCase();
            if (usedParams.has(kLow)) return;

            if (/^(psi0_\d+|tpms_pressure_\d+)$/.test(kLow)) {
                const pos = kLow.split('_').pop();
                extractors.push({
                    key: 'raw_' + kLow, label: 'PP ' + pos + ' [' + k + ']', group: 'PP', unitLabel: 'bar',
                    getVal: (p) => {
                        if (!Object.prototype.hasOwnProperty.call(p, k)) return null;
                        const raw = Number(Reflect.get(p, k));
                        return (Number.isFinite(raw) && raw >= 0 && raw <= 250) ? Math.round(raw * 0.06894757 * 1000) / 1000 : null;
                    }
                });
            } else if (/^(temp0_\d+|tpms_temp_\d+)$/.test(kLow)) {
                const pos = kLow.split('_').pop();
                extractors.push({
                    key: 'raw_' + kLow, label: 'PT ' + pos + ' [' + k + ']', group: 'PT', unitLabel: '°C',
                    getVal: (p) => {
                        if (!Object.prototype.hasOwnProperty.call(p, k)) return null;
                        const raw = Number(Reflect.get(p, k));
                        return (Number.isFinite(raw) && raw >= -60 && raw <= 180) ? Math.round(raw * 1000) / 1000 : null;
                    }
                });
            } else if (/^rf0_\d+$/.test(kLow)) {
                const pos = kLow.split('_').pop();
                extractors.push({
                    key: 'raw_' + kLow, label: 'DB ' + pos + ' [' + k + ']', group: 'DB', unitLabel: 'dB',
                    getVal: (p) => {
                        if (!Object.prototype.hasOwnProperty.call(p, k)) return null;
                        const raw = Number(Reflect.get(p, k));
                        return (Number.isFinite(raw) && raw >= -150 && raw <= 150) ? raw : null;
                    }
                });
            } else if (/^alarm0_\d+$/.test(kLow)) {
                const pos = kLow.split('_').pop();
                extractors.push({
                    key: 'raw_' + kLow, label: 'AL ' + pos + ' [' + k + ']', group: 'AL', unitLabel: '',
                    getVal: (p) => {
                        if (!Object.prototype.hasOwnProperty.call(p, k)) return null;
                        const raw = Number(Reflect.get(p, k));
                        return (Number.isFinite(raw) && raw >= 0 && raw <= 255) ? raw : null;
                    }
                });
            }
        });

        return extractors;
    }

    async function loadHistory() {
        const mySeq = ++reqSeq;
        const sel = document.getElementById('ch-unit-select');
        const fromEl = document.getElementById('ch-time-from');
        const toEl = document.getElementById('ch-time-to');
        const statusEl = document.getElementById('ch-status');
        const btnEl = document.getElementById('ch-btn-build');

        if (!sel || !sel.value || !currentCtx) return;
        const unitId = Number(sel.value);
        const unit = (currentCtx.units || new Array()).find(u => u.id === unitId);
        if (!unit) return;

        const tFrom = Math.floor(new Date(fromEl.value).getTime() / 1000);
        const tTo = Math.floor(new Date(toEl.value).getTime() / 1000);
        if (!tFrom || !tTo || tFrom >= tTo) {
            statusEl.style.color = '#d9534f';
            statusEl.textContent = 'Ошибка: укажите корректный интервал времени.';
            return;
        }

        btnEl.disabled = true;
        statusEl.style.color = '#666';
        statusEl.textContent = 'Загрузка сообщений из Wialon за выбранный период...';

        try {
            let msgs = new Array();
            let totalCount = 0;

            if (window.TPMSWidgets && window.TPMSWidgets.loader) {
                msgs = await window.TPMSWidgets.loader.loadIntervalAll({
                    ctx: currentCtx,
                    unitId: unitId,
                    timeFrom: tFrom,
                    timeTo: tTo,
                    isCancelled: () => (mySeq !== reqSeq),
                    onProgress: (loaded, target, rawTot) => {
                        totalCount = rawTot;
                        if (statusEl && mySeq === reqSeq) {
                            statusEl.textContent = 'Загружено ' + loaded + ' из ' + target + ' сообщений...';
                        }
                    }
                });
            } else {
                await currentCtx.auth.callApi('messages/unload', {}).catch(() => {});
                const res = await currentCtx.auth.callApi('messages/load_interval', {
                    itemId: unitId, timeFrom: tFrom, timeTo: tTo, flags: 0, flagsMask: 0, loadCount: 10000
                });
                msgs = (res && Array.isArray(res.messages)) ? res.messages : new Array();
                totalCount = (res && typeof res.count === 'number') ? res.count : msgs.length;
            }
            if (mySeq !== reqSeq) return;

            const extractors = buildSensorExtractors(unit, msgs);
            const seriesMap = new Map();
            extractors.forEach((ex, idx) => {
                seriesMap.set(ex.key, {
                    key: ex.key,
                    label: ex.label,
                    group: ex.group,
                    unitLabel: ex.unitLabel,
                    color: COLORS.at(idx % COLORS.length),
                    visible: true,
                    points: new Array()
                });
            });

            msgs.forEach(m => {
                if (!m || !m.t || !m.p) return;
                if (currentCtx.isServiceMessage && currentCtx.isServiceMessage(m)) return;
                extractors.forEach(ex => {
                    const val = ex.getVal(m.p);
                    if (val !== null) {
                        seriesMap.get(ex.key).points.push({ t: m.t, v: val });
                    }
                });
            });

            chartSeries = Array.from(seriesMap.values()).filter(s => s.points.length > 0);
            fullTimeMin = tFrom;
            fullTimeMax = tTo;
            viewTimeMin = tFrom;
            viewTimeMax = tTo;
            dragStartX = null;
            dragCurX = null;
            updateZoomButton();

            statusEl.style.color = chartSeries.length ? '#28a745' : '#856404';
            statusEl.textContent = 'Сообщений за период: ' + totalCount + ' (загружено: ' + msgs.length + '). Активных датчиков (PP, PT, DB, AL): ' + chartSeries.length + '.';
            renderLegend();
            drawCanvas();
        } catch (err) {
            if (mySeq === reqSeq) {
                statusEl.style.color = '#d9534f';
                statusEl.textContent = 'Ошибка построения графика: ' + err.message;
            }
        } finally {
            if (mySeq === reqSeq) btnEl.disabled = false;
        }
    }

    function renderLegend() {
        const legend = document.getElementById('ch-legend');
        if (!legend) return;
        legend.innerHTML = '';
        if (!chartSeries.length) return;

        const syncCheckboxes = () => {
            legend.querySelectorAll('input[type="checkbox"]').forEach(cb => {
                const s = chartSeries.find(item => item.key === cb.dataset.seriesKey);
                if (s) cb.checked = s.visible;
            });
            drawCanvas();
        };

        const makeCtrlBtn = (text, fn) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = text;
            b.style.cssText = 'background:#fff; color:#0066cc; border:1px solid #0066cc; padding:4px 9px; font-size:12px; border-radius:4px; cursor:pointer;';
            b.onclick = fn;
            return b;
        };

        legend.appendChild(makeCtrlBtn('Включить все', () => { chartSeries.forEach(s => { s.visible = true; }); syncCheckboxes(); }));
        legend.appendChild(makeCtrlBtn('Снять все', () => { chartSeries.forEach(s => { s.visible = false; }); syncCheckboxes(); }));
        legend.appendChild(makeCtrlBtn('Только PP (Давление)', () => { chartSeries.forEach(s => { s.visible = (s.group === 'PP'); }); syncCheckboxes(); }));
        legend.appendChild(makeCtrlBtn('Только PT (Темп.)', () => { chartSeries.forEach(s => { s.visible = (s.group === 'PT'); }); syncCheckboxes(); }));
        legend.appendChild(makeCtrlBtn('Только DB (Сигнал)', () => { chartSeries.forEach(s => { s.visible = (s.group === 'DB'); }); syncCheckboxes(); }));
        legend.appendChild(makeCtrlBtn('Только AL (Тревоги)', () => { chartSeries.forEach(s => { s.visible = (s.group === 'AL'); }); syncCheckboxes(); }));

        chartSeries.forEach(s => {
            const lbl = document.createElement('label');
            lbl.style.cssText = 'display:inline-flex; align-items:center; gap:6px; padding:4px 9px; border:1px solid #ddd; border-radius:4px; font-size:12px; cursor:pointer; background:#fafafa; user-select:none;';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.dataset.seriesKey = s.key;
            cb.checked = s.visible;
            cb.onchange = () => { s.visible = cb.checked; drawCanvas(); };

            const dot = document.createElement('span');
            dot.style.cssText = 'display:inline-block; width:12px; height:12px; border-radius:2px; background:' + s.color + ';';

            const txt = document.createElement('span');
            txt.textContent = s.label + ' (' + s.points.length + ')';

            lbl.appendChild(cb);
            lbl.appendChild(dot);
            lbl.appendChild(txt);
            legend.appendChild(lbl);
        });
    }

    function drawCanvas() {
        const canvas = document.getElementById('ch-canvas');
        if (!canvas) return;
        const rect = canvas.parentElement.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(300, Math.floor(rect.width));
        const h = Math.max(200, Math.floor(rect.height));
        canvas.width = w * dpr;
        canvas.height = h * dpr;

        const ctx = canvas.getContext('2d');
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        const visibleSeries = chartSeries.filter(s => s.visible && s.points.length > 0);
        if (!visibleSeries.length || viewTimeMax <= viewTimeMin) {
            ctx.fillStyle = '#888';
            ctx.font = '14px Arial';
            ctx.textAlign = 'center';
            ctx.fillText('Нет активных датчиков для отображения (включите датчики ниже)', w / 2, h / 2);
            return;
        }

        let vMin = Infinity;
        let vMax = -Infinity;
        const unitsSet = new Set();
        const tSpan = viewTimeMax - viewTimeMin;
        const padT = Math.max(60, Math.floor(tSpan * 0.05));

        visibleSeries.forEach(s => {
            unitsSet.add(s.unitLabel);
            s.points.forEach(pt => {
                if (pt.t >= viewTimeMin - padT && pt.t <= viewTimeMax + padT) {
                    if (pt.v < vMin) vMin = pt.v;
                    if (pt.v > vMax) vMax = pt.v;
                }
            });
        });

        if (!Number.isFinite(vMin) || !Number.isFinite(vMax)) {
            visibleSeries.forEach(s => {
                let prevPt = null;
                let nextPt = null;
                s.points.forEach(pt => {
                    if (pt.t <= viewTimeMin) prevPt = pt;
                    if (pt.t >= viewTimeMax && !nextPt) nextPt = pt;
                });
                if (prevPt) { if (prevPt.v < vMin) vMin = prevPt.v; if (prevPt.v > vMax) vMax = prevPt.v; }
                if (nextPt) { if (nextPt.v < vMin) vMin = nextPt.v; if (nextPt.v > vMax) vMax = nextPt.v; }
            });
        }

        if (!Number.isFinite(vMin) || !Number.isFinite(vMax)) {
            visibleSeries.forEach(s => {
                s.points.forEach(pt => {
                    if (pt.v < vMin) vMin = pt.v;
                    if (pt.v > vMax) vMax = pt.v;
                });
            });
        }

        const singleUnit = (unitsSet.size === 1) ? Array.from(unitsSet).at(0) : '';
        const span = vMax - vMin;
        const padVal = span > 0 ? Math.max(0.2, span * 0.1) : 0.5;
        vMin = Math.floor((vMin - padVal) * 10) / 10;
        if (vMin < 0 && vMin > -1) vMin = 0;
        vMax = Math.ceil((vMax + padVal) * 10) / 10;
        if (vMax <= vMin) vMax = vMin + 1;

        const mLeft = 58, mRight = 20, mTop = 20, mBottom = 38;
        const plotW = w - mLeft - mRight;
        const plotH = h - mTop - mBottom;

        ctx.strokeStyle = '#e5e9f0';
        ctx.lineWidth = 1;
        ctx.fillStyle = '#666';
        ctx.font = '11px Arial';
        ctx.textAlign = 'right';

        const ySteps = 5;
        for (let i = 0; i <= ySteps; i++) {
            const frac = i / ySteps;
            const y = mTop + plotH - frac * plotH;
            const val = vMin + frac * (vMax - vMin);
            ctx.beginPath();
            ctx.moveTo(mLeft, y);
            ctx.lineTo(mLeft + plotW, y);
            ctx.stroke();
            const suffix = singleUnit ? (' ' + singleUnit) : '';
            ctx.fillText(val.toFixed(1) + suffix, mLeft - 6, y + 4);
        }

        ctx.textAlign = 'center';
        const xSteps = Math.min(6, Math.max(2, Math.floor(plotW / 140)));
        for (let i = 0; i <= xSteps; i++) {
            const frac = i / xSteps;
            const x = mLeft + frac * plotW;
            const tVal = Math.floor(viewTimeMin + frac * tSpan);
            ctx.beginPath();
            ctx.moveTo(x, mTop);
            ctx.lineTo(x, mTop + plotH);
            ctx.stroke();
            const d = new Date(tVal * 1000);
            const pad = (n) => (n < 10 ? '0' + n : '' + n);
            const lbl = pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
            ctx.fillText(lbl, x, mTop + plotH + 18);
        }

        ctx.save();
        ctx.beginPath();
        ctx.rect(mLeft, mTop, plotW, plotH);
        ctx.clip();

        visibleSeries.forEach(s => {
            ctx.strokeStyle = s.color;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            s.points.forEach((pt, idx) => {
                const x = mLeft + ((pt.t - viewTimeMin) / tSpan) * plotW;
                const y = mTop + plotH - ((pt.v - vMin) / (vMax - vMin)) * plotH;
                if (idx === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            });
            ctx.stroke();
        });

        if (dragStartX !== null && dragCurX !== null) {
            const xA = Math.max(mLeft, Math.min(mLeft + plotW, Math.min(dragStartX, dragCurX)));
            const xB = Math.max(mLeft, Math.min(mLeft + plotW, Math.max(dragStartX, dragCurX)));
            ctx.fillStyle = 'rgba(0, 102, 204, 0.16)';
            ctx.fillRect(xA, mTop, xB - xA, plotH);
            ctx.strokeStyle = '#0066cc';
            ctx.lineWidth = 1;
            ctx.strokeRect(xA, mTop, xB - xA, plotH);
        }

        ctx.restore();

        if (hoverX !== null && hoverX >= mLeft && hoverX <= mLeft + plotW && dragStartX === null) {
            const hoverT = Math.floor(viewTimeMin + ((hoverX - mLeft) / plotW) * tSpan);
            ctx.strokeStyle = '#999';
            ctx.setLineDash(new Array(4, 4));
            ctx.beginPath();
            ctx.moveTo(hoverX, mTop);
            ctx.lineTo(hoverX, mTop + plotH);
            ctx.stroke();
            ctx.setLineDash(new Array());

            const lines = [currentCtx.formatTime(hoverT)];
            visibleSeries.forEach(s => {
                let nearest = null;
                let bestDiff = Infinity;
                s.points.forEach(pt => {
                    const diff = Math.abs(pt.t - hoverT);
                    if (diff < bestDiff) { bestDiff = diff; nearest = pt; }
                });
                if (nearest && bestDiff <= 3600) {
                    const uSuffix = s.unitLabel ? (' ' + s.unitLabel) : '';
                    lines.push(s.label + ': ' + nearest.v + uSuffix);
                }
            });

            ctx.font = '11px Arial';
            let maxTextW = 160;
            lines.forEach(ln => {
                const tw = ctx.measureText(ln).width;
                if (tw > maxTextW) maxTextW = tw;
            });

            const boxW = Math.ceil(maxTextW) + 18;
            const boxH = lines.length * 16 + 12;
            const boxX = (hoverX + boxW + 15 > w) ? (hoverX - boxW - 10) : (hoverX + 10);
            const boxY = mTop + 8;
            ctx.fillStyle = 'rgba(30, 35, 42, 0.92)';
            ctx.fillRect(boxX, boxY, boxW, boxH);
            ctx.fillStyle = '#fff';
            ctx.textAlign = 'left';
            lines.forEach((ln, idx) => {
ctx.fillText(ln, boxX + 9, boxY + 16 + idx * 16);
});
}
}
return { render: render, onDataUpdated: onDataUpdated, destroy: destroy };
})());