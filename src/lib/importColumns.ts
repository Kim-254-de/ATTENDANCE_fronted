/**
 * The column headings an import dialog understands, and which files "Import" opens: an Excel
 * workbook, a CSV or text file. A department's course allocation (Word) is not read here: it
 * goes through "Upload allocation document" on the Teaching page, which reads the whole
 * document (classes, groups, lecturers) on the server.
 */

/** A file that can't be read, with a message to show as it is. */
export class ImportError extends Error {}

/** A column the import fills, as the dialogs describe it. */
export interface ImportColumn {
  key: string
  label: string
  /** Other headings that mean this column in people's own documents, e.g. "Course code". */
  aliases?: string[]
}

/** "Staff number" and "staff_number" both name the staff_number column. */
export const headerKey = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

/** The column a heading names (by its key, label or an alias), or undefined. */
export function columnFor(heading: string, columns: ImportColumn[]): ImportColumn | undefined {
  const h = headerKey(heading)
  if (!h) return undefined
  return columns.find((c) => c.key === h || headerKey(c.label) === h || (c.aliases ?? []).some((a) => headerKey(a) === h))
}

/** How many of our columns a row names. */
export function namedColumns(row: string[], columns: ImportColumn[]): number {
  return new Set(row.map((cell) => columnFor(cell, columns)?.key).filter(Boolean)).size
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** What the import button offers in the file picker. */
export const IMPORT_ACCEPT = ['.xlsx', '.csv', '.txt', XLSX_TYPE, 'text/csv', 'text/plain'].join(',')

export type ImportKind = 'spreadsheet' | 'text'

/** How a chosen file is read, or the plain message saying why it can't be. */
export function importKind(file: { name: string; type: string }): { kind: ImportKind } | { message: string } {
  const name = file.name.toLowerCase()
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : ''
  if (ext === '.xlsx' || file.type === XLSX_TYPE) return { kind: 'spreadsheet' }
  if (ext === '.csv' || ext === '.txt' || ext === '.tsv' || file.type.startsWith('text/')) return { kind: 'text' }
  if (ext === '.docx' || ext === '.doc' || ext === '.odt' || ext === '.pdf') {
    return { message: 'For your course allocation document, close this and use "Upload allocation document" on the Teaching page: it reads the classes, groups and lecturers together.' }
  }
  if (ext === '.xls') return { message: 'This is an old Excel file (.xls). In Excel, use File > Save As > Excel Workbook (.xlsx), then import that.' }
  return { message: 'This kind of file can\'t be imported. Use an Excel or CSV file.' }
}
