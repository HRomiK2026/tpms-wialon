window.TPMSModules = window.TPMSModules || {};

window.TPMSModules.diag = Object.freeze((function () {
    let rootContainer = null;
    let currentCtx = null;
    let activeSubTab = 'audit';
    let showPendingDetails = false;
    let filterStatus = 'all';
    let filterQuery = '';
    let offlineHours = 2;
    let selectedUnitIds = new Set();
    let excludedTypes = loadExcludedTypes();
    let cachedLatestFw = null;

    function loadExcludedTypes() {
        try {
            const raw = localStorage.getItem('tpms_diag_excluded_types_v1');
            const arr = raw ? JSON.parse(raw) : new Array();
            return new Set(Array.isArray(arr) ? arr : new Array());
        } catch (e) {
            return new Set();
        }
    }

    function saveExcludedTypes() {
        localStorage.setItem('tpms_diag_excluded_types_v1', JSON.stringify(Array.from(excludedTypes)));
    }

    function destroy() {
        rootContainer = null;
    }

    async function render(container, ctx) {
        rootContainer = container;
        currentCtx = ctx;
        buildLayout();
        await refreshAll();
    }

    async function onDataUpdated(ctx) {
        currentCtx = ctx;
        await refreshAll();
    }
    function updateSubTabButtons(totalSnaps, pendingSnaps) {
        const bAud = document.getElementById('diag-sub-audit');
        const bFrz = document.getElementById('diag-sub-freeze');
        const bSnp = document.getElementById('diag-sub-snaps');
        const wAud = document.getElementById('diag-audit-section');
        const wFrz = document.getElementById('diag-freeze-container');
        const wSnp = document.getElementById('diag-snapshots-container');
        if (!bAud || !bFrz || !bSnp || !wAud || !wFrz || !wSnp) return;

        const isAud = (activeSubTab === 'audit');
        const isFrz = (activeSubTab === 'freeze');
        const isSnp = (activeSubTab === 'snapshots');

        wAud.style.display = isAud ? 'flex' : 'none';
        wFrz.style.display = isFrz ? 'block' : 'none';
        wSnp.style.display = isSnp ? 'block' : 'none';

        const activeCss = 'background:#0066cc; color:#fff; border:1px solid #0066cc; padding:7px 14px; font-size:13px; font-weight:bold;';
        const idleCss = 'background:#fff; color:#334155; border:1px solid #cbd5e1; padding:7px 14px; font-size:13px;';

        bAud.style.cssText = isAud ? activeCss : idleCss;
        bFrz.style.cssText = isFrz ? activeCss : idleCss;

        const badge = pendingSnaps > 0 ? (' (требуют восстановления: ' + pendingSnaps + ')') : (' (' + totalSnaps + ')');
        bSnp.textContent = 'Слепки и восстановление датчиков' + badge;
        if (isSnp) bSnp.style.cssText = activeCss;
        else if (pendingSnaps > 0) bSnp.style.cssText = 'background:#fff7ed; color:#c2410c; border:1px solid #fb923c; padding:7px 14px; font-size:13px; font-weight:bold;';
        else bSnp.style.cssText = idleCss;
    }

    function renderPendingBanner(opsSummary, pendingSnapsList) {
        const box = document.getElementById('diag-pending-banner');
        if (!box) return;
        box.innerHTML = '';

        const qList = (opsSummary && Array.isArray(opsSummary.queuedList)) ? opsSummary.queuedList : new Array();
        const eList = (opsSummary && Array.isArray(opsSummary.expiredList)) ? opsSummary.expiredList : new Array();
        const sList = Array.isArray(pendingSnapsList) ? pendingSnapsList : new Array();

        if (!qList.length && !eList.length && !sList.length) {
            box.style.display = 'none';
            return;
        }
        box.style.display = 'flex';
        const hasAlert = (eList.length > 0 || sList.length > 0);
        box.style.cssText = 'display:flex; flex-direction:column; gap:8px; padding:10px 14px; border-radius:6px; font-size:12px; ' +
            (hasAlert ? 'background:#fff7ed; border:1px solid #fdba74; color:#9a3412;' : 'background:#eff6ff; border:1px solid #bfdbfe; color:#1e40af;');

        const top = document.createElement('div');
        top.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;';

        const info = document.createElement('div');
        info.style.cssText = 'font-weight:bold;';
        const parts = new Array();
        if (sList.length > 0) parts.push('ожидают восстановления датчиков после прошивки: ' + sList.length);
        if (qList.length > 0) parts.push('команд в TCP-очереди Wialon: ' + qList.length);
        if (eList.length > 0) parts.push('просрочено по таймауту очереди (сброшено Wialon): ' + eList.length);
        info.textContent = 'Состояние ранее запущенных операций: ' + parts.join(' | ');

        const btns = document.createElement('div');
        btns.style.cssText = 'display:flex; gap:8px; flex-wrap:wrap;';

        const btnCheck = document.createElement('button');
        btnCheck.type = 'button';
        btnCheck.textContent = 'Сверить ответы с Wialon сейчас';
        btnCheck.style.cssText = 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:4px 10px; font-size:12px; font-weight:bold;';
        btnCheck.onclick = async () => {
            btnCheck.disabled = true;
            btnCheck.textContent = 'Проверка в Wialon...';
            if (window.TPMSDiag && window.TPMSDiag.freezeDetector) {
                await window.TPMSDiag.freezeDetector.syncJournalWithWialon(currentCtx);
            }
            await refreshAll();
        };

        const btnDet = document.createElement('button');
        btnDet.type = 'button';
        btnDet.textContent = showPendingDetails ? 'Скрыть список' : 'Показать список (' + (qList.length + eList.length + sList.length) + ')';
        btnDet.style.cssText = 'background:#fff; color:#334155; border:1px solid #cbd5e1; padding:4px 10px; font-size:12px;';
        btnDet.onclick = () => {
            showPendingDetails = !showPendingDetails;
            renderPendingBanner(opsSummary, pendingSnapsList);
        };

        btns.appendChild(btnCheck);
        btns.appendChild(btnDet);
        top.appendChild(info);
        top.appendChild(btns);
        box.appendChild(top);
        if (showPendingDetails) {
            const det = document.createElement('div');
            det.style.cssText = 'background:#fff; border:1px solid #e2e8f0; border-radius:4px; padding:8px 10px; display:flex; flex-direction:column; gap:5px; color:#1e293b;';

            sList.forEach(s => {
                const row = document.createElement('div');
                row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px; padding:3px 0; border-bottom:1px solid #f1f5f9;';
                const sp = document.createElement('span');
                sp.textContent = '[Слепок датчиков] ' + s.unitName + ': переход FW ' + (s.oldFw || '?') + ' -> ' + (s.targetFw || '?') + ' (' + (s.sensors ? s.sensors.length : 0) + ' датчиков)';
                const bGo = document.createElement('button');
                bGo.type = 'button';
                bGo.textContent = 'Перейти к восстановлению';
                bGo.style.cssText = 'background:#ea580c; color:#fff; padding:2px 8px; font-size:11px;';
                bGo.onclick = () => { activeSubTab = 'snapshots'; refreshAll(); };
                row.appendChild(sp);
                row.appendChild(bGo);
                det.appendChild(row);
            });

            eList.concat(qList).forEach(op => {
                const row = document.createElement('div');
                row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px; padding:3px 0; border-bottom:1px solid #f1f5f9;';
                const isExp = (op.status === 'expired');
                const sp = document.createElement('span');
                sp.style.color = isExp ? '#b91c1c' : '#0052a3';
                const tStr = currentCtx && currentCtx.formatTime ? currentCtx.formatTime(op.sentSec) : '';
                sp.textContent = (isExp ? '[СБРОШЕНО ПО ТАЙМАУТУ] ' : '[В TCP-ОЧЕРЕДИ] ') + op.unitName + ' — ' + op.cmdText + (tStr ? (' (отправлено ' + tStr + ')') : '');
                row.appendChild(sp);
                det.appendChild(row);
            });

            box.appendChild(det);
        }
    }

    async function refreshAll() {
        if (!rootContainer || !currentCtx) return;
        try {
            if (window.TPMSFirmwareStore) {
                cachedLatestFw = await window.TPMSFirmwareStore.getLatestFirmware();
                await populateFwSelect();
            }
        } catch (e) {}

        let allSnaps = new Array();
        try {
            if (window.TPMSDiag && window.TPMSDiag.fwGuard) {
                allSnaps = await window.TPMSDiag.fwGuard.listSnapshots();
            }
        } catch (e) {}

        const pendingSnapsList = allSnaps.filter(s => s.status === 'pending_restore');
        const opsSummary = (window.TPMSDiag && window.TPMSDiag.freezeDetector)
            ? window.TPMSDiag.freezeDetector.getPendingOpsSummary()
            : { queuedList: new Array(), expiredList: new Array() };

        renderPendingBanner(opsSummary, pendingSnapsList);
        updateSubTabButtons(allSnaps.length, pendingSnapsList.length);
        renderAudit();

        try {
            if (window.TPMSDiag && window.TPMSDiag.freezeDetector) {
                const frzBox = document.getElementById('diag-freeze-container');
                if (frzBox) {
                    window.TPMSDiag.freezeDetector.renderFreezeSection(frzBox, currentCtx, () => {
                        const nextOps = window.TPMSDiag.freezeDetector.getPendingOpsSummary();
                        renderPendingBanner(nextOps, pendingSnapsList);
                    });
                }
            }
        } catch (e) {}

        try {
            if (window.TPMSDiag && window.TPMSDiag.fwPanel) {
                const snapBox = document.getElementById('diag-snapshots-container');
                if (snapBox) await window.TPMSDiag.fwPanel.renderSnapshotsSection(snapBox, currentCtx);
            }
        } catch (e) {}
    }
    function buildLayout() {
        if (!rootContainer) return;
        rootContainer.innerHTML = '';

        const main = document.createElement('div');
        main.style.cssText = 'display:flex; flex-direction:column; gap:12px;';

        const pendingBanner = document.createElement('div');
        pendingBanner.id = 'diag-pending-banner';
        pendingBanner.style.display = 'none';

        const navBar = document.createElement('div');
        navBar.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap; background:#fff; padding:10px 14px; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08);';

        const bAud = document.createElement('button');
        bAud.type = 'button';
        bAud.id = 'diag-sub-audit';
        bAud.textContent = 'Аудит оборудования парка';
        bAud.onclick = () => { activeSubTab = 'audit'; refreshAll(); };

        const bFrz = document.createElement('button');
        bFrz.type = 'button';
        bFrz.id = 'diag-sub-freeze';
        bFrz.textContent = 'Зависание памяти PM';
        bFrz.onclick = () => { activeSubTab = 'freeze'; refreshAll(); };

        const bSnp = document.createElement('button');
        bSnp.type = 'button';
        bSnp.id = 'diag-sub-snaps';
        bSnp.textContent = 'Слепки и восстановление датчиков (0)';
        bSnp.onclick = () => { activeSubTab = 'snapshots'; refreshAll(); };

        navBar.appendChild(bAud);
        navBar.appendChild(bFrz);
        navBar.appendChild(bSnp);

        const auditSection = document.createElement('div');
        auditSection.id = 'diag-audit-section';
        auditSection.style.cssText = 'display:flex; flex-direction:column; gap:14px;';

        const kpiRow = document.createElement('div');
        kpiRow.id = 'diag-kpi-row';
        kpiRow.style.cssText = 'display:flex; gap:10px; flex-wrap:wrap;';

        const ctrlCard = document.createElement('div');
        ctrlCard.style.cssText = 'background:#fff; padding:12px 16px; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08); display:flex; flex-direction:column; gap:10px;';

        const row1 = document.createElement('div');
        row1.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap; justify-content:space-between;';

        const leftFilters = document.createElement('div');
        leftFilters.style.cssText = 'display:flex; gap:8px; align-items:center; flex-wrap:wrap;';

        const inpSearch = document.createElement('input');
        inpSearch.type = 'text';
        inpSearch.placeholder = 'Поиск по объекту или проблеме...';
        inpSearch.style.cssText = 'padding:6px 10px; border:1px solid #ccc; border-radius:4px; font-size:13px; width:220px;';
        inpSearch.oninput = () => { filterQuery = inpSearch.value.trim().toLowerCase(); renderAudit(); };

        const selOff = document.createElement('select');
        selOff.style.cssText = 'padding:6px 10px; border:1px solid #ccc; border-radius:4px; font-size:13px; background:#fff;';
        new Array(
            { v: 1, t: 'Оффлайн > 1 ч' },
            { v: 2, t: 'Оффлайн > 2 ч' },
            { v: 6, t: 'Оффлайн > 6 ч' },
            { v: 24, t: 'Оффлайн > 24 ч' }
        ).forEach(opt => {
            const o = document.createElement('option');
            o.value = String(opt.v);
            o.textContent = opt.t;
            if (opt.v === offlineHours) o.selected = true;
            selOff.appendChild(o);
        });
        selOff.onchange = () => { offlineHours = Number(selOff.value) || 2; renderAudit(); };

        leftFilters.appendChild(inpSearch);
        leftFilters.appendChild(selOff);
        const rightFwBar = document.createElement('div');
        rightFwBar.style.cssText = 'display:flex; gap:8px; align-items:center; flex-wrap:wrap; background:#fffdf5; border:1px solid #fde68a; padding:6px 10px; border-radius:5px;';

        const fwLbl = document.createElement('span');
        fwLbl.style.cssText = 'font-size:12px; font-weight:bold; color:#854d0e;';
        fwLbl.textContent = 'Целевая FW PM:';

        const selFw = document.createElement('select');
        selFw.id = 'diag-target-fw-select';
        selFw.style.cssText = 'padding:5px 8px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px; background:#fff; min-width:210px;';

        const btnLib = document.createElement('button');
        btnLib.type = 'button';
        btnLib.textContent = 'Библиотека FW...';
        btnLib.style.cssText = 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:5px 10px; font-size:12px;';
        btnLib.onclick = () => {
            if (window.TPMSWidgets && window.TPMSWidgets.firmwareModal) {
                window.TPMSWidgets.firmwareModal.open(() => refreshAll());
            }
        };

        const btnSelOutdated = document.createElement('button');
        btnSelOutdated.type = 'button';
        btnSelOutdated.id = 'diag-btn-sel-outdated';
        btnSelOutdated.textContent = 'Отметить устаревшие FW';
        btnSelOutdated.style.cssText = 'background:#fff; color:#334155; border:1px solid #cbd5e1; padding:5px 10px; font-size:12px;';

        const btnBatchFw = document.createElement('button');
        btnBatchFw.type = 'button';
        btnBatchFw.id = 'diag-btn-batch-fw';
        btnBatchFw.textContent = 'Прошить отмеченные (со слепком)';
        btnBatchFw.style.cssText = 'background:#d97706; color:#fff; padding:5px 12px; font-size:12px; font-weight:bold;';

        rightFwBar.appendChild(fwLbl);
        rightFwBar.appendChild(selFw);
        rightFwBar.appendChild(btnLib);
        rightFwBar.appendChild(btnSelOutdated);
        rightFwBar.appendChild(btnBatchFw);

        row1.appendChild(leftFilters);
        row1.appendChild(rightFwBar);

        const typeFilterRow = document.createElement('div');
        typeFilterRow.id = 'diag-type-filter-row';
        typeFilterRow.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap; padding-top:8px; border-top:1px solid #f1f5f9; font-size:13px;';

        const statusLine = document.createElement('div');
        statusLine.id = 'diag-status-line';
        statusLine.style.cssText = 'font-size:12px; font-weight:bold; color:#0052a3;';

        ctrlCard.appendChild(row1);
        ctrlCard.appendChild(typeFilterRow);
        ctrlCard.appendChild(statusLine);

        const tableWrap = document.createElement('div');
        tableWrap.id = 'diag-table-wrap';
        tableWrap.style.cssText = 'background:#fff; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08); overflow-x:auto;';

        auditSection.appendChild(kpiRow);
        auditSection.appendChild(ctrlCard);
        auditSection.appendChild(tableWrap);

        const freezeContainer = document.createElement('div');
        freezeContainer.id = 'diag-freeze-container';
        freezeContainer.style.display = 'none';

        const snapshotsContainer = document.createElement('div');
        snapshotsContainer.id = 'diag-snapshots-container';
        snapshotsContainer.style.display = 'none';

        main.appendChild(pendingBanner);
        main.appendChild(navBar);
        main.appendChild(auditSection);
        main.appendChild(freezeContainer);
        main.appendChild(snapshotsContainer);
        rootContainer.appendChild(main);
    }
    async function populateFwSelect() {
        const sel = document.getElementById('diag-target-fw-select');
        const store = window.TPMSFirmwareStore;
        if (!sel || !store) return;

        const prev = sel.value;
        sel.innerHTML = '';
        const list = (await store.listFirmwares()).filter(x => x.available);
        if (!list.length) {
            const o = document.createElement('option');
            o.value = '';
            o.textContent = '— Загрузите прошивку в «Библиотеку FW» —';
            sel.appendChild(o);
            return;
        }
        list.forEach(it => {
            const o = document.createElement('option');
            o.value = it.id;
            o.textContent = (it.isLatest ? '[Эталон] ' : '') + it.fileName + (it.version ? (' (FW ' + it.version + ')') : '');
            sel.appendChild(o);
        });
        if (prev && list.some(x => x.id === prev)) sel.value = prev;
    }

    function renderTypeFilter(typeList) {
        const row = document.getElementById('diag-type-filter-row');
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
                renderAudit();
            };
            lbl.appendChild(chk);
            lbl.appendChild(document.createTextNode(tName));
            row.appendChild(lbl);
        });
    }

    function renderKpiCards(counts) {
        const row = document.getElementById('diag-kpi-row');
        if (!row) return;
        row.innerHTML = '';

        const cards = new Array(
            { id: 'all', label: 'Всего объектов', val: counts.all, color: '#0066cc', bg: '#f0f7ff' },
            { id: 'hw_crit', label: 'Потеря датчиков / пустые слоты', val: counts.hw_crit, color: '#dc2626', bg: '#fef2f2' },
            { id: 'hw_warn', label: 'Слабый сигнал / батарея', val: counts.hw_warn, color: '#d97706', bg: '#fffbeb' },
            { id: 'fw_outdated', label: 'Устаревшая FW (PM)', val: counts.fw_outdated, color: '#7c3aed', bg: '#f5f3ff' },
            { id: 'offline', label: 'Оффлайн / Нет схемы', val: counts.offline, color: '#64748b', bg: '#f8fafc' },
            { id: 'ok', label: 'Оборудование исправно', val: counts.ok, color: '#16a34a', bg: '#f0fdf4' }
        );

        cards.forEach(c => {
            const el = document.createElement('div');
            const active = (filterStatus === c.id);
            el.style.cssText = 'cursor:pointer; flex:1; min-width:140px; background:' + (active ? c.bg : '#fff') + '; border:' + (active ? ('2px solid ' + c.color) : '1px solid #d0d7de') + '; border-radius:6px; padding:9px 12px; box-shadow:0 1px 3px rgba(0,0,0,0.05);';
            const n = document.createElement('div');
            n.style.cssText = 'font-size:20px; font-weight:bold; color:' + c.color + ';';
            n.textContent = String(c.val);
            const l = document.createElement('div');
            l.style.cssText = 'font-size:11px; color:#475569; margin-top:2px; font-weight:bold;';
            l.textContent = c.label;
            el.appendChild(n);
            el.appendChild(l);
            el.onclick = () => { filterStatus = c.id; renderAudit(); };
            row.appendChild(el);
        });
    }
    function renderAudit() {
        const wrap = document.getElementById('diag-table-wrap');
        const engine = window.TPMSDiag && window.TPMSDiag.auditEngine;
        if (!wrap || !engine || !currentCtx) return;

        const allAudit = engine.runFleetAudit(currentCtx.units, currentCtx, offlineHours, cachedLatestFw);

        const cfgDicts = (window.TPMSConfig && window.TPMSConfig.dicts) ? window.TPMSConfig.dicts : {};
        const baseTypes = Array.isArray(cfgDicts['Тип ТС']) ? cfgDicts['Тип ТС'] : new Array();
        const typeSet = new Set(baseTypes);
        let hasEmptyType = false;
        allAudit.forEach(it => {
            if (it.typeName !== 'Не указан') typeSet.add(it.typeName);
            else hasEmptyType = true;
        });
        const allTypes = Array.from(typeSet);
        if (hasEmptyType) allTypes.push('Не указан');
        renderTypeFilter(allTypes);

        const byType = allAudit.filter(it => !excludedTypes.has(it.typeName));

        const counts = { all: byType.length, hw_crit: 0, hw_warn: 0, fw_outdated: 0, offline: 0, ok: 0 };
        byType.forEach(it => {
            if (it.diagStatus === 'hw_crit') counts.hw_crit++;
            else if (it.diagStatus === 'hw_warn') counts.hw_warn++;
            else if (it.fwStatus === 'outdated') counts.fw_outdated++;
            else if (it.diagStatus === 'offline' || it.diagStatus === 'no_layout') counts.offline++;
            else counts.ok++;
        });
        renderKpiCards(counts);

        const btnSelOut = document.getElementById('diag-btn-sel-outdated');
        if (btnSelOut) {
            btnSelOut.onclick = () => {
                byType.forEach(it => {
                    if (it.protocol === 'pulse_mining' && it.fwStatus === 'outdated') selectedUnitIds.add(it.unit.id);
                });
                renderAudit();
            };
        }

        const btnBatch = document.getElementById('diag-btn-batch-fw');
        if (btnBatch) {
            btnBatch.onclick = async () => {
                const fwSel = document.getElementById('diag-target-fw-select');
                const fwId = fwSel ? fwSel.value : '';
                if (!fwId) { alert('Сначала выберите прошивку из библиотеки FW.'); return; }
                const targets = byType.filter(it => it.protocol === 'pulse_mining' && selectedUnitIds.has(it.unit.id));
                const stLine = document.getElementById('diag-status-line');
                await window.TPMSDiag.fwPanel.batchUpdateFirmware(
                    targets, fwId, 43200, currentCtx,
                    (msg, isErr) => { if (stLine) { stLine.style.color = isErr ? '#dc2626' : '#0052a3'; stLine.textContent = msg; } },
                    async (ok, err) => {
                        if (stLine) {
                            stLine.style.color = err ? '#dc2626' : '#16a34a';
                            stLine.textContent = 'Отправка прошивок завершена: успешно ' + ok + ', ошибок ' + err + '. Слепки сохранены во вкладке «Слепки и восстановление датчиков».';
                        }
                        selectedUnitIds.clear();
                        activeSubTab = 'snapshots';
                        await refreshAll();
                    }
                );
            };
        }
        const filtered = byType.filter(it => {
            const uName = (it.unit.nm || ('ID ' + it.unit.id)).toLowerCase();
            const probStr = it.hwProblems.join(' ').toLowerCase();
            if (filterQuery && !uName.includes(filterQuery) && !probStr.includes(filterQuery) && !it.fwNote.toLowerCase().includes(filterQuery)) return false;
            if (filterStatus === 'all') return true;
            if (filterStatus === 'fw_outdated') return it.fwStatus === 'outdated';
            if (filterStatus === 'offline') return (it.diagStatus === 'offline' || it.diagStatus === 'no_layout');
            return it.diagStatus === filterStatus;
        });

        wrap.innerHTML = '';
        const table = document.createElement('table');
        table.style.cssText = 'width:100%; border-collapse:collapse; font-size:13px; text-align:left;';
        const thead = document.createElement('thead');
        thead.style.cssText = 'background:#f0f4f8; border-bottom:2px solid #d0d7de;';
        const trH = document.createElement('tr');
        new Array('FW', 'Объект / Тип ТС', 'Состояние оборудования', 'Версия FW и риск сброса датчиков', 'Детализация неисправностей датчиков / связи', 'Архив').forEach(h => {
            const th = document.createElement('th');
            th.style.cssText = 'padding:9px 10px; white-space:nowrap; color:#334155;';
            th.textContent = h;
            trH.appendChild(th);
        });
        thead.appendChild(trH);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        if (!filtered.length) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 6;
            td.style.cssText = 'padding:20px; text-align:center; color:#888;';
            td.textContent = 'Нет объектов, соответствующих выбранному фильтру.';
            tr.appendChild(td);
            tbody.appendChild(tr);
        } else {
            filtered.forEach(it => {
                const tr = document.createElement('tr');
                tr.style.cssText = 'border-bottom:1px solid #e2e8f0; vertical-align:middle;';
                const uName = it.unit.nm || ('ID ' + it.unit.id);

                const tdChk = document.createElement('td');
                tdChk.style.cssText = 'padding:8px 10px; text-align:center;';
                const chk = document.createElement('input');
                chk.type = 'checkbox';
                chk.disabled = (it.protocol !== 'pulse_mining');
                chk.checked = selectedUnitIds.has(it.unit.id);
                chk.onchange = () => {
                    if (chk.checked) selectedUnitIds.add(it.unit.id);
                    else selectedUnitIds.delete(it.unit.id);
                };
                tdChk.appendChild(chk);

                const tdName = document.createElement('td');
                tdName.style.cssText = 'padding:8px 10px; min-width:170px;';
                const nDiv = document.createElement('div');
                nDiv.style.cssText = 'font-weight:bold; color:#1e293b;';
                nDiv.textContent = uName;
                const tDiv = document.createElement('div');
                tDiv.style.cssText = 'font-size:11px; color:#64748b;';
                tDiv.textContent = it.typeName + (it.state.workTime ? (' • ' + currentCtx.formatTime(it.state.workTime)) : '');
                tdName.appendChild(nDiv);
                tdName.appendChild(tDiv);

                const tdStat = document.createElement('td');
                tdStat.style.cssText = 'padding:8px 10px; white-space:nowrap;';
                const b = document.createElement('span');
                if (it.diagStatus === 'offline') { b.style.cssText = 'background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:3px 8px; border-radius:4px; font-size:12px;'; b.textContent = 'Оффлайн'; }
                else if (it.diagStatus === 'hw_crit') { b.style.cssText = 'background:#fef2f2; color:#b91c1c; border:1px solid #fecaca; padding:3px 8px; border-radius:4px; font-size:12px; font-weight:bold;'; b.textContent = 'Потеря датчиков'; }
                else if (it.diagStatus === 'hw_warn') { b.style.cssText = 'background:#fffbeb; color:#b45309; border:1px solid #fde68a; padding:3px 8px; border-radius:4px; font-size:12px; font-weight:bold;'; b.textContent = 'Сигнал / Батарея'; }
                else if (it.fwStatus === 'outdated') { b.style.cssText = 'background:#f5f3ff; color:#6d28d9; border:1px solid #ddd6fe; padding:3px 8px; border-radius:4px; font-size:12px; font-weight:bold;'; b.textContent = 'Обновить FW'; }
                else if (it.diagStatus === 'no_layout') { b.style.cssText = 'background:#f8fafc; color:#64748b; border:1px solid #e2e8f0; padding:3px 8px; border-radius:4px; font-size:12px;'; b.textContent = 'Нет схемы'; }
                else { b.style.cssText = 'background:#f0fdf4; color:#15803d; border:1px solid #bbf7d0; padding:3px 8px; border-radius:4px; font-size:12px; font-weight:bold;'; b.textContent = 'Исправно'; }
                tdStat.appendChild(b);

                const tdFw = document.createElement('td');
                tdFw.style.cssText = 'padding:8px 10px; font-size:12px; max-width:260px;';
                const fwMain = document.createElement('div');
                fwMain.style.cssText = 'font-family:monospace; font-weight:bold; color:' + (it.fwStatus === 'outdated' ? '#6d28d9' : '#334155') + ';';
                fwMain.textContent = it.fwNote;
                tdFw.appendChild(fwMain);
                if (it.resetRisk) {
                    const rDiv = document.createElement('div');
                    rDiv.style.cssText = 'font-size:11px; margin-top:2px; color:' + (it.resetRisk.willReset ? '#c2410c' : '#16a34a') + ';';
                    rDiv.textContent = it.resetRisk.willReset ? '⚠ При обновлении сбросит датчики (1.5.0+)' : '✔ Датчики сохранятся (<1.5.0)';
                    tdFw.appendChild(rDiv);
                }

                const tdProb = document.createElement('td');
                tdProb.style.cssText = 'padding:8px 10px; font-size:12px; color:#991c1c; max-width:280px;';
                tdProb.textContent = it.hwProblems.length ? it.hwProblems.join('; ') : '—';

                const tdArc = document.createElement('td');
                tdArc.style.cssText = 'padding:8px 10px; white-space:nowrap;';
                if (it.protocol === 'pulse_mining') {
                    const btnRec = document.createElement('button');
                    btnRec.type = 'button';
                    btnRec.textContent = 'Слепок из архива';
                    btnRec.title = 'Вытащить ID датчиков из истории сообщений Wialon за 14 дней';
                    btnRec.style.cssText = 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:4px 8px; font-size:11px;';
                    btnRec.onclick = async () => {
                        btnRec.disabled = true;
                        try {
                            const snap = await window.TPMSDiag.fwGuard.recoverSensorsFromWialonHistory(it.unit, currentCtx, 14);
                            activeSubTab = 'snapshots';
                            await refreshAll();
                            alert('Найден слепок из архива для «' + uName + '»: ' + snap.sensors.length + ' датчиков.');
                        } catch (err) {
                            alert(err.message);
                        } finally {
                            btnRec.disabled = false;
                        }
                    };
                    tdArc.appendChild(btnRec);
                } else {
                    tdArc.textContent = '—';
                }

                tr.appendChild(tdChk);
                tr.appendChild(tdName);
                tr.appendChild(tdStat);
                tr.appendChild(tdFw);
                tr.appendChild(tdProb);
                tr.appendChild(tdArc);
                tbody.appendChild(tr);
            });
        }

        table.appendChild(tbody);
        wrap.appendChild(table);
    }

    return { render: render, onDataUpdated: onDataUpdated, destroy: destroy };
})());
