window.TPMSWidgets = window.TPMSWidgets || {};

window.TPMSWidgets.tooltip = Object.freeze((function () {
    let tipEl = null;

    function escapeHtml(str) {
        return String(str === undefined || str === null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function fmtTime(meta) {
        const ts = meta && meta.workTime ? Number(meta.workTime) : 0;
        if (!ts) return 'нет данных';
        if (meta.ctx && typeof meta.ctx.formatTime === 'function') {
            return meta.ctx.formatTime(ts);
        }
        const d = new Date(ts * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' +
               pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    }

    function ensureEl() {
        if (tipEl && document.body.contains(tipEl)) return tipEl;
        tipEl = document.createElement('div');
        tipEl.id = 'tpms-wheel-hover-tooltip';
        tipEl.style.cssText = new Array(
            'display:none',
            'position:fixed',
            'z-index:2000',
            'pointer-events:none',
            'background:#1e293b',
            'color:#f8fafc',
            'border:1px solid #475569',
            'border-radius:6px',
            'padding:10px 12px',
            'font-size:12px',
            'line-height:1.45',
            'box-shadow:0 6px 20px rgba(0,0,0,0.3)',
            'min-width:240px',
            'max-width:340px'
        ).join(';');
        document.body.appendChild(tipEl);
        return tipEl;
    }

    function positionAt(ev) {
        if (!tipEl || tipEl.style.display === 'none') return;
        const pad = 14;
        const rect = tipEl.getBoundingClientRect();
        let x = ev.clientX + pad;
        let y = ev.clientY + pad;
        if (x + rect.width > window.innerWidth - 8) x = Math.max(8, ev.clientX - rect.width - pad);
        if (y + rect.height > window.innerHeight - 8) y = Math.max(8, ev.clientY - rect.height - pad);
        tipEl.style.left = x + 'px';
        tipEl.style.top = y + 'px';
    }  function getPressureStatusInfo(wheel) {
        if (wheel.pressBar === null && wheel.idHex === '-') {
            return { text: 'Датчик не прописан', color: '#94a3b8' };
        }
        const codes = new Set((wheel.alerts || new Array()).map(a => a.bit));
        if (codes.has(3)) return { text: 'Таймаут связи с датчиком', color: '#f87171' };
        if (codes.has(4)) return { text: 'Утечка воздуха!', color: '#f87171' };
        if (codes.has(1)) return { text: 'Пониженное давление (критически)', color: '#f87171' };
        if (codes.has(0)) return { text: 'Повышенное давление', color: '#f87171' };
        if (codes.has(5)) return { text: 'Пониженное давление (предупреждение)', color: '#fbbf24' };
        if (codes.has(-1)) {
            if (wheel.lowLim !== null && wheel.pressBar < wheel.lowLim) return { text: 'Пониженное давление', color: '#f87171' };
            if (wheel.highLim !== null && wheel.pressBar > wheel.highLim) return { text: 'Повышенное давление', color: '#f87171' };
            return { text: 'Давление вне нормы', color: '#f87171' };
        }
        if (wheel.pressBar === null) return { text: 'Нет данных давления', color: '#94a3b8' };
        return { text: 'Норма', color: '#4ade80' };
    }

    function getTempStatusInfo(wheel) {
        const codes = new Set((wheel.alerts || new Array()).map(a => a.bit));
        if (codes.has(2)) return { text: 'Повышенная температура!', color: '#f87171' };
        if (wheel.tempC === null) return { text: 'Нет данных', color: '#94a3b8' };
        return { text: 'Норма', color: '#4ade80' };
    }

    function show(ev, meta) {
        const el = ensureEl();
        const w = meta.wheel;
        const pStat = getPressureStatusInfo(w);
        const tStat = getTempStatusInfo(w);

        const curPStr = w.pressBar !== null ? (w.pressBar.toFixed(2) + ' bar') : '—';
        const minStr = (w.lowLim !== null && w.lowLim !== undefined) ? (w.lowLim.toFixed(2) + ' bar') : 'не задан';
        const maxStr = (w.highLim !== null && w.highLim !== undefined) ? (w.highLim.toFixed(2) + ' bar') : 'не задан';
        const curTStr = w.tempC !== null ? (w.tempC.toFixed(1) + ' °C') : '—';
        const extraFlags = (w.alerts || new Array()).filter(a => a.bit === 6 || a.bit === 7).map(a => escapeHtml(a.text));

        el.innerHTML =
            '<div style="border-bottom:1px solid #334155; padding-bottom:5px; margin-bottom:6px;">' +
                '<div style="font-weight:bold; font-size:13px; color:#fff;">' +
                    escapeHtml(meta.unitName) + ' • <span style="font-weight:normal; color:#cbd5e1; font-size:11px;">' + escapeHtml(fmtTime(meta)) + '</span>' +
                '</div>' +
                '<div style="font-weight:bold; font-size:12px; color:#93c5fd; margin-top:2px;">' +
                    'Колесо: ' + escapeHtml(w.posLabel) + ' <span style="color:#94a3b8; font-family:monospace; font-weight:normal;">[' + escapeHtml(w.idHex) + ']</span>' +
                '</div>' +
            '</div>' +
            '<div>Давление: <b style="color:#fff;">' + curPStr + '</b> — <b style="color:' + pStat.color + ';">' + pStat.text + '</b></div>' +
            '<div style="color:#cbd5e1; font-size:11px; margin-top:2px;">Мин. разрешённое: <b>' + minStr + '</b></div>' +
            '<div style="color:#cbd5e1; font-size:11px; margin-bottom:5px;">Макс. разрешённое: <b>' + maxStr + '</b></div>' +
            '<div style="border-top:1px solid #334155; padding-top:5px;">Температура: <b style="color:#fff;">' + curTStr + '</b> — <b style="color:' + tStat.color + ';">' + tStat.text + '</b></div>' +
            (w.snrVal !== null ? ('<div style="color:#94a3b8; font-size:11px; margin-top:3px;">Сигнал SNR: ' + escapeHtml(w.snrVal) + ' дБ</div>') : '') +
            (extraFlags.length ? ('<div style="color:#fbbf24; font-size:11px; margin-top:4px; font-weight:bold;">ℹ ' + extraFlags.join('; ') + '</div>') : '');

        el.style.display = 'block';
        positionAt(ev);
    }

    function move(ev) { positionAt(ev); }
    function hide() { if (tipEl) tipEl.style.display = 'none'; }

    return { show: show, move: move, hide: hide };
})());