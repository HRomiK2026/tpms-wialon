window.WialonAuth = Object.freeze((function () {
    const STORAGE_ACCOUNTS = 'tpms_pm_wialon_accounts_v1';
    const STORAGE_ACTIVE = 'tpms_pm_wialon_active_id_v1';

    let currentSid = null;
    let currentBaseUrl = null;
    let currentAccountId = null;
    let jsonpSeq = 0;

    function fmtErr(code, fallback) {
        if (window.WialonTransport && typeof window.WialonTransport.formatWialonError === 'function') {
            return window.WialonTransport.formatWialonError(code, fallback);
        }
        return fallback || ('Ошибка Wialon API (код ' + code + ')');
    }

    function getConfiguredServers() {
        return (window.TPMSConfig && Array.isArray(window.TPMSConfig.servers))
            ? window.TPMSConfig.servers
            : new Array();
    }

    function isLocalHttpHost(host) {
        const h = String(host || '').toLowerCase();
        if (!h) return false;
        if (h.indexOf('.int.') !== -1 || h.indexOf('.corp.') !== -1 || h.indexOf('.local') !== -1 || h === 'localhost') return true;
        if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(h)) return true;
        return false;
    }

    function parseServerInput(rawHost, explicitProto) {
        const str = String(rawHost || '').trim();
        let proto = (explicitProto === 'http' || explicitProto === 'https') ? explicitProto : '';
        if (/^http:\/\//i.test(str)) proto = 'http';
        else if (/^https:\/\//i.test(str)) proto = 'https';

        const cleanHost = str.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
        if (cleanHost) {
            const foundSrv = getConfiguredServers().find(s => s && String(s.host || '').toLowerCase() === cleanHost.toLowerCase());
            if (foundSrv && (foundSrv.protocol === 'http' || foundSrv.protocol === 'https')) {
                proto = foundSrv.protocol;
            } else if (!proto && isLocalHttpHost(cleanHost)) {
                proto = 'http';
            }
        }
        if (!proto) proto = 'https';
        return { protocol: proto, host: cleanHost };
    }

    function extractToken(rawInput) {
        const str = String(rawInput || '').trim();
        const errMatch = str.match(/svc_error=(\d+)/i);
        if (errMatch) {
            throw new Error(fmtErr(errMatch[1], 'Wialon отклонил вход (код ' + errMatch[1] + '). Если сервер запрещает бессрочные токены — выберите срок 30 дней.'));
        }
        const m = str.match(/([0-9a-fA-F]{72})/);
        return m ? m[1] : '';
    }

    function readLocalAccounts() {
        try {
            const raw = localStorage.getItem(STORAGE_ACCOUNTS);
            const arr = raw ? JSON.parse(raw) : new Array();
            if (!Array.isArray(arr)) return new Array();
            return arr.map(a => {
                if (!a || !a.host) return a;
                const p = parseServerInput(a.host, isLocalHttpHost(a.host) ? 'http' : a.protocol);
                return { id: a.id, name: a.name, protocol: p.protocol, host: p.host, token: a.token };
            });
        } catch (e) {
            return new Array();
        }
    }

    function getAccounts() {
        const localList = readLocalAccounts();
        const presets = (window.TPMSConfig && Array.isArray(window.TPMSConfig.presetAccounts))
            ? window.TPMSConfig.presetAccounts
            : new Array();

        const merged = localList.slice();
        presets.forEach((p, idx) => {
            if (!p || !p.host || !p.token) return;
            const parsed = parseServerInput(p.host, p.protocol);
            const tok = extractToken(p.token);
            if (!tok) return;
            const exists = merged.some(a => a.host === parsed.host && a.token === tok);
            if (!exists) {
                merged.push({
                    id: 'preset_' + idx + '_' + parsed.host,
                    name: String(p.name || parsed.host).trim(),
                    protocol: parsed.protocol,
                    host: parsed.host,
                    token: tok,
                    isPreset: true
                });
            }
        });
        return merged;
    }

    function saveLocalAccounts(list) {
        const onlyLocal = (list || new Array()).filter(a => !a.isPreset);
        localStorage.setItem(STORAGE_ACCOUNTS, JSON.stringify(onlyLocal));
    }

    function getActiveAccountId() {
        return localStorage.getItem(STORAGE_ACTIVE) || '';
    }

    function setActiveAccountId(id) {
        localStorage.setItem(STORAGE_ACTIVE, String(id || ''));
        currentSid = null;
    }

    function getActiveAccount() {
        const list = getAccounts();
        if (!list.length) return null;
        const activeId = getActiveAccountId();
        return list.find(a => a.id === activeId) || list.at(0);
    }
    function addOrUpdateAccount(name, host, token, explicitProto) {
        const parsed = parseServerInput(host, explicitProto);
        const cleanToken = extractToken(token);
        const cleanName = String(name || '').trim() || parsed.host;
        if (!parsed.host || !cleanToken) {
            throw new Error('Укажите адрес сервера Wialon и вставьте ссылку с токеном (или 72 символа токена).');
        }

        const list = readLocalAccounts();
        const existing = list.find(a => a.host === parsed.host && (a.token === cleanToken || (cleanName !== parsed.host && a.name === cleanName)));
        if (existing) {
            existing.name = cleanName;
            existing.protocol = parsed.protocol;
            existing.token = cleanToken;
            saveLocalAccounts(list);
            setActiveAccountId(existing.id);
            return existing;
        }
        const acc = {
            id: 'acc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            name: cleanName,
            protocol: parsed.protocol,
            host: parsed.host,
            token: cleanToken
        };
        list.push(acc);
        saveLocalAccounts(list);
        setActiveAccountId(acc.id);
        return acc;
    }

    function removeAccount(id) {
        const next = readLocalAccounts().filter(a => a.id !== id);
        saveLocalAccounts(next);
        if (getActiveAccountId() === id) {
            const all = getAccounts();
            setActiveAccountId(all.length ? all.at(0).id : '');
        }
    }

    function buildBaseUrl(accOrHost, explicitProto) {
        if (accOrHost && typeof accOrHost === 'object') {
            const p = parseServerInput(accOrHost.host, isLocalHttpHost(accOrHost.host) ? 'http' : accOrHost.protocol);
            return p.host ? (p.protocol + '://' + p.host) : '';
        }
        const p = parseServerInput(accOrHost, isLocalHttpHost(accOrHost) ? 'http' : explicitProto);
        return p.host ? (p.protocol + '://' + p.host) : '';
    }

    function loginViaPopup(host, explicitProto, durationSec) {
        const base = buildBaseUrl(host, explicitProto);
        if (!base) return Promise.reject(new Error('Укажите адрес сервера Wialon.'));
        const dur = (durationSec !== undefined && durationSec !== null && durationSec !== '') ? Number(durationSec) : 0;
        const redir = encodeURIComponent(base + '/wialon/ajax.html');
        const url = base + '/login.html?client_id=TPMS_PM&access_type=-1&activation_time=0&duration=' + dur + '&flags=0x1&redirect_uri=' + redir;
        const win = window.open(url, 'wialon_oauth', 'width=560,height=640,menubar=no,toolbar=yes,location=yes');
        if (!win) return Promise.reject(new Error('Браузер заблокировал всплывающее окно. Разрешите всплывающие окна для этого сайта.'));

        return new Promise((resolve, reject) => {
            const chk = setInterval(() => {
                if (win.closed) {
                    clearInterval(chk);
                    reject(new Error('Вставьте скопированный целиком URL из адресной строки (Ctrl+A -> Ctrl+C -> Ctrl+V) в поле 3 ниже и нажмите «Подключиться и сохранить».'));
                }
            }, 500);
        });
    }
    function jsonpRequest(baseUrl, svc, params, sid) {
        const cbName = '__wialonJsonpCb_' + (++jsonpSeq) + '_' + Date.now();
        const url = baseUrl + '/wialon/ajax.html?svc=' + encodeURIComponent(svc) +
                    '&params=' + encodeURIComponent(JSON.stringify(params || {})) +
                    (sid ? ('&sid=' + encodeURIComponent(sid)) : '') +
                    '&callback=' + encodeURIComponent(cbName);

        return new Promise((resolve, reject) => {
            const sc = document.createElement('script');
            let done = false;
            const cleanup = () => {
                done = true;
                try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
                if (sc.parentNode) sc.parentNode.removeChild(sc);
            };
            const timer = setTimeout(() => {
                if (!done) { cleanup(); reject(new Error('Таймаут ответа от сервера ' + baseUrl + ' (' + svc + ')')); }
            }, 25000);

            window[cbName] = function (data) {
                if (done) return;
                clearTimeout(timer);
                cleanup();
                resolve(data);
            };
            sc.onerror = function () {
                if (done) return;
                clearTimeout(timer);
                cleanup();
                reject(new Error('Ошибка сети при обращении к ' + baseUrl + '. Проверьте доступность сервера и протокол (http/https).'));
            };
            sc.src = url;
            document.head.appendChild(sc);
        });
    }

    async function login(account) {
        const acc = account || getActiveAccount();
        if (!acc) throw new Error('Нет активной учётной записи Wialon.');
        const base = buildBaseUrl(acc);
        const data = await jsonpRequest(base, 'token/login', { token: acc.token, operateAs: '' }, '');

        if (data && data.error) {
            currentSid = null;
            throw new Error(fmtErr(data.error, 'Ошибка авторизации Wialon (код ' + data.error + ')'));
        }
        if (!data || !data.eid) {
            throw new Error('Сервер Wialon не вернул идентификатор сессии (eid).');
        }
        currentSid = data.eid;
        currentBaseUrl = base;
        currentAccountId = acc.id;
        return data;
    }

    async function getSid() {
        const acc = getActiveAccount();
        if (!acc) throw new Error('Нет активной учётной записи.');
        const base = buildBaseUrl(acc);
        if (!currentSid || currentBaseUrl !== base || currentAccountId !== acc.id) {
            await login(acc);
        }
        return currentSid;
    }

    function getBaseUrl() {
        const acc = getActiveAccount();
        return acc ? buildBaseUrl(acc) : '';
    }

    async function callApi(svc, params, isRetry) {
        const acc = getActiveAccount();
        if (!acc) throw new Error('Нет активной учётной записи.');
        const sid = await getSid();
        const base = buildBaseUrl(acc);
        const data = await jsonpRequest(base, svc, params, sid);

        if (data && data.error === 1 && !isRetry) {
            currentSid = null;
            return callApi(svc, params, true);
        }
        if (data && data.error) {
            throw new Error(fmtErr(data.error, 'Ошибка Wialon API (' + svc + '): код ' + data.error));
        }
        return data;
    }

    function exportAccountsJson() {
        const list = getAccounts();
        const json = JSON.stringify({ exportedAt: Math.floor(Date.now() / 1000), accounts: list }, null, 2);
        const blob = new Blob(new Array(json), { type: 'application/json;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'wialon_accounts_' + new Date().toISOString().slice(0, 10) + '.json';
        a.click();
    }

    async function importAccountsJson(file) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const list = (parsed && Array.isArray(parsed.accounts)) ? parsed.accounts : new Array();
        let count = 0;
        list.forEach(a => {
            if (a && a.host && a.token) {
                addOrUpdateAccount(a.name || a.host, a.host, a.token, a.protocol || '');
                count++;
            }
        });
        return count;
    }

    return {
        getConfiguredServers: getConfiguredServers,
        extractToken: extractToken,
        getAccounts: getAccounts,
        getActiveAccount: getActiveAccount,
        setActiveAccountId: setActiveAccountId,
        addOrUpdateAccount: addOrUpdateAccount,
        removeAccount: removeAccount,
        loginViaPopup: loginViaPopup,
        login: login,
        getSid: getSid,
        getBaseUrl: getBaseUrl,
        callApi: callApi,
        exportAccountsJson: exportAccountsJson,
        importAccountsJson: importAccountsJson
    };
})());
