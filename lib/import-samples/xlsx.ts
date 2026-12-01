const escapeXml = (value: string | number) => String(value)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;")

function columnLabel(index: number) {
  let label = ""
  for (let column = index + 1; column > 0; column = Math.floor((column - 1) / 26)) {
    label = String.fromCharCode(65 + (column - 1) % 26) + label
  }
  return label
}

/** Generate a single-sheet Excel sample, preserving text such as UUIDs and SKUs. */
export async function createXlsxSample(sheetName: string, cells: (string | number)[][]) {
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  const packageRels = "http://schemas.openxmlformats.org/package/2006/relationships"
  const sheetRows = cells.map((row, index) => `<row r="${index + 1}">${row.map((value, column) => {
    const coordinate = `${columnLabel(column)}${index + 1}`
    return typeof value === "number"
      ? `<c r="${coordinate}"><v>${value}</v></c>`
      : `<c r="${coordinate}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
  }).join("")}</row>`).join("")

  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`)
  zip.file("_rels/.rels", `<Relationships xmlns="${packageRels}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  zip.file("xl/workbook.xml", `<workbook xmlns="${main}" xmlns:r="${office}"><sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`)
  zip.file("xl/_rels/workbook.xml.rels", `<Relationships xmlns="${packageRels}"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`)
  const width = Math.max(1, ...cells.map(row => row.length))
  zip.file("xl/worksheets/sheet1.xml", `<worksheet xmlns="${main}"><dimension ref="A1:${columnLabel(width - 1)}${cells.length}"/><sheetData>${sheetRows}</sheetData></worksheet>`)

  const bytes = await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" })
  return new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
}