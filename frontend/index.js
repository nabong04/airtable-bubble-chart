import {
    initializeBlock,
    useRecords,
    useCustomProperties,
    useColorScheme,
    colorUtils,
    expandRecord,
} from '@airtable/blocks/interface/ui';
import {FieldType} from '@airtable/blocks/interface/models';
import {useMemo, useState, useCallback, useRef, useEffect} from 'react';
import {
    ScatterChart,
    Scatter,
    XAxis,
    YAxis,
    ZAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Label,
    Cell,
} from 'recharts';
import './style.css';

const NUMERIC_FIELD_TYPES = new Set([
    FieldType.NUMBER,
    FieldType.CURRENCY,
    FieldType.PERCENT,
    FieldType.DURATION,
    FieldType.AUTO_NUMBER,
    FieldType.COUNT,
    FieldType.RATING,
]);

const GROUPABLE_FIELD_TYPES = new Set([
    FieldType.SINGLE_SELECT,
    FieldType.SINGLE_LINE_TEXT,
    FieldType.FORMULA,
    FieldType.MULTIPLE_SELECTS,
]);

const BUBBLE_COLORS = [
    '#2d7ff9', '#18bfff', '#ff08c2', '#f82b60',
    '#ff6f2c', '#fcb400', '#20c933', '#8b46ff',
    '#20d9d2', '#666', '#ff4081', '#7c4dff',
    '#00bfa5', '#ff6d00', '#304ffe', '#c51162',
];

function isNumericField(field) {
    return NUMERIC_FIELD_TYPES.has(field.config.type);
}

function isGroupableField(field) {
    return GROUPABLE_FIELD_TYPES.has(field.config.type);
}

function getCustomProperties(base) {
    const table = base.tables[0];

    const numericFields = table.fields.filter(isNumericField);
    const groupableFields = table.fields.filter(isGroupableField);

    const defaultSectorField = groupableFields.find(
        (f) =>
            f.name.toLowerCase().includes('sector') ||
            f.name.toLowerCase().includes('value chain') ||
            f.name.toLowerCase().includes('value-chain') ||
            f.name.toLowerCase().includes('category') ||
            f.name.toLowerCase().includes('type')
    ) || groupableFields[0];

    const defaultRevenueField = numericFields.find(
        (f) =>
            f.name.toLowerCase().includes('revenue') ||
            f.name.toLowerCase().includes('income') ||
            f.name.toLowerCase().includes('sales')
    ) || numericFields[0];

    const defaultYAxisField = numericFields.find(
        (f) =>
            f.name.toLowerCase().includes('funding') ||
            f.name.toLowerCase().includes('investment') ||
            f.name.toLowerCase().includes('amount')
    ) || numericFields[1] || numericFields[0];

    return [
        {
            key: 'dataTable',
            label: 'Data Table',
            type: 'table',
            defaultValue: table,
        },
        {
            key: 'sectorField',
            label: 'Sector / Grouping Field',
            type: 'field',
            table,
            shouldFieldBeAllowed: isGroupableField,
            defaultValue: defaultSectorField,
        },
        {
            key: 'xAxisField',
            label: 'X-Axis Field (Average Revenue)',
            type: 'field',
            table,
            shouldFieldBeAllowed: isNumericField,
            defaultValue: defaultRevenueField,
        },
        {
            key: 'yAxisField',
            label: 'Y-Axis Field (Average Metric)',
            type: 'field',
            table,
            shouldFieldBeAllowed: isNumericField,
            defaultValue: defaultYAxisField,
        },
        {
            key: 'chartTitle',
            label: 'Chart Title',
            type: 'string',
            defaultValue: 'KIC Value-Chain Sector Bubble Chart',
        },
    ];
}

function getColorForOption(option) {
    if (!option || !option.color) return null;
    try {
        return colorUtils.getHexForColor(option.color);
    } catch {
        return null;
    }
}

