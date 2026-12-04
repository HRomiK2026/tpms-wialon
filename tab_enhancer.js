window.TPMSTabEnhancer = Object.freeze((function () {
    const SESSION_PREFIX = 'tpms_enhancer_form_v1_';
    let lastCtx = null;
    let isRestoring = false;
    let observer = null;

    function getActiveTabId() {
        const activeBtn = document.querySelector('#tabs-nav .tab-btn.active');
        if (!activeBtn) return 'default';
        return String(activeBtn.dataset.tab || activeBtn.textContent || 'default').trim();
    }

    function isTrackableControl(el) {
        if (!el || el.disabled) return false;
        if (el.closest('#usm-modal-card') || el.closest('#auth-modal')) return false;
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

    function injectToolbarResetButton(root, tabId) {
        if (!root || root.querySelector('#tpms-enhancer-toolbar')) return;
        const bar = document.createElement('div');
        bar.id = 'tpms-enhancer-toolbar';
        bar.style.cssText = 'display:flex; justify-content:flex-end; align-items:center; gap:8px; margin-bottom:8px;';

        const btnReset = document.createElement('button');
        btnReset.type = 'button';
        btnReset.textContent = '↺ Сбросить настройки вкладки по умолчанию';
        btnReset.title = 'Вернуть фильтры, поиск и настройки текущей вкладки к исходным значениям';
        btnReset.style.cssText = 'background:#fff; color:#475569; border:1px solid #cbd5e1; padding:4px 10px; font-size:12px; border-radius:4px; cursor:pointer;';
        btnReset.onclick = () => resetCurrentTabDefaults(tabId);

        bar.appendChild(btnReset);
        root.insertBefore(bar, root.firstChild);
    }

    function bindLiveUnitSettingsLinks(root) {
        if (!root || !lastCtx || !Array.isArray(lastCtx.units)) return;
        if (!window.TPMSUnitSettings || !window.TPMSUnitSettings.modal) return;

        const unitByName = new Map();
        lastCtx.units.forEach(u => {
            if (!u) return;
            const nm = String(u.nm || ('ID ' + u.id)).trim();
            if (nm) unitByName.set(nm, u);
        });
        if (!unitByName.size) return;

        // 1. Табличный режим: первая ячейка строки таблицы с именем ТС
        root.querySelectorAll('#live-view-container table tbody tr').forEach(tr => {
            const td = tr.querySelector('td');
            if (!td || td.dataset.usmBound === '1') return;
            const rawName = (td.textContent || '').trim();
            const unit = unitByName.get(rawName);
            if (!unit) return;

            td.dataset.usmBound = '1';
            td.style.cursor = 'pointer';
            td.title = 'Открыть настройки оборудования и Wialon для ' + rawName;
            td.innerHTML = '<span style="color:#0052a3; text-decoration:underline;">' + rawName + '</span> <span style="font-size:11px; color:#64748b;">⚙</span>';
            td.onclick = () => window.TPMSUnitSettings.modal.open(unit, lastCtx, 'hw');
        });

        // 2. Режим плитки: заголовок карточки ТС
        root.querySelectorAll('#live-view-container > div > div').forEach(card => {
            const headDiv = card.firstElementChild;
            if (!headDiv || headDiv.dataset.usmBound === '1') return;
            const titleEl = headDiv.firstElementChild || headDiv;
            const rawName = (titleEl.textContent || '').trim();
            const unit = unitByName.get(rawName);
            if (!unit) return;

            headDiv.dataset.usmBound = '1';
            titleEl.style.cursor = 'pointer';
            titleEl.title = 'Открыть настройки оборудования и Wialon для ' + rawName;
            titleEl.innerHTML = '<span style="color:#0052a3; text-decoration:underline;">' + rawName + '</span> <span style="font-size:11px; color:#64748b;">⚙</span>';
            titleEl.onclick = () => window.TPMSUnitSettings.modal.open(unit, lastCtx, 'hw');
        });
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
                    setTimeout(() => onTabDomChanged(true), 20);
                    return res;
                },
                onDataUpdated: function (ctx) {
                    if (ctx) lastCtx = ctx;
                    const res = origUpdate ? origUpdate.apply(this, arguments) : undefined;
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
        injectToolbarResetButton(root, tabId);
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
