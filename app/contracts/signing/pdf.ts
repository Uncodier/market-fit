import { createHash, createHmac } from 'node:crypto'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream, PageSizes, StandardFonts, rgb, type PDFPage } from 'pdf-lib'
import type { ContractDetail } from '../model'
import { previewOutput } from '../preview-output'
import { consent, type Field, type Party, type Preparation } from './schema'

export const digest = (bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex')
// The PDF deliberately omits email addresses. Bind the approval to those
// addresses, the original bytes, order and every other send setting separately.
export function previewReceipt(key:string,actor:string,site:string,input:Preparation,documentHash:string) {
  return createHmac('sha256',key).update(JSON.stringify([actor,site,input,documentHash])).digest('hex')
}
const reject = () => { throw Error('Unsupported PDF or field layout.') }
const blocked = new Set(['OpenAction','AA','JS','JavaScript','Launch','AcroForm','XFA','EmbeddedFiles','EmbeddedFile','RichMedia','Filespec','URI','SubmitForm','GoToR','Sound','Movie','3D','Encrypt','OCProperties'])

// Accept only static, unrotated pages. Never execute document actions or fetch referenced content.
async function originalPDF(base64:string) {
  const bytes=Buffer.from(base64,'base64')
  if (bytes.toString('base64')!==base64 || bytes.length>1600000 || bytes.subarray(0,5).toString()!=='%PDF-' ||
      !bytes.subarray(-1024).toString('latin1').trimEnd().endsWith('%%EOF')) reject()
  const doc=await PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true})
  const objects=doc.context.enumerateIndirectObjects()
  if (objects.length>5000 || doc.isEncrypted || doc.getPageCount()<1 || doc.getPageCount()>40) reject()
  let budget=80000
  function inspect(obj:unknown,depth=0) {
    if (--budget<0 || depth>40) reject()
    if (obj instanceof PDFName && blocked.has(obj.decodeText())) reject()
    if (obj instanceof PDFStream) inspect(obj.dict,depth+1)
    if (obj instanceof PDFArray) for (const v of obj.asArray()) inspect(v,depth+1)
    if (obj instanceof PDFDict) for (const [key,val] of obj.entries()) { inspect(key,depth+1); inspect(val,depth+1) }
  }
  for (const [,obj] of objects) inspect(obj)
  for (const page of doc.getPages()) {
    const box=page.getCropBox()
    if (page.getRotation().angle || page.node.Annots()?.size() || box.x!==0 || box.y!==0 || box.width!==page.getWidth() || box.height!==page.getHeight() ||
      ![box.width,box.height].every(n=>Number.isFinite(n) && n>=150 && n<=2000)) reject()
  }
  return doc
}

function bounds(page:PDFPage,f:Field) {
  const {width:w,height:h}=page.getSize()
  return {x:w*f.x/100,y:h*(100-f.y-f.height)/100,width:w*f.width/100,height:h*f.height/100}
}

async function append(doc:PDFDocument,lines:string[],header:string) {
  // The frozen execution sheet is authoritative, including for older archives.
  const {width:pageWidth,height:pageHeight}=doc.getPage(0).getSize()
  const font=await doc.embedFont(StandardFonts.Helvetica)
  const supported=new Set(font.getCharacterSet())
  let page:PDFPage, y=0
  function draw(line:string) {
    if (y<54) {
      if (doc.getPageCount()>=99) reject()
      page=doc.addPage([pageWidth,pageHeight]); y=pageHeight-86
      page.drawText(header,{font,size:11,x:48,y:pageHeight-47,color:rgb(.2,.3,.5)})
    }
    if (line) page.drawText(line,{font,size:11,x:48,y})
    y-=16
  }
  for (const text of lines) {
    for (const paragraph of text.normalize('NFC').replace(/\t/g,'    ').split(/\r\n|[\r\n]/)) {
      let row='', width=0
      for (const ch of paragraph) {
        if (!supported.has(ch.codePointAt(0)!)) throw Error('Unsupported PDF text. Upload a PDF with embedded fonts instead.')
        const advance=font.widthOfTextAtSize(ch,11)
        if (width+advance>pageWidth-96) { draw(row); row=''; width=0 }
        row+=ch; width+=advance
      }
      draw(row)
    }
    y-=8
  }
}

