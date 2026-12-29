/** 表格列宽按百分比存。缺省或对不上列数时，编辑器仍按均分显示。 */

export function equalWidths(columns: number): number[] {
  if (columns <= 0) {
    return [];
  }
  const share = 100 / columns;
  return Array.from({ length: columns }, () => share);
}

export function normalizeWidths(raw: unknown, columns: number): number[] | null {
  if (!Array.isArray(raw) || columns <= 0) {
    return null;
  }
  const values = raw.map((item) => Number(item));
  if (values.length === 0 || values.some((item) => !Number.isFinite(item) || item <= 0)) {
    return null;
  }
  return fitWidths(values, columns);
}

export function fitWidths(widths: number[], columns: number): number[] {
  if (columns <= 0) {
    return [];
  }
  const next = widths.slice(0, columns);
  while (next.length < columns) {
    next.push(100 / columns);
  }
  return normalizeList(next);
}

export function insertWidth(widths: number[], index: number): number[] {
  const share = 100 / (widths.length + 1);
  const scale = (100 - share) / 100;
  const next = widths.map((width) => width * scale);
  const at = Math.max(0, Math.min(index, next.length));
  next.splice(at, 0, share);
  return normalizeList(next);
}

export function removeWidth(widths: number[], index: number): number[] | null {
  if (widths.length <= 1 || index < 0 || index >= widths.length) {
    return widths.length <= 1 ? null : normalizeList(widths);
  }
  return normalizeList(widths.filter((_, current) => current !== index));
}

/** 拖动第 index 列右边的分界。左右两列此消彼长，整表仍是 100%。 */
export function resizePair(widths: number[], index: number, delta: number, min: number): number[] {
  if (index < 0 || index >= widths.length - 1) {
    return widths.slice();
  }
  const next = widths.slice();
  const left = next[index] ?? 0;
  const right = next[index + 1] ?? 0;
  const floor = Math.min(min, (left + right) / 2);
  const shift = Math.min(right - floor, Math.max(floor - left, delta));
  next[index] = left + shift;
  next[index + 1] = right - shift;
  return normalizeList(next);
}

export function gridTemplate(widths: number[]): string {
  return widths.map((width) => `minmax(56px, ${roundWidth(width)}fr)`).join(" ");
}

export function roundWidths(widths: number[]): number[] {
  return normalizeList(widths).map(roundWidth);
}

export function widthsComment(widths: number[]): string {
  return `<!-- table-widths: ${roundWidths(widths).join(" ")} -->`;
}

export function parseWidthsComment(line: string): number[] | null {
  const match = /^\s*<!--\s*table-widths:\s*([0-9.\s]+)\s*-->\s*$/.exec(line);
  if (!match) {
    return null;
  }
  const values = match[1]
    .trim()
    .split(/\s+/)
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item) && item > 0);
  return values.length ? normalizeList(values) : null;
}

function normalizeList(widths: number[]): number[] {
  const sum = widths.reduce((total, width) => total + width, 0);
  if (sum <= 0) {
    return equalWidths(widths.length);
  }
  return widths.map((width) => (width / sum) * 100);
}

function roundWidth(width: number): number {
  return Math.round(width * 100) / 100;
}
