(function () {
    const TABS = [
        { id: 'raw', label: 'Тест: Все параметры' },
        { id: 'live', label: 'Мониторинг СКДШ' },
        { id: 'diag', label: 'Диагностика' },
        { id: 'history', label: 'Анализ за период' },
        { id: 'charts', label: 'Графики' },
        { id: 'reports', label: 'Отчёты' },
        { id: 'commands', label: 'Команды' },
		{ id: 'units-meta', label: 'Карточки ТС' }
    ];

    const SERVICE_KEYS = new Set([
        'param32700', 'param32701', 'param32702', 'param32703',
        'hdop', 'gsm_rssi', 'gsm_status', 'sats', 'pwr_ext', 'pwr_int'
    ]);

    let activeTabId = 'raw';
    let loadedUnits = new Array();
    let unitStatesMap = new Map();
    let lastUpdateStr = '';
    let loadSeq = 0;

    function isServiceMessage(msg) {
        if (!msg || !msg.p || typeof msg.p !== 'object') return true;
        const keys = Object.keys(msg.p);
        if (keys.length === 0) return true;
        for (let i = 0; i < keys.length; i++) {
            const k = keys.at(i);
            if (!SERVICE_KEYS.has(k) && (/^param\d+$/.test(k) || /^(psi|sn|alarm)[0-9]_\d+$/.test(k))) return false;
        }
        return true;
    }

    function buildUnitState(unit, historyMsgs) {
        const lmsg = (unit && unit.lmsg) ? unit.lmsg : null;
        const lp = (lmsg && lmsg.p) ? lmsg.p : {};
        const state = {
            unitId: unit.id,
            lastTime: lmsg && lmsg.t ? lmsg.t : 0,
            workTime: 0,
            workParams: {},
            fwVersion: Object.prototype.hasOwnProperty.call(lp, 'param32700') ? String(Reflect.get(lp, 'param32700')) : '',
            loaderVersion: Object.prototype.hasOwnProperty.call(lp, 'param32701') ? String(Reflect.get(lp, 'param32701')) : '',
            updateProgress: Object.prototype.hasOwnProperty.call(lp, 'param32702') ? Number(Reflect.get(lp, 'param32702')) : null,
            cmdResponse: Object.prototype.hasOwnProperty.call(lp, 'param32703') ? String(Reflect.get(lp, 'param32703')) : '',
            cmdResponseTime: lmsg && lmsg.t ? lmsg.t : 0
        };

        if (lmsg && !isServiceMessage(lmsg)) {
            state.workTime = lmsg.t || 0;
            const lKeys = Object.keys(lp);
            for (let i = 0; i < lKeys.length; i++) {
                const lk = lKeys.at(i);
                if (!SERVICE_KEYS.has(lk)) state.workParams[lk] = Reflect.get(lp, lk);
            }
        }

        if (Array.isArray(historyMsgs) && historyMsgs.length > 0) {
            for (let i = historyMsgs.length - 1; i >= 0; i--) {
                const m = historyMsgs.at(i);
                if (!m || !m.p) continue;
                const mp = m.p;
                if (!state.fwVersion && Object.prototype.hasOwnProperty.call(mp, 'param32700')) state.fwVersion = String(Reflect.get(mp, 'param32700'));
                if (!state.loaderVersion && Object.prototype.hasOwnProperty.call(mp, 'param32701')) state.loaderVersion = String(Reflect.get(mp, 'param32701'));
                if (state.updateProgress === null && Object.prototype.hasOwnProperty.call(mp, 'param32702')) state.updateProgress = Number(Reflect.get(mp, 'param32702'));
                if (!state.cmdResponse && Object.prototype.hasOwnProperty.call(mp, 'param32703')) {
                    state.cmdResponse = String(Reflect.get(mp, 'param32703'));
                    state.cmdResponseTime = m.t || 0;
                }
                if (!isServiceMessage(m)) {
                    if (!state.workTime) state.workTime = m.t || 0;
                    const pKeys = Object.keys(mp);
                    for (let j = 0; j < pKeys.length; j++) {
                        const pk = pKeys.at(j);
                        if (!Object.prototype.hasOwnProperty.call(state.workParams, pk) && !SERVICE_KEYS.has(pk)) {
                            state.workParams[pk] = Reflect.get(mp, pk);
                        }
                    }
                }
            }
        }
        return state;
    }

    function getUnitState(unitOrId) {
        const id = (typeof unitOrId === 'object' && unitOrId !== null) ? unitOrId.id : Number(unitOrId);
        if (unitStatesMap.has(id)) return unitStatesMap.get(id);
        const unit = loadedUnits.find(u => u.id === id);
        if (!unit) return { unitId: id, lastTime: 0, workTime: 0, workParams: {}, fwVersion: '', loaderVersion: '', updateProgress: null, cmdResponse: '', cmdResponseTime: 0 };
        const st = buildUnitState(unit, null);
        unitStatesMap.set(id, st);
        return st;
    }

    function formatTime(unixSec) {
        if (!unixSec) return 'нет данных';
        const d = new Date(unixSec * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' +
               pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    }

    function getContext() {
        return {
            units: loadedUnits,
            lastUpdateStr: lastUpdateStr,
            auth: window.WialonAuth,
            formatTime: formatTime,
            isServiceMessage: isServiceMessage,
            getUnitState: getUnitState,
            refreshData: () => loadUnitsData(false)
        };
    }

    function setLoading(isLoading, text) {
        const ov = document.getElementById('loading-overlay'), tx = document.getElementById('loading-text');
        if (tx && text) tx.textContent = text;
        if (ov) ov.style.display = isLoading ? 'flex' : 'none';
    }

    function showBanner(msg, isError) {
        const b = document.getElementById('status-banner');
        if (!b) return;
        if (!msg) { b.style.display = 'none'; b.textContent = ''; return; }
        b.style.display = 'block'; b.textContent = msg; b.className = isError ? 'error' : 'info';
    }

    async function hydrateMissingUnitStates(mySeq, units) {
        for (let i = 0; i < units.length; i++) {
            if (mySeq !== loadSeq) return;
            const u = units.at(i), cur = getUnitState(u);
			const hasLayout = Object.keys(cur.workParams).some(k => /^param4[1-5]00$/.test(k));
            const hasWheels = Object.keys(cur.workParams).some(k => /^param[1-5][1-8][1-6]$/.test(k) || /^(psi|sn)[0-9]_\d+$/.test(k));
            if (hasLayout && hasWheels && cur.fwVersion) continue;
            const endT = (u.lmsg && u.lmsg.t) ? u.lmsg.t : Math.floor(Date.now() / 1000);
            try {
                const res = await window.WialonAuth.callApi('messages/load_last', {
                    itemId: u.id, lastTime: endT, lastCount: 60, flags: 0, flagsMask: 0, loadCount: 60
                });
                if (mySeq !== loadSeq) return;
                const msgs = (res && Array.isArray(res.messages)) ? res.messages : new Array();
                unitStatesMap.set(u.id, buildUnitState(u, msgs));
            } catch (e) {}
        }
        if (mySeq === loadSeq) {
            const mod = window.TPMSModules ? Reflect.get(window.TPMSModules, activeTabId) : null;
            if (mod && typeof mod.onDataUpdated === 'function') mod.onDataUpdated(getContext());
        }
    }
    async function loadUnitsData(isInitial) {
        const mySeq = ++loadSeq;
        const btnRefresh = document.getElementById('btn-refresh-data');
        if (btnRefresh) btnRefresh.disabled = true;
        if (isInitial) setLoading(true, 'Авторизация и загрузка объектов из Wialon...');
        showBanner('', false);

        try {
            const acc = window.WialonAuth.getActiveAccount();
            if (!acc) throw new Error('Не выбрана учётная запись Wialon.');

            const userInfo = await window.WialonAuth.login(acc);
            if (mySeq !== loadSeq) return;

            if (userInfo && userInfo.au && acc.name === acc.host) {
                window.WialonAuth.addOrUpdateAccount(userInfo.au, acc.host, acc.token);
                renderAccountSelector();
            }

            const hdrUser = document.getElementById('header-user-info');
            if (hdrUser) hdrUser.textContent = userInfo.au ? ('(' + userInfo.au + ')') : '';

            if (isInitial) setLoading(true, 'Загрузка списка техники, датчиков и последних сообщений...');

            const searchRes = await window.WialonAuth.callApi('core/search_items', {
                spec: { itemsType: 'avl_unit', propName: 'sys_name', propValueMask: '*', sortType: 'sys_name' },
             force: 1, flags: 1025 + 8 + 4096 + 1048576, from: 0, to: 0

            });
            if (mySeq !== loadSeq) return;

            loadedUnits = (searchRes && Array.isArray(searchRes.items)) ? searchRes.items : new Array();
            unitStatesMap.clear();
            loadedUnits.forEach(u => unitStatesMap.set(u.id, buildUnitState(u, null)));

            lastUpdateStr = formatTime(Math.floor(Date.now() / 1000));
            const metaEl = document.getElementById('data-meta-info');
            if (metaEl) metaEl.textContent = 'Объектов: ' + loadedUnits.length + ' (обновлено: ' + lastUpdateStr + ')';

            const mod = window.TPMSModules ? Reflect.get(window.TPMSModules, activeTabId) : null;
            if (mod && typeof mod.onDataUpdated === 'function') mod.onDataUpdated(getContext());
            else switchTab(activeTabId);

            hydrateMissingUnitStates(mySeq, loadedUnits);
        } catch (err) {
            if (mySeq === loadSeq) showBanner('Ошибка загрузки данных: ' + err.message, true);
        } finally {
            if (mySeq === loadSeq) { setLoading(false); if (btnRefresh) btnRefresh.disabled = false; }
        }
    }

    function renderTabsNav() {
        const nav = document.getElementById('tabs-nav');
        if (!nav) return;
        nav.innerHTML = '';
        TABS.forEach(t => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'tab-btn' + (t.id === activeTabId ? ' active' : '');
            btn.textContent = t.label;
            btn.onclick = () => switchTab(t.id);
            nav.appendChild(btn);
        });
    }

    function switchTab(tabId) {
        const prevMod = window.TPMSModules ? Reflect.get(window.TPMSModules, activeTabId) : null;
        if (prevMod && typeof prevMod.destroy === 'function') { try { prevMod.destroy(); } catch (e) {} }
        activeTabId = tabId;
        renderTabsNav();
        const container = document.getElementById('tab-content');
        if (!container) return;
        container.innerHTML = '';
        const nextMod = window.TPMSModules ? Reflect.get(window.TPMSModules, tabId) : null;
        if (nextMod && typeof nextMod.render === 'function') nextMod.render(container, getContext());
        else {
            const stub = document.createElement('div');
            stub.style.cssText = 'background:#fff; padding:24px; border-radius:6px; color:#555;';
            stub.textContent = 'Модуль вкладки "' + tabId + '" ещё не подключен.';
            container.appendChild(stub);
        }
    }

    function renderAccountSelector() {
        const sel = document.getElementById('account-select');
        const hostSpan = document.getElementById('active-host-label');
        if (!sel) return;
        const list = window.WialonAuth.getAccounts();
        const active = window.WialonAuth.getActiveAccount();
        sel.innerHTML = '';
        list.forEach(acc => {
            const opt = document.createElement('option');
            opt.value = acc.id;
            opt.textContent = acc.name + ' (' + acc.host + ')';
            if (active && acc.id === active.id) opt.selected = true;
            sel.appendChild(opt);
        });
        if (hostSpan && active) hostSpan.textContent = 'https://' + active.host;
    }

    function openAuthModal() {
        const modal = document.getElementById('auth-modal');
        const errEl = document.getElementById('auth-error');
        if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
        renderSavedAccountsInModal();
        if (modal) modal.style.display = 'flex';
    }

    function renderSavedAccountsInModal() {
        const wrap = document.getElementById('saved-accounts-list');
        if (!wrap) return;
        const list = window.WialonAuth.getAccounts();
        wrap.innerHTML = '';
        if (!list.length) {
            wrap.innerHTML = '<div style="font-size:13px; color:#777; margin-bottom:10px;">Нет сохранённых учётных записей.</div>';
            return;
        }
        const title = document.createElement('div');
        title.style.cssText = 'font-size:13px; font-weight:bold; margin-bottom:6px; color:#444;';
        title.textContent = 'Сохранённые серверы и пользователи:';
        wrap.appendChild(title);

        list.forEach(acc => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:6px 10px; border:1px solid #ddd; border-radius:4px; margin-bottom:6px; font-size:13px;';
            const info = document.createElement('span');
            info.textContent = acc.name + ' — ' + acc.host;
            const btns = document.createElement('div');
            btns.style.cssText = 'display:flex; gap:6px;';
            const btnUse = document.createElement('button');
            btnUse.type = 'button'; btnUse.textContent = 'Выбрать'; btnUse.style.cssText = 'padding:3px 10px; font-size:12px;';
            btnUse.onclick = () => { window.WialonAuth.setActiveAccountId(acc.id); renderAccountSelector(); document.getElementById('auth-modal').style.display = 'none'; loadUnitsData(true); };
            const btnDel = document.createElement('button');
            btnDel.type = 'button'; btnDel.textContent = 'Удалить'; btnDel.style.cssText = 'padding:3px 8px; font-size:12px; background:#d9534f;';
            btnDel.onclick = () => { window.WialonAuth.removeAccount(acc.id); renderAccountSelector(); renderSavedAccountsInModal(); };
            btns.appendChild(btnUse); btns.appendChild(btnDel); row.appendChild(info); row.appendChild(btns); wrap.appendChild(row);
        });
    }

    function bindUiEvents() {
        const sel = document.getElementById('account-select');
        if (sel) sel.onchange = () => { window.WialonAuth.setActiveAccountId(sel.value); renderAccountSelector(); loadUnitsData(true); };
        const btnSwitch = document.getElementById('btn-switch-account');
        if (btnSwitch) btnSwitch.onclick = openAuthModal;
        const btnRefresh = document.getElementById('btn-refresh-data');
        if (btnRefresh) btnRefresh.onclick = () => loadUnitsData(false);
        const btnCancel = document.getElementById('btn-cancel-auth');
        if (btnCancel) btnCancel.onclick = () => { if (window.WialonAuth.getAccounts().length > 0) document.getElementById('auth-modal').style.display = 'none'; };

        const btnSave = document.getElementById('btn-save-auth');
        if (btnSave) {
            btnSave.onclick = async () => {
                const name = document.getElementById('inp-acc-name').value;
                const host = document.getElementById('inp-wialon-host').value;
                const token = document.getElementById('inp-wialon-token').value;
                const errEl = document.getElementById('auth-error');
                btnSave.disabled = true; errEl.style.display = 'none';
                try {
                    const acc = window.WialonAuth.addOrUpdateAccount(name, host, token);
                    const info = await window.WialonAuth.login(acc);
                    if (info && info.au && !name.trim()) window.WialonAuth.addOrUpdateAccount(info.au, host, token);
                    renderAccountSelector();
                    document.getElementById('auth-modal').style.display = 'none';
                    loadUnitsData(true);
                } catch (e) {
                    errEl.textContent = e.message; errEl.style.display = 'block';
                } finally { btnSave.disabled = false; }
            };
        }
    }

    window.addEventListener('DOMContentLoaded', () => {
        renderTabsNav();
        bindUiEvents();
        renderAccountSelector();
        if (!window.WialonAuth.getActiveAccount()) openAuthModal();
        else loadUnitsData(true);
    });
})();
