window.TPMSFirmwareStore = Object.freeze((function () {
    const DB_NAME = 'tpms_firmware_db_v1';
    const STORE_NAME = 'firmwares';
    const DB_VER = 1;

    function getEnvironmentInfo() {
        const proto = String(window.location.protocol || '').toLowerCase();
        const isWeb = (proto === 'http:' || proto === 'https:');
        const manifest = window.TPMSFirmwareManifest || {};
        const allowServerUpload = Boolean(isWeb && manifest.allowServerUpload && manifest.uploadEndpoint);
        return {
            isWeb: isWeb,
            protocol: proto,
            folder: manifest.folder || 'firmware/',
            allowServerUpload: allowServerUpload,
            uploadEndpoint: manifest.uploadEndpoint || 'api/firmware/upload'
        };
    }

    function guessVersionFromName(fileName) {
        const clean = String(fileName || '').replace(/\.[^.]+$/, '');
        const m = clean.match(/v?(\d+[\._\-]\d+(?:[\._\-]\d+)*)/i);
        if (m && m[1]) return m[1].replace(/[_\-]/g, '.');
        return clean;
    }

    function openDb() {
        return new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error('IndexedDB не поддерживается в этом браузере.'));
                return;
            }
            const req = window.indexedDB.open(DB_NAME, DB_VER);
            req.onupgradeneeded = (ev) => {
                const db = ev.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('Ошибка открытия базы прошивок.'));
        });
    }

    async function readAllIdb() {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.getAll();
            req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : new Array());
            req.onerror = () => reject(req.error || new Error('Ошибка чтения базы прошивок.'));
        });
    }

    async function putIdbRecord(rec) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const req = store.put(rec);
            req.onsuccess = () => resolve(rec);
            req.onerror = () => reject(req.error || new Error('Ошибка сохранения прошивки в базу.'));
        });
    }

    async function deleteIdbRecord(id) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const req = store.delete(id);
            req.onsuccess = () => resolve(true);
            req.onerror = () => reject(req.error || new Error('Ошибка удаления прошивки.'));
        });
    }
    async function listFirmwares() {
        const env = getEnvironmentInfo();
        const manifest = window.TPMSFirmwareManifest || {};
        const folderItems = Array.isArray(manifest.items) ? manifest.items : new Array();
        const result = new Array();

        folderItems.forEach(it => {
            if (!it || !it.fileName) return;
            result.push({
                id: 'folder:' + it.fileName,
                source: 'folder',
                available: env.isWeb,
                fileName: String(it.fileName),
                version: String(it.version || guessVersionFromName(it.fileName)),
                notes: String(it.notes || ''),
                size: Number(it.size) || 0,
                addedAt: Number(it.addedAt) || 0,
                isLatest: Boolean(it.isLatest)
            });
        });

        try {
            const idbItems = await readAllIdb();
            idbItems.forEach(it => {
                result.push({
                    id: it.id,
                    source: 'browser',
                    available: true,
                    fileName: it.fileName,
                    version: it.version || guessVersionFromName(it.fileName),
                    notes: it.notes || '',
                    size: it.size || 0,
                    addedAt: it.addedAt || 0,
                    isLatest: Boolean(it.isLatest)
                });
            });
        } catch (e) {}

        result.sort((a, b) => {
            if (a.isLatest !== b.isLatest) return a.isLatest ? -1 : 1;
            return (b.addedAt || 0) - (a.addedAt || 0);
        });
        return result;
    }

    async function saveFilesToBrowser(fileList, metaMap) {
        const files = Array.from(fileList || new Array());
        const saved = new Array();

        for (let i = 0; i < files.length; i++) {
            const file = files.at(i);
            const meta = (metaMap && metaMap[file.name]) ? metaMap[file.name] : {};
            const buf = await file.arrayBuffer();
            const rec = {
                id: 'browser:' + file.name,
                fileName: file.name,
                version: String(meta.version || guessVersionFromName(file.name)).trim(),
                notes: String(meta.notes || '').trim(),
                size: file.size,
                mimeType: file.type || 'application/octet-stream',
                addedAt: Math.floor(Date.now() / 1000),
                isLatest: Boolean(meta.isLatest),
                buffer: buf
            };
            await putIdbRecord(rec);
            saved.push(rec);
        }
        return saved;
    }

    async function uploadFilesToServer(fileList) {
        const env = getEnvironmentInfo();
        if (!env.allowServerUpload) {
            throw new Error('Серверная загрузка в папку firmware/ недоступна в локальном режиме.');
        }
        const fd = new FormData();
        Array.from(fileList || new Array()).forEach(f => fd.append('files', f, f.name));
        const resp = await fetch(env.uploadEndpoint, { method: 'POST', body: fd });
        if (!resp.ok) throw new Error('Ошибка сервера при загрузке прошивок: HTTP ' + resp.status);
        return await resp.json();
    }
    async function setLatestFirmware(targetId) {
        const idbItems = await readAllIdb();
        for (let i = 0; i < idbItems.length; i++) {
            const it = idbItems.at(i);
            const shouldBe = (it.id === targetId);
            if (Boolean(it.isLatest) !== shouldBe) {
                it.isLatest = shouldBe;
                await putIdbRecord(it);
            }
        }
    }

    async function updateBrowserFirmwareMeta(id, version, notes) {
        const idbItems = await readAllIdb();
        const found = idbItems.find(x => x.id === id);
        if (!found) return;
        found.version = String(version || '').trim();
        found.notes = String(notes || '').trim();
        await putIdbRecord(found);
    }

    async function removeBrowserFirmware(id) {
        await deleteIdbRecord(id);
    }

    async function getFirmwareBlob(id) {
        const strId = String(id || '');
        if (strId.startsWith('folder:')) {
            const env = getEnvironmentInfo();
            if (!env.isWeb) {
                throw new Error('Чтение напрямую из подпапки firmware/ доступно только при запуске через веб-сервер.');
            }
            const fileName = strId.slice('folder:'.length);
            const resp = await fetch(env.folder + encodeURIComponent(fileName));
            if (!resp.ok) throw new Error('Не удалось загрузить файл "' + fileName + '" из папки firmware/ (HTTP ' + resp.status + ').');
            const blob = await resp.blob();
            return { blob: blob, fileName: fileName };
        }

        const idbItems = await readAllIdb();
        const found = idbItems.find(x => x.id === strId);
        if (!found || !found.buffer) {
            throw new Error('Выбранный файл прошивки не найден в базе сайта.');
        }
        const blob = new Blob(new Array(found.buffer), { type: found.mimeType || 'application/octet-stream' });
        return { blob: blob, fileName: found.fileName, version: found.version };
    }

    async function getLatestFirmware() {
        const all = await listFirmwares();
        return all.find(x => x.isLatest && x.available) || all.find(x => x.available) || null;
    }

    async function downloadManifestFile() {
        const all = await listFirmwares();
        const manifest = window.TPMSFirmwareManifest || {};
        const exportObj = {
            folder: manifest.folder || 'firmware/',
            uploadEndpoint: manifest.uploadEndpoint || 'api/firmware/upload',
            allowServerUpload: Boolean(manifest.allowServerUpload),
            items: all.map(it => ({
                fileName: it.fileName,
                version: it.version,
                notes: it.notes,
                size: it.size,
                isLatest: Boolean(it.isLatest)
            }))
        };
        const jsText = 'window.TPMSFirmwareManifest = Object.freeze(' + JSON.stringify(exportObj, null, 4) + ');\r\n';
        const blob = new Blob(new Array(jsText), { type: 'application/javascript;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'manifest.js';
        a.click();
    }

    return {
        getEnvironmentInfo: getEnvironmentInfo,
        guessVersionFromName: guessVersionFromName,
        listFirmwares: listFirmwares,
        saveFilesToBrowser: saveFilesToBrowser,
        uploadFilesToServer: uploadFilesToServer,
        setLatestFirmware: setLatestFirmware,
        updateBrowserFirmwareMeta: updateBrowserFirmwareMeta,
        removeBrowserFirmware: removeBrowserFirmware,
        getFirmwareBlob: getFirmwareBlob,
        getLatestFirmware: getLatestFirmware,
        downloadManifestFile: downloadManifestFile
    };
})());
