window.WialonTransport = Object.freeze((function () {
    const CMD_TIMEOUT_SEC = 3600;
    const customCmdIdCache = new Map();

    const ERROR_MAP = {
        1: 'Недействительная сессия (код 1). Попробуйте обновить страницу.',
        2: 'Неверное имя сервиса Wialon (код 2).',
        3: 'Неверный результат запроса (код 3).',
        4: 'Неверный ввод или параметры запроса (код 4). Проверьте параметры команды на объекте.',
        5: 'Объект не на связи (код 5) — нет активного TCP-соединения с сервером Wialon.',
        6: 'Неизвестная ошибка сервера Wialon (код 6).',
        7: 'Доступ запрещён (код 7) — у текущего пользователя нет прав на загрузку файлов или изменение команд на этом объекте.',
        8: 'Неверный токен или логин/пароль (код 8).',
        9: 'Сервер авторизации временно недоступен (код 9).',
        10: 'Превышен лимит одновременных запросов (код 10).',
        1001: 'Нет сообщений за выбранный интервал (код 1001).',
        1002: 'Элемент с таким уникальным ID уже существует (код 1002).',
        1003: 'Достигнут лимит запросов или команд в очереди (код 1003).'
    };

    function formatWialonError(code, fallbackText) {
        const num = Number(code);
        if (Number.isFinite(num) && Object.prototype.hasOwnProperty.call(ERROR_MAP, num)) {
            return Reflect.get(ERROR_MAP, num);
        }
        return fallbackText || ('Ошибка Wialon API (код ' + code + ')');
    }

    function sleepMs(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    function toFileObject(blobOrFile, fileName) {
        const safeName = String(fileName || 'firmware.bin').trim() || 'firmware.bin';
        if (blobOrFile instanceof File) return blobOrFile;
        return new File(new Array(blobOrFile), safeName, {
            type: (blobOrFile && blobOrFile.type) ? blobOrFile.type : 'application/octet-stream'
        });
    }

    function evalItemOnline(item, nowSec) {
        if (!item) return { online: false, lastMsgSec: 0, netconn: 0 };
        const lastT = (item.lmsg && item.lmsg.t) ? Number(item.lmsg.t) : 0;
        const netconn = Number(item.netconn || 0);
        return { online: (netconn === 1), lastMsgSec: lastT, netconn: netconn };
    }

    async function checkUnitOnline(auth, unitId) {
        try {
            const res = await auth.callApi('core/search_item', { id: Number(unitId), flags: 2098177 });
            const item = (res && res.item) ? res.item : null;
            return evalItemOnline(item, Math.floor(Date.now() / 1000));
        } catch (e) {
            return { online: false, lastMsgSec: 0, netconn: 0 };
        }
    }

    async function fetchAllUnitsConnStatus(auth) {
        const map = new Map();
        try {
            const res = await auth.callApi('core/search_items', {
                spec: { itemsType: 'avl_unit', propName: 'sys_name', propValueMask: '*', sortType: 'sys_name' },
                force: 1,
                flags: 2098177,
                from: 0,
                to: 1000
            });
            const items = (res && Array.isArray(res.items)) ? res.items : new Array();
            const nowSec = Math.floor(Date.now() / 1000);
            items.forEach(it => {
                if (it && it.id) map.set(Number(it.id), evalItemOnline(it, nowSec));
            });
        } catch (e) {}
        return map;
    }

    async function fetchCommandsList(auth, unitId) {
        const res = await auth.callApi('core/search_item', { id: Number(unitId), flags: 524289 });
        const item = (res && res.item) ? res.item : {};
        const rawCmds = item.cml || item.cmds || {};
        if (Array.isArray(rawCmds)) {
            return rawCmds.map((c, idx) => {
                if (!c || typeof c !== 'object') return null;
                return Object.assign({}, c, { id: Number(c.id) || (idx + 1) });
            }).filter(Boolean);
        }
        return Object.keys(rawCmds).map(k => {
            const c = Reflect.get(rawCmds, k);
            if (!c || typeof c !== 'object') return null;
            return Object.assign({}, c, { id: Number(c.id) || Number(k) || 0 });
        }).filter(Boolean);
    }

    async function cleanupDuplicateCommands(auth, unitId, list, targetName) {
        const dupes = list.filter(c => c && c.n === targetName && Number(c.id) > 0);
        for (let i = dupes.length - 1; i >= 1; i--) {
            const d = dupes.at(i);
            await auth.callApi('unit/update_command_definition', {
                itemId: Number(unitId), id: Number(d.id), callMode: 'delete'
            }).catch(() => {});
        }
    }

    async function ensureFwCommand(auth, unitId, preferredName) {
        const cmdName = String(preferredName || '_PM_FW_UPD').trim() || '_PM_FW_UPD';
        const list = await fetchCommandsList(auth, unitId);
        await cleanupDuplicateCommands(auth, unitId, list, '_PM_AUTO');
        await cleanupDuplicateCommands(auth, unitId, list, cmdName);

        const matching = list.filter(c => c && (c.n === cmdName || c.c === 'snd_fw'));
        const primary = matching.length > 0 ? matching.at(0) : null;
        if (primary && Number(primary.id) > 0) {
            return { id: Number(primary.id), name: String(primary.n || cmdName), type: 'snd_fw', isExisting: true };
        }
        return { id: 0, name: cmdName, type: 'snd_fw', isExisting: false };
    }
    function submitWialonCommandWithFile(baseUrl, sid, paramsObj, eventHash, fileObj) {
        return new Promise((resolve, reject) => {
            if (typeof DataTransfer === 'undefined') {
                reject(new Error('Браузер не поддерживает передачу файлов (DataTransfer).'));
                return;
            }
            const frameName = 'wlnFwFrame_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
            const iframe = document.createElement('iframe');
            iframe.name = frameName;
            iframe.id = frameName;
            iframe.style.cssText = 'position:fixed; width:1px; height:1px; border:0; left:-9999px; top:-9999px; visibility:hidden;';

            let submitted = false;
            let finished = false;

            const cleanup = () => {
                finished = true;
                setTimeout(() => {
                    if (form.parentNode) form.parentNode.removeChild(form);
                    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
                }, 500);
            };

            const timer = setTimeout(() => {
                if (!finished) {
                    cleanup();
                    reject(new Error('Таймаут загрузки файла прошивки на сервер Wialon (30 сек).'));
                }
            }, 30000);

            const form = document.createElement('form');
            form.method = 'POST';
            form.enctype = 'multipart/form-data';
            form.action = baseUrl + '/wialon/ajax.html?svc=unit%2Fupdate_command_definition&sid=' + encodeURIComponent(sid);
            form.target = frameName;
            form.style.display = 'none';

            const addHidden = (n, v) => {
                const inp = document.createElement('input');
                inp.type = 'hidden';
                inp.name = n;
                inp.value = String(v);
                form.appendChild(inp);
            };

            addHidden('params', JSON.stringify(paramsObj));
            addHidden('eventHash', eventHash);

            const fileInp = document.createElement('input');
            fileInp.type = 'file';
            fileInp.name = 'cmd_params_dlg_path_file';
            const dt = new DataTransfer();
            dt.items.add(fileObj);
            fileInp.files = dt.files;
            form.appendChild(fileInp);

            iframe.onload = () => {
                if (finished) return;
                if (!submitted) {
                    submitted = true;
                    try {
                        if (iframe.contentWindow) iframe.contentWindow.name = frameName;
                    } catch (e) {}
                    document.body.appendChild(form);
                    form.submit();
                    return;
                }
                clearTimeout(timer);
                let parsed = null;
                try {
                    const doc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
                    const txt = doc && doc.body ? (doc.body.innerText || doc.body.textContent || '').trim() : '';
                    if (txt) parsed = JSON.parse(txt);
                } catch (crossOriginReadErr) {}
                cleanup();
                if (parsed && parsed.error) {
                    reject(new Error(formatWialonError(parsed.error)));
                    return;
                }
                resolve({ ok: true, mode: 'update_command_definition_multipart', response: parsed });
            };

            iframe.onerror = () => {
                if (finished) return;
                clearTimeout(timer);
                cleanup();
                reject(new Error('Сетевая ошибка при отправке файла прошивки в Wialon.'));
            };

            document.body.appendChild(iframe);
        });
    }

    async function uploadUnitCfgFile(auth, unitId, cmdRef, blobOrFile, fileName) {
        if (!auth) throw new Error('Модуль авторизации не инициализирован.');
        const sid = await auth.getSid();
        const baseUrl = auth.getBaseUrl();
        const fileObj = toFileObject(blobOrFile, fileName);

        const prefName = (cmdRef && cmdRef.name) ? String(cmdRef.name) : '_PM_FW_UPD';
        const cmd = await ensureFwCommand(auth, unitId, prefName);

        const eventHash = 'jUploadForm' + String(Date.now());
        const paramsObj = {
            id: cmd.id,
            n: cmd.name,
            c: 'snd_fw',
            l: 'tcp',
            p: '(file)',
            a: 1,
            f: 4,
            que_length: 0,
            itemId: Number(unitId),
            callMode: cmd.id > 0 ? 'update' : 'create',
            eventHash: eventHash
        };

        const upRes = await submitWialonCommandWithFile(baseUrl, sid, paramsObj, eventHash, fileObj);
        await sleepMs(500);

        const afterList = await fetchCommandsList(auth, unitId);
        const curCmd = afterList.find(c => c && (c.n === cmd.name || c.c === 'snd_fw'));
        if (!curCmd || !curCmd.p || curCmd.p === '(file)') {
            throw new Error('Сервер Wialon не подтвердил привязку файла "' + fileObj.name + '" к команде ' + cmd.name + '.');
        }

        return Object.assign({}, upRes, { attachedFile: curCmd.p, cmdState: curCmd });
    }
    async function ensureTcpCustomCommand(auth, unitId, preferredName) {
        const cmdName = String(preferredName || '_PM_AUTO').trim() || '_PM_AUTO';
        const list = await fetchCommandsList(auth, unitId);
        await cleanupDuplicateCommands(auth, unitId, list, cmdName);

        const matching = list.filter(c => c && c.n === cmdName);
        const primary = matching.length > 0 ? matching.at(0) : null;
        if (primary && Number(primary.id) > 0) {
            customCmdIdCache.set(Number(unitId) + '_' + cmdName, Number(primary.id));
            return cmdName;
        }

        const cr = await auth.callApi('unit/update_command_definition', {
            itemId: Number(unitId), id: 0, callMode: 'create', n: cmdName, c: 'custom_msg', l: 'tcp', p: ' ', a: 1
        });
        const newId = (Array.isArray(cr) && cr.length > 1 && cr.at(1) && Number(cr.at(1).id) > 0) ? Number(cr.at(1).id) : 0;
        if (newId > 0) customCmdIdCache.set(Number(unitId) + '_' + cmdName, newId);
        await sleepMs(200);
        return cmdName;
    }

    async function execTcpCustomCommand(auth, unitId, commandName, paramText, timeoutSec) {
        const uId = Number(unitId);
        const cmdName = String(commandName || '_PM_AUTO');
        const txt = String(paramText || '');
        const cacheKey = uId + '_' + cmdName;
        let cmdId = Number(customCmdIdCache.get(cacheKey) || 0);

        if (!cmdId) {
            const list = await fetchCommandsList(auth, uId);
            const found = list.find(c => c && c.n === cmdName && Number(c.id) > 0);
            if (found) {
                cmdId = Number(found.id);
                customCmdIdCache.set(cacheKey, cmdId);
            }
        }

        if (cmdId > 0) {
            await auth.callApi('unit/update_command_definition', {
                itemId: uId, id: cmdId, callMode: 'update', n: cmdName, c: 'custom_msg', l: 'tcp', p: txt, a: 1
            });
        }

        try {
            return await auth.callApi('unit/exec_cmd', {
                itemId: uId,
                commandName: cmdName,
                linkType: 'tcp',
                param: '',
                timeout: Number(timeoutSec) || CMD_TIMEOUT_SEC
            });
        } catch (err) {
            const msg = String((err && err.message) || '');
            if (msg.indexOf('код 5') !== -1 || msg.indexOf('error 5') !== -1) {
                throw new Error('Объект не на связи — отправка TCP-команд недоступна, дождитесь выхода ТС на связь.');
            }
            throw err;
        }
    }

    return {
        CMD_TIMEOUT_SEC: CMD_TIMEOUT_SEC,
        formatWialonError: formatWialonError,
        checkUnitOnline: checkUnitOnline,
        fetchAllUnitsConnStatus: fetchAllUnitsConnStatus,
        ensureFwCommand: ensureFwCommand,
        ensureTcpCustomCommand: ensureTcpCustomCommand,
        execTcpCustomCommand: execTcpCustomCommand,
        uploadUnitCfgFile: uploadUnitCfgFile
    };
})());
