window.TPMSWidgets = window.TPMSWidgets || {};

window.TPMSWidgets.loader = Object.freeze((function () {
    async function loadIntervalAll(opts) {
        const ctx = opts.ctx;
        const unitId = opts.unitId;
        const timeFrom = opts.timeFrom;
        const timeTo = opts.timeTo;
        const isCancelled = opts.isCancelled || (() => false);
        const onProgress = opts.onProgress || (() => {});
        const maxLimit = opts.maxLimit || 100000;
        const batchSize = 10000;

        await ctx.auth.callApi('messages/unload', {}).catch(() => {});
        if (isCancelled()) return new Array();

        const res = await ctx.auth.callApi('messages/load_interval', {
            itemId: unitId,
            timeFrom: timeFrom,
            timeTo: timeTo,
            flags: 0,
            flagsMask: 0,
            loadCount: batchSize
        });
        if (isCancelled()) return new Array();

        const allMsgs = new Array();
        if (res && Array.isArray(res.messages)) {
            for (let i = 0; i < res.messages.length; i++) allMsgs.push(res.messages.at(i));
        }

        const rawTotal = (res && typeof res.count === 'number') ? res.count : allMsgs.length;
        const targetTotal = Math.min(rawTotal, maxLimit);
        onProgress(allMsgs.length, targetTotal, rawTotal);

        while (allMsgs.length < targetTotal) {
            if (isCancelled()) return new Array();
            const idxFrom = allMsgs.length;
            const idxTo = Math.min(targetTotal, idxFrom + batchSize) - 1;

            const chunk = await ctx.auth.callApi('messages/get_messages', {
                indexFrom: idxFrom,
                indexTo: idxTo
            });
            if (isCancelled()) return new Array();

            if (!Array.isArray(chunk) || chunk.length === 0) break;
            for (let j = 0; j < chunk.length; j++) allMsgs.push(chunk.at(j));
            onProgress(allMsgs.length, targetTotal, rawTotal);
        }

        return allMsgs;
    }

    return { loadIntervalAll: loadIntervalAll };
})());