function getGroupEntries(record, sectorField) {
    const val = record.getCellValue(sectorField);
    if (!val) return [];

    if (Array.isArray(val)) {
        return val.map((v) => ({
            name: typeof v === 'string' ? v : v.name,
            color: typeof v === 'object' ? getColorForOption(v) : null,
        }));
    }

    if (typeof val === 'object' && val.name) {
        return [{name: val.name, color: getColorForOption(val)}];
    }

    if (typeof val === 'string') {
        return [{name: val, color: null}];
    }

    return [{name: String(val), color: null}];
}

function aggregateBubbleData(records, sectorField, xAxisField, yAxisField) {
    const groups = {};

    for (const record of records) {
        const entries = getGroupEntries(record, sectorField);
        if (entries.length === 0) continue;

        const xVal = xAxisField ? record.getCellValue(xAxisField) : null;
        const yVal = yAxisField ? record.getCellValue(yAxisField) : null;
        const hasX = xVal !== null && xVal !== undefined && typeof xVal === 'number';
        const hasY = yVal !== null && yVal !== undefined && typeof yVal === 'number';

        for (const entry of entries) {
            if (!groups[entry.name]) {
                groups[entry.name] = {
                    name: entry.name,
                    xValues: [],
                    yValues: [],
                    count: 0,
                    color: entry.color,
                    recordIds: [],
                };
            }

            const group = groups[entry.name];
            group.count += 1;
            group.recordIds.push(record.id);

            if (!group.color && entry.color) {
                group.color = entry.color;
            }

            if (hasX) group.xValues.push(xVal);
            if (hasY) group.yValues.push(yVal);
        }
    }

    return Object.values(groups).map((group, idx) => {
        const avgX =
            group.xValues.length > 0
                ? group.xValues.reduce((a, b) => a + b, 0) / group.xValues.length
                : 0;
        const avgY =
            group.yValues.length > 0
                ? group.yValues.reduce((a, b) => a + b, 0) / group.yValues.length
                : 0;

        return {
            name: group.name,
            x: Math.round(avgX * 100) / 100,
            y: Math.round(avgY * 100) / 100,
            z: group.count,
            color: group.color || BUBBLE_COLORS[idx % BUBBLE_COLORS.length],
            recordIds: group.recordIds,
        };
    });
}

function formatNumber(num) {
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
    return num.toFixed(0);
}

function CustomTooltip({active, payload, xLabel, yLabel}) {
    if (!active || !payload || !payload.length) return null;

    const data = payload[0].payload;
    return (
        <div className="bg-white dark:bg-gray-gray700 rounded-md p-3 border border-gray-gray200 dark:border-gray-gray600"
            style={{boxShadow: '0 2px 8px rgba(0,0,0,0.12)'}}>
            <p className="font-semibold text-sm text-gray-gray900 dark:text-gray-gray100 mb-1.5">
                {data.name}
            </p>
            <p className="text-xs text-gray-gray600 dark:text-gray-gray300">
                Avg {xLabel}: {formatNumber(data.x)}
            </p>
            <p className="text-xs text-gray-gray600 dark:text-gray-gray300">
                Avg {yLabel}: {formatNumber(data.y)}
            </p>
            <p className="text-xs font-medium text-gray-gray700 dark:text-gray-gray200 mt-1">
                Entities: {data.z}
            </p>
            <p className="text-xs text-gray-gray400 dark:text-gray-gray500 mt-1.5 italic">
                Click to view entities
            </p>
        </div>
    );
}

function CustomLegend({bubbleData}) {
    return (
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 pt-3 pb-4 px-6 border-t border-gray-gray200 dark:border-gray-gray600">
            {bubbleData.map((d) => (
                <div key={d.name} className="flex items-center gap-1.5">
                    <div
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{backgroundColor: d.color}}
                    />
                    <span className="text-xs text-gray-gray600 dark:text-gray-gray300 whitespace-nowrap">
                        {d.name} ({d.z})
                    </span>
                </div>
            ))}
        </div>
    );
}

