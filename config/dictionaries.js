window.TPMSConfig = Object.freeze({
    fieldNames: ['Тип ТС', 'Марка', 'Модель', 'Типоразмер шин', 'Колёсная схема'],

    dicts: {
        'Тип ТС': [
            'Подземный самосвал',
            'ПДМ',
            'Карьерный самосвал'
        ],
        'Марка': [
            'Epiroc',
            'Sandvik',
            'XINGYE',
            'Caterpillar',
            'Komatsu',
            'БелАЗ'
        ],
        'Модель': [
            'MT-42',
            'TH545',
            'XYUK-40',
            'ST-14',
            'XYWJ-6 (XYL-14)'
        ],
        'Типоразмер шин': [
            '29.5R25',
            '29.5R29',
            '26.5R25',
            '18.00R25',
            '27.00R49'
        ],
        'Колёсная схема': [
            '2-2',
            '2-4',
            '2-4-4',
            '2-2-2',
            '2-2-4-4'
        ]
    },

    typeLayouts: {
        'Подземный самосвал': '2-2',
        'ПДМ': '2-2',
        'Карьерный самосвал': '2-4'
    },

    tireLimits: {
        '29.5R25': { minPct: 15, maxPct: 25, nomBar: 6.5 },
        '29.5R29': { minPct: 15, maxPct: 25, nomBar: 7.0 },
        '26.5R25': { minPct: 15, maxPct: 25, nomBar: 6.0 },
        '18.00R25': { minPct: 15, maxPct: 25, nomBar: 7.5 },
        '27.00R49': { minPct: 15, maxPct: 25, nomBar: 7.0 }
    },

    defaultLimits: { minPct: 15, maxPct: 25, nomBar: 6.5 },

    autoRules: [
        { pattern: 'MT[\\s\\-_]?42', type: 'Подземный самосвал', brand: 'Epiroc', model: 'MT-42', tire: '29.5R25', layout: '' },
        { pattern: 'TH[\\s\\-_]?545', type: 'Подземный самосвал', brand: 'Sandvik', model: 'TH545', tire: '29.5R29', layout: '' },
        { pattern: 'XYUK[\\s\\-_]?40', type: 'Подземный самосвал', brand: 'XINGYE', model: 'XYUK-40', tire: '29.5R25', layout: '' },
        { pattern: 'ST[\\s\\-_]?14', type: 'ПДМ', brand: 'Epiroc', model: 'ST-14', tire: '26.5R25', layout: '' },
        { pattern: '(XYWJ[\\s\\-_]?6|XYL[\\s\\-_]?14)', type: 'ПДМ', brand: 'XINGYE', model: 'XYWJ-6 (XYL-14)', tire: '26.5R25', layout: '' }
    ]
});
