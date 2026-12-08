window.TPMSUnitSettings = window.TPMSUnitSettings || {};

window.TPMSUnitSettings.modal = Object.freeze((function () {
    let overlayEl = null;
    let currentUnit = null;
    let currentCtx = null;
    let activeTab = 'hw';

    function getVehicleTheme(typeStr) {
        const t = String(typeStr || '').toLowerCase();
        if (t.indexOf('самосвал') !== -1 || t.indexOf('белаз') !== -1 || t.indexOf('cat') !== -1 || t.indexOf('komatsu') !== -1) {
            return {
                tag: 'КАРЬЕРНЫЙ / ГРУЗОВОЙ САМОСВАЛ',
                accent: '#b45309',
                headerBg: 'linear-gradient(90deg, #fffbeb 0%, #fef3c7 100%)',
                border: '#f59e0b'
            };
        }
        if (t.indexOf('погрузчик') !== -1) {
            return {
                tag: 'ФРОНТАЛЬНЫЙ / КОВШОВЫЙ ПОГРУЗЧИК',
                accent: '#0369a1',
                headerBg: 'linear-gradient(90deg, #f0f9ff 0%, #e0f2fe 100%)',
                border: '#0284c7'
            };
        }
        if (t.indexOf('грейдер') !== -1 || t.indexOf('бульдозер') !== -1) {
            return {
                tag: 'ДОРОЖНО-СТРОИТЕЛЬНАЯ ТЕХНИКА',
                accent: '#4338ca',
                headerBg: 'linear-gradient(90deg, #eef2ff 0%, #e0e7ff 100%)',
                border: '#4f46e5'
            };
        }
        if (t.indexOf('экскаватор') !== -1) {
            return {
                tag: 'ЭКСКАВАТОРНАЯ ТЕХНИКА',
                accent: '#0f766e',
                headerBg: 'linear-gradient(90deg, #f0fdfa 0%, #ccfbf1 100%)',
                border: '#0d9488'
            };
        }
        if (t.indexOf('тягач') !== -1 || t.indexOf('трактор') !== -1) {
            return {
                tag: 'ТЯГАЧ / СПЕЦШАССИ',
                accent: '#1d4ed8',
                headerBg: 'linear-gradient(90deg, #eff6ff 0%, #dbeafe 100%)',
                border: '#2563eb'
            };
        }
        return {
            tag: typeStr ? typeStr.toUpperCase() : 'СПЕЦТЕХНИКА СКДШ',
            accent: '#334155',
            headerBg: 'linear-gradient(90deg, #f8fafc 0%, #f1f5f9 100%)',
            border: '#64748b'
        };
    }

    function onEscKey(ev) {
        if (ev.key === 'Escape') close();
    }

    function close() {
        if (overlayEl && overlayEl.parentNode) {
            overlayEl.parentNode.removeChild(overlayEl);
        }
        overlayEl = null;
        document.removeEventListener('keydown', onEscKey);
    }
    function getAnalyzedUnit(unit, ctx) {
        if (window.TPMSAdapter && typeof window.TPMSAdapter.analyzeUnit === 'function') {
            return window.TPMSAdapter.analyzeUnit(unit, ctx, 2);
        }
        const st = (ctx && ctx.getUnitState)
            ? ctx.getUnitState(unit.id)
            : { workParams: (unit && unit.lmsg && unit.lmsg.p) || {}, workTime: (unit && unit.lmsg && unit.lmsg.t) || 0, fwVersion: '' };
        const cf = {};
        if (unit && unit.flds) {
            Object.keys(unit.flds).forEach(k => {
                const f = Reflect.get(unit.flds, k);
                if (f && f.n) Reflect.set(cf, String(f.n).trim(), String(f.v || '').trim());
            });
        }
        return {
            unit: unit,
            state: st,
            protocol: 'unknown',
            customFields: cf,
            vehicles: new Array(),
            summaryStatus: 'nodata',
            allIssues: new Array()
        };
    }

    function renderBody() {
        const modal = document.getElementById('usm-modal-card');
        if (!modal || !currentUnit || !currentCtx) return;

        // Подхватываем свежую ссылку на объект из актуального списка ctx.units (на случай обновления имени/полей)
        if (Array.isArray(currentCtx.units)) {
            const fresh = currentCtx.units.find(u => u && u.id === currentUnit.id);
            if (fresh) currentUnit = fresh;
        }

        modal.innerHTML = '';
        const analyzed = getAnalyzedUnit(currentUnit, currentCtx);
        const cf = analyzed.customFields || {};
        const typeStr = cf['Тип ТС'] || '';
        const modelStr = cf['Модель'] || '';
        const plateStr = cf['Госномер'] || '';
        const theme = getVehicleTheme(typeStr);

        const header = document.createElement('div');
        header.style.cssText = 'padding:14px 20px; background:' + theme.headerBg + '; border-bottom:2px solid ' + theme.border + '; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;';

        const hLeft = document.createElement('div');
        hLeft.style.cssText = 'display:flex; flex-direction:column; gap:4px;';

        const tagBadge = document.createElement('span');
        tagBadge.style.cssText = 'display:inline-block; width:fit-content; font-size:10px; font-weight:bold; letter-spacing:0.5px; color:#fff; background:' + theme.accent + '; padding:2px 8px; border-radius:4px;';
        tagBadge.textContent = theme.tag;

        const titleRow = document.createElement('div');
        titleRow.style.cssText = 'font-size:18px; font-weight:bold; color:#0f172a;';
        titleRow.textContent = (currentUnit.nm || ('ID ' + currentUnit.id)) + (plateStr ? (' [' + plateStr + ']') : '');

        const subRow = document.createElement('div');
        subRow.style.cssText = 'font-size:12px; color:#475569;';
        const workT = (analyzed.state && analyzed.state.workTime) ? currentCtx.formatTime(analyzed.state.workTime) : 'нет данных';
        subRow.textContent = (modelStr ? ('Модель: ' + modelStr + '  •  ') : '') + 'Протокол: ' + analyzed.protocol + '  •  Последний пакет: ' + workT;

        hLeft.appendChild(tagBadge);
        hLeft.appendChild(titleRow);
        hLeft.appendChild(subRow);

        const btnBack = document.createElement('button');
        btnBack.type = 'button';
        btnBack.textContent = '← Вернуться в мониторинг';
        btnBack.style.cssText = 'background:#fff; color:#1e293b; border:1px solid #94a3b8; padding:8px 14px; font-size:13px; font-weight:bold;';
        btnBack.onclick = () => close();

        header.appendChild(hLeft);
        header.appendChild(btnBack);
        modal.appendChild(header);

        const tabsBar = document.createElement('div');
        tabsBar.style.cssText = 'display:flex; gap:8px; padding:10px 20px 0 20px; background:#f8fafc; border-bottom:1px solid #cbd5e1;';

        const tabHw = document.createElement('button');
        tabHw.type = 'button';
        tabHw.textContent = 'Настройки оборудования и диагностика';
        tabHw.style.cssText = (activeTab === 'hw')
            ? 'background:#dcfce7; color:#14532d; border:1px solid #86efac; border-bottom:none; border-radius:6px 6px 0 0; padding:9px 16px; font-size:13px; font-weight:bold;'
            : 'background:#fff; color:#475569; border:1px solid #cbd5e1; border-bottom:none; border-radius:6px 6px 0 0; padding:8px 14px; font-size:13px;';
        tabHw.onclick = () => { activeTab = 'hw'; renderBody(); };

        const tabWln = document.createElement('button');
        tabWln.type = 'button';
        tabWln.textContent = 'Настройки Wialon';
        tabWln.style.cssText = (activeTab === 'wialon')
            ? 'background:#dbeafe; color:#1e3a8a; border:1px solid #93c5fd; border-bottom:none; border-radius:6px 6px 0 0; padding:9px 16px; font-size:13px; font-weight:bold;'
            : 'background:#fff; color:#475569; border:1px solid #cbd5e1; border-bottom:none; border-radius:6px 6px 0 0; padding:8px 14px; font-size:13px;';
        tabWln.onclick = () => { activeTab = 'wialon'; renderBody(); };

        tabsBar.appendChild(tabHw);
        tabsBar.appendChild(tabWln);
        modal.appendChild(tabsBar);

        const bodyWrap = document.createElement('div');
        bodyWrap.style.cssText = 'flex:1; overflow-y:auto; padding:16px 20px; ' +
            (activeTab === 'hw' ? 'background:#f0fdf4;' : 'background:#eff6ff;');
        modal.appendChild(bodyWrap);

        if (activeTab === 'hw') {
            if (window.TPMSUnitSettings.hwTab) {
                window.TPMSUnitSettings.hwTab.render(bodyWrap, currentUnit, currentCtx, analyzed, () => renderBody());
            }
        } else {
            if (window.TPMSUnitSettings.wialonTab) {
                window.TPMSUnitSettings.wialonTab.render(bodyWrap, currentUnit, currentCtx, false);
            }
        }
    }

    function open(unit, ctx, initialTab) {
        close();
        if (!unit || !ctx) return;
        currentUnit = unit;
        currentCtx = ctx;
        activeTab = initialTab || 'hw';

        overlayEl = document.createElement('div');
        overlayEl.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:950; display:flex; justify-content:center; align-items:center; padding:16px;';
        overlayEl.onclick = (ev) => { if (ev.target === overlayEl) close(); };

        const modal = document.createElement('div');
        modal.id = 'usm-modal-card';
        modal.style.cssText = 'background:#fff; width:100%; max-width:1100px; height:90vh; border-radius:8px; box-shadow:0 10px 30px rgba(0,0,0,0.28); display:flex; flex-direction:column; overflow:hidden;';

        overlayEl.appendChild(modal);
        document.body.appendChild(overlayEl);
        document.addEventListener('keydown', onEscKey);

        renderBody();
    }

    return { open: open, close: close };
})());
