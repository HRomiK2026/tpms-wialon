window.TPMSTabEnhancer = Object.freeze((function () {
    const SESSION_PREFIX = 'tpms_enhancer_form_v1_';
    const SORT_STORAGE_KEY = 'tpms_live_conn_sort_v1';
    let lastCtx = null;
    let isRestoring = false;
    let observer = null;
    let connStatusMap = new Map();
    let lastConnFetchMs = 0;

    function getSortMode() {
        try {
            return localStorage.getItem(SORT_STORAGE_KEY) || 'default';
        } catch (e) {
            return 'default';
        }
    }

    function setSortMode(val) {
        try {
            localStorage.setItem(SORT_STORAGE_KEY, String(val || 'default'));
        } catch (e) {}
    }

    function getActiveTabId() {
        const activeBtn = document.querySelector('#tabs-nav .tab-btn.active');
        if (!activeBtn) return 'default';
        return String(activeBtn.dataset.tab || activeBtn.textContent || 'default').trim();
    }

    function isTrackableControl(el) {
        if (!el || el.disabled) return false;
        if (el.id === 'tpms-live-sort-select') return false;
        if (el.closest('#usm-modal-card') || el.closest('#auth-modal') || el.closest('#wcm-modal-card')) return false;
        const tag = el.tagName;
        if (tag === 'SELECT' || tag === 'TEXTAREA') return true;
        if (tag === 'INPUT') {
            const tp = (el.type || 'text').toLowerCase();
            return tp !== 'file' && tp !== 'button' && tp !== 'submit' && tp !== 'reset' && tp !== 'hidden';
        }
        return false;
    }

    function getControlKey(el, idx) {
        if (el.id) return 'id:' + el.id;
        const lbl = el.closest('label');
        if (lbl) {
            const txt = (lbl.textContent || '').trim().slice(0, 40);
            if (txt) return 'lbl:' + txt;
        }
        if (el.placeholder) return 'ph:' + el.placeholder.slice(0, 40);
        return 'idx:' + el.tagName + '_' + (el.type || '') + '_' + idx;
    }

    function saveCurrentTabControls(tabId) {
        if (isRestoring) return;
        const root = document.getElementById('tab-content');
        if (!root) return;
        const ctrls = Array.from(root.querySelectorAll('input, select, textarea')).filter(isTrackableControl);
        if (!ctrls.length) return;

        const snapshot = {};
        ctrls.forEach((el, idx) => {
            const key = getControlKey(el, idx);
            if (el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) {
                Reflect.set(snapshot, key, { kind: 'check', val: Boolean(el.checked) });
            } else {
                Reflect.set(snapshot, key, { kind: 'value', val: String(el.value || '') });
            }
        });

        try {
            sessionStorage.setItem(SESSION_PREFIX + tabId, JSON.stringify(snapshot));
        } catch (e) {}
    }

    function restoreTabControls(tabId) {
        const root = document.getElementById('tab-content');
        if (!root) return;
        let raw = null;
        try {
            raw = sessionStorage.getItem(SESSION_PREFIX + tabId);
        } catch (e) {}
        if (!raw) return;

        let snapshot = null;
        try {
            snapshot = JSON.parse(raw);
        } catch (e) {}
        if (!snapshot || typeof snapshot !== 'object') return;

        const ctrls = Array.from(root.querySelectorAll('input, select, textarea')).filter(isTrackableControl);
        isRestoring = true;
        let changedCount = 0;

        ctrls.forEach((el, idx) => {
            const key = getControlKey(el, idx);
            if (!Object.prototype.hasOwnProperty.call(snapshot, key)) return;
            const rec = Reflect.get(snapshot, key);
            if (!rec) return;

            if (rec.kind === 'check' && el.tagName === 'INPUT') {
                const targetChk = Boolean(rec.val);
                if (el.checked !== targetChk) {
                    el.checked = targetChk;
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                    changedCount++;
                }
            } else if (rec.kind === 'value') {
                const targetVal = String(rec.val || '');
                if (el.value !== targetVal) {
                    const isSel = (el.tagName === 'SELECT');
                    const hasOpt = !isSel || Array.from(el.options).some(o => o.value === targetVal);
                    if (hasOpt) {
                        el.value = targetVal;
                        el.dispatchEvent(new Event(isSel ? 'change' : 'input', { bubbles: true }));
                        changedCount++;
                    }
                }
            }
        });

        setTimeout(() => { isRestoring = false; }, 50);
        return changedCount;
    }

    function resetCurrentTabDefaults(tabId) {
        try {
            sessionStorage.removeItem(SESSION_PREFIX + tabId);
            localStorage.removeItem(SORT_STORAGE_KEY);
        } catch (e) {}
        Object.keys(localStorage).forEach(k => {
            if (k.indexOf('tpms_live_') === 0 || k.indexOf('tpms_diag_') === 0) {
                localStorage.removeItem(k);
            }
        });
        if (window.TPMSTabState) {
            window.TPMSTabState.reset(tabId, {});
        }
        const activeBtn = document.querySelector('#tabs-nav .tab-btn.active');
        if (activeBtn) {
            activeBtn.click();
        } else if (lastCtx && typeof lastCtx.refreshData === 'function') {
            lastCtx.refreshData();
        }
    }
    function injectToolbarControls(root, tabId) {
        if (!root) return;
        let bar = root.querySelector('#tpms-enhancer-toolbar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'tpms-enhancer-toolbar';
            bar.style.cssText = 'display:flex; justify-content:flex-end; align-items:center; gap:10px; margin-bottom:8px; flex-wrap:wrap;';

            const sortWrap = document.createElement('div');
            sortWrap.id = 'tpms-live-sort-wrap';
            sortWrap.style.cssText = 'display:none; align-items:center; gap:6px; font-size:12px; color:#334155;';

            const sortLbl = document.createElement('span');
            sortLbl.style.fontWeight = 'bold';
            sortLbl.textContent = 'Сортировка:';

            const selSort = document.createElement('select');
            selSort.id = 'tpms-live-sort-select';
            selSort.style.cssText = 'padding:4px 8px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px; background:#fff; color:#1e293b; cursor:pointer;';
            new Array(
                { v: 'default', t: 'По умолчанию' },
                { v: 'online_first', t: '🟢 Сначала на связи (статус → имя)' },
                { v: 'offline_first', t: '⚪ Сначала не на связи (статус → имя)' }
            ).forEach(opt => {
                const o = document.createElement('option');
                o.value = opt.v;
                o.textContent = opt.t;
                selSort.appendChild(o);
            });
            selSort.value = getSortMode();
            selSort.onchange = () => {
                setSortMode(selSort.value);
                if (selSort.value === 'default') {
                    const activeBtn = document.querySelector('#tabs-nav .tab-btn.active');
                    if (activeBtn) activeBtn.click();
                } else {
                    applyLiveDomSort(root);
                }
            };

            sortWrap.appendChild(sortLbl);
            sortWrap.appendChild(selSort);

            const btnReset = document.createElement('button');
            btnReset.type = 'button';
            btnReset.textContent = '↺ Сбросить настройки вкладки по умолчанию';
            btnReset.title = 'Вернуть фильтры, поиск и настройки текущей вкладки к исходным значениям';
            btnReset.style.cssText = 'background:#fff; color:#475569; border:1px solid #cbd5e1; padding:4px 10px; font-size:12px; border-radius:4px; cursor:pointer;';
            btnReset.onclick = () => resetCurrentTabDefaults(tabId);

            bar.appendChild(sortWrap);
            bar.appendChild(btnReset);
            root.insertBefore(bar, root.firstChild);
        }

        const sortWrapEl = document.getElementById('tpms-live-sort-wrap');
        const selSortEl = document.getElementById('tpms-live-sort-select');
        const isLiveTab = Boolean(root.querySelector('#live-view-container'));
        if (sortWrapEl) sortWrapEl.style.display = isLiveTab ? 'inline-flex' : 'none';
        if (selSortEl) selSortEl.value = getSortMode();
    }

    function paintConnDot(dotEl, unitId) {
        if (!dotEl) return;
        const st = connStatusMap.get(Number(unitId));
        if (st && st.online) {
            dotEl.textContent = '🟢';
            dotEl.title = 'На связи (TCP активен — отправка команд доступна)';
        } else {
            dotEl.textContent = '⚪';
            dotEl.title = 'Не на связи (нет активного TCP-соединения с Wialon)';
        }
    }

    function syncLiveStatusBadges(root) {
        if (!root) return;
        root.querySelectorAll('#live-view-container table tbody tr').forEach(tr => {
            const uId = Number(tr.dataset.tpmsUnitId || 0);
            if (!uId) return;
            const tds = tr.querySelectorAll('td');
            if (tds.length < 2) return;
            const statusTd = tds.item(1);
            const badge = statusTd.querySelector('span, div') || statusTd;
            const txt = (badge.textContent || '').trim();
            const st = connStatusMap.get(uId);
            const isOnline = Boolean(st && st.online);

            if (isOnline && txt === 'Оффлайн') {
                badge.textContent = 'Нет данных СКДШ';
                badge.title = 'Трекер на связи по TCP, но свежих пакетов от системы СКДШ нет';
                badge.style.background = '#e0f2fe';
                badge.style.color = '#0369a1';
                badge.style.borderColor = '#7dd3fc';
            } else if (!isOnline && txt === 'Нет данных СКДШ') {
                badge.textContent = 'Оффлайн';
                badge.title = '';
                badge.style.background = '#f1f5f9';
                badge.style.color = '#64748b';
                badge.style.borderColor = '#cbd5e1';
            }
        });
    }

    function compareUnitItems(a, b, mode) {
        const stA = connStatusMap.get(Number(a.unitId));
        const stB = connStatusMap.get(Number(b.unitId));
        const onA = (stA && stA.online) ? 1 : 0;
        const onB = (stB && stB.online) ? 1 : 0;

        if (onA !== onB) {
            return (mode === 'online_first') ? (onB - onA) : (onA - onB);
        }
        return a.unitName.localeCompare(b.unitName, 'ru', { numeric: true, sensitivity: 'base' });
    }

    function applyLiveDomSort(root) {
        if (!root) return;
        const mode = getSortMode();
        if (mode === 'default') return;

        const tbody = root.querySelector('#live-view-container table tbody');
        if (tbody) {
            const rows = Array.from(tbody.querySelectorAll('tr')).map(tr => {
                const uId = Number(tr.dataset.tpmsUnitId || 0);
                const uName = tr.dataset.tpmsUnitName || (tr.textContent || '').trim();
                return { el: tr, unitId: uId, unitName: uName };
            });
            if (rows.length > 1) {
                rows.sort((a, b) => compareUnitItems(a, b, mode));
                rows.forEach(item => tbody.appendChild(item.el));
            }
        }

        const gridWrap = root.querySelector('#live-view-container > div');
        if (gridWrap && !gridWrap.querySelector('table')) {
            const cards = Array.from(gridWrap.children).filter(el => el && el.dataset && el.dataset.tpmsUnitId).map(card => {
                return {
                    el: card,
                    unitId: Number(card.dataset.tpmsUnitId || 0),
                    unitName: card.dataset.tpmsUnitName || ''
                };
            });
            if (cards.length > 1) {
                cards.sort((a, b) => compareUnitItems(a, b, mode));
                cards.forEach(item => gridWrap.appendChild(item.el));
            }
        }
    }

    function refreshAllConnDots() {
        document.querySelectorAll('.tpms-unit-conn-dot').forEach(el => {
            const uId = Number(el.dataset.unitId || 0);
            if (uId > 0) paintConnDot(el, uId);
        });
        const root = document.getElementById('tab-content');
        if (root) {
            syncLiveStatusBadges(root);
            applyLiveDomSort(root);
        }
    }

    async function syncConnStatusesFromWialon(force) {
        if (!lastCtx || !lastCtx.auth) return;
        if (!window.WialonTransport || typeof window.WialonTransport.fetchAllUnitsConnStatus !== 'function') return;
        const now = Date.now();
        if (!force && (now - lastConnFetchMs) < 12000) return;
        lastConnFetchMs = now;
        const nextMap = await window.WialonTransport.fetchAllUnitsConnStatus(lastCtx.auth);
        if (nextMap && nextMap.size > 0) {
            connStatusMap = nextMap;
            refreshAllConnDots();
        }
    }

    function buildUnitControlsDom(targetEl, unit, rawName, centered) {
        targetEl.innerHTML = '';
        const wrap = document.createElement('span');
        wrap.style.cssText = 'display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;' + (centered ? ' justify-content:center;' : '');

        const connDot = document.createElement('span');
        connDot.className = 'tpms-unit-conn-dot';
        connDot.dataset.unitId = String(unit.id);
        connDot.style.cssText = 'font-size:11px; line-height:1; cursor:help; user-select:none;';
        paintConnDot(connDot, unit.id);

        const nameLink = document.createElement('span');
        nameLink.textContent = rawName;
        nameLink.style.cssText = 'color:#0052a3; text-decoration:underline; cursor:pointer; font-weight:bold;';
        nameLink.title = 'Открыть графики давления и температуры по всем колёсам ' + rawName;
        nameLink.onclick = (ev) => {
            ev.stopPropagation();
            if (window.TPMSWidgets && window.TPMSWidgets.chartModal) {
                if (typeof window.TPMSWidgets.chartModal.openUnit === 'function') {
                    window.TPMSWidgets.chartModal.openUnit(unit, lastCtx);
                } else {
                    window.TPMSWidgets.chartModal.open({ unit: unit, unitId: unit.id, unitName: rawName, ctx: lastCtx });
                }
            }
        };

        const gearBtn = document.createElement('button');
        gearBtn.type = 'button';
        gearBtn.textContent = '⚙';
        gearBtn.title = 'Настройки оборудования и Wialon для ' + rawName;
        gearBtn.style.cssText = 'background:#f1f5f9; color:#334155; border:1px solid #cbd5e1; border-radius:4px; padding:1px 6px; font-size:17px; line-height:1.15; cursor:pointer;';
        gearBtn.onmouseenter = () => { gearBtn.style.background = '#e2e8f0'; gearBtn.style.color = '#0f172a'; };
        gearBtn.onmouseleave = () => { gearBtn.style.background = '#f1f5f9'; gearBtn.style.color = '#334155'; };
        gearBtn.onclick = (ev) => {
            ev.stopPropagation();
            if (window.TPMSUnitSettings && window.TPMSUnitSettings.modal) {
                window.TPMSUnitSettings.modal.open(unit, lastCtx, 'hw');
            }
        };

        wrap.appendChild(connDot);
wrap.appendChild(nameLink);
wrap.appendChild(gearBtn);
targetEl.appendChild(wrap);
}
function bindLiveUnitSettingsLinks(root) {
if (!root || !lastCtx || !Array.isArray(lastCtx.units)) return;
const unitByName = new Map();
lastCtx.units.forEach(u => {
if (!u) return;
const nm = String(u.nm || ('ID ' + u.id)).trim();
if (nm) unitByName.set(nm, u);
});
if (!unitByName.size) return;
let addedNew = false;
root.querySelectorAll('#live-view-container table tbody tr').forEach(tr => {
const td = tr.querySelector('td');
if (!td || td.dataset.usmBound === '1') return;
const rawName = (td.textContent || '').trim();
const unit = unitByName.get(rawName);
if (!unit) return;
td.dataset.usmBound = '1';
tr.dataset.tpmsUnitId = String(unit.id);
tr.dataset.tpmsUnitName = rawName;
buildUnitControlsDom(td, unit, rawName, false);
addedNew = true;
});
root.querySelectorAll('#live-view-container > div > div').forEach(card => {
const headDiv = card.firstElementChild;
if (!headDiv || headDiv.dataset.usmBound === '1') return;
const titleEl = headDiv.firstElementChild || headDiv;
const rawName = (titleEl.textContent || '').trim();
const unit = unitByName.get(rawName);
if (!unit) return;
headDiv.dataset.usmBound = '1';
card.dataset.tpmsUnitId = String(unit.id);
card.dataset.tpmsUnitName = rawName;
buildUnitControlsDom(titleEl, unit, rawName, true);
addedNew = true;
});
syncLiveStatusBadges(root);
if (addedNew) {
applyLiveDomSort(root);
syncConnStatusesFromWialon(false);
}
}
function hookModulesContext() {
if (!window.TPMSModules) return;
Object.keys(window.TPMSModules).forEach(modKey => {
const mod = Reflect.get(window.TPMSModules, modKey);
if (!mod || mod.__ctxHooked) return;
const origRender = mod.render;
const origUpdate = mod.onDataUpdated;
const patched = {
render: function (c, ctx) {
if (ctx) lastCtx = ctx;
const res = origRender ? origRender.apply(this, arguments) : undefined;
syncConnStatusesFromWialon(true);
setTimeout(() => onTabDomChanged(true), 20);
return res;
},
onDataUpdated: function (ctx) {
if (ctx) lastCtx = ctx;
const res = origUpdate ? origUpdate.apply(this, arguments) : undefined;
syncConnStatusesFromWialon(true);
setTimeout(() => onTabDomChanged(false), 20);
return res;
},
destroy: mod.destroy,
__ctxHooked: true
};
Reflect.set(window.TPMSModules, modKey, Object.freeze(patched));
});
}
function onTabDomChanged(shouldRestore) {
const root = document.getElementById('tab-content');
if (!root) return;
const tabId = getActiveTabId();
injectToolbarControls(root, tabId);
if (shouldRestore) {
restoreTabControls(tabId);
}
bindLiveUnitSettingsLinks(root);
}
function init() {
hookModulesContext();
const root = document.getElementById('tab-content');
if (!root) return;
root.addEventListener('input', () => saveCurrentTabControls(getActiveTabId()), true);
root.addEventListener('change', () => saveCurrentTabControls(getActiveTabId()), true);
observer = new MutationObserver(() => {
hookModulesContext();
onTabDomChanged(false);
});
observer.observe(root, { childList: true, subtree: true });
onTabDomChanged(true);
}
if (document.readyState === 'loading') {
document.addEventListener('DOMContentLoaded', init);
} else {
init();
}
return { resetCurrentTabDefaults: resetCurrentTabDefaults };
})());