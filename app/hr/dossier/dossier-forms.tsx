'use client'
import { useState, type ReactNode } from 'react'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { CustomSelect } from '@/app/components/ui/custom-select'
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogForm, DialogHeader, DialogTitle, DialogTrigger } from '@/app/components/ui/dialog'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/app/components/ui/alert-dialog'
import { useLocalization } from '@/app/context/LocalizationContext'
import { attachPdf, defineField, saveField } from './actions'
import { type Dossier, type Scope, maxPdfBytes } from './contract'

type Props = { scope: Scope; busy: boolean; run: (fn: () => Promise<boolean>) => Promise<boolean> }

function DossierEditor({title,saveLabel,children,onSubmit,busy,description,display}:{display?:string;title:string; saveLabel:string; children:ReactNode; onSubmit:(data:FormData)=>Promise<boolean>;busy:boolean;description?:string}) {
  const {t}=useLocalization(),[open,setOpen]=useState(false)
  return <Dialog open={open} onOpenChange={value=>{if(!busy)setOpen(value)}}>
    {display!==undefined && <DialogTrigger asChild><button type="button" disabled={busy} className="w-full whitespace-pre-wrap break-words rounded-md text-left text-sm hover:bg-muted/60">{display}</button></DialogTrigger>}
    <DialogTrigger asChild><Button type="button" variant="outline" className="h-auto max-w-full whitespace-normal break-words" disabled={busy}>{title}</Button></DialogTrigger>
    <DialogContent busy={busy} aria-busy={busy}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description ?? t('workforce.dossier.privacy')}</DialogDescription></DialogHeader>
      <DialogForm onSubmit={async ev=>{ev.preventDefault(); if(busy)return;if(await onSubmit(new FormData(ev.currentTarget)))setOpen(false)}}>
        <DialogBody><fieldset disabled={busy} className="grid gap-4 text-sm sm:grid-cols-2 [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1">{children}</fieldset></DialogBody>
        <DialogFooter><DialogClose asChild><Button type="button" variant="outline" disabled={busy}>{t('common.cancel')}</Button></DialogClose>
          <Button type="submit" disabled={busy}>{busy?t('workforce.dossier.working'):saveLabel}</Button></DialogFooter>
      </DialogForm>
    </DialogContent>
  </Dialog>
}
export function DefineForm({ scope, run, busy }: Props) {
  const {t}=useLocalization()
  return <DossierEditor title={t('workforce.dossier.define')} saveLabel={t('workforce.dossier.add')} busy={busy} onSubmit={data=>run(()=>defineField(scope,Object.fromEntries(data)))}>
    <label>{t('workforce.dossier.label')}<Input required name="label" maxLength={80} /></label>
    <label>{t('workforce.dossier.purpose')}<Input required name="purpose" maxLength={200} /></label>
    <label>{t('workforce.dossier.type')}<CustomSelect name="kind">{['text','number','date','boolean'].map(k => <option key={k} value={k}>{t(`workforce.dossier.${k}`)}</option>)}</CustomSelect></label>
  </DossierEditor>
}
export function FieldForm({ scope, run, busy, field, display }: Props & { display?:string; field: Dossier['fields'][number] }) {
  const {t}=useLocalization(),[clear,setClear]=useState(false)
  const title=t('workforce.dossier.value',{label:field.label})
  return <div className="flex flex-wrap gap-2"><DossierEditor display={display} title={title} saveLabel={t('workforce.dossier.save')} busy={busy} onSubmit={async data=>{
    const raw=data.get('value');if(raw===''||typeof raw!=='string')return false
    const value=field.kind==='number'?Number(raw):field.kind==='boolean'?raw==='true':raw
    return run(()=>saveField(scope,{field:field.id,value}))
  }}>
    <label className="sm:col-span-2">{title}{field.kind==='boolean'?<CustomSelect name="value" required defaultValue={display===undefined?'':String(field.value??'')}><option value="" disabled>{t('workforce.dossier.select')}</option><option value="true">{t('workforce.dossier.yes')}</option><option value="false">{t('workforce.dossier.no')}</option></CustomSelect>
      :<Input name="value" defaultValue={display===undefined?'':String(field.value??'')} required type={field.kind} step={field.kind==='number'?'0.000001':undefined} min={field.kind==='number'?'-999999999.999999':undefined} max={field.kind==='number'?'999999999.999999':undefined} maxLength={2000}/>}</label>
    </DossierEditor>
    <AlertDialog open={clear} onOpenChange={value=>{if(!busy)setClear(value)}}>
      <AlertDialogTrigger asChild><Button type="button" variant="outline" disabled={busy}>{t('workforce.dossier.clear')}</Button></AlertDialogTrigger>
      <AlertDialogContent busy={busy} aria-busy={busy}><AlertDialogHeader><AlertDialogTitle>{t('workforce.dossier.clear')}</AlertDialogTitle><AlertDialogDescription>{t('workforce.dossier.clearConfirm',{label:field.label})}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>{t('common.cancel')}</AlertDialogCancel><Button type="button" disabled={busy} tint="destructive" onClick={async()=>{if(await run(()=>saveField(scope,{field:field.id,value:null})))setClear(false)}}>{t(busy?'workforce.dossier.working':'workforce.dossier.clear')}</Button></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog></div>
}
export function DocumentForm({ scope, run, busy }: Props) {
  return <PdfEditor busy={busy} onSubmit={data=>run(()=>attachPdf(scope,data))} />
}

export function PdfEditor({ busy, onSubmit, description, error }: { busy: boolean; onSubmit: (data: FormData) => Promise<boolean>; description?: string; error?: string }) {
  const {t}=useLocalization()
  return <DossierEditor title={t('workforce.dossier.attach')} saveLabel={t('workforce.dossier.upload')} busy={busy} onSubmit={onSubmit} description={description}>
    <label>{t('workforce.dossier.docLabel')}<Input required name="label" maxLength={80}/></label>
    <label>{t('workforce.dossier.docType')}<CustomSelect name="kind">{['contract','certificate','other'].map(kind=><option key={kind} value={kind}>{t(`workforce.dossier.${kind}`)}</option>)}</CustomSelect></label>
    <label>{t('workforce.dossier.from')} ({t('workforce.dossier.optional')})<Input type="date" name="from"/></label><label>{t('workforce.dossier.until')} ({t('workforce.dossier.optional')})<Input type="date" name="until"/></label>
    <label className="sm:col-span-2">{t('workforce.dossier.pdf')}<Input required name="file" type="file" accept="application/pdf" onChange={e=>{
      const file=e.target.files?.[0];e.target.setCustomValidity(file&&file.size>maxPdfBytes?t('workforce.dossier.tooBig'):'')
    }}/></label>
    {error && <p role="alert" className="text-destructive sm:col-span-2">{error}</p>}
  </DossierEditor>
}
