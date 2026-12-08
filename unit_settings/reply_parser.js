window.TPMSUnitSettings = window.TPMSUnitSettings || {};

window.TPMSUnitSettings.replyParser = Object.freeze((function () {
    function highlightControl(el) {
        if (!el) return;
        el.style.borderColor = '#16a34a';
        el.style.backgroundColor = '#f0fdf4';
    }

    function setSelectValue(sel, val) {
        if (!sel) return false;
        const vStr = String(val || '').trim();
        const hasOpt = Array.from(sel.options).some(o => o.value === vStr);
        if (!hasOpt && vStr !== '') {
            const opt = document.createElement('option');
            opt.value = vStr;
            opt.textContent = vStr;
            sel.appendChild(opt);
        }
        sel.value = vStr;
        highlightControl(sel);
        return true;
    }

    function setInputValue(inp, val) {
        if (!inp) return false;
        inp.value = String(val !== undefined && val !== null ? val : '').trim();
        highlightControl(inp);
        return true;
    }

    function parseLine(rawText) {
        const str = String(rawText || '').trim();
        const sepIdx = str.indexOf('==');
        if (sepIdx === -1) return null;
        const cmd = str.slice(0, sepIdx).trim().replace(/\s+/g, ' ');
        const val = str.slice(sepIdx + 2).trim();
        if (!cmd) return null;
        return { cmd: cmd, cmdLow: cmd.toLowerCase(), val: val };
    }
    function applyRepliesToForm(repliesAsc, controls, wheelEditors) {
        if (!Array.isArray(repliesAsc) || !repliesAsc.length) return 0;
        let appliedCount = 0;

        const findWheelEditor = (vehIdx, wheelIdx) => {
            if (!Array.isArray(wheelEditors)) return null;
            return wheelEditors.find(ed => ed && ed.row && ed.row.vehIdx === Number(vehIdx) && ed.row.wheelIdx === Number(wheelIdx)) || null;
        };

        repliesAsc.forEach(rep => {
            const parsed = parseLine(rep && rep.text);
            if (!parsed) return;
            const c = parsed.cmdLow;
            const v = parsed.val;

            if (c === 'tpms timeout') {
                if (setInputValue(controls.inpTimeout, v)) appliedCount++;
                return;
            }
            if (c.indexOf('tpms 5/8') === 0) {
                if (setSelectValue(controls.selWarn58, v)) appliedCount++;
                return;
            }
            if (c.indexOf('tpms leakage') === 0) {
                if (setSelectValue(controls.selLeak, v)) appliedCount++;
                return;
            }
            if (c === 'sync') {
                const parts = v.split(/\s+/);
                const src = (parts.at(0) || '').toUpperCase();
                if (src === 'SNTP') {
                    setSelectValue(controls.selSync, 'SNTP');
                    setInputValue(controls.inpSntp, parts.slice(1).join(' '));
                    appliedCount++;
                } else if (src) {
                    if (setSelectValue(controls.selSync, src)) appliedCount++;
                }
                return;
            }
            if (c === 'timezone') {
                if (setInputValue(controls.inpTz, v)) appliedCount++;
                return;
            }
            if (c === 'gps hdop') {
                if (setInputValue(controls.inpHdop, v)) appliedCount++;
                return;
            }
            if (c === 'track period') {
                if (setInputValue(controls.inpTrkPer, v)) appliedCount++;
                return;
            }
            if (c === 'track event') {
                if (setSelectValue(controls.selTrkEvt, v.toUpperCase())) appliedCount++;
                return;
            }
            if (c === 'tkph speed') {
                if (setSelectValue(controls.selTkphSpd, v.toUpperCase())) appliedCount++;
                return;
            }
            if (c === 'ui screen clock') {
                if (setSelectValue(controls.selUiClock, v)) appliedCount++;
                return;
            }

            let m = c.match(/^sensor\s+(\d+)\s+(\d+)$/);
            if (m) {
                const ed = findWheelEditor(m[1], m[2]);
                if (ed) {
                    const hexClean = v.toUpperCase();
                    ed.row.origHex = hexClean;
                    setInputValue(ed.inpHex, hexClean);
                    appliedCount++;
                }
                return;
            }

            m = c.match(/^tpms\s+ref\s+(\d+)\s+(\d+)$/);
            if (m) {
                const ed = findWheelEditor(m[1], m[2]);
                const pa = Number(v);
                if (ed && Number.isFinite(pa) && pa > 0) {
                    const barStr = String(Math.round((pa / 100000) * 100) / 100);
                    ed.row.origRef = barStr;
                    setInputValue(ed.inpRef, barStr);
                    appliedCount++;
                }
                return;
            }

            m = c.match(/^tpms\s+max\s+(\d+)\s+(\d+)$/);
            if (m) {
                const ed = findWheelEditor(m[1], m[2]);
                if (ed && v !== '') {
                    ed.row.origMax = String(Number(v));
                    setInputValue(ed.inpMax, ed.row.origMax);
                    appliedCount++;
                }
                return;
            }

            m = c.match(/^tpms\s+min\s+(\d+)\s+(\d+)$/);
            if (m) {
                const ed = findWheelEditor(m[1], m[2]);
                if (ed && v !== '') {
                    ed.row.origMin = String(Number(v));
                    setInputValue(ed.inpMin, ed.row.origMin);
                    appliedCount++;
                }
                return;
            }

            m = c.match(/^tpms\s+temperature\s+(\d+)\s+(\d+)$/);
            if (m) {
                const ed = findWheelEditor(m[1], m[2]);
                const tk = Number(v);
                if (ed && Number.isFinite(tk) && tk > 0) {
                    const tcStr = String(Math.round(tk - 273.15));
                    ed.row.origTempLim = tcStr;
                    setInputValue(ed.inpTmp, tcStr);
                    appliedCount++;
                }
            }
        });

        return appliedCount;
    }

    return {
        parseLine: parseLine,
        applyRepliesToForm: applyRepliesToForm
    };
})());
