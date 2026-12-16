/**
 * `rows` under `columns` as CSV (RFC 4180): a header line, then a line per row, each cell quoted only
 * when it holds a comma, a quote or a line break, and the text led by a UTF-8 byte order mark, which
 * is how Excel knows to read accents as UTF-8. A missing value is an empty cell; a value is written
 * as it came, so a number keeps every digit and no locale's separators.
 */
export function toCsv(columns: readonly string[], rows: readonly Record<string, unknown>[]): string {
  const line = (cells: readonly unknown[]) => cells.map(cell).join(",");
  return `\uFEFF${[line(columns), ...rows.map((row) => line(columns.map((column) => row[column])))].join("\r\n")}\r\n`;
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
