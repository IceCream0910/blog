import type { InteractiveSpec } from './parser';

function label(value: unknown) {
  return typeof value === 'string' ? value.trim().slice(0, 160) : '';
}

const chartChannels = ['x', 'y', 'label', 'value', 'series', 'color', 'size', 'category', 'source', 'target'];

export function describeInteractive(spec: InteractiveSpec) {
  if (spec.kind === 'react') return { title: '인터랙티브 예제' };
  if (spec.kind === 'invalid') return { title: '인터랙티브 콘텐츠' };
  if (spec.kind === 'component') return { title: label(spec.title) || '인터랙티브 예제' };
  if (spec.kind !== 'chart') {
    const names = { stack: '스택', queue: '큐', list: '리스트', tree: '트리' };
    return { title: label(spec.title) || names[spec.kind], detail: `초기값: ${spec.initial.join(', ') || '없음'}` };
  }

  const chart = spec.spec;
  const title = label(spec.title) || label((chart.card as { title?: unknown })?.title) || '차트';
  const encoding = chart.encoding as Record<string, unknown> | undefined;
  const fields = [...new Set(chartChannels.flatMap((channel) => {
    const value = encoding?.[channel];
    return (Array.isArray(value) ? value : [value]).map((field) =>
      typeof field === 'string' ? field : (field as { field?: unknown })?.field
    ).filter((field): field is string => typeof field === 'string' && field.length <= 80);
  }))].slice(0, 8);
  const data = chart.data;
  const values = Array.isArray(data) ? data : (data as { values?: unknown })?.values;
  if (!fields.length || !Array.isArray(values) || !values.length) return { title };
  const rows = values.slice(0, 10).map((row) => fields.map((field) => {
    const cell = row && typeof row === 'object' && Object.hasOwn(row, field) ? row[field] : null;
    return typeof cell === 'number' && Number.isFinite(cell) ? String(cell) : label(cell);
  }));
  return { title, table: { fields, rows, total: values.length } };
}
