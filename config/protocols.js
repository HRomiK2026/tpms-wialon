window.TPMSProtocols = Object.freeze({
    PSI_TO_BAR: 0.0689476,

    pulse_mining: {
        id: 'pulse_mining',
        label: 'Pulse Mining (СКДШ)',
        pressDivisor: 100000,
        tempOffsetC: -273.15,
        alertBits: [
            { bit: 0, text: 'Высокое давление', sev: 'crit' },
            { bit: 1, text: 'Низкое давление', sev: 'crit' },
            { bit: 2, text: 'Высокая температура', sev: 'crit' },
            { bit: 3, text: 'Быстрая утечка', sev: 'crit' },
            { bit: 4, text: 'Низкий заряд батареи', sev: 'warn' },
            { bit: 5, text: 'Нет связи с датчиком (таймаут)', sev: 'crit' },
            { bit: 6, text: 'Давление ниже 5/8 нормы', sev: 'crit' },
            { bit: 7, text: 'Ошибка датчика', sev: 'warn' }
        ]
    },

    mielta_m3: {
        id: 'mielta_m3',
        label: 'Mielta M3 (TPMS)',
        invalidPressPsi: 255,
        invalidTempC: -128,
        invalidRfq: 128,
        invalidTout: 255,
        timeoutMinutes: 15,
        axisCodesByCount: {
            2: new Array(
                new Array(17, 20),
                new Array(33, 36),
                new Array(49, 52),
                new Array(65, 68)
            ),
            4: new Array(
                new Array(17, 18, 19, 20),
                new Array(33, 34, 35, 36),
                new Array(49, 50, 51, 52),
                new Array(65, 66, 67, 68)
            )
        },
        alarmCodes: {
            3:  { bit: 5, text: 'Нет связи с датчиком (Lost)', sev: 'crit' },
            10: { bit: 1, text: 'Низкое давление (Low)', sev: 'crit' },
            20: { bit: 6, text: 'Очень низкое давление (Very Low)', sev: 'crit' },
            40: { bit: 0, text: 'Высокое давление (High)', sev: 'crit' }
        }
    }
});
