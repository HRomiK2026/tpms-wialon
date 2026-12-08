window.TPMSModules = window.TPMSModules || {};

window.TPMSModules.live = Object.freeze((function () {
    let rootContainer = null;
    let currentCtx = null;
    let filterStatus = 'all';
    let filterQuery = '';
    let offlineHours = 2;
    let staleHours = Number(localStorage.getItem('tpms_live_stale_hours_v1')) || 48;
    let viewMode = localStorage.getItem('tpms_live_view_mode_v1') || 'table';
    let showSnr = (localStorage.getItem('tpms_live_show_snr_v1') !== '0');
    let autoRefreshSec = Number(localStorage.getItem('tpms_live_autorefresh_v1')) || 0;
    let autoTimer = null;
    let excludedTypes = loadExcludedTypes();

    function loadExcludedTypes() {
        try {
            const raw = localStorage.getItem('tpms_live_excluded_types_v1');
            const arr = raw ? JSON.parse(raw) : new Array();
            return new Set(Array.isArray(arr) ? arr : new Array());
        } catch (e) {
            return new Set();
        }
    }

    function saveExcludedTypes() {
        localStorage.setItem('tpms_live_excluded_types_v1', JSON.stringify(Array.from(excludedTypes)));
    }

    function stopAutoRefresh() {
        if (autoTimer) {
            clearInterval(autoTimer);
            autoTimer = null;
        }
    }

    function startAutoRefresh() {
        stopAutoRefresh();
        if (!autoRefreshSec || autoRefreshSec <= 0 || !rootContainer) return;
        autoTimer = setInterval(() => {
            if (!rootContainer || !currentCtx || !currentCtx.refreshData) return;
            const btnRef = document.getElementById('btn-refresh-data');
            if (btnRef && btnRef.disabled) return;
            currentCtx.refreshData();
        }, autoRefreshSec * 1000);
    }

    function destroy() {
        stopAutoRefresh();
        if (window.TPMSWidgets && window.TPMSWidgets.tooltip) window.TPMSWidgets.tooltip.hide();
        rootContainer = null;
    }
    function render(container, ctx) {
        rootContainer = container;
        currentCtx = ctx;
        buildLayout();
        renderContent();
        startAutoRefresh();
    }

    function onDataUpdated(ctx) {
        currentCtx = ctx;
        renderContent();
    }

    function formatAgeShort(ageSec) {
        if (!Number.isFinite(ageSec) || ageSec < 0) return '';
        const totalHrs = Math.floor(ageSec / 3600);
        if (totalHrs < 48) return totalHrs + ' ч';
        const days = Math.floor(totalHrs / 24);
        const remHrs = totalHrs % 24;
        return remHrs > 0 ? (days + ' дн. ' + remHrs + ' ч') : (days + ' дн.');
    }

    function analyzeUnit(unit) {
        let base = null;
        if (window.TPMSAdapter && typeof window.TPMSAdapter.analyzeUnit === 'function') {
            base = window.TPMSAdapter.analyzeUnit(unit, currentCtx, offlineHours);
        } else {
            const st = (currentCtx && currentCtx.getUnitState)
                ? currentCtx.getUnitState(unit.id)
                : { workParams: (unit && unit.lmsg && unit.lmsg.p) || {}, workTime: (unit && unit.lmsg && unit.lmsg.t) || 0, fwVersion: '' };
            base = {
                unit: unit,
                state: st,
                protocol: 'unknown',
                customFields: {},
                vehicles: new Array(),
                summaryStatus: 'nodata',
                allIssues: new Array()
            };
        }

        const nowSec = Math.floor(Date.now() / 1000);
        const workTime = Number((base.state && base.state.workTime) || 0);
        const ageSec = workTime > 0 ? Math.max(0, nowSec - workTime) : Infinity;
        const isStale = (workTime <= 0) || (ageSec > staleHours * 3600);

        base.isStale = isStale;
        base.ageSec = ageSec;
        base.ageText = workTime > 0 ? formatAgeShort(ageSec) : '';
        return base;
    }
    function buildLayout() {
        if (!rootContainer) return;
        rootContainer.innerHTML = '';

        const main = document.createElement('div');
        main.style.cssText = 'display:flex; flex-direction:column; gap:14px;';

        const kpiRow = document.createElement('div');
        kpiRow.id = 'live-kpi-row';
        kpiRow.style.cssText = 'display:flex; gap:10px; flex-wrap:wrap;';

        const ctrlCard = document.createElement('div');
        ctrlCard.style.cssText = 'background:#fff; padding:12px 16px; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08); display:flex; flex-direction:column; gap:10px;';

        const topCtrlRow = document.createElement('div');
        topCtrlRow.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap; justify-content:space-between;';

        const leftCtrl = document.createElement('div');
        leftCtrl.style.cssText = 'display:flex; gap:8px; align-items:center; flex-wrap:wrap;';

        const inpSearch = document.createElement('input');
        inpSearch.type = 'text';
        inpSearch.placeholder = 'Поиск по номеру / названию...';
        inpSearch.style.cssText = 'padding:6px 10px; border:1px solid #ccc; border-radius:4px; font-size:13px; width:190px;';
        inpSearch.oninput = () => { filterQuery = inpSearch.value.trim().toLowerCase(); renderContent(); };

        const selOff = document.createElement('select');
        selOff.style.cssText = 'padding:6px 10px; border:1px solid #ccc; border-radius:4px; font-size:13px; background:#fff;';
        const offOpts = new Array(
            { v: 1, t: 'Оффлайн > 1 часа' },
            { v: 2, t: 'Оффлайн > 2 часов' },
            { v: 6, t: 'Оффлайн > 6 часов' },
            { v: 24, t: 'Оффлайн > 24 часов' }
        );
        offOpts.forEach(opt => {
            const o = document.createElement('option');
            o.value = String(opt.v);
            o.textContent = opt.t;
            if (opt.v === offlineHours) o.selected = true;
            selOff.appendChild(o);
        });
        selOff.onchange = () => { offlineHours = Number(selOff.value) || 2; renderContent(); };

        const selStale = document.createElement('select');
        selStale.style.cssText = 'padding:6px 10px; border:1px solid #ccc; border-radius:4px; font-size:13px; background:#fff;';
        selStale.title = 'Порог давности последнего рабочего пакета: если данные старше — колёса подсвечиваются серым';
        const staleOpts = new Array(
            { v: 12, t: 'Актуальность: 12 ч' },
            { v: 24, t: 'Актуальность: 24 ч' },
            { v: 48, t: 'Актуальность: 48 ч (2 дн.)' },
            { v: 72, t: 'Актуальность: 72 ч (3 дн.)' },
            { v: 168, t: 'Актуальность: 7 суток' }
        );
        staleOpts.forEach(opt => {
            const o = document.createElement('option');
            o.value = String(opt.v);
            o.textContent = opt.t;
            if (opt.v === staleHours) o.selected = true;
            selStale.appendChild(o);
        });
        selStale.onchange = () => {
            staleHours = Number(selStale.value) || 48;
            localStorage.setItem('tpms_live_stale_hours_v1', String(staleHours));
            renderContent();
        };

        leftCtrl.appendChild(inpSearch);
        leftCtrl.appendChild(selOff);
        leftCtrl.appendChild(selStale);

        const rightCtrl = document.createElement('div');
        rightCtrl.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap;';

        const snrToggleLbl = document.createElement('label');
        snrToggleLbl.style.cssText = 'display:inline-flex; align-items:center; gap:5px; cursor:pointer; user-select:none; font-size:12px; font-weight:bold; color:#334155; background:#f8fafc; border:1px solid #cbd5e1; border-radius:4px; padding:5px 9px;';
        snrToggleLbl.title = 'Показывать или скрывать силу сигнала датчиков (db)';
        const chkShowSnr = document.createElement('input');
        chkShowSnr.type = 'checkbox';
        chkShowSnr.checked = showSnr;
        chkShowSnr.onchange = () => {
            showSnr = chkShowSnr.checked;
            localStorage.setItem('tpms_live_show_snr_v1', showSnr ? '1' : '0');
            renderContent();
        };
        snrToggleLbl.appendChild(chkShowSnr);
        snrToggleLbl.appendChild(document.createTextNode('Сила сигнала (db)'));

        const autoWrap = document.createElement('div');
        autoWrap.style.cssText = 'display:flex; align-items:center; gap:6px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:4px; padding:3px 8px;';
        const autoLbl = document.createElement('span');
        autoLbl.style.cssText = 'font-size:12px; font-weight:bold; color:#475569;';
        autoLbl.textContent = 'Автообновление:';

        const selAuto = document.createElement('select');
        selAuto.style.cssText = 'padding:3px 6px; border:1px solid #ccc; border-radius:4px; font-size:12px; background:#fff; font-weight:bold; color:#0052a3;';
        const autoOpts = new Array(
            { v: 0, t: 'Выкл' },
            { v: 10, t: '10 сек' },
            { v: 30, t: '30 сек' },
            { v: 60, t: '1 мин' },
            { v: 300, t: '5 мин' },
            { v: 600, t: '10 мин' }
        );
        autoOpts.forEach(opt => {
            const o = document.createElement('option');
            o.value = String(opt.v);
            o.textContent = opt.t;
            if (opt.v === autoRefreshSec) o.selected = true;
            selAuto.appendChild(o);
        });
        selAuto.onchange = () => {
            autoRefreshSec = Number(selAuto.value) || 0;
            localStorage.setItem('tpms_live_autorefresh_v1', String(autoRefreshSec));
            startAutoRefresh();
        };
        autoWrap.appendChild(autoLbl);
        autoWrap.appendChild(selAuto);
        const modeGroup = document.createElement('div');
        modeGroup.style.cssText = 'display:inline-flex; border:1px solid #0066cc; border-radius:4px; overflow:hidden;';
        const btnTable = document.createElement('button');
        btnTable.type = 'button';
        btnTable.id = 'live-mode-table';
        btnTable.textContent = 'Таблица';
        btnTable.onclick = () => { viewMode = 'table'; localStorage.setItem('tpms_live_view_mode_v1', viewMode); renderContent(); };

        const btnGrid = document.createElement('button');
        btnGrid.type = 'button';
        btnGrid.id = 'live-mode-grid';
        btnGrid.textContent = 'Плитка (Схемы)';
        btnGrid.onclick = () => { viewMode = 'grid'; localStorage.setItem('tpms_live_view_mode_v1', viewMode); renderContent(); };
        modeGroup.appendChild(btnTable);
        modeGroup.appendChild(btnGrid);

        const btnCsv = document.createElement('button');
        btnCsv.type = 'button';
        btnCsv.textContent = 'Экспорт в CSV';
        btnCsv.style.cssText = 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:6px 12px; font-size:13px;';
        btnCsv.onclick = () => exportLiveCsv();
		
		const btnWord = document.createElement('button');
        btnWord.type = 'button';
        btnWord.textContent = 'Сводка проблем (Word)';
        btnWord.style.cssText = 'background:#1d4ed8; color:#fff; border:none; padding:6px 12px; font-size:13px; font-weight:bold;';
        btnWord.onclick = () => exportLiveWord();

        rightCtrl.appendChild(snrToggleLbl);
        rightCtrl.appendChild(autoWrap);
        rightCtrl.appendChild(modeGroup);
        rightCtrl.appendChild(btnCsv);
		rightCtrl.appendChild(btnWord);

        topCtrlRow.appendChild(leftCtrl);
        topCtrlRow.appendChild(rightCtrl);

        const typeFilterRow = document.createElement('div');
        typeFilterRow.id = 'live-type-filter-row';
        typeFilterRow.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap; padding-top:8px; border-top:1px solid #f1f5f9; font-size:13px;';

        ctrlCard.appendChild(topCtrlRow);
        ctrlCard.appendChild(typeFilterRow);

        const viewContainer = document.createElement('div');
        viewContainer.id = 'live-view-container';

        main.appendChild(kpiRow);
        main.appendChild(ctrlCard);
        main.appendChild(viewContainer);
        rootContainer.appendChild(main);
    }

    function updateModeButtons() {
        const bT = document.getElementById('live-mode-table');
        const bG = document.getElementById('live-mode-grid');
        if (!bT || !bG) return;
        const activeCss = 'background:#0066cc; color:#fff; border:none; border-radius:0; padding:6px 12px; font-size:13px; font-weight:bold;';
        const idleCss = 'background:#fff; color:#0066cc; border:none; border-radius:0; padding:6px 12px; font-size:13px;';
        bT.style.cssText = (viewMode === 'table') ? activeCss : idleCss;
        bG.style.cssText = (viewMode === 'grid') ? activeCss : idleCss;
    }
    function getSnrFontColor(snrVal) {
        const v = Number(snrVal);
        if (!Number.isFinite(v)) return '#64748b';
        if (v <= 5) return '#dc2626';
        if (v <= 14) return '#d97706';
        if (v <= 25) return '#22c55e';
        return '#15803d';
    }

    function makeWheelPill(item, veh, w, opts) {
        const options = opts || {};
        const mode = options.mode || 'press';
        const uName = item.unit.nm || ('ID ' + item.unit.id);
        const pill = document.createElement('div');
        let cCss = 'background:#e6f4ea; color:#1e4620; border:1px solid #b7dfbe;';
        if (item.isStale) {
            cCss = 'background:#f1f5f9; color:#64748b; border:1px dashed #94a3b8;';
        } else if (w.status === 'crit') {
            cCss = 'background:#fde8e8; color:#9b1c1c; border:1px solid #f8b4b4; font-weight:bold;';
        } else if (w.status === 'warn') {
            cCss = 'background:#fef3c7; color:#92400e; border:1px solid #fcd34d; font-weight:bold;';
        } else if (w.status === 'empty') {
            cCss = 'background:#f1f5f9; color:#64748b; border:1px solid #cbd5e1;';
        }

        pill.style.cssText = 'position:relative; cursor:pointer; border-radius:4px; padding:4px 6px; min-width:60px; text-align:center; font-size:11px; line-height:1.2; ' + cCss;

        if (mode === 'snr') {
            const hasSnr = (w.status !== 'empty' && w.snrVal !== null);
            const sTxt = hasSnr ? (w.snrVal + ' db') : '-';
            const sClr = hasSnr ? ('color:' + getSnrFontColor(w.snrVal) + '; font-weight:bold;') : '';
            pill.innerHTML = '<div style="font-size:10px; opacity:0.85;">' + w.posLabel + '</div><div style="' + sClr + '">' + sTxt + '</div>';
        } else {
            const pTxt = w.pressBar !== null ? (w.pressBar.toFixed(1) + 'b') : '-';
            const tTxt = w.tempC !== null ? (Math.round(w.tempC) + '°') : '';
            let cornerHtml = '';
            if (options.showSnrCorner && showSnr && w.status !== 'empty' && w.snrVal !== null) {
                const sideCss = options.isLeftSide ? 'left:2px;' : 'right:2px;';
                const cClr = getSnrFontColor(w.snrVal);
                cornerHtml = '<span style="position:absolute; top:1px; ' + sideCss + ' font-size:8px; font-weight:bold; color:' + cClr + '; line-height:1; pointer-events:none;">' + w.snrVal + ' db</span>';
            }
            pill.innerHTML = cornerHtml + '<div style="font-size:10px; opacity:0.85;">' + w.posLabel + '</div><div>' + pTxt + (tTxt ? (' ' + tTxt) : '') + '</div>';
        }

        const meta = {
            ctx: currentCtx,
            unitId: item.unit.id,
            unitName: uName,
            workTime: item.state.workTime || 0,
            vNum: veh.vNum,
            vehIdx: veh.vehIdx,
            axisNum: w.axisNum,
            wheelNum: w.wheelNum,
            wheel: w
        };
        pill.onmouseenter = (ev) => {
            if (window.TPMSWidgets && window.TPMSWidgets.tooltip) window.TPMSWidgets.tooltip.show(ev, meta);
        };
        pill.onmousemove = (ev) => {
            if (window.TPMSWidgets && window.TPMSWidgets.tooltip) window.TPMSWidgets.tooltip.move(ev);
        };
        pill.onmouseleave = () => {
            if (window.TPMSWidgets && window.TPMSWidgets.tooltip) window.TPMSWidgets.tooltip.hide();
        };
        pill.onclick = () => {
            if (window.TPMSWidgets && window.TPMSWidgets.tooltip) window.TPMSWidgets.tooltip.hide();
            if (window.TPMSWidgets && window.TPMSWidgets.chartModal) window.TPMSWidgets.chartModal.open(meta);
        };
        return pill;
    }

    function renderKpiCards(counts) {
        const row = document.getElementById('live-kpi-row');
        if (!row) return;
        row.innerHTML = '';

        const items = new Array(
            { id: 'all', label: 'Всего техники', val: counts.all, color: '#0066cc', bg: '#f0f7ff' },
            { id: 'crit', label: 'Тревоги СКДШ', val: counts.crit, color: '#dc2626', bg: '#fef2f2' },
            { id: 'warn', label: 'Предупреждения', val: counts.warn, color: '#d97706', bg: '#fffbeb' },
            { id: 'ok', label: 'В норме (актуальные)', val: counts.ok, color: '#16a34a', bg: '#f0fdf4' },
            { id: 'stale', label: 'Устаревшие (> ' + staleHours + ' ч)', val: counts.stale, color: '#475569', bg: '#f1f5f9' },
            { id: 'offline', label: 'Оффлайн / Нет данных', val: counts.offline, color: '#64748b', bg: '#f8fafc' }
        );

        items.forEach(it => {
            const card = document.createElement('div');
            const active = (filterStatus === it.id);
            card.style.cssText = 'cursor:pointer; flex:1; min-width:140px; background:' + (active ? it.bg : '#fff') + '; border:' + (active ? ('2px solid ' + it.color) : '1px solid #d0d7de') + '; border-radius:6px; padding:10px 12px; box-shadow:0 1px 3px rgba(0,0,0,0.05);';
            const num = document.createElement('div');
            num.style.cssText = 'font-size:22px; font-weight:bold; color:' + it.color + ';';
            num.textContent = String(it.val);
            const lbl = document.createElement('div');
            lbl.style.cssText = 'font-size:12px; color:#475569; margin-top:2px; font-weight:bold;';
            lbl.textContent = it.label;
            card.appendChild(num);
            card.appendChild(lbl);
            card.onclick = () => { filterStatus = it.id; renderContent(); };
            row.appendChild(card);
        });
    }
    function renderGridMode(container, filtered) {
        const grid = document.createElement('div');
        grid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fill, minmax(290px, 1fr)); gap:14px;';

        filtered.forEach(item => {
            const uName = item.unit.nm || ('ID ' + item.unit.id);
            const card = document.createElement('div');
            let borderColor = '#cbd5e1';
            if (item.isStale) borderColor = '#94a3b8';
            else if (item.summaryStatus === 'crit') borderColor = '#ef4444';
            else if (item.summaryStatus === 'warn') borderColor = '#f59e0b';
            else if (item.summaryStatus === 'ok') borderColor = '#22c55e';

            card.style.cssText = 'background:#fff; border:1px solid #cbd5e1; border-top:4px solid ' + borderColor + '; border-radius:6px; padding:12px; box-shadow:0 1px 3px rgba(0,0,0,0.06); display:flex; flex-direction:column; align-items:center;';

            const head = document.createElement('div');
            head.style.cssText = 'width:100%; text-align:center; padding-bottom:8px; margin-bottom:10px; border-bottom:1px solid #f1f5f9;';
            const titleDiv = document.createElement('div');
            titleDiv.style.cssText = 'font-weight:bold; font-size:14px; color:#1e293b;';
            titleDiv.textContent = uName;

            const timeDiv = document.createElement('div');
            const tStr = item.state.workTime ? currentCtx.formatTime(item.state.workTime) : 'нет данных';
            if (item.isStale) {
                timeDiv.style.cssText = 'font-size:11px; color:#b91c1c; background:#fef2f2; border:1px solid #fecaca; border-radius:4px; padding:2px 6px; margin-top:4px; display:inline-block; font-weight:bold;';
                timeDiv.textContent = '⚠ Устарело: ' + tStr + (item.ageText ? (' (' + item.ageText + ' назад)') : '');
            } else {
                timeDiv.style.cssText = 'font-size:11px; color:#64748b; margin-top:3px;';
                timeDiv.textContent = 'Пакет: ' + tStr;
            }
            head.appendChild(titleDiv);
            head.appendChild(timeDiv);
            card.appendChild(head);

            if (!item.vehicles.length) {
                const empty = document.createElement('div');
                empty.style.cssText = 'color:#94a3b8; font-size:12px; padding:18px 0; text-align:center;';
                empty.textContent = 'Нет схемы Layout';
                card.appendChild(empty);
            } else {
                item.vehicles.forEach((veh, vIdx) => {
                    if (vIdx > 0) {
                        const sep = document.createElement('div');
                        sep.style.cssText = 'width:40%; height:2px; background:#94a3b8; margin:4px 0 8px 0;';
                        card.appendChild(sep);
                    }
                    veh.axes.forEach(ax => {
                        const axRow = document.createElement('div');
                        axRow.style.cssText = 'display:flex; justify-content:center; align-items:center; gap:5px; margin-bottom:7px; width:100%;';
                        const half = Math.floor(ax.wheelsCount / 2);
                        ax.wheels.forEach((w, wIdx) => {
                            if (wIdx === half) {
                                const bar = document.createElement('div');
                                bar.style.cssText = 'width:20px; height:4px; background:#64748b; border-radius:2px; flex-shrink:0;';
                                axRow.appendChild(bar);
                            }
                            axRow.appendChild(makeWheelPill(item, veh, w, {
                                mode: 'press',
                                showSnrCorner: true,
                                isLeftSide: (wIdx < half)
                            }));
                        });
                        card.appendChild(axRow);
                    });
                });
            }
            grid.appendChild(card);
        });
        container.appendChild(grid);
    }
    function renderWheelMatrixCell(item, mode) {
        const td = document.createElement('td');
        td.style.cssText = 'padding:8px 12px;';
        if (!item.vehicles.length) {
            td.textContent = 'Нет схемы Layout';
            td.style.color = '#94a3b8';
            return td;
        }
        const vWrap = document.createElement('div');
        vWrap.style.cssText = 'display:flex; gap:14px; flex-wrap:wrap;';
        item.vehicles.forEach(veh => {
            const axList = document.createElement('div');
            axList.style.cssText = 'display:flex; gap:8px; flex-wrap:wrap; align-items:center;';
            veh.axes.forEach(ax => {
                const axBox = document.createElement('div');
                axBox.style.cssText = 'display:flex; gap:4px; background:#f8fafc; border:1px solid #e2e8f0; padding:4px; border-radius:5px;';
                ax.wheels.forEach(w => axBox.appendChild(makeWheelPill(item, veh, w, { mode: mode })));
                axList.appendChild(axBox);
            });
            vWrap.appendChild(axList);
        });
        td.appendChild(vWrap);
        return td;
    }

    function renderTableMode(container, filtered) {
        const tableCard = document.createElement('div');
        tableCard.style.cssText = 'background:#fff; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08); overflow-x:auto;';
        const table = document.createElement('table');
        table.style.cssText = 'width:100%; border-collapse:collapse; font-size:13px; text-align:left;';

        const thead = document.createElement('thead');
        thead.style.cssText = 'background:#f0f4f8; border-bottom:2px solid #d0d7de;';
        const trH = document.createElement('tr');
        const cols = showSnr
            ? new Array('Техника', 'Статус', 'Рабочий пакет / FW', 'Схема колёс (давление bar / темп. °C)', 'Сила сигнала', 'Активные тревоги и отклонения')
            : new Array('Техника', 'Статус', 'Рабочий пакет / FW', 'Схема колёс (давление bar / темп. °C)', 'Активные тревоги и отклонения');
        cols.forEach(h => {
            const th = document.createElement('th');
            th.style.cssText = 'padding:10px 12px; white-space:nowrap; color:#334155;';
            th.textContent = h;
            trH.appendChild(th);
        });
        thead.appendChild(trH);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        filtered.forEach(item => {
            const uName = item.unit.nm || ('ID ' + item.unit.id);
            const tr = document.createElement('tr');
            tr.style.cssText = 'border-bottom:1px solid #e2e8f0; vertical-align:middle;';
            const tdName = document.createElement('td');
            tdName.style.cssText = 'padding:10px 12px; font-weight:bold; color:#1e293b; min-width:170px;';
            tdName.textContent = uName;

            const tdStat = document.createElement('td');
            tdStat.style.cssText = 'padding:10px 12px; white-space:nowrap;';
            const badge = document.createElement('span');
            if (item.summaryStatus === 'crit') { badge.style.cssText = 'background:#fef2f2; color:#b91c1c; border:1px solid #fecaca; padding:3px 8px; border-radius:4px; font-size:12px; font-weight:bold;'; badge.textContent = 'Тревога'; }
            else if (item.summaryStatus === 'warn') { badge.style.cssText = 'background:#fffbeb; color:#b45309; border:1px solid #fde68a; padding:3px 8px; border-radius:4px; font-size:12px; font-weight:bold;'; badge.textContent = 'Внимание'; }
            else if (item.summaryStatus === 'ok') { badge.style.cssText = 'background:#f0fdf4; color:#15803d; border:1px solid #bbf7d0; padding:3px 8px; border-radius:4px; font-size:12px; font-weight:bold;'; badge.textContent = 'Норма'; }
            else if (item.summaryStatus === 'offline') { badge.style.cssText = 'background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:3px 8px; border-radius:4px; font-size:12px;'; badge.textContent = 'Оффлайн'; }
            else { badge.style.cssText = 'background:#f8fafc; color:#64748b; border:1px solid #e2e8f0; padding:3px 8px; border-radius:4px; font-size:12px;'; badge.textContent = 'Нет схемы'; }
            tdStat.appendChild(badge);

            const tdTime = document.createElement('td');
            tdTime.style.cssText = 'padding:10px 12px; font-size:12px; color:#475569; white-space:nowrap;';
            const dT = document.createElement('div');
            const tStr = item.state.workTime ? currentCtx.formatTime(item.state.workTime) : 'нет данных';
            if (item.isStale) {
                dT.style.cssText = 'color:#b91c1c; font-weight:bold;';
                dT.textContent = tStr + (item.ageText ? (' (' + item.ageText + ' назад)') : '');
            } else {
                dT.textContent = tStr;
            }
            const dFw = document.createElement('div');
            dFw.style.cssText = 'color:#64748b; font-family:monospace;';
            if (item.state.fwVersion) dFw.textContent = 'FW: ' + item.state.fwVersion;
            else if (item.protocol === 'mielta_m3') dFw.textContent = 'Mielta M3';
            else dFw.textContent = 'FW: -';
            tdTime.appendChild(dT);
            tdTime.appendChild(dFw);

            const tdWheels = renderWheelMatrixCell(item, 'press');
            const tdIssues = document.createElement('td');
            tdIssues.style.cssText = 'padding:10px 12px; font-size:12px; color:#9b1c1c; max-width:260px;';
            tdIssues.textContent = item.allIssues.length ? item.allIssues.join('; ') : '—';

            tr.appendChild(tdName); tr.appendChild(tdStat); tr.appendChild(tdTime); tr.appendChild(tdWheels);
            if (showSnr) tr.appendChild(renderWheelMatrixCell(item, 'snr'));
            tr.appendChild(tdIssues);
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        tableCard.appendChild(table);
        container.appendChild(tableCard);
    }

    function renderTypeFilter(typeList) {
        const row = document.getElementById('live-type-filter-row');
        if (!row) return;
        row.innerHTML = '';

        const title = document.createElement('span');
        title.style.cssText = 'font-weight:bold; color:#475569;';
        title.textContent = 'Тип ТС:';
        row.appendChild(title);

        typeList.forEach(tName => {
            const lbl = document.createElement('label');
            lbl.style.cssText = 'display:inline-flex; align-items:center; gap:5px; cursor:pointer; user-select:none; color:#1e293b; background:#f8fafc; border:1px solid #cbd5e1; border-radius:4px; padding:3px 9px;';

            const chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.checked = !excludedTypes.has(tName);
            chk.onchange = () => {
                if (chk.checked) excludedTypes.delete(tName);
                else excludedTypes.add(tName);
                saveExcludedTypes();
                renderContent();
            };

            lbl.appendChild(chk);
            lbl.appendChild(document.createTextNode(tName));
            row.appendChild(lbl);
        });
    }

    function renderContent() {
        const container = document.getElementById('live-view-container');
        if (!container || !currentCtx) return;
        updateModeButtons();

        const units = (currentCtx.units || new Array()).slice().sort((a, b) => (a.nm || '').toLowerCase().localeCompare((b.nm || '').toLowerCase(), 'ru', { numeric: true }));
        const analyzed = units.map(u => analyzeUnit(u));

        const cfgDicts = (window.TPMSConfig && window.TPMSConfig.dicts) ? window.TPMSConfig.dicts : {};
        const baseTypes = Array.isArray(cfgDicts['Тип ТС']) ? cfgDicts['Тип ТС'] : new Array();
        const typeSet = new Set(baseTypes);
        let hasEmptyType = false;

        analyzed.forEach(item => {
            const tVal = (item.customFields && item.customFields['Тип ТС']) ? item.customFields['Тип ТС'].trim() : '';
            if (tVal) typeSet.add(tVal);
            else hasEmptyType = true;
        });
        const allTypes = Array.from(typeSet);
        if (hasEmptyType) allTypes.push('Не указан');
        renderTypeFilter(allTypes);

        const byType = analyzed.filter(item => {
            const tVal = (item.customFields && item.customFields['Тип ТС']) ? item.customFields['Тип ТС'].trim() : 'Не указан';
            return !excludedTypes.has(tVal);
        });

        const counts = { all: byType.length, crit: 0, warn: 0, ok: 0, stale: 0, offline: 0 };
        byType.forEach(item => {
            if (item.isStale) counts.stale++;
            if (item.summaryStatus === 'crit') counts.crit++;
            else if (item.summaryStatus === 'warn') counts.warn++;
            else if (item.summaryStatus === 'ok' && !item.isStale) counts.ok++;
            else if (item.summaryStatus === 'offline' || item.summaryStatus === 'nodata') counts.offline++;
        });
        renderKpiCards(counts);

        const filtered = byType.filter(item => {
            const name = (item.unit.nm || ('ID ' + item.unit.id)).toLowerCase();
            if (filterQuery && !name.includes(filterQuery)) return false;
            if (filterStatus === 'all') return true;
            if (filterStatus === 'stale') return item.isStale;
            if (filterStatus === 'ok') return (item.summaryStatus === 'ok' && !item.isStale);
            if (filterStatus === 'offline') return (item.summaryStatus === 'offline' || item.summaryStatus === 'nodata');
            return item.summaryStatus === filterStatus;
        });

        container.innerHTML = '';
        if (!filtered.length) {
            const empty = document.createElement('div');
            empty.style.cssText = 'background:#fff; padding:24px; border-radius:6px; text-align:center; color:#888;';
            empty.textContent = 'Нет объектов, соответствующих выбранному фильтру.';
            container.appendChild(empty);
            return;
        }
        if (viewMode === 'grid') renderGridMode(container, filtered);
        else renderTableMode(container, filtered);
    }

    function exportLiveCsv() {
        if (!currentCtx || !currentCtx.units) return;
        const rows = new Array(new Array('Объект', 'Тип ТС', 'Статус', 'Актуальность', 'Рабочий пакет', 'Прошивка FW', 'Колёса (Давление/Темп)', 'Тревоги'));
        currentCtx.units.forEach(u => {
            const it = analyzeUnit(u);
            const tVal = (it.customFields && it.customFields['Тип ТС']) ? it.customFields['Тип ТС'].trim() : 'Не указан';
            if (excludedTypes.has(tVal)) return;
            const wSummary = new Array();
            it.vehicles.forEach(v => v.axes.forEach(a => a.wheels.forEach(w => {
                wSummary.push(w.posLabel + ':' + (w.pressBar !== null ? w.pressBar.toFixed(1) + 'bar' : '-') + '/' + (w.tempC !== null ? Math.round(w.tempC) + 'C' : '-'));
            })));
            rows.push(new Array(u.nm || ('ID ' + u.id), tVal, it.summaryStatus, it.isStale ? ('Устарело (' + it.ageText + ')') : 'Актуально', it.state.workTime ? currentCtx.formatTime(it.state.workTime) : '', it.state.fwVersion || '', wSummary.join(' | '), it.allIssues.join('; ')));
        });
        const csv = '\uFEFF' + rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(';')).join('\r\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'tpms_monitoring_' + new Date().toISOString().slice(0, 10) + '.csv';
        a.click();
    }
function exportLiveWord() {
        if (!currentCtx || !currentCtx.units) return;
        const units = currentCtx.units.slice().sort((a, b) => (a.nm || '').toLowerCase().localeCompare((b.nm || '').toLowerCase(), 'ru', { numeric: true }));
        const analyzed = units.map(u => analyzeUnit(u)).filter(it => {
            const tVal = (it.customFields && it.customFields['Тип ТС']) ? it.customFields['Тип ТС'].trim() : 'Не указан';
            return !excludedTypes.has(tVal);
        });
        if (window.TPMSWidgets && window.TPMSWidgets.wordExportModal && typeof window.TPMSWidgets.wordExportModal.open === 'function') {
            window.TPMSWidgets.wordExportModal.open(analyzed, currentCtx, staleHours);
        } else if (window.TPMSWordExporter && typeof window.TPMSWordExporter.exportProblemsReport === 'function') {
            window.TPMSWordExporter.exportProblemsReport(analyzed, currentCtx, staleHours);
        } else {
            alert('Модули word_export_modal.js / word_exporter.js не подключены в index.html.');
        }
    }
    return { render: render, onDataUpdated: onDataUpdated, destroy: destroy };
})());
