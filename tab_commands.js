window.TPMSModules = window.TPMSModules || {};

window.TPMSModules.commands = Object.freeze((function () {
    let rootContainer = null;
    let currentCtx = null;
    let queueList = new Array();
    let reqSeq = 0;
    let selVehicle = 0;
    let selWheelIndex = 0;
    let uploadedFwState = null;

    const STORAGE_KEY = 'tpms_pm_cmd_journal_v1';
    const CMD_DEF_NAME = '_PM_AUTO';
    const FW_CMD_NAME = '_PM_FW_UPD';

    const CMD_CATALOG = new Array(
        { id: 'sensor', label: 'Датчик: прописать / прочитать ID (sensor)', group: 'СКДШ', fields: new Array('hexId'), hint: 'Кликните колесо на схеме. Пустой HEX ID = чтение в param32703' },
        { id: 'tpms_ref', label: 'Давление опорное: бар -> Па (tpms ref)', group: 'СКДШ', fields: new Array('barVal'), hint: 'Кликните колесо. Например 7.5 бар. Пусто = чтение' },
        { id: 'tpms_max', label: 'Верхний предел давления, % (tpms max)', group: 'СКДШ', fields: new Array('pctVal'), hint: 'Кликните колесо. Отклонение вверх, %. Пусто = чтение' },
        { id: 'tpms_min', label: 'Нижний предел давления, % (tpms min)', group: 'СКДШ', fields: new Array('pctVal'), hint: 'Кликните колесо. Отклонение вниз, %. Пусто = чтение' },
        { id: 'tpms_temp', label: 'Порог температуры: °C -> °K (tpms temperature)', group: 'СКДШ', fields: new Array('tempC'), hint: 'Кликните колесо. Например 90 °C. Пусто = чтение' },
        { id: 'tpms_timeout', label: 'Таймаут датчиков, мин (tpms timeout)', group: 'СКДШ', fields: new Array('numVal'), hint: 'Минуты. Пусто = чтение' },
        { id: 'tpms_58', label: 'Предупреждение низкого давления (tpms 5/8)', group: 'СКДШ', fields: new Array('vehicle', 'binVal'), hint: '0/1. Пусто = чтение' },
        { id: 'tpms_leakage', label: 'Детектирование утечек (tpms leakage)', group: 'СКДШ', fields: new Array('vehicle', 'binVal'), hint: '0/1. Пусто = чтение' },
        { id: 'tpms_layout_sel', label: 'Выбор колёсной схемы (tpms layout select)', group: 'СКДШ', fields: new Array('vehicle', 'platform', 'layoutNum'), hint: 'ТС, платформа, номер схемы' },
        { id: 'tpms_layout_cust', label: 'Своя схема (tpms layout custom)', group: 'СКДШ', fields: new Array('vehicle', 'hex32'), hint: 'ТС и маска hex32' },
        { id: 'save', label: 'Сохранить настройки в память (save)', group: 'Общие', fields: new Array(), hint: 'Выполнять после изменений' },
        { id: 'reset', label: 'Перезагрузка блока (reset)', group: 'Общие', fields: new Array(), hint: 'Перезапуск монитора PM' },
        { id: 'format_mem', label: 'Форматировать память: 2 шага (format + format confirm)', group: 'Общие', fields: new Array(), hint: 'Отправляет подряд format и format confirm для лечения зависания памяти PM' },
        { id: 'sync', label: 'Синхронизация времени (sync)', group: 'Общие', fields: new Array('syncSrc', 'sntpSrv'), hint: 'Пусто = чтение' },
        { id: 'timezone', label: 'Часовой пояс, мин от UTC (timezone)', group: 'Общие', fields: new Array('tzMin'), hint: 'Например 180. Пусто = чтение' },
        { id: 'utc', label: 'Обновить время (utc)', group: 'Общие', fields: new Array(), hint: 'Обновление времени' },
        { id: 'gps_hdop', label: 'Макс. HDOP GPS (gps hdop)', group: 'Трекер', fields: new Array('floatVal'), hint: 'Например 4.2. Пусто = чтение' },
        { id: 'track_period', label: 'Период трека, мин (track period)', group: 'Трекер', fields: new Array('numVal'), hint: 'Минуты. Пусто = чтение' },
        { id: 'track_event', label: 'Запись по событиям (track event)', group: 'Трекер', fields: new Array('evtSrc'), hint: 'OFF / ALARM / SENSOR' },
        { id: 'tkph_speed', label: 'Скорость для ТКВЧ (tkph speed)', group: 'Трекер', fields: new Array('spdSrc'), hint: 'GPS или J1939' },
        { id: 'j1939_src', label: 'CAN J1939: источник (j1939 source)', group: 'CAN', fields: new Array('pgnSrc', 'saDec'), hint: 'PGN и адрес SA (dec)' },
        { id: 'j1939_perm', label: 'CAN J1939: посылки (j1939 permit)', group: 'CAN', fields: new Array('pgnPerm', 'binVal'), hint: 'TIRE/VPVDS и 0/1' },
        { id: 'ui_clock', label: 'Экран часов (ui screen clock)', group: 'Экран', fields: new Array('binVal'), hint: '0/1. Пусто = чтение' },
        { id: 'custom', label: 'Произвольная команда вручную', group: 'Ручной', fields: new Array('rawCmd'), hint: 'Точный текст команды' }
    );
    function destroy() { ++reqSeq; rootContainer = null; }

    function render(container, ctx) {
        rootContainer = container;
        currentCtx = ctx;
        buildLayout();
        populateUnits();
        renderCmdFields();
        renderQueue();
        renderJournal();
        refreshFirmwareDropdown();
    }

    function onDataUpdated(ctx) {
        currentCtx = ctx;
        populateUnits();
        renderVehicleSchematic();
    }

    function loadJournal() {
        try {
            const a = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
            return Array.isArray(a) ? a : new Array();
        } catch (e) {
            return new Array();
        }
    }

    function saveJournal(list) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 120)));
        } catch (e) {}
    }

    function makeField(labelText, tag, id, extraStyle) {
        const wrap = document.createElement('div');
        wrap.style.cssText = 'display:flex; flex-direction:column; gap:4px;';
        const lbl = document.createElement('label');
        lbl.style.cssText = 'font-size:12px; font-weight:bold; color:#555;';
        lbl.textContent = labelText;
        const el = document.createElement(tag);
        if (id) el.id = id;
        el.style.cssText = 'padding:6px 9px; border:1px solid #ccc; border-radius:4px; font-size:13px; background:#fff;' + extraStyle;
        wrap.appendChild(lbl);
        wrap.appendChild(el);
        return { wrap: wrap, input: el };
    }

    function mkBtn(text, css, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        if (css) b.style.cssText = css;
        b.onclick = onClick;
        return b;
    }

    function decodeLayoutAxes(layoutRaw) {
        const num = Number(layoutRaw);
        if (!Number.isFinite(num) || num <= 0) return new Array();
        const hex = (num >>> 0).toString(16).toUpperCase().padStart(8, '0');
        const axes = new Array();
        for (let i = 0; i < hex.length; i++) {
            const cnt = parseInt(hex.charAt(i), 16);
            if (cnt > 0) axes.push({ axisNum: axes.length + 1, wheelsCount: cnt });
        }
        return axes;
    }

    function getWheelNames(cnt) {
        if (cnt === 2) return new Array('Л', 'П');
        if (cnt === 4) return new Array('ЛН', 'ЛВ', 'ПВ', 'ПН');
        if (cnt === 6) return new Array('Л1', 'Л2', 'Л3', 'П3', 'П2', 'П1');
        const arr = new Array();
        for (let i = 1; i <= cnt; i++) arr.push('К' + i);
        return arr;
    }

    function formatIdLittleEndian(rawVal) {
        if (rawVal === undefined || rawVal === null) return '-';
        if (typeof rawVal === 'string') return rawVal.trim().toUpperCase() || '-';
        const n = Number(rawVal);
        if (!Number.isFinite(n) || n === 0) return '-';
        const u = (n >>> 0);
        const b0 = (u & 255).toString(16).padStart(2, '0');
        const b1 = ((u >>> 8) & 255).toString(16).padStart(2, '0');
        const b2 = ((u >>> 16) & 255).toString(16).padStart(2, '0');
        const b3 = ((u >>> 24) & 255).toString(16).padStart(2, '0');
        const full = (b0 + b1 + b2 + b3).toUpperCase();
        return full.endsWith('00') ? full.slice(0, 6) : full;
    }
    function buildLayout() {
        if (!rootContainer) return;
        rootContainer.innerHTML = '';
        const main = document.createElement('div');
        main.style.cssText = 'display:flex; flex-direction:column; gap:16px;';

        const cardTop = document.createElement('div');
        cardTop.style.cssText = 'background:#fff; padding:16px 20px; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08);';
        const hTitle = document.createElement('h3');
        hTitle.style.cssText = 'margin:0 0 14px 0; font-size:16px; color:#222;';
        hTitle.textContent = 'Настройка СКДШ по схеме шасси (Layout) и обновление прошивки Pulse Mining';

        const topRow = document.createElement('div');
        topRow.style.cssText = 'display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap; margin-bottom:12px; padding-bottom:12px; border-bottom:1px solid #eee;';
        const fSearch = makeField('Поиск объекта (номер/имя):', 'input', 'cmd-unit-filter', 'width:190px;');
        fSearch.input.type = 'text';
        fSearch.input.placeholder = 'Номер или имя...';
        fSearch.input.oninput = () => populateUnits();

        const fUnit = makeField('Объект:', 'select', 'cmd-unit-select', 'min-width:230px; font-weight:bold;');
        fUnit.input.onchange = () => {
            selVehicle = 0;
            selWheelIndex = 0;
            uploadedFwState = null;
            updateFwStepButtons();
            renderVehicleSchematic();
        };

        const fChan = makeField('Канал:', 'select', 'cmd-link-type', 'width:150px;');
        new Array({ v: 'tcp', t: 'TCP (очередь)' }, { v: '', t: 'Виртуальный (авто)' }).forEach(c => {
            const o = document.createElement('option');
            o.value = c.v;
            o.textContent = c.t;
            fChan.input.appendChild(o);
        });

        const fTimeout = makeField('Очередь (оффлайн):', 'select', 'cmd-timeout', 'width:165px;');
        new Array({ v: '300', t: '5 мин' }, { v: '3600', t: '1 час' }, { v: '43200', t: '12 часов' }, { v: '86400', t: '24 часа' }).forEach(tm => {
            const o = document.createElement('option');
            o.value = tm.v;
            o.textContent = tm.t;
            if (tm.v === '43200') o.selected = true;
            fTimeout.input.appendChild(o);
        });
        topRow.appendChild(fSearch.wrap);
        topRow.appendChild(fUnit.wrap);
        topRow.appendChild(fChan.wrap);
        topRow.appendChild(fTimeout.wrap);

        const fwInfoBar = document.createElement('div');
        fwInfoBar.id = 'cmd-fw-banner';
        fwInfoBar.style.cssText = 'background:#f0f4f8; border:1px solid #cfe0f5; border-radius:4px; padding:8px 12px; font-size:13px; color:#004085; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;';

        const schemaBox = document.createElement('div');
        schemaBox.id = 'cmd-vehicle-schema';
        schemaBox.style.cssText = 'background:#f8fafc; border:1px solid #d0d7de; border-radius:6px; padding:12px 14px; margin-bottom:14px;';
        const cmdRow = document.createElement('div');
        cmdRow.style.cssText = 'display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap; margin-bottom:10px;';
        const fCmdType = makeField('Команда:', 'select', 'cmd-type-select', 'min-width:280px;');
        CMD_CATALOG.forEach(it => {
            const o = document.createElement('option');
            o.value = it.id;
            o.textContent = '[' + it.group + '] ' + it.label;
            fCmdType.input.appendChild(o);
        });
        fCmdType.input.onchange = () => renderCmdFields();

        const fieldsBox = document.createElement('div');
        fieldsBox.id = 'cmd-dynamic-fields';
        fieldsBox.style.cssText = 'display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap;';
        const bAdd = mkBtn('+ В пакет', 'background:#f0f4f8; color:#0052a3; border:1px solid #0066cc; padding:7px 14px; font-size:13px; font-weight:bold;', () => addCurrentToQueue(false));
        const bNow = mkBtn('Отправить сразу', 'padding:7px 16px; font-size:13px;', () => addCurrentToQueue(true));
        cmdRow.appendChild(fCmdType.wrap);
        cmdRow.appendChild(fieldsBox);
        cmdRow.appendChild(bAdd);
        cmdRow.appendChild(bNow);

        const hintBox = document.createElement('div');
        hintBox.id = 'cmd-hint-text';
        hintBox.style.cssText = 'font-size:12px; color:#666; margin-bottom:12px;';
        const queueBox = document.createElement('div');
        queueBox.id = 'cmd-queue-box';
        queueBox.style.cssText = 'background:#f8f9fa; border:1px solid #dee2e6; border-radius:4px; padding:12px; margin-bottom:12px;';

        const fwBox = document.createElement('div');
        fwBox.style.cssText = 'background:#fffdf5; border:1px solid #ffeeba; border-radius:4px; padding:12px; margin-bottom:10px; display:flex; flex-direction:column; gap:8px;';
        const fwHeadRow = document.createElement('div');
        fwHeadRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;';
        const fwTitle = document.createElement('div');
        fwTitle.style.cssText = 'font-size:13px; font-weight:bold; color:#856404;';
        fwTitle.textContent = 'Обновление прошивки Pulse Mining (Шаг 1: загрузка на Wialon -> Шаг 2: отправка по TCP):';
        const bLibFw = mkBtn('Библиотека прошивок (база сайта)...', 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:5px 11px; font-size:12px; font-weight:bold;', () => {
            if (window.TPMSWidgets && window.TPMSWidgets.firmwareModal) {
                window.TPMSWidgets.firmwareModal.open(() => refreshFirmwareDropdown());
            } else {
                alert('Модуль firmware_modal.js не подключен в index.html.');
            }
        });
        fwHeadRow.appendChild(fwTitle);
        fwHeadRow.appendChild(bLibFw);

        const fwCtrl = document.createElement('div');
        fwCtrl.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap;';
        const selFwMode = document.createElement('select');
        selFwMode.id = 'cmd-fw-source-mode';
        selFwMode.style.cssText = 'padding:6px 9px; border:1px solid #ccc; border-radius:4px; font-size:13px; background:#fff; font-weight:bold;';
        new Array({ v: 'db', t: 'Из базы сайта' }, { v: 'pc', t: 'Файл с ПК напрямую' }).forEach(m => {
            const o = document.createElement('option');
            o.value = m.v;
            o.textContent = m.t;
            selFwMode.appendChild(o);
        });

        const selFwDb = document.createElement('select');
        selFwDb.id = 'cmd-fw-db-select';
        selFwDb.style.cssText = 'padding:6px 9px; border:1px solid #ccc; border-radius:4px; font-size:13px; background:#fff; min-width:240px;';
        selFwDb.onchange = () => { uploadedFwState = null; updateFwStepButtons(); };
        const pcWrap = document.createElement('div');
        pcWrap.id = 'cmd-fw-pc-wrap';
        pcWrap.style.cssText = 'display:none; gap:8px; align-items:center; flex-wrap:wrap;';
        const fwInp = document.createElement('input');
        fwInp.id = 'cmd-fw-file';
        fwInp.type = 'file';
        fwInp.style.cssText = 'font-size:13px; padding:4px; border:1px solid #ccc; border-radius:4px; background:#fff;';
        fwInp.onchange = () => { uploadedFwState = null; updateFwStepButtons(); };

        const lblSaveDb = document.createElement('label');
        lblSaveDb.style.cssText = 'display:inline-flex; align-items:center; gap:4px; font-size:12px; color:#475569; cursor:pointer; user-select:none;';
        const chkSaveDb = document.createElement('input');
        chkSaveDb.type = 'checkbox';
        chkSaveDb.id = 'cmd-fw-save-db';
        chkSaveDb.checked = true;
        lblSaveDb.appendChild(chkSaveDb);
        lblSaveDb.appendChild(document.createTextNode('Сохранить в базу сайта'));
        pcWrap.appendChild(fwInp);
        pcWrap.appendChild(lblSaveDb);

        selFwMode.onchange = () => {
            uploadedFwState = null;
            updateFwStepButtons();
            const isDb = (selFwMode.value === 'db');
            selFwDb.style.display = isDb ? 'inline-block' : 'none';
            pcWrap.style.display = isDb ? 'none' : 'inline-flex';
        };

        const bUpFw = mkBtn('1. Загрузить файл на Wialon', 'background:#0066cc; padding:7px 14px; font-size:13px;', () => uploadFirmwareOnly());
        bUpFw.id = 'cmd-btn-upload-fw';
        const bSendFw = mkBtn('2. Отправить прошивку (TCP)', 'background:#d9534f; padding:7px 14px; font-size:13px; opacity:0.5;', () => sendUploadedFirmware());
        bSendFw.id = 'cmd-btn-send-fw';
        bSendFw.disabled = true;
        const bDelFw = mkBtn('Удалить команду FW с объекта', 'background:#fff; color:#666; border:1px solid #ccc; padding:6px 12px; font-size:12px;', () => manualRemoveFwCommand());

        fwCtrl.appendChild(selFwMode);
        fwCtrl.appendChild(selFwDb);
        fwCtrl.appendChild(pcWrap);
        fwCtrl.appendChild(bUpFw);
        fwCtrl.appendChild(bSendFw);
        fwCtrl.appendChild(bDelFw);
        fwBox.appendChild(fwHeadRow);
        fwBox.appendChild(fwCtrl);

        const statusEl = document.createElement('div');
        statusEl.id = 'cmd-send-status';
        statusEl.style.cssText = 'font-size:13px; font-weight:bold; margin-top:6px;';
        cardTop.appendChild(hTitle);
        cardTop.appendChild(topRow);
        cardTop.appendChild(fwInfoBar);
        cardTop.appendChild(schemaBox);
        cardTop.appendChild(cmdRow);
        cardTop.appendChild(hintBox);
        cardTop.appendChild(queueBox);
        cardTop.appendChild(fwBox);
        cardTop.appendChild(statusEl);

        const cardJ = document.createElement('div');
        cardJ.style.cssText = 'background:#fff; padding:16px 20px; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08);';
        const jTop = document.createElement('div');
        jTop.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;';
        const jTitle = document.createElement('h3');
        jTitle.style.cssText = 'margin:0; font-size:15px; color:#222;';
        jTitle.textContent = 'Журнал команд и ответов (param32703 / FW)';
        const jBtns = document.createElement('div');
        jBtns.style.cssText = 'display:flex; gap:8px; flex-wrap:wrap;';
        const bChk = mkBtn('Проверить ответы (param32703 / FW)', 'background:#28a745; padding:6px 14px; font-size:13px;', () => checkResponsesFromWialon());
        bChk.id = 'cmd-btn-check';
        const bClrJ = mkBtn('Очистить журнал', 'background:#fff; color:#666; border:1px solid #ccc; padding:6px 10px; font-size:12px;', () => { saveJournal(new Array()); renderJournal(); });
        jBtns.appendChild(bChk);
        jBtns.appendChild(bClrJ);
        jTop.appendChild(jTitle);
        jTop.appendChild(jBtns);

        const jStatus = document.createElement('div');
        jStatus.id = 'cmd-journal-status';
        jStatus.style.cssText = 'font-size:12px; color:#666; margin-bottom:10px;';
        const jWrap = document.createElement('div');
        jWrap.id = 'cmd-journal-wrap';
        jWrap.style.cssText = 'overflow-x:auto; max-height:360px; border:1px solid #e0e0e0; border-radius:4px;';
        cardJ.appendChild(jTop);
        cardJ.appendChild(jStatus);
        cardJ.appendChild(jWrap);

        main.appendChild(cardTop);
        main.appendChild(cardJ);
        rootContainer.appendChild(main);
    }

    function updateFwStepButtons() {
        const bSend = document.getElementById('cmd-btn-send-fw');
        const sel = document.getElementById('cmd-unit-select');
        if (!bSend || !sel) return;
        const ready = uploadedFwState && String(uploadedFwState.unitId) === sel.value;
        bSend.disabled = !ready;
        bSend.style.opacity = ready ? '1' : '0.5';
    }
    function renderVehicleSchematic() {
        const bar = document.getElementById('cmd-fw-banner');
        const box = document.getElementById('cmd-vehicle-schema');
        const sel = document.getElementById('cmd-unit-select');
        if (!box || !sel || !currentCtx) return;

        const unitId = Number(sel.value);
        const unit = (currentCtx.units || new Array()).find(u => u.id === unitId);
        const st = currentCtx.getUnitState ? currentCtx.getUnitState(unitId) : { workParams: (unit && unit.lmsg && unit.lmsg.p) || {}, fwVersion: '', updateProgress: null, workTime: 0 };
        const p = st.workParams || {};

        if (bar) {
            bar.innerHTML = '';
            const fwVer = st.fwVersion || 'нет данных';
            const fwProg = (st.updateProgress !== null && st.updateProgress !== undefined) ? (st.updateProgress + '%') : '-';
            const workT = st.workTime ? currentCtx.formatTime(st.workTime) : 'нет данных';
            const sp = document.createElement('span');
            sp.textContent = 'Версия FW (param32700): ' + fwVer + ' | Прогресс (param32702): ' + fwProg + ' | Рабочий пакет: ' + workT;
            const bRef = mkBtn('Обновить данные', 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:3px 10px; font-size:12px;', () => { if (currentCtx.refreshData) currentCtx.refreshData(); });
            bar.appendChild(sp);
            bar.appendChild(bRef);
        }

        box.innerHTML = '';
        const vehicles = new Array();
        for (let v = 1; v <= 5; v++) {
            const key = 'param4' + v + '00';
            if (Object.prototype.hasOwnProperty.call(p, key)) {
                const rawVal = Number(Reflect.get(p, key));
                const axes = decodeLayoutAxes(rawVal);
                if (axes.length > 0) vehicles.push({ vNum: v, vehIdx: v - 1, rawHex: (rawVal >>> 0).toString(16).toUpperCase().padStart(8, '0'), axes: axes });
            }
        }

        const topInfo = document.createElement('div');
        topInfo.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;';
        const lbl = document.createElement('strong');
        lbl.style.cssText = 'font-size:13px; color:#222;';
        lbl.textContent = 'Схема шасси по параметру монитора Layout (кликните по колесу для выбора позиции):';
        const selBadge = document.createElement('span');
        selBadge.id = 'cmd-wheel-badge';
        selBadge.style.cssText = 'background:#e6f0ff; color:#004085; border:1px solid #b8daff; padding:3px 10px; border-radius:4px; font-size:12px; font-weight:bold;';
        selBadge.textContent = 'Выбрано: ТС ' + selVehicle + ', Индекс колеса ' + selWheelIndex;
        topInfo.appendChild(lbl);
        topInfo.appendChild(selBadge);
        box.appendChild(topInfo);

        if (!vehicles.length) {
            const noL = document.createElement('div');
            noL.style.cssText = 'font-size:12px; color:#856404; background:#fff8e6; padding:8px 10px; border-radius:4px; border:1px solid #ffeeba;';
            noL.textContent = 'Параметр схемы Layout (param4100..param4500) пока не получен. Укажите индекс вручную ниже.';
            box.appendChild(noL);
            const manRow = document.createElement('div');
            manRow.style.cssText = 'display:flex; gap:10px; align-items:center; margin-top:8px;';
            const fV = makeField('ТС (0..4):', 'input', 'man-veh', 'width:70px;');
            fV.input.type = 'number'; fV.input.min = '0'; fV.input.max = '4'; fV.input.value = String(selVehicle);
            fV.input.oninput = () => { selVehicle = Number(fV.input.value) || 0; updateWheelBadge(); };
            const fI = makeField('Индекс колеса (0..31):', 'input', 'man-idx', 'width:90px;');
            fI.input.type = 'number'; fI.input.min = '0'; fI.input.max = '31'; fI.input.value = String(selWheelIndex);
            fI.input.oninput = () => { selWheelIndex = Number(fI.input.value) || 0; updateWheelBadge(); };
            manRow.appendChild(fV.wrap);
            manRow.appendChild(fI.wrap);
            box.appendChild(manRow);
            return;
        }
        const wrapFlex = document.createElement('div');
        wrapFlex.style.cssText = 'display:flex; gap:20px; flex-wrap:wrap; align-items:flex-start;';
        vehicles.forEach(veh => {
            const vCard = document.createElement('div');
            vCard.style.cssText = 'background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:10px 14px; min-width:290px;';
            const vHead = document.createElement('div');
            vHead.style.cssText = 'font-size:12px; font-weight:bold; color:#334155; margin-bottom:8px; text-align:center;';
            vHead.textContent = 'ТС #' + veh.vehIdx + ' (param4' + veh.vNum + '00 = 0x' + veh.rawHex + ')';
            vCard.appendChild(vHead);

            let wheelCounter = 0;
            veh.axes.forEach(ax => {
                const axRow = document.createElement('div');
                axRow.style.cssText = 'display:flex; justify-content:center; align-items:center; gap:6px; margin-bottom:8px;';
                const names = getWheelNames(ax.wheelsCount);
                const half = Math.floor(ax.wheelsCount / 2);

                for (let w = 1; w <= ax.wheelsCount; w++) {
                    if (w === half + 1) {
                        const axleLine = document.createElement('div');
                        axleLine.style.cssText = 'width:26px; height:4px; background:#64748b; border-radius:2px;';
                        axRow.appendChild(axleLine);
                    }
                    const thisVeh = veh.vehIdx, thisIdx = wheelCounter++;
                    const pPress = Reflect.get(p, 'param' + veh.vNum + ax.axisNum + w);
                    const pTemp = Reflect.get(p, 'param9' + veh.vNum + ax.axisNum + w);
                    const pId = Reflect.get(p, 'param1' + veh.vNum + ax.axisNum + w);

                    const barStr = (pPress !== undefined && Number.isFinite(Number(pPress))) ? ((Math.round((Number(pPress) / 100000) * 10) / 10) + ' bar') : '-';
                    const tmpStr = (pTemp !== undefined && Number.isFinite(Number(pTemp))) ? (Math.round(Number(pTemp) - 273.15) + '°C') : '';
                    const idStr = formatIdLittleEndian(pId);

                    const isSelected = (selVehicle === thisVeh && selWheelIndex === thisIdx);
                    const wBtn = document.createElement('div');
                    wBtn.style.cssText = 'cursor:pointer; border-radius:5px; padding:5px 6px; min-width:68px; text-align:center; font-size:11px; line-height:1.25; ' +
                        (isSelected ? 'background:#0066cc; color:#fff; border:2px solid #003d7a;' : 'background:#f1f5f9; color:#1e293b; border:1px solid #94a3b8;');
                    wBtn.innerHTML = '<div style="font-weight:bold;">' + ax.axisNum + 'ось ' + names.at(w - 1) + ' [#' + thisIdx + ']</div>' +
                                     '<div style="font-family:monospace; font-size:10px;">ID: ' + idStr + '</div>' +
                                     '<div>' + barStr + (tmpStr ? (' / ' + tmpStr) : '') + '</div>';
                    wBtn.onclick = () => { selVehicle = thisVeh; selWheelIndex = thisIdx; renderVehicleSchematic(); };
                    axRow.appendChild(wBtn);
                }
                vCard.appendChild(axRow);
            });
            wrapFlex.appendChild(vCard);
        });
        box.appendChild(wrapFlex);
    }

    function updateWheelBadge() {
        const b = document.getElementById('cmd-wheel-badge');
        if (b) b.textContent = 'Выбрано: ТС ' + selVehicle + ', Индекс колеса ' + selWheelIndex;
    }

    function populateUnits() {
        const sel = document.getElementById('cmd-unit-select');
        if (!sel || !currentCtx) return;
        const q = (document.getElementById('cmd-unit-filter')?.value || '').trim().toLowerCase();
        const prev = sel.value;
        sel.innerHTML = '';
        const units = (currentCtx.units || new Array()).slice().sort((a, b) => (a.nm || '').toLowerCase().localeCompare((b.nm || '').toLowerCase(), 'ru', { numeric: true }));
        units.forEach(u => {
            const name = u.nm || ('ID ' + u.id);
            if (q && !name.toLowerCase().includes(q)) return;
            const o = document.createElement('option');
            o.value = String(u.id);
            o.textContent = name;
            sel.appendChild(o);
        });
        if (prev && Array.from(sel.options).some(o => o.value === prev)) sel.value = prev;
        renderVehicleSchematic();
    }

    function renderCmdFields() {
        const typeId = document.getElementById('cmd-type-select')?.value;
        const box = document.getElementById('cmd-dynamic-fields');
        const hintEl = document.getElementById('cmd-hint-text');
        if (!box) return;
        box.innerHTML = '';
        const meta = CMD_CATALOG.find(c => c.id === typeId);
        if (!meta) return;
        if (hintEl) hintEl.textContent = meta.hint || '';

        const addSel = (lbl, id, w, opts) => {
            const fld = makeField(lbl, 'select', id, 'width:' + w + 'px;');
            opts.forEach(it => { const o = document.createElement('option'); o.value = it.v; o.textContent = it.t; fld.input.appendChild(o); });
            box.appendChild(fld.wrap);
        };
        const addInp = (lbl, id, w, type, ph, step) => {
            const fld = makeField(lbl, 'input', id, 'width:' + w + 'px;');
            fld.input.type = type; if (ph) fld.input.placeholder = ph; if (step) fld.input.step = step;
            box.appendChild(fld.wrap); return fld.input;
        };

        meta.fields.forEach(f => {
            if (f === 'vehicle') addSel('ТС (0..4):', 'cf-vehicle', 75, new Array({ v: '0', t: '0' }, { v: '1', t: '1' }, { v: '2', t: '2' }, { v: '3', t: '3' }, { v: '4', t: '4' }));
            else if (f === 'hexId') { const inp = addInp('HEX ID датчика:', 'cf-hexId', 120, 'text', '4FEDA5'); inp.maxLength = 8; inp.style.textTransform = 'uppercase'; }
            else if (f === 'barVal') addInp('Давление (bar):', 'cf-barVal', 115, 'number', '7.5', '0.1');
            else if (f === 'pctVal') addInp('Отклонение (%):', 'cf-pctVal', 115, 'number', '20', '1');
            else if (f === 'tempC') addInp('Темп. (°C):', 'cf-tempC', 110, 'number', '90', '1');
            else if (f === 'numVal') addInp('Значение:', 'cf-numVal', 110, 'number', 'Пусто=чт.', '1');
            else if (f === 'floatVal') addInp('HDOP:', 'cf-floatVal', 105, 'number', '4.2', '0.1');
            else if (f === 'tzMin') addInp('Мин от UTC:', 'cf-tzMin', 110, 'number', '180', '30');
            else if (f === 'binVal') addSel('Режим:', 'cf-binVal', 135, new Array({ v: '', t: 'Чтение' }, { v: '1', t: '1 - Разрешить' }, { v: '0', t: '0 - Запретить' }));
            else if (f === 'syncSrc') addSel('Источник:', 'cf-syncSrc', 130, new Array({ v: '', t: 'Чтение' }, { v: 'GPS', t: 'GPS' }, { v: 'WIALON', t: 'WIALON' }, { v: 'SNTP', t: 'SNTP' }, { v: 'OFF', t: 'OFF' }));
            else if (f === 'sntpSrv') addInp('SNTP сервер:', 'cf-sntpSrv', 150, 'text', 'pool.ntp.org');
            else if (f === 'evtSrc') addSel('Событие:', 'cf-evtSrc', 135, new Array({ v: '', t: 'Чтение' }, { v: 'SENSOR', t: 'SENSOR' }, { v: 'ALARM', t: 'ALARM' }, { v: 'OFF', t: 'OFF' }));
            else if (f === 'spdSrc') addSel('Скорость:', 'cf-spdSrc', 130, new Array({ v: '', t: 'Чтение' }, { v: 'GPS', t: 'GPS' }, { v: 'J1939', t: 'J1939' }));
            else if (f === 'pgnSrc') addSel('PGN:', 'cf-pgnSrc', 110, new Array({ v: 'CCVS', t: 'CCVS' }, { v: 'VD', t: 'VD' }, { v: 'HOURS', t: 'HOURS' }));
            else if (f === 'saDec') addInp('SA (dec):', 'cf-saDec', 95, 'number', '0', '1');
            else if (f === 'pgnPerm') addSel('PGN:', 'cf-pgnPerm', 110, new Array({ v: 'TIRE', t: 'TIRE' }, { v: 'VPVDS', t: 'VPVDS' }));
            else if (f === 'platform') addInp('Платформа:', 'cf-platform', 95, 'number', '0', '1');
            else if (f === 'layoutNum') addInp('Схема №:', 'cf-layoutNum', 95, 'number', '0', '1');
            else if (f === 'hex32') addInp('Маска hex32:', 'cf-hex32', 140, 'text', '0000003F');
            else if (f === 'rawCmd') addInp('Команда:', 'cf-rawCmd', 250, 'text', 'sensor 0 3 4FEDA5');
        });
    }
    function buildCommandText() {
        const typeId = document.getElementById('cmd-type-select')?.value;
        const g = (id) => (document.getElementById(id)?.value || '').trim();
        const veh = String(selVehicle), idx = String(selWheelIndex), fVeh = g('cf-vehicle') || veh;

        if (typeId === 'sensor') {
            const hex = g('cf-hexId').toUpperCase();
            if (hex && !/^[0-9A-F]{1,8}$/.test(hex)) throw new Error('HEX ID должен содержать только 0-9 и A-F.');
            return hex ? ('sensor ' + veh + ' ' + idx + ' ' + hex) : ('sensor ' + veh + ' ' + idx);
        }
        if (typeId === 'tpms_ref') {
            const bar = g('cf-barVal');
            if (!bar) return 'tpms ref ' + veh + ' ' + idx;
            const pa = Math.round(Number(bar) * 100000);
            if (!Number.isFinite(pa) || pa <= 0) throw new Error('Укажите корректное давление в барах.');
            return 'tpms ref ' + veh + ' ' + idx + ' ' + pa;
        }
        if (typeId === 'tpms_max') { const p = g('cf-pctVal'); return p ? ('tpms max ' + veh + ' ' + idx + ' ' + p) : ('tpms max ' + veh + ' ' + idx); }
        if (typeId === 'tpms_min') { const p = g('cf-pctVal'); return p ? ('tpms min ' + veh + ' ' + idx + ' ' + p) : ('tpms min ' + veh + ' ' + idx); }
        if (typeId === 'tpms_temp') {
            const tc = g('cf-tempC');
            if (!tc) return 'tpms temperature ' + veh + ' ' + idx;
            const tk = Math.round((Number(tc) + 273.15) * 100) / 100;
            if (!Number.isFinite(tk) || tk <= 0) throw new Error('Укажите корректную температуру в °C.');
            return 'tpms temperature ' + veh + ' ' + idx + ' ' + tk;
        }
        if (typeId === 'tpms_timeout') { const v = g('cf-numVal'); return v ? ('tpms timeout ' + v) : 'tpms timeout'; }
        if (typeId === 'tpms_58') { const v = g('cf-binVal'); return v ? ('tpms 5/8 ' + fVeh + ' ' + v) : ('tpms 5/8 ' + fVeh); }
        if (typeId === 'tpms_leakage') { const v = g('cf-binVal'); return v ? ('tpms leakage ' + fVeh + ' ' + v) : ('tpms leakage ' + fVeh); }
        if (typeId === 'tpms_layout_sel') { const pl = g('cf-platform'), ln = g('cf-layoutNum'); if (!pl || !ln) throw new Error('Укажите платформу и схему.'); return 'tpms layout select ' + fVeh + ' ' + pl + ' ' + ln; }
        if (typeId === 'tpms_layout_cust') { const h = g('cf-hex32').toUpperCase(); if (!h) throw new Error('Укажите hex32.'); return 'tpms layout custom ' + fVeh + ' ' + h; }
        if (typeId === 'save' || typeId === 'reset' || typeId === 'utc') return typeId;
        if (typeId === 'sync') { const s = g('cf-syncSrc'), srv = g('cf-sntpSrv'); if (!s) return 'sync'; if (s === 'SNTP' && !srv) throw new Error('Укажите SNTP сервер.'); return s === 'SNTP' ? ('sync SNTP ' + srv) : ('sync ' + s); }
        if (typeId === 'timezone') { const v = g('cf-tzMin'); return v ? ('timezone ' + v) : 'timezone'; }
        if (typeId === 'gps_hdop') { const v = g('cf-floatVal'); return v ? ('gps hdop ' + v) : 'gps hdop'; }
        if (typeId === 'track_period') { const v = g('cf-numVal'); return v ? ('track period ' + v) : 'track period'; }
        if (typeId === 'track_event') { const v = g('cf-evtSrc'); return v ? ('track event ' + v) : 'track event'; }
        if (typeId === 'tkph_speed') { const v = g('cf-spdSrc'); return v ? ('tkph speed ' + v) : 'tkph speed'; }
        if (typeId === 'j1939_src') { const sa = g('cf-saDec'); if (!sa) throw new Error('Укажите SA.'); return 'j1939 source ' + g('cf-pgnSrc') + ' ' + sa; }
        if (typeId === 'j1939_perm') return 'j1939 permit ' + g('cf-pgnPerm') + ' ' + (g('cf-binVal') || '1');
        if (typeId === 'ui_clock') { const v = g('cf-binVal'); return v ? ('ui screen clock ' + v) : 'ui screen clock'; }
        if (typeId === 'custom') { const r = g('cf-rawCmd'); if (!r) throw new Error('Введите команду.'); return r; }
        throw new Error('Неизвестная команда.');
    }

    function addCurrentToQueue(sendNow) {
        const statusEl = document.getElementById('cmd-send-status');
        try {
            const typeId = document.getElementById('cmd-type-select')?.value;
            if (typeId === 'format_mem') {
                const pair = new Array('format', 'format confirm');
                if (sendNow) executeCommandBatch(pair);
                else { queueList.push('format', 'format confirm'); renderQueue(); if (statusEl) { statusEl.style.color = '#0052a3'; statusEl.textContent = 'Добавлено в пакет: format + format confirm'; } }
                return;
            }
            const cmdText = buildCommandText();
            if (sendNow) executeCommandBatch(new Array(cmdText));
            else { queueList.push(cmdText); renderQueue(); if (statusEl) { statusEl.style.color = '#0052a3'; statusEl.textContent = 'Добавлено в пакет: ' + cmdText; } }
        } catch (err) { if (statusEl) { statusEl.style.color = '#d9534f'; statusEl.textContent = 'Ошибка: ' + err.message; } }
    }

    function renderQueue() {
        const box = document.getElementById('cmd-queue-box');
        if (!box) return;
        box.innerHTML = '';
        const header = document.createElement('div');
        header.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;';
        const lbl = document.createElement('strong');
        lbl.style.cssText = 'font-size:13px; color:#333;';
        lbl.textContent = 'Пакет текстовых команд (' + queueList.length + '):';

        const btns = document.createElement('div');
        btns.style.cssText = 'display:flex; gap:6px; flex-wrap:wrap;';
        btns.appendChild(mkBtn('+ Добавить save', 'background:#fff; color:#28a745; border:1px solid #28a745; padding:4px 9px; font-size:12px;', () => { queueList.push('save'); renderQueue(); }));
        btns.appendChild(mkBtn('Очистить', 'background:#fff; color:#666; border:1px solid #ccc; padding:4px 9px; font-size:12px;', () => { queueList = new Array(); renderQueue(); }));
        const bSend = mkBtn('Отправить весь пакет (' + queueList.length + ')', 'padding:5px 14px; font-size:12px;', () => { const b = queueList.slice(); queueList = new Array(); renderQueue(); executeCommandBatch(b); });
        bSend.disabled = (queueList.length === 0);
        btns.appendChild(bSend);
        header.appendChild(lbl); header.appendChild(btns); box.appendChild(header);

        if (!queueList.length) {
            const emp = document.createElement('div');
            emp.style.cssText = 'font-size:12px; color:#888;';
            emp.textContent = 'Пакет пуст. Выберите колесо на схеме, введите параметры и нажмите «+ В пакет» или «Отправить сразу».';
            box.appendChild(emp);
            return;
        }
        queueList.forEach((cmd, idx) => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; background:#fff; border:1px solid #ddd; padding:4px 10px; border-radius:4px; font-family:monospace; font-size:13px; margin-bottom:4px;';
            const sp = document.createElement('span'); sp.textContent = (idx + 1) + '. ' + cmd;
            const dl = mkBtn('X', 'background:transparent; color:#d9534f; border:none; padding:2px 6px; font-weight:bold;', () => { queueList.splice(idx, 1); renderQueue(); });
            row.appendChild(sp); row.appendChild(dl); box.appendChild(row);
        });
    }

    async function removeNamedCommandDefs(unitId, targetName) {
        const res = await currentCtx.auth.callApi('core/search_item', { id: unitId, flags: 524289 });
        const cmds = (res && res.item && Array.isArray(res.item.cmds)) ? res.item.cmds : new Array();
        for (let i = 0; i < cmds.length; i++) {
            const c = cmds.at(i);
            if (c && c.n === targetName) await currentCtx.auth.callApi('unit/update_command_definition', { itemId: unitId, id: c.id, callMode: 'delete' }).catch(() => {});
        }
    }

    async function createFreshFwCommand(unitId) {
        await removeNamedCommandDefs(unitId, FW_CMD_NAME);
        const created = await currentCtx.auth.callApi('unit/update_command_definition', { itemId: unitId, id: 0, callMode: 'create', n: FW_CMD_NAME, c: 'snd_fw', l: 'tcp', p: '', a: 0 });
        if (Array.isArray(created) && created.length > 1 && created.at(1) && created.at(1).id) return { id: created.at(1).id, name: FW_CMD_NAME };
        const res2 = await currentCtx.auth.callApi('core/search_item', { id: unitId, flags: 524289 });
        const cmds2 = (res2 && res2.item && Array.isArray(res2.item.cmds)) ? res2.item.cmds : new Array();
        const found2 = cmds2.find(c => c && c.n === FW_CMD_NAME);
        if (!found2) throw new Error('Не удалось создать команду прошивки в Wialon.');
        return { id: found2.id, name: found2.n };
    }

    async function ensureTextCommandDef(unitId, linkType) {
        const res = await currentCtx.auth.callApi('core/search_item', { id: unitId, flags: 524289 });
        const cmds = (res && res.item && Array.isArray(res.item.cmds)) ? res.item.cmds : new Array();
        const ex = cmds.find(c => c && c.n === CMD_DEF_NAME && c.c === 'custom_msg');
        if (ex) {
            if (ex.l !== linkType || Number(ex.a) !== 1) await currentCtx.auth.callApi('unit/update_command_definition', { itemId: unitId, id: ex.id, callMode: 'update', n: ex.n, c: 'custom_msg', l: linkType, p: '', a: 1 });
            return { id: ex.id, name: ex.n };
        }
        await currentCtx.auth.callApi('unit/update_command_definition', { itemId: unitId, id: 0, callMode: 'create', n: CMD_DEF_NAME, c: 'custom_msg', l: linkType, p: '', a: 1 });
        return { id: 0, name: CMD_DEF_NAME };
    }

    async function manualRemoveFwCommand() {
        const sel = document.getElementById('cmd-unit-select'), statusEl = document.getElementById('cmd-send-status');
        if (!sel || !sel.value || !currentCtx) return;
try { await removeNamedCommandDefs(Number(sel.value), FW_CMD_NAME); uploadedFwState = null; updateFwStepButtons(); statusEl.style.color = '#28a745'; statusEl.textContent = 'Временная команда FW удалена с объекта.'; }
catch (err) { statusEl.style.color = '#d9534f'; statusEl.textContent = 'Ошибка: ' + err.message; }
}
async function refreshFirmwareDropdown() {
const selDb = document.getElementById('cmd-fw-db-select');
const selMode = document.getElementById('cmd-fw-source-mode');
const pcWrap = document.getElementById('cmd-fw-pc-wrap');
if (!selDb) return;
const prev = selDb.value;
selDb.innerHTML = '';
const list = (window.TPMSFirmwareStore) ? await window.TPMSFirmwareStore.listFirmwares() : new Array();
const availList = list.filter(x => x.available);
if (!availList.length) {
const o = document.createElement('option');
o.value = '';
o.textContent = '— В базе нет прошивок (нажмите «Библиотека...») —';
selDb.appendChild(o);
if (selMode && pcWrap && !prev) {
selMode.value = 'pc';
selDb.style.display = 'none';
pcWrap.style.display = 'inline-flex';
}
return;
}
availList.forEach(it => {
const o = document.createElement('option');
o.value = it.id;
const badge = it.isLatest ? '[Актуальная] ' : '';
o.textContent = badge + it.fileName + (it.version ? (' (FW: ' + it.version + ')') : '');
selDb.appendChild(o);
});
if (prev && availList.some(x => x.id === prev)) {
selDb.value = prev;
}
if (selMode && pcWrap) {
selMode.value = 'db';
selDb.style.display = 'inline-block';
pcWrap.style.display = 'none';
}
} async function uploadFirmwareOnly() {
        const sel = document.getElementById('cmd-unit-select'), modeEl = document.getElementById('cmd-fw-source-mode'), dbSelEl = document.getElementById('cmd-fw-db-select');
        const fileEl = document.getElementById('cmd-fw-file'), saveDbEl = document.getElementById('cmd-fw-save-db'), statusEl = document.getElementById('cmd-send-status'), btnUp = document.getElementById('cmd-btn-upload-fw');
        if (!sel || !sel.value || !currentCtx) return;

        const unitId = Number(sel.value), mode = modeEl ? modeEl.value : 'pc';
        let uploadBlob = null, uploadFileName = '';

        try {
            if (mode === 'db') {
                const fwId = dbSelEl ? dbSelEl.value : '';
                if (!fwId || !window.TPMSFirmwareStore) { statusEl.style.color = '#d9534f'; statusEl.textContent = 'Выберите прошивку из базы сайта или переключитесь на «Файл с ПК напрямую».'; return; }
                const fwObj = await window.TPMSFirmwareStore.getFirmwareBlob(fwId);
                uploadBlob = fwObj.blob; uploadFileName = fwObj.fileName;
            } else {
                const file = (fileEl && fileEl.files && fileEl.files.length > 0) ? fileEl.files.item(0) : null;
                if (!file) { statusEl.style.color = '#d9534f'; statusEl.textContent = 'Сначала выберите файл прошивки с ПК.'; return; }
                uploadBlob = file; uploadFileName = file.name;
                if (saveDbEl && saveDbEl.checked && window.TPMSFirmwareStore) {
                    await window.TPMSFirmwareStore.saveFilesToBrowser(new Array(file), {});
                    await refreshFirmwareDropdown();
                }
            }
        } catch (prepErr) { statusEl.style.color = '#d9534f'; statusEl.textContent = 'Ошибка подготовки файла: ' + prepErr.message; return; }

        btnUp.disabled = true; statusEl.style.color = '#666'; statusEl.textContent = 'Шаг 1: загрузка файла "' + uploadFileName + '" на сервер Wialon...';
        try {
            const cmdDef = await createFreshFwCommand(unitId), sid = await currentCtx.auth.getSid(), fd = new FormData();
            fd.append('sid', sid); fd.append('svc', 'unit/upload_cfg'); fd.append('params', JSON.stringify({ itemId: unitId, id: cmdDef.id })); fd.append('file', uploadBlob, uploadFileName);
            const resp = await fetch(currentCtx.auth.getBaseUrl() + '/wialon/ajax.html', { method: 'POST', body: fd });
            const upData = await resp.json();
            if (upData && upData.error) throw new Error('Ошибка загрузки файла (код ' + upData.error + ')');
            uploadedFwState = { unitId: unitId, cmdName: cmdDef.name, fileName: uploadFileName }; updateFwStepButtons();
            statusEl.style.color = '#0052a3'; statusEl.textContent = 'Шаг 1 выполнен: файл "' + uploadFileName + '" загружен на Wialon. Нажмите «2. Отправить прошивку (TCP)».';
        } catch (err) { uploadedFwState = null; updateFwStepButtons(); statusEl.style.color = '#d9534f'; statusEl.textContent = 'Ошибка загрузки: ' + err.message; }
        finally { btnUp.disabled = false; }
    }

    async function sendUploadedFirmware() {
        const sel = document.getElementById('cmd-unit-select'), toEl = document.getElementById('cmd-timeout'), statusEl = document.getElementById('cmd-send-status'), btnSend = document.getElementById('cmd-btn-send-fw');
        if (!sel || !sel.value || !currentCtx || !uploadedFwState || String(uploadedFwState.unitId) !== sel.value) return;
        const unitId = Number(sel.value), unit = (currentCtx.units || new Array()).find(u => u.id === unitId), unitName = unit ? (unit.nm || ('ID ' + unit.id)) : ('ID ' + unitId), timeoutSec = Number(toEl ? toEl.value : 43200), fName = uploadedFwState.fileName;

        const guard = window.TPMSDiag && window.TPMSDiag.fwGuard;
        const store = window.TPMSFirmwareStore;
        if (guard && unit) {
            const st = currentCtx.getUnitState ? currentCtx.getUnitState(unitId) : { fwVersion: '' };
            const targetVer = store ? store.guessVersionFromName(fName) : '';
            const risk = guard.checkSensorResetRisk(st.fwVersion, targetVer);
            if (risk.willReset) {
                const okGo = confirm('ВНИМАНИЕ!\n' + risk.reason + '\n\nПеред отправкой будет автоматически сохранён слепок датчиков (доступен для восстановления во вкладке «Диагностика»). Продолжить?');
                if (!okGo) return;
            }
            await guard.createPreUpdateSnapshot(unit, currentCtx, targetVer, fName);
        }

        btnSend.disabled = true; statusEl.style.color = '#666'; statusEl.textContent = 'Шаг 2: отправка "' + fName + '" в TCP-очередь...';
        try {
            await currentCtx.auth.callApi('unit/exec_cmd', { itemId: unitId, commandName: uploadedFwState.cmdName, linkType: 'tcp', param: '', timeout: timeoutSec });
            const nowSec = Math.floor(Date.now() / 1000), j = loadJournal();
            j.unshift({ id: String(nowSec) + '_' + String(Math.random()).slice(2, 7), unitId: unitId, unitName: unitName, sentSec: nowSec, timeoutSec: timeoutSec, cmdText: 'snd_fw (TCP): ' + fName, status: 'queued', replyText: '', replySec: 0 });
            saveJournal(j); renderJournal(); uploadedFwState = null; updateFwStepButtons();
            statusEl.style.color = '#28a745'; statusEl.textContent = 'Шаг 2 выполнен: прошивка "' + fName + '" поставлена в TCP-очередь (слепок датчиков сохранён).';
        } catch (err) { updateFwStepButtons(); statusEl.style.color = '#d9534f'; statusEl.textContent = 'Ошибка отправки: ' + err.message; }
    }

    async function executeCommandBatch(commands) {
        const sel = document.getElementById('cmd-unit-select'), linkEl = document.getElementById('cmd-link-type'), toEl = document.getElementById('cmd-timeout'), statusEl = document.getElementById('cmd-send-status');
        if (!sel || !sel.value || !currentCtx || !commands.length) return;
        const unitId = Number(sel.value), unit = (currentCtx.units || new Array()).find(u => u.id === unitId), unitName = unit ? (unit.nm || ('ID ' + unit.id)) : ('ID ' + unitId), linkType = linkEl ? linkEl.value : '', timeoutSec = Number(toEl ? toEl.value : 43200);
        statusEl.style.color = '#666'; statusEl.textContent = 'Отправка команд (' + commands.length + ') на ' + unitName + '...';
        try {
            const cmdDef = await ensureTextCommandDef(unitId, linkType), j = loadJournal(), nowSec = Math.floor(Date.now() / 1000);
            for (let i = 0; i < commands.length; i++) {
                const cmdText = commands.at(i);
                await currentCtx.auth.callApi('unit/exec_cmd', { itemId: unitId, commandName: cmdDef.name, linkType: linkType, param: cmdText, timeout: timeoutSec });
                j.unshift({ id: String(nowSec) + '_' + String(Math.random()).slice(2, 7), unitId: unitId, unitName: unitName, sentSec: nowSec, timeoutSec: timeoutSec, cmdText: cmdText, status: 'queued', replyText: '', replySec: 0 });
            }
            saveJournal(j); renderJournal(); statusEl.style.color = '#28a745'; statusEl.textContent = 'Отправлено команд: ' + commands.length + ' (очередь ' + Math.round(timeoutSec / 60) + ' мин).';
        } catch (err) { statusEl.style.color = '#d9534f'; statusEl.textContent = 'Ошибка отправки: ' + err.message; }
    }

    async function checkResponsesFromWialon() {
        const mySeq = ++reqSeq, statusEl = document.getElementById('cmd-journal-status'), btnEl = document.getElementById('cmd-btn-check'), journal = loadJournal();
        if (!journal.length || !currentCtx) { if (statusEl) statusEl.textContent = 'Журнал пуст.'; return; }
        btnEl.disabled = true; statusEl.style.color = '#666'; statusEl.textContent = 'Поиск ответов в param32703 и версий FW в param32700...';
        try {
            const byUnit = new Map();
            journal.forEach(e => { if (!byUnit.has(e.unitId)) byUnit.set(e.unitId, new Array()); byUnit.get(e.unitId).push(e); });
            const nowSec = Math.floor(Date.now() / 1000) + 120; let updated = 0;
            for (const [unitId, entries] of byUnit.entries()) {
                let minSent = Infinity; entries.forEach(e => { if (e.sentSec < minSent) minSent = e.sentSec; });
                await currentCtx.auth.callApi('messages/unload', {}).catch(() => {});
                const res = await currentCtx.auth.callApi('messages/load_interval', { itemId: unitId, timeFrom: Math.max(0, minSent - 30), timeTo: nowSec, flags: 0, flagsMask: 0, loadCount: 5000 });
                if (mySeq !== reqSeq) return;
                let msgs = (res && Array.isArray(res.messages)) ? res.messages : new Array();
                const total = (res && typeof res.count === 'number') ? res.count : msgs.length;
                if (msgs.length === 0 && total > 0) {
                    const mRes = await currentCtx.auth.callApi('messages/get_messages', { indexFrom: 0, indexTo: Math.min(total, 5000) - 1 });
                    if (mySeq !== reqSeq) return;
                    if (Array.isArray(mRes)) msgs = mRes;
                }
                const replies = new Array(), fwList = new Array();
                msgs.forEach(m => {
                    if (!m || !m.t || !m.p) return;
                    if (Object.prototype.hasOwnProperty.call(m.p, 'param32703')) { const t = String(Reflect.get(m.p, 'param32703')).trim(); if (t) replies.push({ t: m.t, text: t }); }
                    if (Object.prototype.hasOwnProperty.call(m.p, 'param32700')) { const f = String(Reflect.get(m.p, 'param32700')).trim(); if (f) fwList.push({ t: m.t, fw: f }); }
                });
                let cleanFw = false;
                entries.forEach(e => {
                    if (e.cmdText.startsWith('snd_fw')) {
                        const fm = fwList.find(f => f.t >= e.sentSec);if (fm && (e.status !== 'confirmed' || e.replyText !== 'FW: ' + fm.fw)) { e.status = 'confirmed'; e.replyText = 'FW: ' + fm.fw; e.replySec = fm.t; updated++; cleanFw = true; }
} else {
const rm = replies.find(r => r.t >= e.sentSec - 5);
if (rm && (e.status !== 'confirmed' || e.replyText !== rm.text)) { e.status = 'confirmed'; e.replyText = rm.text; e.replySec = rm.t; updated++; }
}
if (e.status === 'queued' && (Math.floor(Date.now() / 1000) > e.sentSec + e.timeoutSec)) { e.status = 'expired'; updated++; if (e.cmdText.startsWith('snd_fw')) cleanFw = true; }
});
if (cleanFw) await removeNamedCommandDefs(unitId, FW_CMD_NAME);
}
saveJournal(journal); renderJournal(); statusEl.style.color = '#28a745'; statusEl.textContent = 'Проверка завершена. Обновлено: ' + updated + '.';
} catch (err) { if (mySeq === reqSeq) { statusEl.style.color = '#d9534f'; statusEl.textContent = 'Ошибка: ' + err.message; } }
finally { if (mySeq === reqSeq) btnEl.disabled = false; }
}
function renderJournal() {
const wrap = document.getElementById('cmd-journal-wrap'); if (!wrap) return;
const journal = loadJournal(); wrap.innerHTML = '';
const table = document.createElement('table'); table.style.cssText = 'width:100%; border-collapse:collapse; font-size:13px; text-align:left;';
const thead = document.createElement('thead'); thead.style.cssText = 'background:#f0f4f8; position:sticky; top:0;';
const trH = document.createElement('tr');
new Array('Время отправки', 'Объект', 'Команда / Прошивка', 'Статус', 'Ответ (param32703 / FW)').forEach(h => { const th = document.createElement('th'); th.style.cssText = 'padding:9px 12px; border-bottom:2px solid #d0d7de; white-space:nowrap;'; th.textContent = h; trH.appendChild(th); });
thead.appendChild(trH); table.appendChild(thead);
const tbody = document.createElement('tbody');
if (!journal.length) {
const trE = document.createElement('tr'), tdE = document.createElement('td'); tdE.colSpan = 5; tdE.style.cssText = 'padding:18px; text-align:center; color:#888;'; tdE.textContent = 'Журнал пуст.'; trE.appendChild(tdE); tbody.appendChild(trE);
} else {
journal.forEach(it => {
const tr = document.createElement('tr'); tr.style.cssText = 'border-bottom:1px solid #eaecef;';
const td1 = document.createElement('td'); td1.style.cssText = 'padding:8px 12px; white-space:nowrap;'; td1.textContent = currentCtx.formatTime(it.sentSec);
const td2 = document.createElement('td'); td2.style.cssText = 'padding:8px 12px; font-weight:bold;'; td2.textContent = it.unitName;
const td3 = document.createElement('td'); td3.style.cssText = 'padding:8px 12px; font-family:monospace;'; td3.textContent = it.cmdText;
const td4 = document.createElement('td'); td4.style.cssText = 'padding:8px 12px; white-space:nowrap;';
const b = document.createElement('span');
if (it.status === 'confirmed') { b.style.cssText = 'background:#e6f4ea; color:#1e4620; border:1px solid #b7dfbe; padding:2px 8px; border-radius:4px; font-size:12px; font-weight:bold;'; b.textContent = 'Подтверждено'; }
else if (it.status === 'expired') { b.style.cssText = 'background:#fbeaea; color:#a94442; border:1px solid #f5c6cb; padding:2px 8px; border-radius:4px; font-size:12px;'; b.textContent = 'Истёк таймаут'; }
else { b.style.cssText = 'background:#fff8e6; color:#856404; border:1px solid #ffeeba; padding:2px 8px; border-radius:4px; font-size:12px;'; b.textContent = 'В очереди'; }
td4.appendChild(b);
const td5 = document.createElement('td'); td5.style.cssText = 'padding:8px 12px; font-family:monospace; color:#004085;';
td5.textContent = it.replyText ? (it.replyText + (it.replySec ? (' (' + currentCtx.formatTime(it.replySec) + ')') : '')) : '-';
tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3); tr.appendChild(td4); tr.appendChild(td5); tbody.appendChild(tr);
});
}
table.appendChild(tbody); wrap.appendChild(table);
}
return { render: render, onDataUpdated: onDataUpdated, destroy: destroy };
})());