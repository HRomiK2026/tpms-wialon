window.TPMSModules = window.TPMSModules || {};
window.TPMSModules['units-meta'] = Object.freeze((function () {
    let rootContainer = null;
    let currentCtx = null;
    let draftRows = new Array();
    let isSaving = false;
    let searchQuery = '';
    let onlyDiffFilter = false;
    let showDictPanel = false;

    const STORAGE_DICT = 'tpms_units_dictionaries_v1';
    const CFG = window.TPMSConfig || {};
    const FIELD_NAMES = Array.isArray(CFG.fieldNames)
        ? CFG.fieldNames.slice()
        : new Array('Тип ТС', 'Марка', 'Модель', 'Типоразмер шин', 'Колёсная схема');
    const BASE_DICTS = CFG.dicts || {};
    const AUTO_RULES = (Array.isArray(CFG.autoRules) ? CFG.autoRules : new Array()).map(r => ({
        re: new RegExp(r.pattern, 'i'),
        type: r.type || '',
        brand: r.brand || '',
        model: r.model || '',
        tire: r.tire || '',
        layout: r.layout || ''
    }));

    let dictionaries = loadDictionaries();

    function loadDictionaries() {
        let parsed = null;
        try {
            const raw = localStorage.getItem(STORAGE_DICT);
            parsed = raw ? JSON.parse(raw) : null;
        } catch (e) { parsed = null; }

        const res = {};
        FIELD_NAMES.forEach(fn => {
            const fromFile = Array.isArray(BASE_DICTS[fn]) ? BASE_DICTS[fn] : new Array();
            const fromLocal = (parsed && Array.isArray(parsed[fn])) ? parsed[fn] : new Array();
            res[fn] = Array.from(new Set(fromFile.concat(fromLocal).map(x => String(x || '').trim()).filter(Boolean)));
        });
        return res;
    }

    function saveDictionaries() {
        localStorage.setItem(STORAGE_DICT, JSON.stringify(dictionaries));
    }

    function downloadDictionariesFile() {
        const exportObj = {
            fieldNames: FIELD_NAMES,
            dicts: dictionaries,
            typeLayouts: CFG.typeLayouts || {},
            tireLimits: CFG.tireLimits || {},
            defaultLimits: CFG.defaultLimits || { minPct: 15, maxPct: 25, nomBar: 6.5 },
            autoRules: Array.isArray(CFG.autoRules) ? CFG.autoRules : new Array()
        };
        const jsText = 'window.TPMSConfig = Object.freeze(' + JSON.stringify(exportObj, null, 4) + ');\r\n';
        const blob = new Blob([jsText], { type: 'application/javascript;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'dictionaries.js';
        a.click();
    }

    function ensureDictValue(fieldName, val) {
        const clean = String(val || '').trim();
        if (!clean || !dictionaries[fieldName]) return;
        if (!dictionaries[fieldName].includes(clean)) {
            dictionaries[fieldName].push(clean);
            saveDictionaries();
        }
    }

    function destroy() { rootContainer = null; }

    function render(container, ctx) {
        rootContainer = container;
        currentCtx = ctx;
        syncDraftFromUnits(false);
        buildUi();
    }

    function onDataUpdated(ctx) {
        currentCtx = ctx;
        if (!isSaving) {
            syncDraftFromUnits(false);
            renderRows();
        }
    }

    function readExistingFields(unit) {
        const byName = {};
        const allList = new Array();
        const duplicateNames = new Set();
        const flds = (unit && unit.flds) ? Object.values(unit.flds) : new Array();

        flds.forEach(f => {
            if (!f || !f.n) return;
            const name = String(f.n).trim();
            const item = { id: Number(f.id) || 0, n: name, v: String(f.v || '').trim() };
            allList.push(item);

            if (!Object.prototype.hasOwnProperty.call(byName, name)) {
                byName[name] = { v: item.v, entries: new Array(item) };
            } else {
                byName[name].entries.push(item);
                if (!byName[name].v && item.v) byName[name].v = item.v;
                duplicateNames.add(name);
            }
            if (FIELD_NAMES.includes(name) && item.v) {
                ensureDictValue(name, item.v);
            }
        });

        return { byName: byName, allList: allList, duplicateNames: Array.from(duplicateNames) };
    }

    function guessByUnitName(unitName) {
        const nm = String(unitName || '');
        for (let i = 0; i < AUTO_RULES.length; i++) {
            if (AUTO_RULES.at(i).re.test(nm)) return AUTO_RULES.at(i);
        }
        return null;
    }

    function isRowModified(row) {
        if (row.newName.trim() !== row.origName) return true;
        if (row.duplicateNames.length > 0) return true;
        return FIELD_NAMES.some(fn => {
            const saved = row.existing[fn] ? row.existing[fn].v : '';
            return (row.values[fn] || '').trim() !== saved;
        });
    }

    function isRowIncomplete(row) {
        const requiredFields = FIELD_NAMES.filter(fn => fn !== 'Колёсная схема');
        return requiredFields.some(fn => !(row.values[fn] || '').trim());
    }

    function syncDraftFromUnits(applyAutoFill) {
        const units = (currentCtx && currentCtx.units ? currentCtx.units : new Array())
            .slice()
            .sort((a, b) => (a.nm || '').toLowerCase().localeCompare((b.nm || '').toLowerCase(), 'ru', { numeric: true }));

        draftRows = units.map(u => {
            const origName = String(u.nm || ('ID ' + u.id)).trim();
            const parsed = readExistingFields(u);
            const guessed = guessByUnitName(origName);
            const row = {
                unitId: u.id,
                origName: origName,
                newName: origName,
                checked: false,
                existing: parsed.byName,
                allExistingList: parsed.allList,
                duplicateNames: parsed.duplicateNames,
                values: {},
                statusText: ''
            };

            FIELD_NAMES.forEach(fn => {
                const curVal = parsed.byName[fn] ? parsed.byName[fn].v : '';
                let autoVal = '';
                if (guessed) {
                    if (fn === 'Тип ТС') autoVal = guessed.type;
                    else if (fn === 'Марка') autoVal = guessed.brand;
                    else if (fn === 'Модель') autoVal = guessed.model;
                    else if (fn === 'Типоразмер шин') autoVal = guessed.tire;
                    else if (fn === 'Колёсная схема') autoVal = guessed.layout || '';
                }
                row.values[fn] = (applyAutoFill && !curVal && autoVal) ? autoVal : curVal;
            });

            if (applyAutoFill && isRowModified(row)) {
                row.checked = true;
            }
            return row;
        });
    }
    function buildUi() {
        if (!rootContainer) return;
        rootContainer.innerHTML = '';

        const main = document.createElement('div');
        main.style.cssText = 'display:flex; flex-direction:column; gap:14px;';

        const topCard = document.createElement('div');
        topCard.style.cssText = 'background:#fff; padding:14px 18px; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08); display:flex; flex-direction:column; gap:10px;';

        const hdrRow = document.createElement('div');
        hdrRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;';
        const title = document.createElement('div');
        title.style.cssText = 'font-size:15px; font-weight:bold; color:#1e293b;';
        title.textContent = 'Карточки ТС: сверка, контроль дублей и массовое обновление характеристик в Wialon';

        const btnDictToggle = document.createElement('button');
        btnDictToggle.type = 'button';
        btnDictToggle.id = 'um-btn-dict-toggle';
        btnDictToggle.textContent = showDictPanel ? 'Скрыть справочники' : 'Справочники параметров';
        btnDictToggle.style.cssText = 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:6px 12px; font-size:13px; font-weight:bold;';
        btnDictToggle.onclick = () => {
            showDictPanel = !showDictPanel;
            btnDictToggle.textContent = showDictPanel ? 'Скрыть справочники' : 'Справочники параметров';
            const dp = document.getElementById('um-dict-panel');
            if (dp) dp.style.display = showDictPanel ? 'block' : 'none';
        };
        hdrRow.appendChild(title);
        hdrRow.appendChild(btnDictToggle);

        const dictPanel = document.createElement('div');
        dictPanel.id = 'um-dict-panel';
        dictPanel.style.cssText = 'display:' + (showDictPanel ? 'block' : 'none') + '; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:12px;';

        const btnBar = document.createElement('div');
        btnBar.style.cssText = 'display:flex; gap:8px; align-items:center; flex-wrap:wrap;';

        const btnFromWialon = document.createElement('button');
        btnFromWialon.type = 'button';
        btnFromWialon.textContent = 'Загрузить текущие из Wialon';
        btnFromWialon.style.cssText = 'background:#fff; color:#334155; border:1px solid #cbd5e1; padding:6px 12px; font-size:13px;';
        btnFromWialon.onclick = async () => {
            if (!currentCtx || !currentCtx.auth) return;
            btnFromWialon.disabled = true;
            setStatus('Запрос текущих характеристик из карточек Wialon...', '#0052a3');
            try {
                const res = await currentCtx.auth.callApi('core/search_items', {
                    spec: { itemsType: 'avl_unit', propName: 'sys_name', propValueMask: '*', sortType: 'sys_name' },
                    force: 1, flags: 1 + 8, from: 0, to: 0
                });
                const freshMap = new Map();
                ((res && res.items) || new Array()).forEach(it => freshMap.set(it.id, it));
                (currentCtx.units || new Array()).forEach(u => {
                    if (freshMap.has(u.id)) u.flds = freshMap.get(u.id).flds || {};
                });
                syncDraftFromUnits(false);
                renderRows();
                setStatus('Текущие характеристики загружены из Wialon и подставлены в таблицу.', '#16a34a');
            } catch (err) {
                setStatus('Ошибка загрузки полей из Wialon: ' + err.message, '#dc2626');
            } finally {
                btnFromWialon.disabled = false;
            }
        };

        const btnAuto = document.createElement('button');
        btnAuto.type = 'button';
        btnAuto.textContent = '1. Автозаполнить пустые по названию';
        btnAuto.style.cssText = 'background:#0066cc; color:#fff; padding:7px 14px; font-size:13px; font-weight:bold;';
        btnAuto.onclick = () => {
            syncDraftFromUnits(true);
            renderRows();
            setStatus('Пустые поля заполнены по названию модели (уже прописанные в Wialon значения сохранены).', '#0052a3');
        };

        const btnCheckAll = document.createElement('button');
        btnCheckAll.type = 'button';
        btnCheckAll.textContent = 'Выбрать все / Снять';
        btnCheckAll.style.cssText = 'background:#fff; color:#334155; border:1px solid #cbd5e1; padding:6px 12px; font-size:13px;';
        btnCheckAll.onclick = () => {
            const visible = getFilteredRows();
            const anyUnchecked = visible.some(r => !r.checked);
            visible.forEach(r => { r.checked = anyUnchecked; });
            renderRows();
        };

        const btnBulk = document.createElement('button');
        btnBulk.type = 'button';
        btnBulk.textContent = 'Присвоить из списка отмеченным...';
        btnBulk.style.cssText = 'background:#fff; color:#0052a3; border:1px solid #0066cc; padding:6px 12px; font-size:13px; font-weight:bold;';
        btnBulk.onclick = () => openBulkAssignModal();

        const btnSave = document.createElement('button');
        btnSave.type = 'button';
        btnSave.id = 'um-btn-save';
        btnSave.textContent = '2. Записать отмеченные в Wialon';
        btnSave.style.cssText = 'background:#16a34a; color:#fff; padding:7px 16px; font-size:13px; font-weight:bold;';
        btnSave.onclick = () => saveSelectedToWialon();

        btnBar.appendChild(btnFromWialon);
        btnBar.appendChild(btnAuto);
        btnBar.appendChild(btnCheckAll);
        btnBar.appendChild(btnBulk);
        btnBar.appendChild(btnSave);

        const filterRow = document.createElement('div');
        filterRow.style.cssText = 'display:flex; gap:12px; align-items:center; flex-wrap:wrap; padding-top:4px; border-top:1px solid #f1f5f9;';

        const inpSearch = document.createElement('input');
        inpSearch.type = 'text';
        inpSearch.placeholder = 'Поиск по названию или характеристикам...';
        inpSearch.value = searchQuery;
        inpSearch.style.cssText = 'padding:6px 10px; border:1px solid #cbd5e1; border-radius:4px; font-size:13px; width:270px;';
        inpSearch.oninput = () => { searchQuery = inpSearch.value.trim().toLowerCase(); renderRows(); };

        const lblDiff = document.createElement('label');
        lblDiff.style.cssText = 'display:flex; align-items:center; gap:6px; font-size:13px; color:#334155; cursor:pointer; user-select:none;';
        const chkDiff = document.createElement('input');
        chkDiff.type = 'checkbox';
        chkDiff.checked = onlyDiffFilter;
        chkDiff.onchange = () => { onlyDiffFilter = chkDiff.checked; renderRows(); };
        lblDiff.appendChild(chkDiff);
        lblDiff.appendChild(document.createTextNode('Только с изменениями, дублями или пустыми полями'));

        filterRow.appendChild(inpSearch);
        filterRow.appendChild(lblDiff);

        const statusEl = document.createElement('div');
        statusEl.id = 'um-status';
        statusEl.style.cssText = 'font-size:13px; color:#475569; font-weight:500;';
        statusEl.textContent = 'Таблица загружена из текущих карточек Wialon. Если «Колёсная схема» не задана индивидуально — берётся схема по умолчанию для «Типа ТС».';

        topCard.appendChild(hdrRow);
        topCard.appendChild(dictPanel);
        topCard.appendChild(btnBar);
        topCard.appendChild(filterRow);
        topCard.appendChild(statusEl);

        const tableCard = document.createElement('div');
        tableCard.style.cssText = 'background:#fff; border-radius:6px; box-shadow:0 1px 4px rgba(0,0,0,0.08); overflow-x:auto;';
        const table = document.createElement('table');
        table.style.cssText = 'width:100%; border-collapse:collapse; font-size:13px; text-align:left;';

        const thead = document.createElement('thead');
        thead.style.cssText = 'background:#f0f4f8; border-bottom:2px solid #d0d7de;';
        const trH = document.createElement('tr');
        const hdrCols = new Array('Выбор', 'Текущее в Wialon (сверка)', 'Новое название объекта').concat(FIELD_NAMES, new Array('Статус'));
        hdrCols.forEach(h => {
            const th = document.createElement('th');
            th.style.cssText = 'padding:9px 10px; white-space:nowrap; color:#334155;';
            th.textContent = h;
            trH.appendChild(th);
        });
        thead.appendChild(trH);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        tbody.id = 'um-tbody';
        table.appendChild(tbody);
        tableCard.appendChild(table);

        main.appendChild(topCard);
        main.appendChild(tableCard);
        rootContainer.appendChild(main);

        renderDictPanel();
        renderRows();
    }
    function renderDictPanel() {
        const panel = document.getElementById('um-dict-panel');
        if (!panel) return;
        panel.innerHTML = '';

        const grid = document.createElement('div');
        grid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:12px;';

        FIELD_NAMES.forEach(fn => {
            const box = document.createElement('div');
            box.style.cssText = 'background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:10px; display:flex; flex-direction:column; gap:8px;';

            const lbl = document.createElement('div');
            lbl.style.cssText = 'font-weight:bold; font-size:13px; color:#1e293b;';
            lbl.textContent = 'Справочник: ' + fn;

            const tagsWrap = document.createElement('div');
            tagsWrap.style.cssText = 'display:flex; flex-wrap:wrap; gap:5px;';
            (dictionaries[fn] || new Array()).forEach(val => {
                const tag = document.createElement('span');
                tag.style.cssText = 'display:inline-flex; align-items:center; gap:5px; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:4px; padding:2px 7px; font-size:12px;';
                const txt = document.createElement('span');
                txt.textContent = val;
                const del = document.createElement('button');
                del.type = 'button';
                del.textContent = '×';
                del.style.cssText = 'background:transparent; color:#dc2626; padding:0 2px; font-size:14px; font-weight:bold; line-height:1;';
                del.onclick = () => {
                    dictionaries[fn] = dictionaries[fn].filter(x => x !== val);
                    saveDictionaries();
                    renderDictPanel();
                    renderRows();
                };
                tag.appendChild(txt);
                tag.appendChild(del);
                tagsWrap.appendChild(tag);
            });

            const addRow = document.createElement('div');
            addRow.style.cssText = 'display:flex; gap:5px; margin-top:auto;';
            const inpAdd = document.createElement('input');
            inpAdd.type = 'text';
            inpAdd.placeholder = 'Новое значение...';
            inpAdd.style.cssText = 'flex:1; min-width:0; padding:4px 7px; border:1px solid #cbd5e1; border-radius:4px; font-size:12px;';
            const btnAdd = document.createElement('button');
            btnAdd.type = 'button';
            btnAdd.textContent = '+';
            btnAdd.style.cssText = 'background:#0066cc; color:#fff; padding:4px 10px; font-size:13px; font-weight:bold;';
            const doAdd = () => {
                const v = inpAdd.value.trim();
                if (!v) return;
                ensureDictValue(fn, v);
                renderDictPanel();
                renderRows();
                inpAdd.value = '';
            };
            btnAdd.onclick = doAdd;
            inpAdd.onkeydown = (e) => { if (e.key === 'Enter') doAdd(); };

            addRow.appendChild(inpAdd);
            addRow.appendChild(btnAdd);
            box.appendChild(lbl);
            box.appendChild(tagsWrap);
            box.appendChild(addRow);
            grid.appendChild(box);
        });

        const footerBar = document.createElement('div');
        footerBar.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:10px; padding-top:8px; border-top:1px solid #cbd5e1;';
        const hint = document.createElement('span');
        hint.style.cssText = 'font-size:12px; color:#64748b;';
        hint.textContent = 'Файл справочников: config/dictionaries.js';

        const btnExportDict = document.createElement('button');
        btnExportDict.type = 'button';
        btnExportDict.textContent = 'Скачать обновлённый dictionaries.js';
        btnExportDict.style.cssText = 'background:#0066cc; color:#fff; padding:5px 12px; font-size:12px; font-weight:bold;';
        btnExportDict.onclick = () => downloadDictionariesFile();

        footerBar.appendChild(hint);
        footerBar.appendChild(btnExportDict);
        panel.appendChild(grid);
        panel.appendChild(footerBar);
    }

    function openBulkAssignModal() {
        const selected = draftRows.filter(r => r.checked);
        if (!selected.length) {
            alert('Сначала отметьте галочками нужные объекты в таблице.');
            return;
        }

        const backdrop = document.createElement('div');
        backdrop.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:1900; display:flex; justify-content:center; align-items:center; padding:16px;';
        const closeM = () => { if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop); };
        backdrop.onclick = (e) => { if (e.target === backdrop) closeM(); };

        const card = document.createElement('div');
        card.style.cssText = 'background:#fff; width:100%; max-width:420px; border-radius:8px; padding:18px; box-shadow:0 10px 25px rgba(0,0,0,0.25); display:flex; flex-direction:column; gap:12px;';

        const hdr = document.createElement('div');
        hdr.style.cssText = 'font-size:15px; font-weight:bold; color:#1e293b;';
        hdr.textContent = 'Присвоить характеристику отмеченным (' + selected.length + ' шт.)';

        const lblField = document.createElement('label');
        lblField.style.cssText = 'font-size:12px; font-weight:bold; color:#475569; display:flex; flex-direction:column; gap:4px;';
        lblField.textContent = '1. Выберите характеристику:';
        const selField = document.createElement('select');
        selField.style.cssText = 'padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px; font-size:13px; background:#fff;';
        FIELD_NAMES.forEach(fn => {
            const o = document.createElement('option');
            o.value = fn; o.textContent = fn;
            selField.appendChild(o);
        });
        lblField.appendChild(selField);

        const lblVal = document.createElement('label');
        lblVal.style.cssText = 'font-size:12px; font-weight:bold; color:#475569; display:flex; flex-direction:column; gap:4px;';
        lblVal.textContent = '2. Выберите значение из справочника:';
        const selVal = document.createElement('select');
        selVal.style.cssText = 'padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px; font-size:13px; background:#fff;';

        const customWrap = document.createElement('div');
        customWrap.style.cssText = 'display:none; flex-direction:column; gap:4px;';
        const inpCustom = document.createElement('input');
        inpCustom.type = 'text';
        inpCustom.placeholder = 'Введите новое значение для справочника...';
        inpCustom.style.cssText = 'padding:7px 9px; border:1px solid #0066cc; border-radius:4px; font-size:13px;';
        customWrap.appendChild(inpCustom);

        const fillValOptions = () => {
            const fn = selField.value;
            selVal.innerHTML = '';
            const optEmpty = document.createElement('option');
            optEmpty.value = '';
            optEmpty.textContent = (fn === 'Колёсная схема') ? '— По типу ТС (очистить) —' : '— Очистить поле —';
            selVal.appendChild(optEmpty);

            (dictionaries[fn] || new Array()).forEach(v => {
                const o = document.createElement('option');
                o.value = v; o.textContent = v;
                selVal.appendChild(o);
            });
            const optNew = document.createElement('option');
            optNew.value = 'CUSTOM_ADD'; optNew.textContent = '✎ Ввести своё значение...';
            selVal.appendChild(optNew);

            if ((dictionaries[fn] || new Array()).length > 0) {
                selVal.value = dictionaries[fn].at(0);
            }
            customWrap.style.display = 'none';
            inpCustom.value = '';
        };
        selField.onchange = fillValOptions;
        selVal.onchange = () => {
            customWrap.style.display = (selVal.value === 'CUSTOM_ADD') ? 'flex' : 'none';
            if (selVal.value === 'CUSTOM_ADD') inpCustom.focus();
        };
        fillValOptions();
        lblVal.appendChild(selVal);

        const btns = document.createElement('div');
        btns.style.cssText = 'display:flex; justify-content:flex-end; gap:8px; margin-top:4px;';
        const btnCancel = document.createElement('button');
        btnCancel.type = 'button'; btnCancel.textContent = 'Отмена';
        btnCancel.style.cssText = 'background:#fff; color:#475569; border:1px solid #cbd5e1; padding:6px 12px;';
        btnCancel.onclick = closeM;

        const btnApply = document.createElement('button');
        btnApply.type = 'button'; btnApply.textContent = 'Применить ко всем отмеченным';
        btnApply.style.cssText = 'background:#0066cc; color:#fff; padding:6px 14px; font-weight:bold;';
        btnApply.onclick = () => {
            const fn = selField.value;
            let chosen = selVal.value;
            if (chosen === 'CUSTOM_ADD') {
                chosen = inpCustom.value.trim();
                if (!chosen) { inpCustom.focus(); return; }
                ensureDictValue(fn, chosen);
                renderDictPanel();
            }
            selected.forEach(r => { r.values[fn] = chosen; });
            closeM();
            renderRows();
        };

        btns.appendChild(btnCancel);
        btns.appendChild(btnApply);
        card.appendChild(hdr);
        card.appendChild(lblField);
        card.appendChild(lblVal);
        card.appendChild(customWrap);
        card.appendChild(btns);
        backdrop.appendChild(card);
        document.body.appendChild(backdrop);
    }
    function setStatus(text, color) {
        const el = document.getElementById('um-status');
        if (!el) return;
        el.textContent = text;
        el.style.color = color || '#475569';
    }

    function getFilteredRows() {
        return draftRows.filter(row => {
            if (onlyDiffFilter && !isRowModified(row) && !isRowIncomplete(row)) return false;
            if (!searchQuery) return true;
            const hay = new Array(row.origName, row.newName)
                .concat(FIELD_NAMES.map(fn => row.values[fn] || ''))
                .join(' ')
                .toLowerCase();
            return hay.includes(searchQuery);
        });
    }

    function buildCellSelect(row, fn, chkBox) {
        const sel = document.createElement('select');
        const savedVal = row.existing[fn] ? row.existing[fn].v : '';

        const fillOptions = (selectedValue) => {
            sel.innerHTML = '';
            const optEmpty = document.createElement('option');
            optEmpty.value = '';
            optEmpty.textContent = (fn === 'Колёсная схема') ? '— По типу ТС —' : '— Не задано —';
            sel.appendChild(optEmpty);

            const list = (dictionaries[fn] || new Array()).slice();
            if (selectedValue && !list.includes(selectedValue)) {
                list.unshift(selectedValue);
            }
            list.forEach(v => {
                const o = document.createElement('option');
                o.value = v;
                o.textContent = v;
                sel.appendChild(o);
            });

            const optNew = document.createElement('option');
            optNew.value = 'CUSTOM_ADD';
            optNew.textContent = '✎ Ввести своё значение...';
            sel.appendChild(optNew);

            sel.value = selectedValue || '';
        };

        const updateStyle = () => {
            const isChanged = ((row.values[fn] || '').trim() !== savedVal);
            sel.style.cssText = 'width:100%; min-width:130px; padding:5px 6px; border:1px solid ' +
                (isChanged ? '#0066cc' : '#cbd5e1') + '; border-radius:4px; font-size:12px; background:' +
                (isChanged ? '#f0f7ff' : '#fff') + '; cursor:pointer;';
        };

        fillOptions(row.values[fn] || '');
        updateStyle();

        sel.onchange = () => {
            if (sel.value === 'CUSTOM_ADD') {
                const custom = prompt('Введите новое значение для справочника «' + fn + '»:', '');
                if (custom && custom.trim()) {
                    const clean = custom.trim();
                    ensureDictValue(fn, clean);
                    row.values[fn] = clean;
                    row.checked = true;
                    chkBox.checked = true;
                    renderDictPanel();
                    fillOptions(clean);
                } else {
                    fillOptions(row.values[fn] || '');
                }
            } else {
                row.values[fn] = sel.value;
                row.checked = true;
                chkBox.checked = true;
            }
            updateStyle();
        };

        return sel;
    }

    function renderRows() {
        const tbody = document.getElementById('um-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        const visible = getFilteredRows();
        if (!visible.length) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = FIELD_NAMES.length + 4;
            td.style.cssText = 'padding:20px; text-align:center; color:#888;';
            td.textContent = 'Нет объектов, соответствующих выбранному фильтру.';
            tr.appendChild(td);
            tbody.appendChild(tr);
            return;
        }

        visible.forEach(row => {
            const tr = document.createElement('tr');
            tr.style.cssText = 'border-bottom:1px solid #e2e8f0; vertical-align:top;';

            const tdChk = document.createElement('td');
            tdChk.style.cssText = 'padding:8px 10px; text-align:center;';
            const chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.checked = row.checked;
            chk.onchange = () => { row.checked = chk.checked; };
            tdChk.appendChild(chk);

            const tdCur = document.createElement('td');
            tdCur.style.cssText = 'padding:7px 10px; min-width:230px;';
            const curNameDiv = document.createElement('div');
            curNameDiv.style.cssText = 'font-weight:bold; color:#1e293b; font-size:13px;';
            curNameDiv.textContent = row.origName;

            const curMetaDiv = document.createElement('div');
            curMetaDiv.style.cssText = 'font-size:11px; color:#475569; margin-top:3px; line-height:1.4;';
            if (row.allExistingList && row.allExistingList.length > 0) {
                curMetaDiv.textContent = row.allExistingList.map(it => it.n + ': ' + (it.v || '—')).join(' | ');
            } else {
                curMetaDiv.style.color = '#94a3b8';
                curMetaDiv.textContent = 'В карточке Wialon характеристик пока нет';
            }

            tdCur.appendChild(curNameDiv);
            tdCur.appendChild(curMetaDiv);

            if (row.duplicateNames && row.duplicateNames.length > 0) {
                const dupDiv = document.createElement('div');
                dupDiv.style.cssText = 'font-size:11px; color:#dc2626; font-weight:bold; margin-top:3px;';
                dupDiv.textContent = '⚠ Дубли в Wialon: ' + row.duplicateNames.join(', ') + ' (будут очищены при записи)';
                tdCur.appendChild(dupDiv);
            }

            const tdNewName = document.createElement('td');
            tdNewName.style.cssText = 'padding:6px 8px;';
            const inpName = document.createElement('input');
            inpName.type = 'text';
            inpName.value = row.newName;
            const nameChanged = (row.newName.trim() !== row.origName);
            inpName.style.cssText = 'width:100%; min-width:170px; padding:5px 7px; border:1px solid ' + (nameChanged ? '#0066cc' : '#cbd5e1') + '; border-radius:4px; font-size:12px; font-weight:bold; background:' + (nameChanged ? '#f0f7ff' : '#fff') + ';';
            inpName.oninput = () => {
                row.newName = inpName.value;
                row.checked = true;
                chk.checked = true;
                const chg = (row.newName.trim() !== row.origName);
                inpName.style.borderColor = chg ? '#0066cc' : '#cbd5e1';
                inpName.style.background = chg ? '#f0f7ff' : '#fff';
            };
            tdNewName.appendChild(inpName);

            tr.appendChild(tdChk);
            tr.appendChild(tdCur);
            tr.appendChild(tdNewName);

            FIELD_NAMES.forEach(fn => {
                const td = document.createElement('td');
                td.style.cssText = 'padding:6px 8px;';
                td.appendChild(buildCellSelect(row, fn, chk));
                tr.appendChild(td);
            });

            const tdStat = document.createElement('td');
            tdStat.style.cssText = 'padding:7px 10px; font-size:12px; white-space:nowrap;';
            if (row.statusText) {
                tdStat.textContent = row.statusText;
                tdStat.style.color = row.statusText.startsWith('✖') ? '#dc2626' : '#16a34a';
                tdStat.style.fontWeight = 'bold';
            } else if (row.duplicateNames.length > 0) {
                tdStat.textContent = 'Есть дубли';
                tdStat.style.color = '#dc2626';
            } else if (isRowModified(row)) {
                tdStat.textContent = 'Есть изменения';
                tdStat.style.color = '#0052a3';
            } else if (isRowIncomplete(row)) {
                tdStat.textContent = 'Не заполнено';
                tdStat.style.color = '#d97706';
            } else {
                tdStat.textContent = 'Актуально';
                tdStat.style.color = '#64748b';
            }
            tr.appendChild(tdStat);

            tbody.appendChild(tr);
        });
    }

    async function saveSelectedToWialon() {
        if (isSaving || !currentCtx || !currentCtx.auth) return;
        const selected = draftRows.filter(r => r.checked);
        if (!selected.length) {
            alert('Не выбрано ни одного объекта для записи.');
            return;
        }

        isSaving = true;
        const btnSave = document.getElementById('um-btn-save');
        if (btnSave) btnSave.disabled = true;

        let okCount = 0;
        let errCount = 0;

        for (let i = 0; i < selected.length; i++) {
            const row = selected.at(i);
            const cleanName = String(row.newName || '').trim();
            if (!cleanName) {
                row.statusText = '✖ Пустое имя';
                errCount++;
                renderRows();
                continue;
            }

            setStatus('Запись в Wialon: ' + (i + 1) + ' из ' + selected.length + ' (' + cleanName + ')...', '#0052a3');

            try {
                if (cleanName !== row.origName) {
                    await currentCtx.auth.callApi('item/update_name', {
                        itemId: row.unitId,
                        name: cleanName
                    });
                }

                for (let f = 0; f < FIELD_NAMES.length; f++) {
                    const fn = FIELD_NAMES.at(f);
                    const newVal = String(row.values[fn] || '').trim();
                    const exGroup = row.existing[fn];
                    const entries = exGroup ? exGroup.entries : new Array();

                    if (!newVal) {
                        for (let d = entries.length - 1; d >= 0; d--) {
                            await currentCtx.auth.callApi('item/update_custom_field', {
                                itemId: row.unitId,
                                id: entries.at(d).id,
callMode: 'delete'
});
}
} else if (entries.length === 0) {
await currentCtx.auth.callApi('item/update_custom_field', {
itemId: row.unitId,
id: 0,
callMode: 'create',
n: fn,
v: newVal
});
} else {
const primary = entries.at(0);
if (primary.v !== newVal) {
await currentCtx.auth.callApi('item/update_custom_field', {
itemId: row.unitId,
id: primary.id,
callMode: 'update',
n: fn,
v: newVal
});
}
for (let dupIdx = entries.length - 1; dupIdx >= 1; dupIdx--) {
await currentCtx.auth.callApi('item/update_custom_field', {
itemId: row.unitId,
id: entries.at(dupIdx).id,
callMode: 'delete'
});
}
}
}
row.checked = false;
row.statusText = '✔ Обновлено';
okCount++;
} catch (err) {
row.statusText = '✖ ' + err.message;
errCount++;
}
renderRows();
}
isSaving = false;
if (btnSave) btnSave.disabled = false;
if (errCount === 0) {
setStatus('Готово! Успешно обновлено объектов: ' + okCount + '.', '#16a34a');
} else {
setStatus('Завершено: успешно ' + okCount + ', с ошибками ' + errCount + '.', '#dc2626');
}
if (currentCtx.refreshData) {
await currentCtx.refreshData();
}
}
return { render: render, onDataUpdated: onDataUpdated, destroy: destroy };
})());