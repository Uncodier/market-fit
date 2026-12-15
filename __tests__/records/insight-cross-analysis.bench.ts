// Local CPU only: npm exec --offline -- ts-node --transpile-only -O '{"module":"commonjs","moduleResolution":"node"}' __tests__/records/insight-cross-analysis.bench.ts
import { performance } from "node:perf_hooks"
import { analyzeInsightGroups } from "../../app/records/[id]/components/insight-cross-analysis"
import { insightRecord, relationField } from "./insights-test-fixtures"

const fields = ["Customer", "Projects"].map(name => ({ ...relationField, name, relationCardinality: "many" as const }))
const metrics = [{ id: "amount", name: "Amount", type: "number" }]
for (const links of [1, 20, 100]) {
  const ids = Array.from({ length: links }, (_, i) => `abcdef00-0000-0000-0000-${String(i).padStart(12, "0")}`)
  const relations = { Customer: ids, Projects: ids }
  const rows = Array.from({ length: 1000 }, (_, i) => insightRecord({ id: `row-${i}`, relations, data: { Amount: i % 23 } }))
  const samples: number[] = []
  for (let i = 0; i < 7; i++) {
    const start = performance.now()
    const { crosses } = analyzeInsightGroups(rows, fields, metrics, {}, relations)
    if (i >= 2) samples.push(performance.now() - start)
    if (crosses.length !== 4 * links - 1) throw new Error("Unexpected cross count")
  }
  console.log(`${links} links/field: ${samples.sort((a, b) => a - b)[2].toFixed(2)} ms median`)
}