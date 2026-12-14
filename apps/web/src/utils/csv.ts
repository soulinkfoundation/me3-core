/** Reads CSV (or tab-separated) text into rows of cells, following RFC 4180 quoting. */
export function parseCsv(text: string, delimiter = ","): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  // True once the current row has any content, so a final line break adds no empty row.
  let started = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"' && cell === "") {
      quoted = true;
      started = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
      started = true;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      started = false;
    } else {
      cell += char;
      started = true;
    }
  }
  if (started || cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Writes rows back as CSV text, quoting only the cells that need it. */
export function serializeCsv(rows: string[][], delimiter = ","): string {
  if (rows.length === 0) return "";
  const needsQuotes = (cell: string) =>
    cell.includes(delimiter) || /["\n\r]/.test(cell) || cell !== cell.trim();
  return (
    rows
      .map((row) =>
        row.map((cell) => (needsQuotes(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(delimiter),
      )
      .join("\n") + "\n"
  );
}
