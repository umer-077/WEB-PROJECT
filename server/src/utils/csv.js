export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+@\-\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function toCsv(rows, columns) {
  return [columns.map(column => csvCell(column.label)).join(','), ...rows.map(row => columns.map(column => csvCell(column.value(row))).join(','))].join('\r\n');
}
