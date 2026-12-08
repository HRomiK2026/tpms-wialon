window.TPMSModules = window.TPMSModules || {};

window.TPMSModules.raw = Object.freeze((function () {
    let rootContainer = null;
    let currentCtx = null;

    function destroy() { rootContainer = null; }
    function render(container, ctx) { rootContainer = container; currentCtx = ctx; buildLayout(); renderTable(); }
    function onDataUpdated(ctx) { currentCtx = ctx; if (rootContainer) renderTable(); }

    function evalSensorFormula(expr, params) {
        if (!expr) return null;
        const clean = expr.trim();
        if (Object.prototype.hasOwnProperty.call(params, clean)) return Reflect.get(params, clean);
        try {
            const withoutConst = clean.replace(/\bconst([+-]?\d+(?:\.\d+)?)\b/gi, '$1');
            let replaced = withoutConst.replace(/[a-zA-Z_][a-zA-Z0-9_]*/g, (token) => {
                if (Object.prototype.hasOwnProperty.call(params, token)) {
                    const v = Number(Reflect.get(params, token));
                    return Number.isFinite(v) ? String(v) : 'NaN';
                }
                return 'NaN';
            });
            if (/[^0-9+\-*/().\sNaN]/.test(replaced) || replaced.includes('NaN')) return null;
            const val = Function('"use strict"; return (' + replaced + ');')();
            if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val * 100) / 100;
        } catch (e) {}
        return null;
    }
    function buildLayout() {
        if (!rootContainer) return;
        rootContainer.innerHTML = '';
        const panel = document.createElement('div');
        panel.style.cssText = 'background:#fff; padding:16px 20px; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08);';
        const topBar = document.createElement('div');
        topBar.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:15px;';
        const title = document.createElement('h3');
        title.style.cssText = 'margin:0; font-size:16px; color:#222;';
        title.textContent = 'Тестовая таблица: Оборудование, датчики и параметры последнего сообщения';
        const controls = document.createElement('div');
        controls.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap;';

        const searchInput = document.createElement('input');
        searchInput.id = 'raw-tab-search'; searchInput.type = 'text';
        searchInput.placeholder = 'Поиск по объекту, трекеру, параметру...';
        searchInput.style.cssText = 'padding:6px 10px; border:1px solid #ccc; border-radius:4px; font-size:13px; width:230px;';
        searchInput.oninput = () => renderTable();

        const hwFilter = document.createElement('select');
        hwFilter.id = 'raw-tab-hw-filter';
        hwFilter.style.cssText = 'padding:6px 10px; border:1px solid #ccc; border-radius:4px; font-size:13px; background:#fff;';
        const fAll = document.createElement('option'); fAll.value = 'all'; fAll.textContent = 'Всё оборудование';
        const fTpms = document.createElement('option'); fTpms.value = 'tpms'; fTpms.textContent = 'Все с СКДШ (PulseMining + PP)';
        const fPulse = document.createElement('option'); fPulse.value = 'pulse_direct'; fPulse.textContent = 'Только PulseMining (прямые)';
        const fPp = document.createElement('option'); fPp.value = 'pp_tracker'; fPp.textContent = 'Только PressurePro (через трекер)';
        const fGal = document.createElement('option'); fGal.value = 'galileo'; fGal.textContent = 'Только Galileosky (пауза)';
        hwFilter.appendChild(fAll); hwFilter.appendChild(fTpms); hwFilter.appendChild(fPulse); hwFilter.appendChild(fPp); hwFilter.appendChild(fGal);
        hwFilter.onchange = () => renderTable();

        const modeSelect = document.createElement('select');
        modeSelect.id = 'raw-tab-mode';
        modeSelect.style.cssText = 'padding:6px 10px; border:1px solid #ccc; border-radius:4px; font-size:13px; background:#fff;';
        const o1 = document.createElement('option'); o1.value = 'both'; o1.textContent = 'Датчики + Сырые параметры';
        const o2 = document.createElement('option'); o2.value = 'sens'; o2.textContent = 'Только датчики Wialon';
        const o3 = document.createElement('option'); o3.value = 'raw'; o3.textContent = 'Только сырые параметры';
        modeSelect.appendChild(o1); modeSelect.appendChild(o2); modeSelect.appendChild(o3);
        modeSelect.onchange = () => renderTable();

        controls.appendChild(searchInput); controls.appendChild(hwFilter); controls.appendChild(modeSelect);
        topBar.appendChild(title); topBar.appendChild(controls);
        const tableWrap = document.createElement('div');
        tableWrap.id = 'raw-tab-table-wrap';
        tableWrap.style.cssText = 'overflow-x:auto; max-height:68vh; border:1px solid #e0e0e0; border-radius:4px;';
        panel.appendChild(topBar); panel.appendChild(tableWrap);
        rootContainer.appendChild(panel);
    }
    function extractUnitRows(unit, mode) {
        const lastMsg = unit.lmsg || {};
        const params = lastMsg.p || {};
        const sensList = Object.values(unit.sens || {});
        const sensItems = new Array();
        sensList.forEach(s => {
            const pKey = (s.p || '').trim();
            const calcVal = evalSensorFormula(pKey, params);
            let valText = '—';
            if (calcVal !== null) valText = String(calcVal);
            else if (pKey) valText = 'нет в lmsg (' + pKey + ')';
            sensItems.push({ label: s.n + (pKey ? ' [' + pKey + ']' : ''), val: valText, isSensor: true });
        });
        const rawItems = new Array();
        Object.keys(params).sort().forEach(k => {
            rawItems.push({ label: k, val: String(Reflect.get(params, k)), isSensor: false });
        });
        if (mode === 'sens') return sensItems;
        if (mode === 'raw') return rawItems;
        return sensItems.concat(rawItems);
    }
    function renderTable() {
        const wrap = document.getElementById('raw-tab-table-wrap');
        if (!wrap || !currentCtx) return;
        const query = (document.getElementById('raw-tab-search')?.value || '').trim().toLowerCase();
        const hwFilt = document.getElementById('raw-tab-hw-filter')?.value || 'all';
        const mode = document.getElementById('raw-tab-mode')?.value || 'both';
        const units = currentCtx.units || new Array();
        wrap.innerHTML = '';
        const table = document.createElement('table');
        table.style.cssText = 'width:100%; border-collapse:collapse; font-size:13px; text-align:left;';
        const thead = document.createElement('thead');
        thead.style.cssText = 'background:#f0f4f8; position:sticky; top:0; z-index:2;';
        const trHead = document.createElement('tr');
        ['№', 'Объект', 'Конфигурация СКДШ', 'Последнее сообщение', 'Датчики и параметры последнего сообщения'].forEach(hText => {
            const th = document.createElement('th');
            th.style.cssText = 'padding:10px 12px; border-bottom:2px solid #d0d7de; white-space:nowrap;';
            th.textContent = hText; trHead.appendChild(th);
        });
        thead.appendChild(trHead); table.appendChild(thead);
        const tbody = document.createElement('tbody');
        let shownCount = 0;
        units.forEach(u => {
            const name = u.nm || ('ID ' + u.id);
            const eq = currentCtx.detectEquipment ? currentCtx.detectEquipment(u) : { badge: '—', systemType: 'other' };
            if (hwFilt === 'tpms' && eq.systemType !== 'pulse_direct' && eq.systemType !== 'pp_tracker') return;
            if (hwFilt === 'pulse_direct' && eq.systemType !== 'pulse_direct') return;
            if (hwFilt === 'pp_tracker' && eq.systemType !== 'pp_tracker') return;
            if (hwFilt === 'galileo' && eq.systemType !== 'galileo') return;

            const msgTime = u.lmsg ? u.lmsg.t : 0;
            const ageMin = msgTime ? Math.floor((Date.now() / 1000 - msgTime) / 60) : 999999;
            const items = extractUnitRows(u, mode);
            if (query) {
                const matchName = name.toLowerCase().includes(query);
                const matchHw = eq.badge.toLowerCase().includes(query);
                const matchParam = items.some(it => it.label.toLowerCase().includes(query) || it.val.toLowerCase().includes(query));
                if (!matchName && !matchHw && !matchParam) return;
            }
            shownCount++;
            const tr = document.createElement('tr');
            tr.style.cssText = 'border-bottom:1px solid #eaecef; vertical-align:top;' + (shownCount % 2 === 0 ? ' background:#fafbfc;' : '');
            const tdNum = document.createElement('td'); tdNum.style.cssText = 'padding:8px 12px; color:#666; width:40px;'; tdNum.textContent = String(shownCount);
            const tdName = document.createElement('td'); tdName.style.cssText = 'padding:8px 12px; font-weight:bold; min-width:160px;'; tdName.textContent = name;
            const tdHw = document.createElement('td'); tdHw.style.cssText = 'padding:8px 12px; min-width:190px;';
            const hwBadge = document.createElement('span');
            const isTpms = eq.systemType === 'pulse_direct' || eq.systemType === 'pp_tracker';
            hwBadge.style.cssText = isTpms
                ? 'background:#e6f0ff; border:1px solid #b8d4ff; color:#004085; padding:3px 8px; border-radius:4px; font-size:12px; font-weight:bold;'
                : 'background:#f1f3f5; border:1px solid #dee2e6; color:#555; padding:3px 8px; border-radius:4px; font-size:12px;';
            hwBadge.textContent = eq.badge; tdHw.appendChild(hwBadge);
            const tdTime = document.createElement('td'); tdTime.style.cssText = 'padding:8px 12px; white-space:nowrap; min-width:150px;';
            tdTime.textContent = currentCtx.formatTime(msgTime);
            tdTime.style.color = !msgTime ? '#999' : (ageMin > 60 ? '#d9534f' : '#28a745');
            const tdData = document.createElement('td'); tdData.style.cssText = 'padding:8px 12px;';
            if (!items.length) {
                const emptySpan = document.createElement('span'); emptySpan.style.color = '#999'; emptySpan.textContent = 'Нет данных'; tdData.appendChild(emptySpan);
            } else {
                const badgesWrap = document.createElement('div'); badgesWrap.style.cssText = 'display:flex; flex-wrap:wrap; gap:6px;';
                items.forEach(it => {
                    const badge = document.createElement('span');
                    badge.style.cssText = it.isSensor
                        ? 'background:#e6f4ea; border:1px solid #b7dfbe; color:#1e4620; padding:3px 7px; border-radius:4px; font-size:12px;'
                        : 'background:#f1f3f5; border:1px solid #dee2e6; color:#333; padding:3px 7px; border-radius:4px; font-family:monospace; font-size:12px;';
                    badge.textContent = it.label + ': ' + it.val; badgesWrap.appendChild(badge);
                });
                tdData.appendChild(badgesWrap);
            }
            tr.appendChild(tdNum); tr.appendChild(tdName); tr.appendChild(tdHw); tr.appendChild(tdTime); tr.appendChild(tdData);
            tbody.appendChild(tr);
        });
        if (shownCount === 0) {
            const trEmpty = document.createElement('tr'); const tdEmpty = document.createElement('td');
            tdEmpty.colSpan = 5; tdEmpty.style.cssText = 'padding:20px; text-align:center; color:#666;';
            tdEmpty.textContent = 'Объекты по заданному фильтру не найдены.'; trEmpty.appendChild(tdEmpty); tbody.appendChild(trEmpty);
        }
        table.appendChild(tbody); wrap.appendChild(table);
    }

    return { render: render, onDataUpdated: onDataUpdated, destroy: destroy };
})());
