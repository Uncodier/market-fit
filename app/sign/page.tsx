import { Invitation } from './invitation'
import { loadPreview } from './preview-data'
import { RecipientPreview } from './preview'

type Query=Record<string,string|string[]|undefined>

export default async function SignPage({searchParams}:{searchParams:Promise<Query>}) {
  const query=await searchParams
  if (!Object.hasOwn(query,'preview')) return <Invitation/>
  const preview=await loadPreview(query.preview,query.revision)
  if (!preview) return <div className="mx-auto max-w-2xl space-y-3 p-5 sm:py-12">
    <h1 className="text-2xl font-semibold">Preview unavailable</h1>
    <p>Open the current agreement from your authorized workspace. To sign, use your private email invitation.</p>
  </div>
  return <RecipientPreview data={preview}/>
}