window.TPMSWidgets = window.TPMSWidgets || {};

window.TPMSWidgets.wordExportModal = Object.freeze((function () {
    const STORAGE_KEY = 'tpms_word_export_opts_v1';
    let overlayEl = null;

    function loadOpts() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const p = JSON.parse(raw);
                if (p && typeof p === 'object') {
                    return {
                        equipProblems: p.equipProblems !== false,
                        pressDeviations: p.pressDeviations !== false
                    };
                }
            }
        } catch (e) {}
        return { equipProblems: true, pressDeviations: true };
    }

    function saveOpts(opts) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(opts));
        } catch (e) {}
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

    function makeCheckRow(title, desc, checked) {
        const lbl = document.createElement('label');
        lbl.style.cssText = 'display:flex; align-items:flex-start; gap:10px; padding:10px 12px; border:1px solid #cbd5e1; border-radius:6px; background:#f8fafc; cursor:pointer; user-select:none;';

        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = Boolean(checked);
        chk.style.cssText = 'margin-top:3px; width:16px; height:16px; cursor:pointer;';

        const txtBox = document.createElement('div');
        txtBox.style.cssText = 'display:flex; flex-direction:column; gap:2px;';
        const tEl = document.createElement('div');
        tEl.style.cssText = 'font-size:13px; font-weight:bold; color:#0f172a;';
        tEl.textContent = title;
        const dEl = document.createElement('div');
        dEl.style.cssText = 'font-size:11px; color:#475569; line-height:1.35;';
        dEl.textContent = desc;

        txtBox.appendChild(tEl);
        txtBox.appendChild(dEl);
        lbl.appendChild(chk);
        lbl.appendChild(txtBox);
        return { row: lbl, chk: chk };
    }
    function open(analyzedItems, ctx, staleHours) {
        close();
        const opts = loadOpts();

        overlayEl = document.createElement('div');
        overlayEl.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:980; display:flex; justify-content:center; align-items:center; padding:16px;';
        overlayEl.onclick = (ev) => { if (ev.target === overlayEl) close(); };

        const card = document.createElement('div');
        card.id = 'tpms-word-export-modal';
        card.style.cssText = 'background:#fff; width:100%; max-width:520px; border-radius:8px; box-shadow:0 12px 30px rgba(0,0,0,0.28); overflow:hidden; display:flex; flex-direction:column;';

        const head = document.createElement('div');
        head.style.cssText = 'padding:14px 18px; background:#eff6ff; border-bottom:1px solid #bfdbfe; display:flex; justify-content:space-between; align-items:center;';
        const hTitle = document.createElement('div');
        hTitle.style.cssText = 'font-size:15px; font-weight:bold; color:#1e3a8a;';
        hTitle.textContent = 'Параметры выгрузки сводки (Word)';
        const btnCloseX = document.createElement('button');
        btnCloseX.type = 'button';
        btnCloseX.textContent = '✕';
        btnCloseX.style.cssText = 'background:transparent; border:none; font-size:16px; color:#475569; cursor:pointer; padding:2px 6px;';
        btnCloseX.onclick = () => close();
        head.appendChild(hTitle);
        head.appendChild(btnCloseX);

        const body = document.createElement('div');
        body.style.cssText = 'padding:16px 18px; display:flex; flex-direction:column; gap:10px;';

        const sub = document.createElement('div');
        sub.style.cssText = 'font-size:12px; color:#334155;';
        sub.textContent = 'Отметьте категории проблем, которые необходимо включить в отчёт Word:';
        body.appendChild(sub);

        const itemEquip = makeCheckRow(
            'Проблемы с оборудованием',
            'Потеря/таймаут связи с датчиками, отсутствие данных с прописанного датчика, слабый/очень слабый сигнал (db), оффлайн или устаревшие пакеты.',
            opts.equipProblems
        );
        const itemPress = makeCheckRow(
            'Отклонения давления от нормы',
            'Пониженное или повышенное давление (критически и предупреждения), утечка воздуха, перекос давления в оси, перегрев шины.',
            opts.pressDeviations
        );

        body.appendChild(itemEquip.row);
        body.appendChild(itemPress.row);
        const errBox = document.createElement('div');
        errBox.style.cssText = 'font-size:12px; font-weight:bold; color:#dc2626; min-height:16px;';
        body.appendChild(errBox);

        const foot = document.createElement('div');
        foot.style.cssText = 'padding:12px 18px; background:#f8fafc; border-top:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;';

        const quickLinks = document.createElement('div');
        quickLinks.style.cssText = 'display:flex; gap:10px; font-size:12px;';
        const lnkAll = document.createElement('span');
        lnkAll.textContent = 'Выделить все';
        lnkAll.style.cssText = 'color:#0052a3; text-decoration:underline; cursor:pointer;';
        lnkAll.onclick = () => { itemEquip.chk.checked = true; itemPress.chk.checked = true; errBox.textContent = ''; };
        const lnkNone = document.createElement('span');
        lnkNone.textContent = 'Снять все';
        lnkNone.style.cssText = 'color:#64748b; text-decoration:underline; cursor:pointer;';
        lnkNone.onclick = () => { itemEquip.chk.checked = false; itemPress.chk.checked = false; };
        quickLinks.appendChild(lnkAll);
        quickLinks.appendChild(lnkNone);

        const btnsBox = document.createElement('div');
        btnsBox.style.cssText = 'display:flex; gap:8px;';

        const btnCancel = document.createElement('button');
        btnCancel.type = 'button';
        btnCancel.textContent = 'Отмена';
        btnCancel.style.cssText = 'background:#fff; color:#334155; border:1px solid #cbd5e1; padding:7px 14px; font-size:13px; border-radius:4px; cursor:pointer;';
        btnCancel.onclick = () => close();

        const btnDownload = document.createElement('button');
        btnDownload.type = 'button';
        btnDownload.textContent = 'Сформировать и скачать (.doc)';
        btnDownload.style.cssText = 'background:#1d4ed8; color:#fff; border:none; padding:7px 16px; font-size:13px; font-weight:bold; border-radius:4px; cursor:pointer;';
        btnDownload.onclick = () => {
            const selected = {
                equipProblems: itemEquip.chk.checked,
                pressDeviations: itemPress.chk.checked
            };
            if (!selected.equipProblems && !selected.pressDeviations) {
                errBox.textContent = 'Выберите хотя бы одну категорию для выгрузки.';
                return;
            }
            saveOpts(selected);
            close();
            if (window.TPMSWordExporter && typeof window.TPMSWordExporter.exportProblemsReport === 'function') {
                window.TPMSWordExporter.exportProblemsReport(analyzedItems, ctx, staleHours, selected);
            } else {
                alert('Модуль word_exporter.js не подключен в index.html.');
            }
        };

        btnsBox.appendChild(btnCancel);
        btnsBox.appendChild(btnDownload);
        foot.appendChild(quickLinks);
        foot.appendChild(btnsBox);

        card.appendChild(head);
        card.appendChild(body);
        card.appendChild(foot);
        overlayEl.appendChild(card);
        document.body.appendChild(overlayEl);
        document.addEventListener('keydown', onEscKey);
    }

    return { open: open, close: close };
})());
