window.TPMSUnitSettings = window.TPMSUnitSettings || {};

window.TPMSUnitSettings.wialonTab = Object.freeze((function () {
    let cachedDetails = null;
    let cachedUnitId = 0;

    function fmtErr(err) {
        const msg = String((err && err.message) || err || '');
        const m = msg.match(/код\s*(\d+)/i);
        if (m && window.WialonTransport && typeof window.WialonTransport.formatWialonError === 'function') {
            return window.WialonTransport.formatWialonError(m[1], msg);
        }
        return msg;
    }

    async function fetchUnitDetails(ctx, unitId, forceReload) {
        if (!forceReload && cachedDetails && cachedUnitId === unitId) {
            return cachedDetails;
        }
        const res = await ctx.auth.callApi('core/search_item', { id: unitId, flags: 528649 });
        if (!res || !res.item) {
            throw new Error('Сервер Wialon не вернул карточку объекта ID ' + unitId);
        }
        cachedDetails = res.item;
        cachedUnitId = unitId;
        return cachedDetails;
    }

    function collectFieldsList(item) {
        const rawFlds = (item && item.flds) ? item.flds : {};
        const list = new Array();
        const existingNames = new Set();

        Object.keys(rawFlds).forEach(k => {
            const f = Reflect.get(rawFlds, k);
            if (!f || !f.n) return;
            const name = String(f.n).trim();
            existingNames.add(name);
            list.push({
                id: Number(f.id) || Number(k) || 0,
                name: name,
                val: String(f.v || ''),
                isNew: false
            });
        });

        new Array('Тип ТС', 'Модель', 'Госномер').forEach(reqName => {
            if (!existingNames.has(reqName)) {
                list.unshift({ id: 0, name: reqName, val: '', isNew: true });
            }
        });
        return list;
    }
    async function render(container, unit, ctx, forceReload) {
        if (!container || !unit || !ctx) return;
        container.innerHTML = '';

        const statusEl = document.createElement('div');
        statusEl.style.cssText = 'font-size:12px; font-weight:bold; min-height:18px; margin-bottom:10px;';

        const topActionBar = document.createElement('div');
        topActionBar.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; background:#dbeafe; border:1px solid #93c5fd; border-radius:6px; padding:10px 12px; margin-bottom:12px;';

        const btnReqWln = document.createElement('button');
        btnReqWln.type = 'button';
        btnReqWln.textContent = 'Запросить настройки из Wialon';
        btnReqWln.style.cssText = 'background:#fff; color:#1e3a8a; border:1px solid #2563eb; padding:6px 12px; font-size:12px; font-weight:bold;';
        btnReqWln.onclick = () => render(container, unit, ctx, true);

        const btnSendWln = document.createElement('button');
        btnSendWln.type = 'button';
        btnSendWln.textContent = 'Отправить новые параметры в Wialon';
        btnSendWln.style.cssText = 'background:#1d4ed8; color:#fff; padding:6px 14px; font-size:12px; font-weight:bold;';

        topActionBar.appendChild(btnReqWln);
        topActionBar.appendChild(btnSendWln);
        container.appendChild(topActionBar);
        container.appendChild(statusEl);

        statusEl.style.color = '#1e40af';
        statusEl.textContent = 'Чтение настроек объекта из Wialon...';

        let item = null;
        try {
            item = await fetchUnitDetails(ctx, unit.id, Boolean(forceReload));
            statusEl.textContent = '';
        } catch (err) {
            statusEl.style.color = '#dc2626';
            statusEl.textContent = 'Ошибка чтения из Wialon: ' + fmtErr(err);
            return;
        }

        const sysCard = document.createElement('div');
        sysCard.style.cssText = 'background:#fff; border:1px solid #bfdbfe; border-radius:6px; padding:12px 14px; margin-bottom:12px; display:flex; flex-direction:column; gap:8px; font-size:12px;';

        const sysTitle = document.createElement('div');
        sysTitle.style.cssText = 'font-weight:bold; color:#1e3a8a; font-size:13px;';
        sysTitle.textContent = 'Системные параметры объекта в Wialon';
        sysCard.appendChild(sysTitle);

        const nameRow = document.createElement('div');
        nameRow.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap;';
        const nameLbl = document.createElement('label');
        nameLbl.style.cssText = 'font-weight:bold; color:#334155; min-width:140px;';
        nameLbl.textContent = 'Имя объекта в Wialon:';
        const inpUnitName = document.createElement('input');
        inpUnitName.type = 'text';
        inpUnitName.value = String(item.nm || '');
        inpUnitName.style.cssText = 'padding:5px 8px; border:1px solid #93c5fd; border-radius:4px; font-size:13px; font-weight:bold; min-width:260px;';
        nameRow.appendChild(nameLbl);
        nameRow.appendChild(inpUnitName);
        sysCard.appendChild(nameRow);

        const metaLine = document.createElement('div');
        metaLine.style.cssText = 'font-family:monospace; color:#334155; background:#f8fafc; padding:6px 9px; border-radius:4px; border:1px solid #e2e8f0;';
        metaLine.textContent = 'ID: ' + item.id + '  |  Unique ID (IMEI): ' + (item.uid || '—') + '  |  HW ID: ' + (item.hw || '—') + '  |  Телефон: ' + (item.ph || '—');
        sysCard.appendChild(metaLine);
        container.appendChild(sysCard);

        const fldsCard = document.createElement('div');
        fldsCard.style.cssText = 'background:#fff; border:1px solid #bfdbfe; border-radius:6px; padding:12px 14px; margin-bottom:12px; font-size:12px;';
        const fTitle = document.createElement('div');
        fTitle.style.cssText = 'font-weight:bold; color:#1e3a8a; font-size:13px; margin-bottom:8px;';
        fTitle.textContent = 'Произвольные поля объекта (Тип ТС, Модель, Госномер и др.)';
        fldsCard.appendChild(fTitle);

        const dicts = (window.TPMSConfig && window.TPMSConfig.dicts) ? window.TPMSConfig.dicts : {};
        const fldsList = collectFieldsList(item);
        const fldEditors = new Array();

        fldsList.forEach(f => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-bottom:6px;';
            const lbl = document.createElement('label');
            lbl.style.cssText = 'font-weight:bold; color:#334155; min-width:140px;';
            lbl.textContent = f.name + ':';

            let ctrl = null;
            const dictOpts = Object.prototype.hasOwnProperty.call(dicts, f.name) ? Reflect.get(dicts, f.name) : null;
            if (Array.isArray(dictOpts) && dictOpts.length > 0) {
                ctrl = document.createElement('select');
                ctrl.style.cssText = 'padding:5px 8px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px; min-width:240px; background:#fff;';
                const oEmpty = document.createElement('option');
                oEmpty.value = '';
                oEmpty.textContent = '— Не указано —';
                ctrl.appendChild(oEmpty);
                dictOpts.forEach(optVal => {
                    const o = document.createElement('option');
                    o.value = String(optVal);
                    o.textContent = String(optVal);
                    if (String(optVal) === f.val) o.selected = true;
                    ctrl.appendChild(o);
                });
                if (f.val && !dictOpts.includes(f.val)) {
                    const oCur = document.createElement('option');
                    oCur.value = f.val;
                    oCur.textContent = f.val;
                    oCur.selected = true;
                    ctrl.appendChild(oCur);
                }
            } else {
                ctrl = document.createElement('input');
                ctrl.type = 'text';
                ctrl.value = f.val;
                ctrl.style.cssText = 'padding:5px 8px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px; min-width:240px;';
            }

            fldEditors.push({ meta: f, ctrl: ctrl });
            row.appendChild(lbl);
            row.appendChild(ctrl);
            fldsCard.appendChild(row);
        });
        container.appendChild(fldsCard);

        const sensObj = (item && item.sens) ? item.sens : {};
        const sensArr = Object.keys(sensObj).map(k => Reflect.get(sensObj, k)).filter(Boolean);
        const cmdsArr = (item && Array.isArray(item.cmds)) ? item.cmds : new Array();

        const extraGrid = document.createElement('div');
        extraGrid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:10px;';

        const mkListBox = (title, rowsTxt) => {
            const b = document.createElement('div');
            b.style.cssText = 'background:#fff; border:1px solid #bfdbfe; border-radius:6px; padding:10px 12px; font-size:12px; max-height:210px; overflow-y:auto;';
            const t = document.createElement('div');
            t.style.cssText = 'font-weight:bold; color:#1e3a8a; margin-bottom:6px;';
            t.textContent = title;
            b.appendChild(t);
            if (!rowsTxt.length) {
                const em = document.createElement('div');
                em.style.color = '#64748b';
                em.textContent = 'Нет записей';
                b.appendChild(em);
            } else {
                rowsTxt.forEach(txt => {
                    const d = document.createElement('div');
                    d.style.cssText = 'font-family:monospace; color:#1e293b; padding:2px 0; border-bottom:1px solid #f1f5f9;';
                    d.textContent = txt;
                    b.appendChild(d);
                });
            }
            return b;
        };

        extraGrid.appendChild(mkListBox('Датчики Wialon (' + sensArr.length + ')', sensArr.map(s => (s.n || 'Без имени') + ' [' + (s.t || '?') + '] -> ' + (s.p || '-'))));
        extraGrid.appendChild(mkListBox('Команды Wialon (' + cmdsArr.length + ')', cmdsArr.map(c => (c.n || '?') + ' (' + (c.c || '?') + ', канал: ' + (c.l || 'auto') + ')')));
        container.appendChild(extraGrid);

        btnSendWln.onclick = async () => {
            const newName = inpUnitName.value.trim();
            const changedFields = new Array();
            fldEditors.forEach(ed => {
                const v = ed.ctrl.value.trim();
                if (v !== ed.meta.val) {
                    changedFields.push({ meta: ed.meta, newVal: v });
                }
            });

            if (newName === String(item.nm || '') && !changedFields.length) {
                statusEl.style.color = '#475569';
                statusEl.textContent = 'Нет изменённых параметров для отправки в Wialon.';
                return;
            }

            btnSendWln.disabled = true;
            statusEl.style.color = '#1e40af';
            statusEl.textContent = 'Сохранение параметров в Wialon...';
            try {
                if (newName && newName !== String(item.nm || '')) {
                    await ctx.auth.callApi('item/update_name', { itemId: unit.id, name: newName });
                }
                for (let i = 0; i < changedFields.length; i++) {
                    const ch = changedFields.at(i);
                    await ctx.auth.callApi('item/update_custom_field', {
                        itemId: unit.id,
                        id: ch.meta.isNew ? 0 : ch.meta.id,
                        callMode: ch.meta.isNew ? 'create' : 'update',
                        n: ch.meta.name,
                        v: ch.newVal
                    });
                }
                cachedDetails = null;
statusEl.style.color = '#15803d';
statusEl.textContent = 'Параметры успешно сохранены в Wialon. Обновление данных...';
if (typeof ctx.refreshData === 'function') await ctx.refreshData();
await render(container, unit, ctx, true);
} catch (saveErr) {
statusEl.style.color = '#dc2626';
statusEl.textContent = 'Ошибка сохранения в Wialon: ' + fmtErr(saveErr);
} finally {
btnSendWln.disabled = false;
}
};
}
return { render: render };
})());