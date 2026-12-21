import { PDFDocument,StandardFonts,rgb } from 'pdf-lib'
import { slip } from './contracts'
/** Internal rendering only: never an invoice, statutory artifact, or payment confirmation. */
export async function personalPayslip(input:unknown) {
  const {id,statement:s}=slip.parse(input),doc=await PDFDocument.create({updateMetadata:false})
  doc.setTitle('Internal payslip');const font=await doc.embedFont(StandardFonts.Helvetica)
  let page=doc.addPage([595,842]),y=788
  // Preserve unsupported characters with explicit code points rather than silently removing names.
  const supported=new Set(font.getCharacterSet())
  function write(value:string,size=11){
    let text='';for(const c of value.replace(/\s/g,' ')){const cp=c.codePointAt(0)!;text+=supported.has(cp)&&cp>=32?c:`[U+${cp.toString(16).toUpperCase()}]`}
    let row='';const draw=()=>{if(y<54){page=doc.addPage([595,842]);y=788}page.drawText(row,{x:48,y,size,font,color:rgb(.1,.12,.16)});y-=size+7;row=''}
    for(const char of text){if(font.widthOfTextAtSize(row+char,size)>495)draw();row+=char}draw()
  }
  const amount=(n:number)=>`${s.currency} ${n.toFixed(2)}`
  write('Internal payslip',22);write(`Document reference: ${id}`);write(`Employer: ${s.employer}`);write(`Employee: ${s.name} (${s.employee})`)
  write(`Pay period: ${s.periodStart} to ${s.periodEnd}`);write(`Pay date: ${s.payDate}`);y-=12
  for(const l of s.lines){const c=l.contract;write(`${c.contract_type} terms: ${c.starts} to ${c.ends==='9999-12-31'?'open end':c.ends}`,13)
    const rateLabel = c.basis==='hourly' ? 'Hourly rate' : c.rate_unit==='monthly' ? 'Fixed monthly salary' : 'Fixed weekly salary'
    write(`${rateLabel}: ${s.currency} ${c.rate}`)
    if (c.basis==='hourly') write(`Approved time: ${l.ordinaryMinutes} ordinary minutes; ${l.extraMinutes} overtime minutes (${c.multiplier}x).`)
    else if (l.ordinaryMinutes || l.extraMinutes) write(`Approved time (informational): ${l.ordinaryMinutes + l.extraMinutes} minutes.`)
    for(const item of l.earnings ?? [])write(`${item.kind==='bonus'?'Bonus':'Commission'} (${item.day}): ${item.description} - ${amount(item.amount)}`)
    write(`Gross earnings: ${amount(l.gross)}`);write(`Employee withholding (${c.withholding_pct}% of gross): ${amount(l.withholding)}`)
    write(`Employer contribution (${c.contribution_pct}% of gross): ${amount(l.contribution)}`);y-=8
  }
  write(`Gross pay: ${amount(s.gross)}`);write(`Employee withholding: ${amount(s.withholding)}`);write(`Net pay: ${amount(s.net)}`,15)
  write(`Employer contribution (not deducted): ${amount(s.contribution)}`);write('Internal statement only. Not a fiscal document or proof of payment.')
  return new Uint8Array(await doc.save())
}
