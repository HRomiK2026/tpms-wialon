window.TPMSWidgets = window.TPMSWidgets || {};

window.TPMSWidgets.firmwareModal = Object.freeze((function () {
    let backdrop = null;
    let onChangedCallback = null;

    function fmtSize(bytes) {
        const n = Number(bytes) || 0;
        if (n <= 0) return '—';
        if (n < 1024) return n + ' Б';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' КБ';
        return (n / (1024 * 1024)).toFixed(2) + ' МБ';
    }

    function fmtDate(sec) {
        if (!sec) return 'в реестре';
        const d = new Date(sec * 1000);
        const pad = (x) => String(x).padStart(2, '0');
        return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' +
               pad(d.getHours()) + ':' + pad(d.getMinutes());
    }

    function close() {
        if (backdrop && backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        backdrop = null;
        if (typeof onChangedCallback === 'function') {
            try { onChangedCallback(); } catch (e) {}
        }
    }

    function open(onChanged) {
        close();
        onChangedCallback = onChanged || null;
        const store = window.TPMSFirmwareStore;
        if (!store) {
            alert('Модуль firmware_store.js не подключен в index.html.');
            return;
        }
        const env = store.getEnvironmentInfo();

        backdrop = document.createElement('div');
        backdrop.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.6); z-index:1950; display:flex; justify-content:center; align-items:center; padding:16px;';
        backdrop.onclick = (e) => { if (e.target === backdrop) close(); };

        const card = document.createElement('div');
        card.style.cssText = 'background:#fff; width:100%; max-width:880px; max-height:90vh; border-radius:8px; box-shadow:0 12px 32px rgba(0,0,0,0.3); display:flex; flex-direction:column; overflow:hidden;';

        const hdr = document.createElement('div');
        hdr.style.cssText = 'padding:14px 18px; background:#f8fafc; border-bottom:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center; gap:10px;';
        const title = document.createElement('div');
        title.style.cssText = 'font-size:15px; font-weight:bold; color:#1e293b;';
        title.textContent = 'Библиотека прошивок мониторов Pulse Mining (база сайта)';
        const btnClose = document.createElement('button');
        btnClose.type = 'button'; btnClose.textContent = 'Закрыть';
        btnClose.style.cssText = 'background:#fff; color:#475569; border:1px solid #cbd5e1; padding:5px 12px; font-size:13px;';
        btnClose.onclick = close;
        hdr.appendChild(title); hdr.appendChild(btnClose);

        const body = document.createElement('div');
        body.style.cssText = 'padding:14px 18px; overflow-y:auto; display:flex; flex-direction:column; gap:12px;';

        const envBanner = document.createElement('div');
        envBanner.style.cssText = 'padding:8px 12px; border-radius:5px; font-size:12px; ' +
            (env.isWeb ? 'background:#f0fdf4; border:1px solid #bbf7d0; color:#166534;' : 'background:#eff6ff; border:1px solid #bfdbfe; color:#1e40af;');
        envBanner.textContent = env.isWeb
            ? ('Режим работы: Веб-сервер (' + env.protocol + '//). Доступны файлы из папки ' + env.folder + ' и локальная база браузера.')
            : ('Режим работы: Локальный запуск (file:///). Файлы прошивок сохраняются в постоянную базу сайта в браузере (IndexedDB). Чтение напрямую из подпапки ' + env.folder + ' активируется автоматически при переносе на веб-сервер.');

        const upBox = document.createElement('div');
        upBox.style.cssText = 'background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:12px; display:flex; flex-direction:column; gap:8px;';
        const upTitle = document.createElement('div');
        upTitle.style.cssText = 'font-size:13px; font-weight:bold; color:#1e293b;';
        upTitle.textContent = 'Добавить прошивки в базу сайта (можно выбрать сразу несколько файлов):';

        const upRow = document.createElement('div');
        upRow.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap;';
        const inpFiles = document.createElement('input');
        inpFiles.type = 'file';
        inpFiles.multiple = true;
        inpFiles.style.cssText = 'font-size:13px; padding:4px; border:1px solid #cbd5e1; border-radius:4px; background:#fff;';

        const inpNote = document.createElement('input');
        inpNote.type = 'text';
        inpNote.placeholder = 'Примечание (необязательно)...';
        inpNote.style.cssText = 'padding:6px 9px; border:1px solid #cbd5e1; border-radius:4px; font-size:13px; width:210px;';

        const lblLatest = document.createElement('label');
        lblLatest.style.cssText = 'display:inline-flex; align-items:center; gap:5px; font-size:12px; color:#334155; cursor:pointer; user-select:none;';
        const chkLatest = document.createElement('input');
        chkLatest.type = 'checkbox';
        chkLatest.checked = true;
        lblLatest.appendChild(chkLatest);
        lblLatest.appendChild(document.createTextNode('Сделать актуальной (эталонной)'));

        const btnAddDb = document.createElement('button');
        btnAddDb.type = 'button';
        btnAddDb.textContent = 'Сохранить в базу сайта';
        btnAddDb.style.cssText = 'background:#0066cc; color:#fff; padding:6px 14px; font-size:13px; font-weight:bold;';

        const btnAddSrv = document.createElement('button');
        btnAddSrv.type = 'button';
        btnAddSrv.textContent = 'Загрузить в папку ' + env.folder + ' (сервер)';
        btnAddSrv.disabled = !env.allowServerUpload;
        btnAddSrv.title = env.allowServerUpload ? 'Отправить файлы в папку ' + env.folder + ' на сервере' : 'Неактивно в локальном режиме (доступно на веб-сервере)';
        btnAddSrv.style.cssText = 'background:#fff; color:#334155; border:1px solid #cbd5e1; padding:6px 12px; font-size:12px;' + (env.allowServerUpload ? '' : ' opacity:0.5; cursor:not-allowed;');

        upRow.appendChild(inpFiles);
        upRow.appendChild(inpNote);
        upRow.appendChild(lblLatest);
        upRow.appendChild(btnAddDb);
        upRow.appendChild(btnAddSrv);
        upBox.appendChild(upTitle);
        upBox.appendChild(upRow);

        const stLine = document.createElement('div');
        stLine.id = 'fwm-status';
        stLine.style.cssText = 'font-size:12px; color:#475569; font-weight:500;';

        const tableWrap = document.createElement('div');
        tableWrap.id = 'fwm-table-wrap';
        tableWrap.style.cssText = 'border:1px solid #e2e8f0; border-radius:6px; overflow-x:auto;';

        const foot = document.createElement('div');
        foot.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding-top:6px;';
        const footHint = document.createElement('span');
        footHint.style.cssText = 'font-size:12px; color:#64748b;';
        footHint.textContent = 'Для переноса реестра на веб-сервер в папку ' + env.folder + ' можно выгрузить manifest.js:';
        const btnManifest = document.createElement('button');
        btnManifest.type = 'button';
        btnManifest.textContent = 'Скачать manifest.js';
        btnManifest.style.cssText = 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:5px 12px; font-size:12px;';
        btnManifest.onclick = () => store.downloadManifestFile();
        foot.appendChild(footHint);
        foot.appendChild(btnManifest);

        btnAddDb.onclick = async () => {
            if (!inpFiles.files || !inpFiles.files.length) {
                stLine.style.color = '#dc2626';
                stLine.textContent = 'Выберите один или несколько файлов прошивок.';
                return;
            }
            btnAddDb.disabled = true;
            stLine.style.color = '#0052a3';
            stLine.textContent = 'Сохранение файлов в базу сайта...';
            try {
                const metaMap = {};
                const filesArr = Array.from(inpFiles.files);
                filesArr.forEach((f, idx) => {
                    metaMap[f.name] = {
                        version: store.guessVersionFromName(f.name),
                        notes: inpNote.value.trim(),
                        isLatest: Boolean(chkLatest.checked && idx === filesArr.length - 1)
                    };
                });
                const saved = await store.saveFilesToBrowser(inpFiles.files, metaMap);
                if (chkLatest.checked && saved.length > 0) {
                    await store.setLatestFirmware(saved.at(saved.length - 1).id);
                }
                inpFiles.value = '';
                inpNote.value = '';
                stLine.style.color = '#16a34a';
                stLine.textContent = 'Успешно сохранено файлов: ' + saved.length + '.';
                await renderList();
            } catch (err) {
                stLine.style.color = '#dc2626';
                stLine.textContent = 'Ошибка: ' + err.message;
            } finally {
                btnAddDb.disabled = false;
            }
        };

        btnAddSrv.onclick = async () => {
            if (!inpFiles.files || !inpFiles.files.length) return;
            btnAddSrv.disabled = true;
            try {
                await store.uploadFilesToServer(inpFiles.files);
                stLine.style.color = '#16a34a';
                stLine.textContent = 'Файлы загружены в папку ' + env.folder + ' на сервере.';
                await renderList();
            } catch (err) {
                stLine.style.color = '#dc2626';
                stLine.textContent = err.message;
            } finally {
                btnAddSrv.disabled = !env.allowServerUpload;
            }
        };

        body.appendChild(envBanner);
        body.appendChild(upBox);
        body.appendChild(stLine);
body.appendChild(tableWrap);
body.appendChild(foot);
card.appendChild(hdr);
card.appendChild(body);
backdrop.appendChild(card);
document.body.appendChild(backdrop);
renderList();
}    async function renderList() {
        const wrap = document.getElementById('fwm-table-wrap');
        const store = window.TPMSFirmwareStore;
        if (!wrap || !store) return;

        const items = await store.listFirmwares();
        wrap.innerHTML = '';

        const table = document.createElement('table');
        table.style.cssText = 'width:100%; border-collapse:collapse; font-size:13px; text-align:left;';
        const thead = document.createElement('thead');
        thead.style.cssText = 'background:#f0f4f8; border-bottom:2px solid #d0d7de;';
        const trH = document.createElement('tr');
        new Array('Актуальная', 'Файл прошивки', 'Версия FW', 'Примечание', 'Источник / Размер', 'Действия').forEach(h => {
            const th = document.createElement('th');
            th.style.cssText = 'padding:8px 10px; white-space:nowrap; color:#334155;';
            th.textContent = h;
            trH.appendChild(th);
        });
        thead.appendChild(trH);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        if (!items.length) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 6;
            td.style.cssText = 'padding:18px; text-align:center; color:#888;';
            td.textContent = 'База прошивок пуста. Выберите файлы выше и нажмите «Сохранить в базу сайта».';
            tr.appendChild(td);
            tbody.appendChild(tr);
        } else {
            items.forEach(it => {
                const tr = document.createElement('tr');
                tr.style.cssText = 'border-bottom:1px solid #e2e8f0;' + (it.available ? '' : ' opacity:0.55; background:#f8fafc;');

                const tdLat = document.createElement('td');
                tdLat.style.cssText = 'padding:7px 10px; text-align:center;';
                const radio = document.createElement('input');
                radio.type = 'radio';
                radio.name = 'fwm-latest-radio';
                radio.checked = Boolean(it.isLatest);
                radio.disabled = (it.source !== 'browser');
                radio.title = (it.source === 'browser') ? 'Назначить эталонной версией для проверки в Диагностике' : 'Задаётся в manifest.js';
                radio.onchange = async () => {
                    await store.setLatestFirmware(it.id);
                    await renderList();
                };
                tdLat.appendChild(radio);

                const tdFile = document.createElement('td');
                tdFile.style.cssText = 'padding:7px 10px; font-family:monospace; font-weight:bold; color:#1e293b;';
                tdFile.textContent = it.fileName;

                const tdVer = document.createElement('td');
                tdVer.style.cssText = 'padding:6px 8px;';
                const inpVer = document.createElement('input');
                inpVer.type = 'text';
                inpVer.value = it.version || '';
                inpVer.disabled = (it.source !== 'browser');
                inpVer.style.cssText = 'width:95px; padding:4px 6px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px; font-family:monospace;';

                const tdNote = document.createElement('td');
                tdNote.style.cssText = 'padding:6px 8px;';
                const inpNote = document.createElement('input');
                inpNote.type = 'text';
                inpNote.value = it.notes || '';
                inpNote.disabled = (it.source !== 'browser');
                inpNote.style.cssText = 'width:100%; min-width:140px; padding:4px 6px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px;';

                const saveMeta = async () => {
                    if (it.source !== 'browser') return;
                    await store.updateBrowserFirmwareMeta(it.id, inpVer.value, inpNote.value);
                };
                inpVer.onchange = saveMeta;
                inpNote.onchange = saveMeta;
                tdVer.appendChild(inpVer);
                tdNote.appendChild(inpNote);

                const tdSrc = document.createElement('td');
                tdSrc.style.cssText = 'padding:7px 10px; font-size:11px; color:#475569; white-space:nowrap;';
                const srcLabel = (it.source === 'folder')
                    ? (it.available ? 'Папка firmware/' : 'Папка firmware/ (нужен веб-сервер)')
                    : ('База сайта • ' + fmtDate(it.addedAt));
                tdSrc.textContent = srcLabel + ' • ' + fmtSize(it.size);

                const tdAct = document.createElement('td');
                tdAct.style.cssText = 'padding:7px 10px; white-space:nowrap;';
                if (it.source === 'browser') {
                    const btnDel = document.createElement('button');
                    btnDel.type = 'button';
                    btnDel.textContent = 'Удалить';
                    btnDel.style.cssText = 'background:#fff; color:#dc2626; border:1px solid #fca5a5; padding:3px 8px; font-size:11px;';
                    btnDel.onclick = async () => {
                        if (!confirm('Удалить прошивку «' + it.fileName + '» из базы сайта?')) return;
                        await store.removeBrowserFirmware(it.id);
                        await renderList();
                    };
                    tdAct.appendChild(btnDel);
                } else {
                    tdAct.textContent = '—';
                }

                tr.appendChild(tdLat);
                tr.appendChild(tdFile);
                tr.appendChild(tdVer);
                tr.appendChild(tdNote);
                tr.appendChild(tdSrc);
                tr.appendChild(tdAct);
                tbody.appendChild(tr);
            });
        }

        table.appendChild(tbody);
        wrap.appendChild(table);
    }

    return { open: open, close: close };
})());