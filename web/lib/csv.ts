// A small CSV reader following RFC 4180, the common CSV standard:
//  - fields are separated by commas, rows by \n or \r\n
//  - a field in double quotes may contain commas, line breaks and "" (one quote)
//      "House Red, glass"   ->  House Red, glass
//      "Chef ""Toni"" pasta" ->  Chef "Toni" pasta
// A file saved by Excel may start with an invisible BOM character; it is ignored.

export class CsvError extends Error {
  constructor(public row: number, message: string) {
    super(`Row ${row}: ${message}`);
  }
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let quotedField = false; // this field started with a quote
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  const endField = () => {
    row.push(field);
    field = "";
    quotedField = false;
  };
  const endRow = () => {
    endField();
    // a completely empty line is skipped
    if (!(row.length === 1 && row[0] === "")) rows.push(row);
    row = [];
  };

  for (; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'; // "" inside quotes is one quote
          i++;
        } else {
          inQuotes = false;
          const next = text[i + 1];
          if (next !== undefined && next !== "," && next !== "\n" && next !== "\r") {
            throw new CsvError(rows.length + 1, "text after a closing quote");
          }
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      if (field !== "" || quotedField) throw new CsvError(rows.length + 1, "a quote in the middle of a field");
      inQuotes = true;
      quotedField = true;
    } else if (c === ",") {
      endField();
    } else if (c === "\n") {
      endRow();
    } else if (c === "\r") {
      if (text[i + 1] === "\n") i++;
      endRow();
    } else {
      field += c;
    }
  }

  if (inQuotes) throw new CsvError(rows.length + 1, "a quote that is never closed");
  if (field !== "" || row.length > 0 || quotedField) endRow();
  return rows;
}

// The other way round: one CSV line, for files the app writes (today's sample file).
//  - a field with a comma, a quote or a line break goes in double quotes, every
//    quote doubled:  House Red, glass  ->  "House Red, glass"
//  - a field starting with = + - @ or a tab could run as a formula when the file
//    is opened in Excel or Numbers ("CSV injection"); an apostrophe in front keeps
//    it plain text. Dish names are typed by people, and on the public demo by anyone.
export function toCsvLine(fields: (string | number)[]): string {
  return fields
    .map((value) => {
      let s = String(value);
      if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    })
    .join(",");
}
