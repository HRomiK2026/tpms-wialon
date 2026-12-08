window.TPMSWordExporter = Object.freeze((function () {
    function esc(str) {
        return String(str === undefined || str === null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function classifyWheelIssues(item, w, opts) {
        const res = new Array();
        if (!w || w.status === 'empty') return res;

        const alerts = Array.isArray(w.alerts) ? w.alerts : new Array();
        let hasTimeout = false;
        alerts.forEach(a => {
            if (!a || a.sev === 'info') return;
            const isEquipAlert = (a.bit === 3);
            if (isEquipAlert) {
                hasTimeout = true;
                if (opts.equipProblems) res.push({ text: a.text, sev: a.sev || 'crit' });
            } else {
                if (opts.pressDeviations) res.push({ text: a.text, sev: a.sev || 'crit' });
            }
        });

        if (opts.equipProblems && !hasTimeout && w.snrVal !== null && w.pressBar !== null) {
            const snr = Number(w.snrVal);
            if (Number.isFinite(snr)) {
                if (snr >= 0 && snr <= 9) res.push({ text: 'Очень слабый сигнал (' + snr + ' db)', sev: 'warn' });
                else if (snr >= 10 && snr <= 15) res.push({ text: 'Слабый сигнал (' + snr + ' db)', sev: 'warn' });
            }
        }
        return res;
    }

    function collectUnitFilteredProblems(item, staleHours, opts) {
        const probs = new Array();
        let hasCrit = false;
        let hasWarn = false;

        if (opts.equipProblems) {
            if (item.summaryStatus === 'offline') {
                probs.push('Объект оффлайн (нет свежих пакетов)');
                hasWarn = true;
            } else if (item.isStale) {
                probs.push('Устаревшие данные (> ' + (staleHours || 48) + ' ч)');
                hasWarn = true;
            }
        }

        (item.vehicles || new Array()).forEach(veh => {
            (veh.axes || new Array()).forEach(ax => {
                (ax.wheels || new Array()).forEach(w => {
                    const wIssues = classifyWheelIssues(item, w, opts);
                    wIssues.forEach(wi => {
                        const prefix = (item.vehicles.length > 1) ? ('ТС#' + veh.vNum + ' ' + w.posLabel) : w.posLabel;
                        probs.push(prefix + ': ' + wi.text);
                        if (wi.sev === 'crit') hasCrit = true;
                        else hasWarn = true;
                    });
                });
            });
        });

        return { probs: probs, hasCrit: hasCrit, hasWarn: hasWarn };
    }
    function getFilteredStatusInfo(item, fInfo) {
        if (fInfo.hasCrit) return { text: 'КРИТИЧЕСКАЯ ТРЕВОГА', bg: '#fee2e2', color: '#991b1b', border: '#ef4444' };
        if (item.summaryStatus === 'offline') return { text: 'ОФФЛАЙН', bg: '#f1f5f9', color: '#475569', border: '#94a3b8' };
        if (item.isStale) return { text: 'УСТАРЕВШИЕ ДАННЫЕ', bg: '#f1f5f9', color: '#475569', border: '#94a3b8' };
        if (fInfo.hasWarn) return { text: 'ПРЕДУПРЕЖДЕНИЕ', bg: '#fef3c7', color: '#92400e', border: '#f59e0b' };
        return { text: 'НОРМА', bg: '#dcfce7', color: '#166534', border: '#22c55e' };
    }

    function getWheelCellStyle(item, w, opts) {
        if (item.isStale) return 'background:#f1f5f9; color:#64748b; border:1px dashed #94a3b8;';
        if (w.status === 'empty') return 'background:#f8fafc; color:#94a3b8; border:1px solid #cbd5e1;';
        const wIssues = classifyWheelIssues(item, w, opts);
        if (wIssues.some(x => x.sev === 'crit')) return 'background:#fee2e2; color:#991b1b; border:2px solid #ef4444; font-weight:bold;';
        if (wIssues.some(x => x.sev === 'warn')) return 'background:#fef3c7; color:#92400e; border:1.5px solid #f59e0b; font-weight:bold;';
        return 'background:#dcfce7; color:#166534; border:1px solid #86efac;';
    }

    function getSnrHtml(w) {
        if (w.status === 'empty' || w.snrVal === null) return '<span style="color:#94a3b8;">—</span>';
        const v = Number(w.snrVal);
        let clr = '#15803d';
        if (v <= 5) clr = '#dc2626';
        else if (v <= 14) clr = '#d97706';
        else if (v <= 25) clr = '#16a34a';
        return '<span style="color:' + clr + '; font-weight:bold;">' + v + ' db</span>';
    }

    function buildWheelSchemaHtml(item, opts) {
        if (!item.vehicles || !item.vehicles.length) {
            return '<div style="padding:10px; color:#64748b; font-style:italic; text-align:center;">Схема осей Layout не определена</div>';
        }
        let html = '';
        item.vehicles.forEach((veh, vIdx) => {
            if (item.vehicles.length > 1) {
                html += '<div style="font-size:10pt; font-weight:bold; color:#334155; text-align:center; margin-top:4px;">ТС #' + veh.vNum + '</div>';
            } else if (vIdx > 0) {
                html += '<div style="height:6px;"></div>';
            }
            veh.axes.forEach(ax => {
                const half = Math.floor(ax.wheelsCount / 2);
                html += '<table style="margin:4px auto; border-collapse:separate; border-spacing:4px;"><tr>';
                ax.wheels.forEach((w, wIdx) => {
                    if (wIdx === half) {
                        html += '<td style="width:26px; vertical-align:middle; text-align:center;"><div style="height:4px; background:#64748b; width:24px; margin:0 auto;"></div></td>';
                    }
                    const stCss = getWheelCellStyle(item, w, opts);
                    const pStr = w.status === 'empty' ? '—' : (w.pressBar !== null ? (w.pressBar.toFixed(1) + ' bar') : 'НЕТ');
                    const tStr = (w.status !== 'empty' && w.tempC !== null) ? (Math.round(w.tempC) + ' °C') : '';
                    const sStr = (w.status !== 'empty' && w.snrVal !== null) ? (w.snrVal + ' db') : '';
                    html += '<td style="width:74px; padding:5px 4px; text-align:center; border-radius:4px; font-family:Consolas,monospace; font-size:8.5pt; ' + stCss + '">' +
                        '<div style="font-size:8pt; color:#334155;"><b>' + esc(w.posLabel) + '</b></div>' +
                        '<div style="font-size:9.5pt; margin:2px 0;">' + esc(pStr) + '</div>' +
                        '<div style="font-size:8pt;">' + esc(tStr) + (tStr && sStr ? ' | ' : '') + getSnrHtml(w) + '</div>' +
                        '</td>';
                });
                html += '</tr></table>';
            });
        });
        return html;
    }
    function buildWheelDetailsTableHtml(item, opts) {
        if (!item.vehicles || !item.vehicles.length) return '';
        let rowsHtml = '';
        item.vehicles.forEach(veh => {
            veh.axes.forEach(ax => {
                ax.wheels.forEach(w => {
                    const wIssues = classifyWheelIssues(item, w, opts);
                    const hasCrit = wIssues.some(x => x.sev === 'crit');
                    const hasWarn = wIssues.some(x => x.sev === 'warn');
                    const isProb = (hasCrit || hasWarn);
                    const rowBg = hasCrit ? '#fff5f5' : (hasWarn ? '#fffbeb' : '#ffffff');
                    const pTxt = w.pressBar !== null ? (w.pressBar.toFixed(2) + ' bar') : '—';
                    const limTxt = (w.lowLim !== null && w.highLim !== null) ? (w.lowLim.toFixed(1) + '..' + w.highLim.toFixed(1)) : '—';
                    const tTxt = w.tempC !== null ? (w.tempC.toFixed(1) + ' °C') : '—';
                    const statText = w.status === 'empty'
                        ? 'Не прописан'
                        : (wIssues.length ? wIssues.map(x => x.text).join('; ') : 'Норма');
                    const statColor = hasCrit ? '#b91c1c' : (hasWarn ? '#b45309' : (w.status === 'empty' ? '#94a3b8' : '#15803d'));

                    rowsHtml += '<tr style="background:' + rowBg + ';">' +
                        '<td style="border:1px solid #cbd5e1; padding:4px 6px; font-weight:bold;">' + (item.vehicles.length > 1 ? ('ТС#' + veh.vNum + ' ') : '') + esc(w.posLabel) + '</td>' +
                        '<td style="border:1px solid #cbd5e1; padding:4px 6px; font-family:Consolas,monospace;">' + esc(w.idHex) + '</td>' +
                        '<td style="border:1px solid #cbd5e1; padding:4px 6px; font-weight:' + (isProb ? 'bold' : 'normal') + ';">' + esc(pTxt) + '</td>' +
                        '<td style="border:1px solid #cbd5e1; padding:4px 6px; color:#475569;">' + esc(limTxt) + '</td>' +
                        '<td style="border:1px solid #cbd5e1; padding:4px 6px;">' + esc(tTxt) + '</td>' +
                        '<td style="border:1px solid #cbd5e1; padding:4px 6px;">' + getSnrHtml(w) + '</td>' +
                        '<td style="border:1px solid #cbd5e1; padding:4px 6px; color:' + statColor + '; font-weight:' + (isProb ? 'bold' : 'normal') + ';">' + esc(statText) + '</td>' +
                        '</tr>';
                });
            });
        });

        return '<table style="width:100%; border-collapse:collapse; font-size:8.5pt; margin-top:6px;">' +
            '<thead><tr style="background:#f1f5f9; color:#1e293b;">' +
            '<th style="border:1px solid #cbd5e1; padding:5px 6px; text-align:left;">Позиция</th>' +
            '<th style="border:1px solid #cbd5e1; padding:5px 6px; text-align:left;">ID датчика</th>' +
            '<th style="border:1px solid #cbd5e1; padding:5px 6px; text-align:left;">Давление</th>' +
            '<th style="border:1px solid #cbd5e1; padding:5px 6px; text-align:left;">Норма (bar)</th>' +
            '<th style="border:1px solid #cbd5e1; padding:5px 6px; text-align:left;">Темп.</th>' +
            '<th style="border:1px solid #cbd5e1; padding:5px 6px; text-align:left;">Сигнал</th>' +
            '<th style="border:1px solid #cbd5e1; padding:5px 6px; text-align:left;">Состояние / Проблема</th>' +
            '</tr></thead><tbody>' + rowsHtml + '</tbody></table>';
    }
    function exportProblemsReport(analyzedItems, ctx, staleHours, rawOpts) {
        const opts = Object.assign({ equipProblems: true, pressDeviations: true }, rawOpts || {});
        const list = Array.isArray(analyzedItems) ? analyzedItems : new Array();

        const enriched = list.map(it => {
            const fInfo = collectUnitFilteredProblems(it, staleHours, opts);
            return { item: it, fInfo: fInfo };
        });

        const problemEntries = enriched.filter(x => x.fInfo.probs.length > 0);
        const nowStr = (ctx && typeof ctx.formatTime === 'function')
            ? ctx.formatTime(Math.floor(Date.now() / 1000))
            : new Date().toLocaleString('ru-RU');

        const scopeLabels = new Array();
        if (opts.equipProblems) scopeLabels.push('Проблемы с оборудованием');
        if (opts.pressDeviations) scopeLabels.push('Отклонения давления от нормы');

        const cntAll = list.length;
        let cntOff = 0;
        let cntCrit = 0;
        let cntWarn = 0;
        let cntOk = 0;
        enriched.forEach(x => {
            const st = x.item.summaryStatus;
            if (st === 'offline' || st === 'nodata') cntOff++;
            else if (x.fInfo.hasCrit) cntCrit++;
            else if (x.fInfo.hasWarn || x.item.isStale) cntWarn++;
            else cntOk++;
        });

        let summaryTableRows = '';
        if (!problemEntries.length) {
            summaryTableRows = '<tr><td colspan="5" style="border:1px solid #cbd5e1; padding:12px; text-align:center; color:#15803d; font-weight:bold;">По выбранным категориям проблем не обнаружено.</td></tr>';
        } else {
            problemEntries.forEach((entry, idx) => {
                const it = entry.item;
                const st = getFilteredStatusInfo(it, entry.fInfo);
                const cf = it.customFields || {};
                const meta = new Array(cf['Тип ТС'], cf['Модель'], cf['Госномер'] ? ('[' + cf['Госномер'] + ']') : '').filter(Boolean).join(' • ');
                const tStr = (it.state && it.state.workTime && ctx) ? ctx.formatTime(it.state.workTime) : 'нет данных';
                const fwStr = (it.state && it.state.fwVersion) ? ('FW: ' + it.state.fwVersion) : (it.protocol === 'mielta_m3' ? 'Mielta M3' : '—');

                summaryTableRows += '<tr>' +
                    '<td style="border:1px solid #cbd5e1; padding:6px; text-align:center; white-space:nowrap;">' + (idx + 1) + '</td>' +
                    '<td style="border:1px solid #cbd5e1; padding:6px;"><b>' + esc(it.unit.nm || ('ID ' + it.unit.id)) + '</b>' + (meta ? ('<div style="font-size:8pt; color:#475569;">' + esc(meta) + '</div>') : '') + '</td>' +
                    '<td style="border:1px solid #cbd5e1; padding:6px; text-align:center; background:' + st.bg + '; color:' + st.color + '; font-weight:bold;">' + esc(st.text) + '</td>' +
                    '<td style="border:1px solid #cbd5e1; padding:6px; font-size:8.5pt;">' + esc(tStr) + '<div style="color:#475569;">' + esc(fwStr) + '</div></td>' +
                    '<td style="border:1px solid #cbd5e1; padding:6px; color:#991b1b;">' + entry.fInfo.probs.map(p => '• ' + esc(p)).join('<br>') + '</td>' +
                    '</tr>';
            });
        }
        let cardsHtml = '';
        problemEntries.forEach((entry, idx) => {
            const it = entry.item;
            const st = getFilteredStatusInfo(it, entry.fInfo);
            const cf = it.customFields || {};
            const meta = new Array(cf['Тип ТС'], cf['Модель'], cf['Госномер'] ? ('Госномер: ' + cf['Госномер']) : '').filter(Boolean).join('  |  ');
            const tStr = (it.state && it.state.workTime && ctx) ? ctx.formatTime(it.state.workTime) : 'нет данных';
            const fwStr = (it.state && it.state.fwVersion) ? it.state.fwVersion : '—';

            const pageBreak = (idx > 0)
                ? '<p style="page-break-before:always; margin:0; padding:0; font-size:1pt; line-height:1pt;">&nbsp;</p>'
                : '';

            cardsHtml += pageBreak +
                '<div style="border:1.5px solid ' + st.border + '; border-radius:6px; padding:10px 12px;">' +
                '<table style="width:100%; border-collapse:collapse; background:' + st.bg + '; margin-bottom:8px;"><tr>' +
                '<td style="padding:6px 10px; font-size:11pt; font-weight:bold; color:#0f172a;">' + (idx + 1) + '. ' + esc(it.unit.nm || ('ID ' + it.unit.id)) + '</td>' +
                '<td style="padding:6px 10px; text-align:right; font-size:9.5pt; font-weight:bold; color:' + st.color + ';">' + esc(st.text) + '</td>' +
                '</tr></table>' +
                '<div style="font-size:8.5pt; color:#475569; margin-bottom:8px;">' +
                (meta ? (esc(meta) + '  •  ') : '') + 'Последний пакет: <b>' + esc(tStr) + '</b>  •  Прошивка FW: <b>' + esc(fwStr) + '</b>' +
                '</div>' +
                '<div style="background:#f8fafc; border:1px solid #e2e8f0; padding:6px; margin-bottom:6px;">' +
                '<div style="font-size:8.5pt; font-weight:bold; color:#334155; text-align:center; margin-bottom:2px;">Схема осей и показания датчиков</div>' +
                buildWheelSchemaHtml(it, opts) +
                '</div>' +
                buildWheelDetailsTableHtml(it, opts) +
                '</div>';
        });

        const section2Html = problemEntries.length
            ? ('<p style="page-break-before:always; margin:0; padding:0; font-size:1pt; line-height:1pt;">&nbsp;</p>' +
               '<h2>2. Детализация по машинам: схемы колёс и таблица позиций</h2>' + cardsHtml)
            : '';

        const docHtml = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://w3.org">' +
            '<head><meta charset="utf-8"><title>Сводка проблем СКДШ</title>' +
            '<style>' +
            'body { font-family: Calibri, Arial, sans-serif; font-size: 10pt; color: #1e293b; }' +
            'h1 { font-size: 16pt; color: #0f172a; margin: 0 0 4px 0; }' +
            'h2 { font-size: 12pt; color: #1e3a8a; border-bottom: 2px solid #93c5fd; padding-bottom: 3px; margin: 0 0 10px 0; }' +
            '</style></head><body>' +
            '<h1>СВОДКА АКТИВНЫХ ПРОБЛЕМ С ОБОРУДОВАНИЕМ СКДШ</h1>' +
            '<div style="font-size:9pt; color:#475569; margin-bottom:4px;">Дата и время формирования отчёта: <b>' + esc(nowStr) + '</b></div>' +
            '<div style="font-size:9pt; color:#1e3a8a; margin-bottom:12px;">Включённые разделы: <b>' + esc(scopeLabels.join(', ')) + '</b></div>' +
            '<table style="width:100%; table-layout:fixed; border-collapse:collapse; margin-bottom:14px; text-align:center; font-size:8.5pt;"><tr>' +
            '<td style="width:20%; border:1px solid #cbd5e1; padding:6px 4px; background:#f8fafc;">Всего техники<br><b style="font-size:13pt; color:#0052a3;">' + cntAll + '</b></td>' +
            '<td style="width:20%; border:1px solid #fca5a5; padding:6px 4px; background:#fef2f2;">Тревоги<br><b style="font-size:13pt; color:#dc2626;">' + cntCrit + '</b></td>' +
            '<td style="width:20%; border:1px solid #fcd34d; padding:6px 4px; background:#fffbeb;">Предупреждения<br><b style="font-size:13pt; color:#d97706;">' + cntWarn + '</b></td>' +
            '<td style="width:20%; border:1px solid #cbd5e1; padding:6px 4px; background:#f1f5f9;">Оффлайн<br><b style="font-size:13pt; color:#475569;">' + cntOff + '</b></td>' +
            '<td style="width:20%; border:1px solid #86efac; padding:6px 4px; background:#f0fdf4;">В норме<br><b style="font-size:13pt; color:#16a34a;">' + cntOk + '</b></td>' +
            '</tr></table>' +
            '<h2>1. Сводная таблица неисправностей по парку техники (' + problemEntries.length + ' ед.)</h2>' +
            '<table style="width:100%; border-collapse:collapse; font-size:9pt; margin-bottom:16px;">' +
            '<thead><tr style="background:#e2e8f0; color:#0f172a;">' +
            '<th style="border:1px solid #cbd5e1; padding:6px; width:42px; white-space:nowrap;">№</th>' +
            '<th style="border:1px solid #cbd5e1; padding:6px; text-align:left;">Техника</th>' +
            '<th style="border:1px solid #cbd5e1; padding:6px; width:130px;">Статус</th>' +
            '<th style="border:1px solid #cbd5e1; padding:6px; width:135px; text-align:left;">Пакет / FW</th>' +
            '<th style="border:1px solid #cbd5e1; padding:6px; text-align:left;">Выявленные проблемы</th>' +
            '</tr></thead><tbody>' + summaryTableRows + '</tbody></table>' +
            section2Html +
            '</body></html>';

        const fileName = 'tpms_problems_report_' + new Date().toISOString().slice(0, 10) + '.doc';
        const blob = new Blob(['\uFEFF', docHtml], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            if (a.parentNode) a.parentNode.removeChild(a);
            URL.revokeObjectURL(url);
        }, 2000);
    }

    return { exportProblemsReport: exportProblemsReport };
})());