export async function renderAgreement(row:ContractDetail,input:Preparation) {
  if (row.revision!==input.revision || row.id!==input.id || row.status!=='review' ||
    JSON.stringify(row.recipients)!==JSON.stringify(input.parties.map(p=>p.name))) reject()
  const doc=await PDFDocument.create()
  doc.setCreationDate(new Date(row.updated_at)); doc.setModificationDate(new Date(row.updated_at))
  const pages=Math.ceil(row.recipients.length/6)
  doc.setSubject(`Delivery: ${input.ordered?'ordered':'parallel'}; invitation lifetime: ${input.days} days`)
  // Signature sheets are numbered first so adding annexes never changes a selected page.
  for (let n=0;n<pages;n++) {
    const p=doc.addPage(PageSizes[row.paper_size ?? 'A4'])
    p.drawText(`Execution sheet ${n+1} / ${pages}   -   revision ${row.revision}`,{x:48,y:p.getHeight()-57,size:14})
  }
  if (input.original) {
    const original=await originalPDF(input.original)
    for (const p of await doc.copyPages(original,original.getPageIndices())) doc.addPage(p)
  }
  const fieldPages=doc.getPageCount()
  const {plan}=input
  const terms=previewOutput(row).metadata.slice(1)
  const schedule=plan.mode==='none' ? 'No billing action is authorized by these signatures.' : [
    plan.mode==='quote' ? 'After signing, the owner may issue the quoted invoice(s).' : 'The owner may renew the linked subscription from its next unbilled period.',
    `Monthly term for recurring lines: ${plan.months} periods. Net ${plan.net} days.`,
    plan.deposit<100 ? `Deposit: ${plan.deposit}% now. Remaining ${100-plan.deposit}% on delivery.` : 'One-time lines due in full.',
    plan.payer ? `Payment link recipient: ${input.parties[plan.payer-1].name}.` : 'No immediate payment link.',
    'No automatic debit is authorized.',
  ].join('\n')
  const totals=row.terms && plan.mode==='quote' ? [
    `First amount: ${row.terms.currency} ${(row.terms.amount*plan.deposit/100).toFixed(2)}.`,
    `Total for the fixed term: ${row.terms.currency} ${(row.terms.amount+(plan.months-1)*(row.terms.lines || []).reduce((sum,line)=>sum+(line.recurring?line.quantity*line.price:0),0)).toFixed(2)}.`,
  ] : []
  await append(doc,[row.title,...terms,schedule,...totals,consent,...input.parties.map((p,i)=>`${i+1}. ${p.name} (${p.role})`)],'Agreement and commercial schedule')
  const fields:Field[]=[]
  for (const [index,p] of input.parties.entries()) for (const f of p.fields) {
    if (f.page>fieldPages || fields.some(g=>g.page===f.page &&
      f.x<g.x+g.width && g.x<f.x+f.width && f.y<g.y+g.height && g.y<f.y+f.height)) reject()
    fields.push(f)
    const page=doc.getPage(f.page-1),box=bounds(page,f)
    if (box.width<75 || box.height<30) reject()
    page.drawRectangle({...box,borderWidth:1,borderColor:rgb(.15,.35,.7)})
    page.drawText(`${index+1}. ${f.type}`,{x:box.x+3,y:box.y+box.height-10,size:8})
  }
  const bytes=await doc.save({useObjectStreams:false})
  if (bytes.length>1650000) reject()
  return {document:Buffer.from(bytes).toString('base64'),digest:digest(bytes),pages:doc.getPageCount()}
}

export type Archive = {id:string;document:string;digest:string;consent:string;completed:string;revision:number;
  parties:Array<Pick<Party,'name'|'fields'|'role'> & {position:number;at:string;answers:string[]}>}

async function filledDocument(receipt: Pick<Archive,'document'|'digest'|'parties'>) {
  const bytes=Buffer.from(receipt.document,'base64')
  if (digest(bytes)!==receipt.digest) reject()
  const doc=await PDFDocument.load(bytes,{updateMetadata:false})
  const font=await doc.embedFont(StandardFonts.Helvetica)
  for (const party of receipt.parties) for (const [i,f] of party.fields.entries()) {
    const page=doc.getPage(f.page-1),box=bounds(page,f),value=party.answers[i]
    if (f.type==='signature' && value.startsWith('data:image/png;base64,')) {
      const image=await doc.embedPng(value)
      page.drawImage(image,{x:box.x+4,y:box.y+3,...image.scaleToFit(box.width-8,box.height-16)})
    } else {
      const size=Math.min(13,box.height-16,(box.width-8)/font.widthOfTextAtSize(value,1))
      if (!Number.isFinite(size) || size<6) reject()
      page.drawText(value,{font,size,x:box.x+4,y:box.y+5})
    }
  }
  return doc
}

// An internal preview is never archived, certified or sent to signers.
export async function renderPartial(receipt:Pick<Archive,'document'|'digest'|'parties'>) {
  if (!receipt.parties.length || receipt.parties.some(p=>p.role!=='signer' || !p.at || !p.fields.length ||
    p.fields.length!==p.answers.length || p.fields.some(f=>f.type!=='signature'))) reject()
  const doc=await filledDocument(receipt)
  for (const page of doc.getPages()) {
    page.drawText('INCOMPLETE - INTERNAL PREVIEW',{x:12,y:10,size:9,color:rgb(.7,.12,.1)})
  }
  return Buffer.from(await doc.save({useObjectStreams:false})).toString('base64')
}

export async function renderFinal(receipt: Archive) {
  const doc=await filledDocument(receipt)
  await append(doc,[`Envelope: ${receipt.id}`,`Revision: ${receipt.revision}`,`Reviewed PDF SHA-256: ${receipt.digest}`,
    `Completed: ${receipt.completed}`,receipt.consent,'Verification: emailed single-use code.',
    ...receipt.parties.map(p=>`${p.position}. ${p.name} · ${p.role} · ${p.at}`)],'Electronic signature completion certificate')
  const final=await doc.save({useObjectStreams:false})
  if (final.length>3200000) reject()
  return Buffer.from(final).toString('base64')
}