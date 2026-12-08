window.TPMSTabState = Object.freeze((function () {
    const PREFIX = 'tpms_tab_session_state_v1_';

    function clonePlain(obj) {
        if (!obj || typeof obj !== 'object') return {};
        try {
            return JSON.parse(JSON.stringify(obj));
        } catch (e) {
            return {};
        }
    }

    function load(tabKey, defaults) {
        const base = clonePlain(defaults);
        try {
            const raw = sessionStorage.getItem(PREFIX + String(tabKey));
            if (!raw) return base;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return base;
            Object.keys(parsed).forEach(k => {
                Reflect.set(base, k, Reflect.get(parsed, k));
            });
            return base;
        } catch (e) {
            return base;
        }
    }

    function save(tabKey, stateObj) {
        try {
            sessionStorage.setItem(PREFIX + String(tabKey), JSON.stringify(stateObj || {}));
        } catch (e) {}
    }

    function reset(tabKey, defaults) {
        try {
            sessionStorage.removeItem(PREFIX + String(tabKey));
        } catch (e) {}
        return clonePlain(defaults);
    }

    function createResetButton(onResetClick, customLabel) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = customLabel || 'Сбросить настройки вкладки';
        btn.title = 'Вернуть все фильтры и настройки этой вкладки к значениям по умолчанию';
        btn.style.cssText = 'background:#fff; color:#475569; border:1px solid #cbd5e1; padding:6px 11px; font-size:12px; border-radius:4px; cursor:pointer;';
        btn.onclick = () => {
            if (typeof onResetClick === 'function') onResetClick();
        };
        return btn;
    }

    return {
        load: load,
        save: save,
        reset: reset,
        createResetButton: createResetButton
    };
})());
