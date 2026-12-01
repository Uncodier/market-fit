import { CATALOG_IMPORT_FIELDS, type CatalogImportField } from "./import-schema"
import { createXlsxSample } from "@/lib/import-samples/xlsx"

export type CatalogImportSampleFormat = "csv" | "xlsx"

// Leave site-specific categories and image URLs empty so both examples pass review.
const SAMPLE_PRODUCTS: Record<CatalogImportField, string | number>[] = [
  {
    sku: "001", name: "Stainless steel bottle", description: "Reusable bottle, 750 ml",
    target_sale_price: 19.99, cost: 9.5, lowest_sale_price: 14.99, currency: "USD",
    category: "", image_url: "",
  },
  {
    sku: "002", name: 'Notebook & pen set, "Classic"', description: "A5 notebook with a matching pen",
    target_sale_price: 12.5, cost: 0, lowest_sale_price: 10, currency: "USD",
    category: "", image_url: "",
  },
]

/** Produce real supported files, not tab-separated text with an Excel extension. */
export async function createCatalogImportSample(format: CatalogImportSampleFormat): Promise<{ blob: Blob; fileName: string }> {
  const headers = CATALOG_IMPORT_FIELDS.map(field => field.key)
  const cells: (string | number)[][] = [headers, ...SAMPLE_PRODUCTS.map(product => headers.map(key => product[key]))]

  if (format === "csv") {
    const content = cells.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n")
    return { blob: new Blob([content], { type: "text/csv;charset=utf-8" }), fileName: "catalog-sample.csv" }
  }

  return { blob: await createXlsxSample("Products", cells), fileName: "catalog-sample.xlsx" }
}