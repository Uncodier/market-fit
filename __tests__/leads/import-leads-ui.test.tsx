import { fireEvent, render, screen, within } from "@testing-library/react"
import Papa from "papaparse"
import readXlsxFile from "read-excel-file"
import { ImportLeadsDialog } from "@/app/components/leads/import-leads-dialog"
import { createLeadImportSample } from "@/app/components/leads/import-leads-shared"

async function readTemplate(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

it.each(["csv", "json", "xlsx"] as const)("provides an importable %s template with the optional Segment column", async format => {
  const { blob, fileName } = await createLeadImportSample(format)
  expect(fileName).toBe(`leads-sample.${format}`)
  if (format === "xlsx") {
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.onerror = () => reject(reader.error)
      reader.readAsArrayBuffer(blob)
    })
    const rows = await readXlsxFile(bytes)
    const header = rows[0]
    expect(rows).toHaveLength(3)
    expect(header).toContain("Segment")
    expect(header).toContain("Website") // The rest of the headings extend beyond column Z.
    expect(rows[1][header.indexOf("Segment")]).toBeNull()
    expect(rows[1][header.indexOf("Website")]).toBe("https://johndoe.com")
  } else {
    const text = await readTemplate(blob)
    const rows = format === "csv" ? Papa.parse(text, { header: true }).data : JSON.parse(text)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ Segment: "", Email: "john.doe@example.com" })
  }
})

it.each(["Segment", "segment_id", " ID de Segmento "])("maps %s and shows row errors without closing the wizard", async header => {
  const onImport = jest.fn().mockResolvedValue({ success: false, count: 0, errors: ["Row 2: Multiple segments match this name. Use the segment ID instead."] })
  const { baseElement } = render(<ImportLeadsDialog onImportLeads={onImport} />)
  fireEvent.click(screen.getByRole("button", { name: "Import Leads" }))
  expect(screen.getByText(/names match regardless of case or spaces/i)).toBeVisible()
  const file = new File([], "test.json", { type: "application/json" })
  Object.defineProperty(file, "text", { value: async () => JSON.stringify([
    { Email: "first@example.com" }, { Email: "second@example.com", [header]: "  PARTNER Accounts  " },
  ]) })
  fireEvent.change(baseElement.querySelector('input[type="file"]')!, { target: { files: [file] } })
  fireEvent.click(await screen.findByRole("button", { name: "Next: Map Fields" }))
  expect(screen.getByText("Segment (name or ID)")).toBeVisible()
  fireEvent.click(screen.getByRole("button", { name: "Next: Import" }))
  fireEvent.click(screen.getByRole("button", { name: "Import Leads" }))
  expect(onImport).toHaveBeenCalledWith([
    expect.objectContaining({ email: "first@example.com" }),
    expect.objectContaining({ email: "second@example.com", segment_id: "  PARTNER Accounts  " }),
  ])
  const dialog = screen.getByRole("dialog")
  expect(await within(dialog).findByText(/^Row 2: Multiple segments/)).toBeVisible()
  expect(within(dialog).getByRole("button", { name: "Previous" })).toBeEnabled()
})