function SectorOverlay({sector, records, canExpand, onClose, xAxisField, yAxisField}) {
    const overlayRef = useRef(null);

    useEffect(() => {
        function handleClick(e) {
            if (overlayRef.current && !overlayRef.current.contains(e.target)) {
                onClose();
            }
        }
        document.addEventListener('mousedown', handleClick);
        return () => document.removeEventListener('mousedown', handleClick);
    }, [onClose]);

    useEffect(() => {
        function handleKey(e) {
            if (e.key === 'Escape') onClose();
        }
        document.addEventListener('keydown', handleKey);
        return () => document.removeEventListener('keydown', handleKey);
    }, [onClose]);

    const sectorRecords = useMemo(() => {
        const idSet = new Set(sector.recordIds);
        return records.filter((r) => idSet.has(r.id));
    }, [sector, records]);

    return (
        <div className="absolute inset-0 z-50 flex items-center justify-center"
            style={{backgroundColor: 'rgba(0,0,0,0.3)'}}>
            <div
                ref={overlayRef}
                className="bg-white dark:bg-gray-gray700 rounded-md border border-gray-gray200 dark:border-gray-gray600 w-full max-w-md max-h-[80%] flex flex-col mx-4"
                style={{boxShadow: '0 4px 24px rgba(0,0,0,0.15)'}}
            >
                <div className="flex items-center justify-between px-4 py-3 border-b border-gray-gray200 dark:border-gray-gray600">
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="w-3 h-3 rounded-full flex-shrink-0" style={{backgroundColor: sector.color}} />
                        <h2 className="text-sm font-semibold text-gray-gray900 dark:text-gray-gray100 truncate">
                            {sector.name}
                        </h2>
                        <span className="text-xs text-gray-gray500 dark:text-gray-gray400 flex-shrink-0">
                            {sector.z} {sector.z === 1 ? 'entity' : 'entities'}
                        </span>
                    </div>
                    <button
                        onClick={onClose}
                        className="text-gray-gray500 hover:text-gray-gray700 dark:text-gray-gray400 dark:hover:text-gray-gray200 p-1 -mr-1 flex-shrink-0"
                    >
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                        </svg>
                    </button>
                </div>

                <div className="flex items-center gap-4 px-4 py-2 border-b border-gray-gray100 dark:border-gray-gray600 text-xs text-gray-gray500 dark:text-gray-gray400">
                    <span>Avg {xAxisField ? xAxisField.name : 'X'}: {formatNumber(sector.x)}</span>
                    <span>Avg {yAxisField ? yAxisField.name : 'Y'}: {formatNumber(sector.y)}</span>
                </div>

                <div className="flex-1 overflow-y-auto min-h-0">
                    {sectorRecords.map((record) => (
                        <div
                            key={record.id}
                            className="flex items-center justify-between px-4 py-2.5 border-b border-gray-gray100 dark:border-gray-gray600 last:border-b-0 hover:bg-gray-gray50 dark:hover:bg-gray-gray600 transition-colors"
                        >
                            <span className="text-sm text-gray-gray900 dark:text-gray-gray100 truncate mr-3">
                                {record.name || 'Unnamed record'}
                            </span>
                            {canExpand && (
                                <button
                                    onClick={() => expandRecord(record)}
                                    className="text-xs text-blue-blue hover:underline flex-shrink-0 py-0.5 px-2 rounded hover:bg-blue-blue/5 transition-colors"
                                >
                                    View details
                                </button>
                            )}
                        </div>
                    ))}
                    {sectorRecords.length === 0 && (
                        <div className="px-4 py-6 text-center text-sm text-gray-gray500 dark:text-gray-gray400">
                            No records found
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function BubbleChartView({table, sectorField, xAxisField, yAxisField, chartTitle, colorScheme}) {
    const records = useRecords(table);
    const [hoveredSector, setHoveredSector] = useState(null);
    const [selectedSector, setSelectedSector] = useState(null);

    const canExpand = useMemo(() => {
        return table.hasPermissionToExpandRecords();
    }, [table]);

    const bubbleData = useMemo(() => {
        if (!records || !sectorField) return [];
        return aggregateBubbleData(records, sectorField, xAxisField, yAxisField);
    }, [records, sectorField, xAxisField, yAxisField]);

    const handleBubbleClick = useCallback((entry) => {
        const sector = bubbleData.find((d) => d.name === entry.name);
        if (sector) setSelectedSector(sector);
    }, [bubbleData]);

    if (bubbleData.length === 0) {
        return (
            <div className="flex items-center justify-center h-full bg-white dark:bg-gray-gray700 rounded-md shadow-sm border border-gray-gray200 dark:border-gray-gray600">
                <div className="text-center p-8">
                    <p className="text-lg text-gray-gray600 dark:text-gray-gray400">
                        No data to display
                    </p>
                    <p className="text-sm text-gray-gray500 dark:text-gray-gray500 mt-2">
                        Make sure your table has records with values in the configured fields.
                    </p>
                </div>
            </div>
        );
    }

    const isDark = colorScheme === 'dark';
    const axisColor = isDark ? '#aaa' : '#666';
    const gridColor = isDark ? '#444' : '#e0e0e0';

    const xAxisLabel = xAxisField ? xAxisField.name : 'X-Axis';
    const yAxisLabel = yAxisField ? yAxisField.name : 'Y-Axis';

    return (
        <div className="w-full h-full flex flex-col relative bg-white dark:bg-gray-gray700 rounded-md shadow-sm border border-gray-gray200 dark:border-gray-gray600">
            <div className="px-6 pt-5 pb-2">
                <h1 className="text-sm font-display font-semibold text-gray-gray900 dark:text-gray-gray100 leading-5">
                    {chartTitle || 'Bubble Chart'}
                </h1>
                <p className="text-xs text-gray-gray500 dark:text-gray-gray400 mt-0.5 leading-4">
                    {bubbleData.length} sectors &middot; {records.length} total entities &middot;
                    Bubble size = entity count
                </p>
            </div>

            <div className="flex-1 min-h-0 px-2 pb-1">
                <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{top: 10, right: 24, bottom: 50, left: 24}}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                        <XAxis
                            type="number"
                            dataKey="x"
                            name={xAxisLabel}
                            tickFormatter={formatNumber}
                            tick={{fill: axisColor, fontSize: 11}}
                            axisLine={{stroke: gridColor}}
                            tickLine={{stroke: gridColor}}
                        >
                            <Label
                                value={`Avg ${xAxisLabel}`}
                                position="bottom"
                                offset={20}
                                style={{fill: axisColor, fontSize: 12, fontWeight: 500}}
                            />
                        </XAxis>
                        <YAxis
                            type="number"
                            dataKey="y"
                            name={yAxisLabel}
                            tickFormatter={formatNumber}
                            tick={{fill: axisColor, fontSize: 11}}
                            axisLine={{stroke: gridColor}}
                            tickLine={{stroke: gridColor}}
                        >
                            <Label
                                value={`Avg ${yAxisLabel}`}
                                angle={-90}
                                position="left"
                                offset={10}
                                style={{fill: axisColor, fontSize: 12, fontWeight: 500}}
                            />
                        </YAxis>
                        <ZAxis
                            type="number"
                            dataKey="z"
                            range={[
                                Math.max(200, 400 / Math.sqrt(bubbleData.length)),
                                Math.max(800, 2000 / Math.sqrt(bubbleData.length)),
                            ]}
                            name="Entities"
                        />
                        <Tooltip
                            content={<CustomTooltip xLabel={xAxisLabel} yLabel={yAxisLabel} />}
                            cursor={{strokeDasharray: '3 3'}}
                        />
                        <Scatter
                            data={bubbleData}
                            fillOpacity={0.7}
                            strokeWidth={1.5}
                            style={{cursor: 'pointer'}}
                            onClick={(data) => handleBubbleClick(data)}
                        >
                            {bubbleData.map((entry) => (
                                <Cell
                                    key={entry.name}
                                    fill={entry.color}
                                    stroke={entry.color}
                                    fillOpacity={
                                        hoveredSector === null || hoveredSector === entry.name
                                            ? 0.7
                                            : 0.15
                                    }
                                    strokeOpacity={
                                        hoveredSector === null || hoveredSector === entry.name
                                            ? 1
                                            : 0.25
                                    }
                                    onMouseEnter={() => setHoveredSector(entry.name)}
                                    onMouseLeave={() => setHoveredSector(null)}
                                />
                            ))}
                        </Scatter>
                    </ScatterChart>
                </ResponsiveContainer>
            </div>

            <CustomLegend bubbleData={bubbleData} />

            {selectedSector && (
                <SectorOverlay
                    sector={selectedSector}
                    records={records}
                    canExpand={canExpand}
                    onClose={() => setSelectedSector(null)}
                    xAxisField={xAxisField}
                    yAxisField={yAxisField}
                />
            )}
        </div>
    );
}

function ConfigMessage({missingFields}) {
    return (
        <div className="flex items-center justify-center h-full bg-white dark:bg-gray-gray700 rounded-md shadow-sm border border-gray-gray200 dark:border-gray-gray600">
            <div className="text-center p-8 max-w-md">
                <div className="text-3xl mb-3 text-gray-gray400">&#9881;</div>
                <h2 className="text-sm font-display font-semibold text-gray-gray800 dark:text-gray-gray100 mb-2">
                    Configuration Required
                </h2>
                <p className="text-sm text-gray-gray600 dark:text-gray-gray400 mb-4">
                    Open the <strong>properties panel</strong> to configure the following:
                </p>
                <ul className="text-sm text-left space-y-1.5">
                    {missingFields.map((f) => (
                        <li
                            key={f}
                            className="text-gray-gray700 dark:text-gray-gray300 flex items-center gap-2"
                        >
                            <span className="text-red-red text-xs">&#9679;</span> {f}
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}

function BubbleChartApp() {
    const {customPropertyValueByKey, errorState} =
        useCustomProperties(getCustomProperties);
    const {colorScheme} = useColorScheme();

    if (errorState) {
        return (
            <div className="flex items-center justify-center h-full p-8">
                <p className="text-red-red text-sm">
                    Error loading configuration: {errorState.message || 'Unknown error'}
                </p>
            </div>
        );
    }

    const table = customPropertyValueByKey.dataTable;
    const sectorField = customPropertyValueByKey.sectorField;
    const xAxisField = customPropertyValueByKey.xAxisField;
    const yAxisField = customPropertyValueByKey.yAxisField;
    const chartTitle = customPropertyValueByKey.chartTitle;

    const missingFields = [];
    if (!table) missingFields.push('Data Table');
    if (!sectorField) missingFields.push('Sector / Grouping Field');
    if (!xAxisField) missingFields.push('X-Axis Field');
    if (!yAxisField) missingFields.push('Y-Axis Field');

    if (missingFields.length > 0) {
        return <ConfigMessage missingFields={missingFields} />;
    }

    return (
        <div className="w-full h-screen bg-white dark:bg-gray-gray800">
            <BubbleChartView
                table={table}
                sectorField={sectorField}
                xAxisField={xAxisField}
                yAxisField={yAxisField}
                chartTitle={chartTitle}
                colorScheme={colorScheme}
            />
        </div>
    );
}

initializeBlock({interface: () => <BubbleChartApp />});
