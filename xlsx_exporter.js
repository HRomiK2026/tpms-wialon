window.TPMSWidgets = window.TPMSWidgets || {};

window.TPMSWidgets.xlsx = Object.freeze((function () {
    const CRC_TABLE = (function () {
        const tbl = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            tbl[i] = c >>> 0;
        }
        return tbl;
    })();

    function crc32(bytes) {
        let c = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    function strToBytes(str) {
        return new TextEncoder().encode(String(str));
    }

    function escXml(val) {
        return String(val === undefined || val === null ? '' : val)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function x(tag, attrs, body) {
        const aStr = attrs ? (' ' + attrs) : '';
        if (body === undefined || body === null) return ['<', tag, aStr, '/>'].join('');
        return ['<', tag, aStr, '>', body, '</', tag, '>'].join('');
    }

    function xmlDecl() {
        return ['<', '?xml version="1.0" encoding="UTF-8" standalone="yes"?', '>'].join('');
    }

    function colName(idxZero) {
        let n = idxZero + 1;
        let s = '';
        while (n > 0) {
            const rem = (n - 1) % 26;
            s = String.fromCharCode(65 + rem) + s;
            n = Math.floor((n - 1) / 26);
        }
        return s;
    }

    function buildZip(entries) {
        const chunks = new Array();
        const centralParts = new Array();
        let offset = 0;

        entries.forEach(ent => {
            const nameBytes = strToBytes(ent.name);
            const data = ent.data instanceof Uint8Array ? ent.data : new Uint8Array(ent.data);
            const crc = crc32(data);

            const lh = new Uint8Array(30 + nameBytes.length);
            const lv = new DataView(lh.buffer);
            lv.setUint32(0, 0x04034b50, true);
            lv.setUint16(4, 20, true);
            lv.setUint16(6, 0, true);
            lv.setUint16(8, 0, true);
            lv.setUint16(10, 0x4820, true);
            lv.setUint16(12, 0x5821, true);
            lv.setUint32(14, crc, true);
            lv.setUint32(18, data.length, true);
            lv.setUint32(22, data.length, true);
            lv.setUint16(26, nameBytes.length, true);
            lv.setUint16(28, 0, true);
            lh.set(nameBytes, 30);
            chunks.push(lh, data);

            const ch = new Uint8Array(46 + nameBytes.length);
            const cv = new DataView(ch.buffer);
            cv.setUint32(0, 0x02014b50, true);
            cv.setUint16(4, 20, true);
            cv.setUint16(6, 20, true);
            cv.setUint16(8, 0, true);
            cv.setUint16(10, 0, true);
            cv.setUint16(12, 0x4820, true);
            cv.setUint16(14, 0x5821, true);
            cv.setUint32(16, crc, true);
            cv.setUint32(20, data.length, true);
            cv.setUint32(24, data.length, true);
            cv.setUint16(28, nameBytes.length, true);
            cv.setUint16(30, 0, true);
            cv.setUint16(32, 0, true);
            cv.setUint16(34, 0, true);
            cv.setUint16(36, 0, true);
            cv.setUint32(38, 0x20, true);
            cv.setUint32(42, offset, true);
            ch.set(nameBytes, 46);
            centralParts.push(ch);
            offset += lh.length + data.length;
        });

        let centralSize = 0;
        centralParts.forEach(p => { centralSize += p.length; chunks.push(p); });

        const eocd = new Uint8Array(22);
        const ev = new DataView(eocd.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(4, 0, true);
        ev.setUint16(6, 0, true);
        ev.setUint16(8, entries.length, true);
        ev.setUint16(10, entries.length, true);
        ev.setUint32(12, centralSize, true);
        ev.setUint32(16, offset, true);
        ev.setUint16(20, 0, true);
        chunks.push(eocd);

        let totalBytes = 0;
        chunks.forEach(c => { totalBytes += c.length; });
        const fullBuf = new Uint8Array(totalBytes);
        let pos = 0;
        chunks.forEach(c => { fullBuf.set(c, pos); pos += c.length; });

        return new Blob(new Array(fullBuf), {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
    }
    function buildSeriesXml(idx, colLetter, hdrRow, firstDataRow, lastDataRow, hexColor, isDashed, showMarker) {
        const titleRef = 'Sheet1!$' + colLetter + '$' + hdrRow;
        const catRef = 'Sheet1!$A$' + firstDataRow + ':$A$' + lastDataRow;
        const valRef = 'Sheet1!$' + colLetter + '$' + firstDataRow + ':$' + colLetter + '$' + lastDataRow;

        const lnBody = x('a:solidFill', '', x('a:srgbClr', 'val="' + hexColor + '"')) +
                       (isDashed ? x('a:prstDash', 'val="dash"') : '');
        const markerXml = showMarker
            ? x('c:marker', '', x('c:symbol', 'val="circle"') + x('c:size', 'val="4"'))
            : x('c:marker', '', x('c:symbol', 'val="none"'));

        return x('c:ser', '',
            x('c:idx', 'val="' + idx + '"') +
            x('c:order', 'val="' + idx + '"') +
            x('c:tx', '', x('c:strRef', '', x('c:f', '', titleRef))) +
            x('c:spPr', '', x('a:ln', 'w="' + (isDashed ? '15875' : '22225') + '"', lnBody)) +
            markerXml +
            x('c:cat', '', x('c:strRef', '', x('c:f', '', catRef))) +
            x('c:val', '', x('c:numRef', '', x('c:f', '', valRef))) +
            x('c:smooth', 'val="0"')
        );
    }

    function buildChartXml(NS_C, NS_A, NS_DOC_REL, rows, specs, startRow, firstDataRow, lastRow, allowNegative, numFmtCode) {
        let minVal = Infinity;
        let maxVal = -Infinity;
        for (let r = 0; r < rows.length; r++) {
            const rowArr = rows.at(r);
            specs.forEach(sp => {
                const v = rowArr.at(sp.colIdx);
                if (typeof v === 'number' && Number.isFinite(v)) {
                    if (v < minVal) minVal = v;
                    if (v > maxVal) maxVal = v;
                }
            });
        }
        if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) { minVal = 0; maxVal = 10; }
        const span = (maxVal - minVal) || 1;
        const rawMin = Math.round((minVal - span * 0.12) * 10) / 10;
        const axisMin = allowNegative ? rawMin : Math.max(0, rawMin);
        const axisMax = Math.round((maxVal + span * 0.12) * 10) / 10;

        const showMarkers = rows.length <= 60;
        const lblSkip = Math.max(1, Math.ceil(rows.length / 8));
        let serIdx = 0;
        let seriesAll = '';
        specs.forEach(sp => {
            seriesAll += buildSeriesXml(serIdx++, colName(sp.colIdx), startRow, firstDataRow, lastRow, sp.color || '0066CC', Boolean(sp.dashed), !sp.dashed && showMarkers);
        });

        const catAxXml = x('c:catAx', '',
            x('c:axId', 'val="111111"') +
            x('c:scaling', '', x('c:orientation', 'val="minMax"')) +
            x('c:delete', 'val="0"') +
            x('c:axPos', 'val="b"') +
            x('c:majorTickMark', 'val="out"') +
            x('c:minorTickMark', 'val="none"') +
            x('c:tickLblPos', 'val="nextTo"') +
            x('c:crossAx', 'val="222222"') +
            x('c:crosses', 'val="autoZero"') +
            x('c:auto', 'val="1"') +
            x('c:lblAlgn', 'val="ctr"') +
            x('c:lblOffset', 'val="100"') +
            x('c:tickLblSkip', 'val="' + lblSkip + '"') +
            x('c:tickMarkSkip', 'val="' + lblSkip + '"')
        );
        const valAxXml = x('c:valAx', '',
            x('c:axId', 'val="222222"') +
            x('c:scaling', '', x('c:orientation', 'val="minMax"') + x('c:max', 'val="' + axisMax + '"') + x('c:min', 'val="' + axisMin + '"')) +
            x('c:delete', 'val="0"') +
            x('c:axPos', 'val="l"') +
            x('c:majorGridlines') +
            x('c:numFmt', 'formatCode="' + (numFmtCode || '0.00') + '" sourceLinked="0"') +
            x('c:majorTickMark', 'val="out"') +
            x('c:minorTickMark', 'val="none"') +
            x('c:tickLblPos', 'val="nextTo"') +
            x('c:crossAx', 'val="111111"') +
            x('c:crosses', 'val="autoZero"') +
            x('c:crossBetween', 'val="between"')
        );
        return xmlDecl() + x('c:chartSpace',
            'xmlns:c="' + NS_C + '" xmlns:a="' + NS_A + '" xmlns:r="' + NS_DOC_REL + '"',
            x('c:date1904', 'val="0"') +
            x('c:lang', 'val="ru-RU"') +
            x('c:roundedCorners', 'val="0"') +
            x('c:chart', '',
                x('c:autoTitleDeleted', 'val="1"') +
                x('c:plotArea', '',
                    x('c:layout') +
                    x('c:lineChart', '',
                        x('c:grouping', 'val="standard"') +
                        x('c:varyColors', 'val="0"') +
                        seriesAll +
                        x('c:marker', 'val="1"') +
                        x('c:smooth', 'val="0"') +
                        x('c:axId', 'val="111111"') +
                        x('c:axId', 'val="222222"')
                    ) +
                    catAxXml +
                    valAxXml
                ) +
                x('c:legend', '', x('c:legendPos', 'val="t"') + x('c:overlay', 'val="0"')) +
                x('c:plotVisOnly', 'val="1"') +
                x('c:dispBlanksAs', 'val="gap"')
            )
        );
    }

    function triggerBlobDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename || 'report.xlsx';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            if (a.parentNode) a.parentNode.removeChild(a);
            URL.revokeObjectURL(url);
        }, 1500);
    }
    function downloadSheetWithChart(opts) {
        const SCH = ['http:/', '/schemas.openxmlformats.org/'].join('');
        const NS_MAIN = SCH + 'spreadsheetml/2006/main';
        const NS_DOC_REL = SCH + 'officeDocument/2006/relationships';
        const NS_PKG_REL = SCH + 'package/2006/relationships';
        const NS_CT = SCH + 'package/2006/content-types';
        const NS_XDR = SCH + 'drawingml/2006/spreadsheetDrawing';
        const NS_A = SCH + 'drawingml/2006/main';
        const NS_C = SCH + 'drawingml/2006/chart';

        const title = opts.title || 'Отчёт СКДШ';
        const headers = opts.headers || new Array();
        const rows = opts.rows || new Array();
        const colWidths = opts.colWidths || headers.map(() => 18);
        const hasChart1 = rows.length > 0 && opts.disableChart !== true;
        const secondSpecs = (hasChart1 && Array.isArray(opts.secondSeriesSpecs) && opts.secondSeriesSpecs.length > 0)
            ? opts.secondSeriesSpecs
            : null;
        const hasChart2 = Boolean(secondSpecs);

        const startRow = hasChart2 ? 41 : (hasChart1 ? 22 : 3);
        const firstDataRow = startRow + 1;
        const lastRow = startRow + rows.length;
        const lastCol = colName(Math.max(0, headers.length - 1));
        const sheetRows = new Array();

        sheetRows.push(x('row', 'r="1"', x('c', 'r="A1" t="inlineStr" s="1"', x('is', '', x('t', '', escXml(title))))));

        const hdrCells = headers.map((h, cIdx) => {
            const ref = colName(cIdx) + String(startRow);
            return x('c', 'r="' + ref + '" t="inlineStr" s="2"', x('is', '', x('t', '', escXml(h))));
        }).join('');
        sheetRows.push(x('row', 'r="' + startRow + '"', hdrCells));

        let hasMinCol = false;
        let hasMaxCol = false;
        if (!Array.isArray(opts.seriesSpecs)) {
            for (let r = 0; r < rows.length; r++) {
                const rowArr = rows.at(r);
                if (typeof rowArr.at(2) === 'number' && Number.isFinite(rowArr.at(2))) hasMinCol = true;
                if (typeof rowArr.at(3) === 'number' && Number.isFinite(rowArr.at(3))) hasMaxCol = true;
            }
        }

        for (let r = 0; r < rows.length; r++) {
            const rNum = firstDataRow + r;
            const rowArr = rows.at(r);
            const cells = rowArr.map((val, cIdx) => {
                const ref = colName(cIdx) + String(rNum);
                if (typeof val === 'number' && Number.isFinite(val)) {
                    return x('c', 'r="' + ref + '" t="n" s="3"', x('v', '', String(val)));
                }
                return x('c', 'r="' + ref + '" t="inlineStr" s="3"', x('is', '', x('t', '', escXml(val))));
            }).join('');
            sheetRows.push(x('row', 'r="' + rNum + '"', cells));
        }

        const primarySpecs = Array.isArray(opts.seriesSpecs) ? opts.seriesSpecs : new Array({ colIdx: 1, color: '0066CC', dashed: false });
        if (!Array.isArray(opts.seriesSpecs)) {
            if (hasMinCol) primarySpecs.push({ colIdx: 2, color: 'D97706', dashed: true });
            if (hasMaxCol) primarySpecs.push({ colIdx: 3, color: 'DC2626', dashed: true });
        }

        const colsXml = x('cols', '', colWidths.map((w, idx) =>
            x('col', 'min="' + (idx + 1) + '" max="' + (idx + 1) + '" width="' + w + '" customWidth="1"')
        ).join(''));

        const topCell = 'A' + String(firstDataRow);
        const sheetViewInner = x('selection', hasChart1 ? ('activeCell="' + topCell + '" sqref="' + topCell + '"') : 'activeCell="A4" sqref="A4"');

        const sheetXml = xmlDecl() + x('worksheet',
            'xmlns="' + NS_MAIN + '" xmlns:r="' + NS_DOC_REL + '"',
            x('dimension', 'ref="A1:' + lastCol + String(lastRow) + '"') +
            x('sheetViews', '', x('sheetView', 'workbookViewId="0"', sheetViewInner)) +
            colsXml +
            x('sheetData', '', sheetRows.join('')) +
            (hasChart1 ? x('drawing', 'r:id="rId1"') : '')
        );

        const stylesXml = xmlDecl() + x('styleSheet', 'xmlns="' + NS_MAIN + '"',
            x('fonts', 'count="3"',
                x('font', '', x('sz', 'val="11"') + x('name', 'val="Calibri"')) +
                x('font', '', x('b') + x('sz', 'val="13"') + x('name', 'val="Calibri"')) +
                x('font', '', x('b') + x('sz', 'val="11"') + x('name', 'val="Calibri"'))
            ) +
            x('fills', 'count="3"',
                x('fill', '', x('patternFill', 'patternType="none"')) +
                x('fill', '', x('patternFill', 'patternType="gray125"')) +
                x('fill', '', x('patternFill', 'patternType="solid"', x('fgColor', 'rgb="FFF0F4F8"')))
            ) +
            x('borders', 'count="2"',
                x('border', '', x('left') + x('right') + x('top') + x('bottom') + x('diagonal')) +
                x('border', '',
                    x('left', 'style="thin"', x('color', 'rgb="FFD0D7DE"')) +
                    x('right', 'style="thin"', x('color', 'rgb="FFD0D7DE"')) +
                    x('top', 'style="thin"', x('color', 'rgb="FFD0D7DE"')) +
                    x('bottom', 'style="thin"', x('color', 'rgb="FFD0D7DE"')) +
                    x('diagonal')
                )
            ) +
            x('cellStyleXfs', 'count="1"', x('xf', 'numFmtId="0" fontId="0" fillId="0" borderId="0"')) +
            x('cellXfs', 'count="4"',
                x('xf', 'numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"') +
                x('xf', 'numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"') +
                x('xf', 'numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"') +
                x('xf', 'numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"')
            ) +
            x('cellStyles', 'count="1"', x('cellStyle', 'name="Normal" xfId="0" builtinId="0"')) +
            x('dxfs', 'count="0"') +
            x('tableStyles', 'count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"')
        );

        const workbookXml = xmlDecl() + x('workbook',
            'xmlns="' + NS_MAIN + '" xmlns:r="' + NS_DOC_REL + '"',
            x('bookViews', '', x('workbookView', 'xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"')) +
            x('sheets', '', x('sheet', 'name="Sheet1" sheetId="1" r:id="rId1"')) +
            x('calcPr', 'calcId="191029"')
        );

        const wbRelsXml = xmlDecl() + x('Relationships', 'xmlns="' + NS_PKG_REL + '"',
            x('Relationship', 'Id="rId1" Type="' + NS_DOC_REL + '/worksheet" Target="worksheets/sheet1.xml"') +
            x('Relationship', 'Id="rId2" Type="' + NS_DOC_REL + '/styles" Target="styles.xml"')
        );

        const rootRelsXml = xmlDecl() + x('Relationships', 'xmlns="' + NS_PKG_REL + '"',
            x('Relationship', 'Id="rId1" Type="' + NS_DOC_REL + '/officeDocument" Target="xl/workbook.xml"')
        );

        const ctName = ['[', 'Content_Types', '].xml'].join('');
        const contentTypesXml = xmlDecl() + x('Types', 'xmlns="' + NS_CT + '"',
            x('Default', 'Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"') +
            x('Default', 'Extension="xml" ContentType="application/xml"') +
            x('Override', 'PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"') +
            x('Override', 'PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"') +
            x('Override', 'PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"') +
            (hasChart1 ? x('Override', 'PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"') : '') +
            (hasChart1 ? x('Override', 'PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"') : '') +
            (hasChart2 ? x('Override', 'PartName="/xl/charts/chart2.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"') : '')
        );

        const zipEntries = new Array(
            { name: ctName, data: strToBytes(contentTypesXml) },
            { name: '_rels/.rels', data: strToBytes(rootRelsXml) },
            { name: 'xl/workbook.xml', data: strToBytes(workbookXml) },
            { name: 'xl/_rels/workbook.xml.rels', data: strToBytes(wbRelsXml) },
            { name: 'xl/styles.xml', data: strToBytes(stylesXml) },
            { name: 'xl/worksheets/sheet1.xml', data: strToBytes(sheetXml) }
        );

        if (hasChart1) {
            const chart1Xml = buildChartXml(NS_C, NS_A, NS_DOC_REL, rows, primarySpecs, startRow, firstDataRow, lastRow, false, '0.00');
            const sheetRelsXml = xmlDecl() + x('Relationships', 'xmlns="' + NS_PKG_REL + '"',
                x('Relationship', 'Id="rId1" Type="' + NS_DOC_REL + '/drawing" Target="../drawings/drawing1.xml"')
            );
            const drawingRelsBody =
                x('Relationship', 'Id="rId1" Type="' + NS_DOC_REL + '/chart" Target="../charts/chart1.xml"') +
                (hasChart2 ? x('Relationship', 'Id="rId2" Type="' + NS_DOC_REL + '/chart" Target="../charts/chart2.xml"') : '');
            const drawingRelsXml = xmlDecl() + x('Relationships', 'xmlns="' + NS_PKG_REL + '"', drawingRelsBody);

            const makeAnchor = (idNum, nameStr, rId, rFrom, rTo) => x('xdr:twoCellAnchor', '',
x('xdr:from', '', x('xdr:col', '', '0') + x('xdr:colOff', '', '0') + x('xdr:row', '', String(rFrom)) + x('xdr:rowOff', '', '0')) +
x('xdr:to', '', x('xdr:col', '', '9') + x('xdr:colOff', '', '0') + x('xdr:row', '', String(rTo)) + x('xdr:rowOff', '', '0')) +
x('xdr:graphicFrame', 'macro=""',
x('xdr:nvGraphicFramePr', '', x('xdr:cNvPr', 'id="' + idNum + '" name="' + nameStr + '"') + x('xdr:cNvGraphicFramePr')) +
x('xdr:xfrm', '', x('a:off', 'x="0" y="0"') + x('a:ext', 'cx="0" cy="0"')) +
x('a:graphic', '', x('a:graphicData', 'uri="' + NS_C + '"', x('c:chart', 'xmlns:c="' + NS_C + '" xmlns:r="' + NS_DOC_REL + '" r:id="' + rId + '"')))
) +
x('xdr:clientData')
);
const drawingBody = makeAnchor(2, 'Chart 1', 'rId1', 1, 20) + (hasChart2 ? makeAnchor(3, 'Chart 2', 'rId2', 21, 39) : '');
const drawingXml = xmlDecl() + x('xdr:wsDr', 'xmlns:xdr="' + NS_XDR + '" xmlns:a="' + NS_A + '" xmlns:r="' + NS_DOC_REL + '"', drawingBody);
zipEntries.push(
{ name: 'xl/worksheets/_rels/sheet1.xml.rels', data: strToBytes(sheetRelsXml) },
{ name: 'xl/drawings/drawing1.xml', data: strToBytes(drawingXml) },
{ name: 'xl/drawings/_rels/drawing1.xml.rels', data: strToBytes(drawingRelsXml) },
{ name: 'xl/charts/chart1.xml', data: strToBytes(chart1Xml) }
);
if (hasChart2) {
const chart2Xml = buildChartXml(NS_C, NS_A, NS_DOC_REL, rows, secondSpecs, startRow, firstDataRow, lastRow, true, '0.0');
zipEntries.push({ name: 'xl/charts/chart2.xml', data: strToBytes(chart2Xml) });
}
}
const blob = buildZip(zipEntries);
triggerBlobDownload(blob, opts.filename || 'report.xlsx');
}
return { downloadSheetWithChart: downloadSheetWithChart };
})());