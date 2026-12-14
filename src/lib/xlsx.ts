/**
 * Generador mínimo de archivos Excel (.xlsx) sin dependencias.
 * Un .xlsx es un ZIP con XML dentro: aquí se arma el ZIP «sin comprimir» (método store), que Excel,
 * LibreOffice, Numbers y Google Sheets abren sin problema.
 *
 * Cada hoja tiene su fila de títulos (fija y con filtros) y una columna por dato, con formato propio:
 * texto, entero, dinero (#,##0.00) o porcentaje. Los números se guardan como números (se pueden sumar y ordenar).
 */
export type Kind = 'text' | 'int' | 'money' | 'pct'
export type Cell = string | number | null | { v: string | number | null; k?: Kind; b?: boolean }
export interface SheetCol { title: string; kind?: Kind; width?: number }
export interface Sheet {
  name: string
  cols: SheetCol[]
  rows: Cell[][]
  /** Activa los filtros del encabezado (por defecto sí). */
  filter?: boolean
}

const KINDS: Kind[] = ['text', 'int', 'money', 'pct']
const NUMFMT: Record<Kind, number> = { text: 0, int: 1, money: 4, pct: 164 } // 1 = «0», 4 = «#,##0.00», 164 = «0.0%» (propio)

/* ---------------------------- ZIP (store) ---------------------------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i += 1) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export function zip(files: { name: string; data: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder()
  const now = new Date()
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const entries = files.map((f) => ({ ...f, nameBytes: enc.encode(f.name), crc: crc32(f.data), offset: 0 }))
  const localSize = entries.reduce((n, e) => n + 30 + e.nameBytes.length + e.data.length, 0)
  const centralSize = entries.reduce((n, e) => n + 46 + e.nameBytes.length, 0)
  const out = new Uint8Array(localSize + centralSize + 22)
  const dv = new DataView(out.buffer)
  let o = 0
  for (const e of entries) {
    e.offset = o
    dv.setUint32(o, 0x04034b50, true); dv.setUint16(o + 4, 20, true); dv.setUint16(o + 6, 0x0800, true); dv.setUint16(o + 8, 0, true)
    dv.setUint16(o + 10, dosTime, true); dv.setUint16(o + 12, dosDate, true); dv.setUint32(o + 14, e.crc, true)
    dv.setUint32(o + 18, e.data.length, true); dv.setUint32(o + 22, e.data.length, true)
    dv.setUint16(o + 26, e.nameBytes.length, true); dv.setUint16(o + 28, 0, true)
    out.set(e.nameBytes, o + 30); out.set(e.data, o + 30 + e.nameBytes.length)
    o += 30 + e.nameBytes.length + e.data.length
  }
  const cdStart = o
  for (const e of entries) {
    dv.setUint32(o, 0x02014b50, true); dv.setUint16(o + 4, 20, true); dv.setUint16(o + 6, 20, true); dv.setUint16(o + 8, 0x0800, true)
    dv.setUint16(o + 10, 0, true); dv.setUint16(o + 12, dosTime, true); dv.setUint16(o + 14, dosDate, true); dv.setUint32(o + 16, e.crc, true)
    dv.setUint32(o + 20, e.data.length, true); dv.setUint32(o + 24, e.data.length, true)
    dv.setUint16(o + 28, e.nameBytes.length, true); dv.setUint16(o + 30, 0, true); dv.setUint16(o + 32, 0, true)
    dv.setUint16(o + 34, 0, true); dv.setUint16(o + 36, 0, true); dv.setUint32(o + 38, 0, true); dv.setUint32(o + 42, e.offset, true)
    out.set(e.nameBytes, o + 46)
    o += 46 + e.nameBytes.length
  }
  dv.setUint32(o, 0x06054b50, true); dv.setUint16(o + 4, 0, true); dv.setUint16(o + 6, 0, true)
  dv.setUint16(o + 8, entries.length, true); dv.setUint16(o + 10, entries.length, true)
  dv.setUint32(o + 12, o - cdStart, true); dv.setUint32(o + 16, cdStart, true); dv.setUint16(o + 20, 0, true)
  return out
}

/* ---------------------------- XML ---------------------------- */
// eslint-disable-next-line no-control-regex
const BAD_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g
const esc = (s: string) => s.replace(BAD_XML, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

function colLetter(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/** Índice de estilo: 0 = encabezado; luego (tipo × normal/negrita). */
const styleOf = (kind: Kind, bold: boolean) => 1 + KINDS.indexOf(kind) * 2 + (bold ? 1 : 0)

function stylesXml(): string {
  const xfs = KINDS.flatMap((k) => [false, true].map((b) =>
    `<xf numFmtId="${NUMFMT[k]}" fontId="${b ? 1 : 0}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`))
  return XML_HEAD
    + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>'
    + '<fonts count="3">'
    + '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>'
    + '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>'
    + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>'
    + '</fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
    + '<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${1 + xfs.length}">`
    + '<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
    + xfs.join('')
    + '</cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '</styleSheet>'
}

function cellXml(ref: string, cell: Cell, col: SheetCol): string {
  const obj = cell !== null && typeof cell === 'object' ? cell : { v: cell }
  const kind: Kind = obj.k ?? col.kind ?? 'text'
  const s = styleOf(kind, !!obj.b)
  const v = obj.v
  if (v === null || v === undefined || v === '') return obj.b ? `<c r="${ref}" s="${s}"/>` : ''
  if (typeof v === 'number' && Number.isFinite(v)) {
    const n = kind === 'money' ? Math.round(v * 100) / 100 : kind === 'pct' ? Math.round(v * 10000) / 10000 : v
    return `<c r="${ref}" s="${s}"><v>${n}</v></c>`
  }
  return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`
}

function sheetXml(sh: Sheet): string {
  const header = sh.cols.map((c, i) => `<c r="${colLetter(i)}1" s="0" t="inlineStr"><is><t>${esc(c.title)}</t></is></c>`).join('')
  const body = sh.rows.map((row, r) => {
    const cells = sh.cols.map((col, i) => cellXml(`${colLetter(i)}${r + 2}`, row[i] ?? null, col)).join('')
    return `<row r="${r + 2}">${cells}</row>`
  }).join('')
  const widths = sh.cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 16}" customWidth="1"/>`).join('')
  const last = `${colLetter(sh.cols.length - 1)}${sh.rows.length + 1}`
  const filter = sh.filter !== false && sh.rows.length > 0 ? `<autoFilter ref="A1:${last}"/>` : ''
  return XML_HEAD
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>'
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + `<cols>${widths}</cols>`
    + `<sheetData><row r="1" ht="22" customHeight="1">${header}</row>${body}</sheetData>`
    + filter
    + '</worksheet>'
}

/** Nombre de hoja válido para Excel: máx. 31 caracteres y sin  [ ] : * ? / \  */
const sheetName = (n: string, i: number) => (n.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || `Hoja ${i + 1}`)

/** Arma el archivo .xlsx (bytes). */
export function buildXLSX(sheets: Sheet[]): Uint8Array<ArrayBuffer> {
  if (!sheets.length) throw new Error('El libro necesita al menos una hoja')
  const enc = new TextEncoder()
  const names = sheets.map((s, i) => sheetName(s.name, i))
  const files = [
    { name: '[Content_Types].xml', text: XML_HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', text: XML_HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', text: XML_HEAD + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + `<sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', text: XML_HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', text: stylesXml() },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text: sheetXml(s) })),
  ]
  return zip(files.map((f) => ({ name: f.name, data: enc.encode(f.text) })))
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Descarga el libro como archivo .xlsx. */
export function downloadXLSX(filename: string, sheets: Sheet[]) {
  const url = URL.createObjectURL(new Blob([buildXLSX(sheets)], { type: XLSX_MIME }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
