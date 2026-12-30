// Safe CSV cells for spreadsheet downloads. Spreadsheet apps run cells that start with
// = + - @ (also after spaces, and in full-width forms) as formulas, so those get a leading
// apostrophe (OWASP CSV injection). Matches csvCell in server/services/workspaceGuestImport.js.
const FORMULA_START = /^[\s\u00a0\u3000]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/
export const csvCell = (value) => {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = FORMULA_START.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}
// With a byte-order mark so Excel reads accents correctly.
export const csvFile = (rows) => '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
