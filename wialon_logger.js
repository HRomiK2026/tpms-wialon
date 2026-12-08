window.WialonLogger = Object.freeze((function () {
    const MAX_LOGS = 200;
    const entries = new Array();
    let badgeBtn = null;
    let modalEl = null;

    const NOISE_SERVICES = new Set(new Array(
        'core/search_items',
        'messages/load_last',
        'messages/unload',
        'core/use_auth_hash',
        'core/update_data_flags'
    ));

    function nowStr() {
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + '.' + String(d.getMilliseconds()).padStart(3, '0');
    }

    function compactValue(val, depth) {
        if (val === null || val === undefined) return val;
        if (typeof val === 'string') {
            return val.length > 160 ? (val.slice(0, 160) + '... [len=' + val.length + ']') : val;
        }
        if (typeof val !== 'object') return val;
        if (Array.isArray(val)) {
            if (val.length > 4) {
                return new Array(compactValue(val.at(0), depth + 1), '... всего элементов: ' + val.length + ' ...');
            }
            return val.map(x => compactValue(x, depth + 1));
        }
        if (depth >= 2) {
            const keys = Object.keys(val);
            return '{... полей: ' + keys.length + ' ...}';
        }
        const out = {};
        Object.keys(val).forEach(k => {
            Reflect.set(out, k, compactValue(Reflect.get(val, k), depth + 1));
        });
        return out;
    }

    function addEntry(type, svc, reqInfo, respInfo, isError) {
        const sName = String(svc || '');
        const fullReq = typeof reqInfo === 'string' ? reqInfo : JSON.stringify(reqInfo);
        const fullResp = typeof respInfo === 'string' ? respInfo : JSON.stringify(respInfo);
        const shortReq = typeof reqInfo === 'string' ? reqInfo : JSON.stringify(compactValue(reqInfo, 0));
        const shortResp = typeof respInfo === 'string' ? respInfo : JSON.stringify(compactValue(respInfo, 0));

        entries.unshift({
            time: nowStr(),
            type: String(type || 'API'),
            svc: sName,
            isNoise: !isError && NOISE_SERVICES.has(sName),
            fullReq: fullReq,
            fullResp: fullResp,
            shortReq: shortReq,
            shortResp: shortResp,
            isError: Boolean(isError)
        });
        if (entries.length > MAX_LOGS) entries.length = MAX_LOGS;
        updateBadge();
        if (modalEl) renderModalContent();
    }

    function updateBadge() {
        if (!badgeBtn) return;
        const errCnt = entries.filter(e => e.isError).length;
        badgeBtn.textContent = 'Лог Wialon API (' + entries.length + (errCnt ? (' / ош: ' + errCnt) : '') + ')';
        badgeBtn.style.background = errCnt > 0 ? '#b91c1c' : '#1e293b';
    }

    function formatPlainText(mode) {
        let list = entries.slice();
        if (mode === 'actions') {
            list = list.filter(e => !e.isNoise).slice(0, 35);
        }
        list = list.reverse();
        if (!list.length) return 'Целевых запросов и ошибок пока не зафиксировано.';
        return list.map(e => {
            const r1 = (mode === 'full') ? e.fullReq : e.shortReq;
            const r2 = (mode === 'full') ? e.fullResp : e.shortResp;
            return '[' + e.time + '] [' + e.type + '] ' + e.svc +
                   '\n  REQ : ' + r1 +
                   '\n  RESP: ' + r2;
        }).join('\n----------------------------------------\n');
    }
    function renderModalContent() {
        const listBox = document.getElementById('wln-log-list');
        if (!listBox) return;
        listBox.innerHTML = '';
        if (!entries.length) {
            listBox.textContent = 'Запросов к Wialon API пока не зафиксировано.';
            return;
        }
        entries.forEach(e => {
            const row = document.createElement('div');
            row.style.cssText = 'padding:7px 9px; border-bottom:1px solid #e2e8f0; font-family:monospace; font-size:11px; white-space:pre-wrap; word-break:break-all;' +
                (e.isError ? ' background:#fef2f2; color:#991b1b;' : (e.isNoise ? ' background:#f8fafc; color:#64748b;' : ' background:#fff; color:#0f172a;'));
            row.textContent = '[' + e.time + '] [' + e.type + '] ' + e.svc + '\nREQ : ' + e.shortReq + '\nRESP: ' + e.shortResp;
            listBox.appendChild(row);
        });
    }

    function openModal() {
        if (modalEl) {
            modalEl.remove();
            modalEl = null;
            return;
        }
        modalEl = document.createElement('div');
        modalEl.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:2000; display:flex; justify-content:center; align-items:center; padding:16px;';
        modalEl.onclick = (ev) => { if (ev.target === modalEl) openModal(); };

        const card = document.createElement('div');
        card.style.cssText = 'background:#fff; width:100%; max-width:980px; height:82vh; border-radius:8px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 10px 30px rgba(0,0,0,0.3);';

        const head = document.createElement('div');
        head.style.cssText = 'padding:10px 14px; background:#0f172a; color:#fff; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;';
        const title = document.createElement('strong');
        title.style.fontSize = '13px';
        title.textContent = 'Диагностический журнал запросов Wialon API';

        const btns = document.createElement('div');
        btns.style.cssText = 'display:flex; gap:6px; flex-wrap:wrap;';

        const mkBtn = (txt, bg, fn) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = txt;
            b.style.cssText = 'background:' + bg + '; color:#fff; border:none; padding:5px 10px; border-radius:4px; font-size:12px; cursor:pointer; font-weight:bold;';
            b.onclick = fn;
            return b;
        };

        btns.appendChild(mkBtn('Копировать команды и ошибки (для чата)', '#0284c7', () => {
            navigator.clipboard.writeText(formatPlainText('actions')).then(() => alert('Выжимка команд и ошибок скопирована — можно вставлять в чат.')).catch(() => {});
        }));
        btns.appendChild(mkBtn('Копировать полный', '#334155', () => {
            navigator.clipboard.writeText(formatPlainText('full')).then(() => alert('Полный лог скопирован в буфер обмена.')).catch(() => {});
        }));
        btns.appendChild(mkBtn('Скачать .txt', '#16a34a', () => {
            const blob = new Blob(new Array(formatPlainText('full')), { type: 'text/plain;charset=utf-8;' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'wialon_api_log_' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.txt';
            a.click();
        }));
        btns.appendChild(mkBtn('Очистить', '#64748b', () => {
            entries.length = 0;
            updateBadge();
            renderModalContent();
        }));
        btns.appendChild(mkBtn('Закрыть', '#dc2626', () => openModal()));

        head.appendChild(title);
        head.appendChild(btns);

        const listBox = document.createElement('div');
        listBox.id = 'wln-log-list';
        listBox.style.cssText = 'flex:1; overflow-y:auto;';

        card.appendChild(head);
        card.appendChild(listBox);
        modalEl.appendChild(card);
        document.body.appendChild(modalEl);
        renderModalContent();
    }

    function hookTransportAndAuth() {
        if (window.WialonAuth && !window.WialonAuth.__logged) {
            const origCall = window.WialonAuth.callApi;
            const wrapped = Object.assign({}, window.WialonAuth, {
                callApi: async function (svc, params, isRetry) {
                    try {
                        const res = await origCall.apply(this, arguments);
                        addEntry('JSONP', svc, params || {}, res, false);
                        return res;
                    } catch (err) {
                        addEntry('JSONP', svc, params || {}, { error: err.message }, true);
                        throw err;
                    }
                },
                __logged: true
            });
            window.WialonAuth = Object.freeze(wrapped);
        }

        if (window.WialonTransport && !window.WialonTransport.__logged) {
            const origUp = window.WialonTransport.uploadUnitCfgFile;
            const wrappedUp = Object.assign({}, window.WialonTransport, {
                uploadUnitCfgFile: async function (auth, unitId, cmdRef, blobOrFile, fileName) {
                    const reqMeta = {
                        unitId: unitId,
                        cmdRef: cmdRef,
                        fileName: fileName || (blobOrFile && blobOrFile.name) || '',
                        sizeBytes: blobOrFile ? blobOrFile.size : 0
                    };
                    try {
                        const res = await origUp.apply(this, arguments);
                        addEntry('UPLOAD', 'unit/upload_cfg', reqMeta, res, false);
                        return res;
                    } catch (err) {
                        addEntry('UPLOAD', 'unit/upload_cfg', reqMeta, { error: err.message, code: err.wialonCode || null }, true);
                        throw err;
                    }
                },
                __logged: true
            });
            window.WialonTransport = Object.freeze(wrappedUp);
        }
    }

    function initUi() {
        hookTransportAndAuth();
        badgeBtn = document.createElement('button');
        badgeBtn.type = 'button';
        badgeBtn.style.cssText = 'position:fixed; right:14px; bottom:12px; z-index:1900; background:#1e293b; color:#fff; border:1px solid #475569; padding:6px 12px; border-radius:20px; font-size:11px; font-weight:bold; box-shadow:0 2px 8px rgba(0,0,0,0.25); cursor:pointer;';
        badgeBtn.onclick = () => openModal();
        document.body.appendChild(badgeBtn);
        updateBadge();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initUi);
    } else {
        initUi();
    }

    return { addEntry: addEntry };
})());
