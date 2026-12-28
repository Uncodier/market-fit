// Offline authoring tool (never used at runtime): node scripts/artwork/workforce-icons.cjs
// Follows the historical studio brief in app/config/module-image-realistic.ts.
const sharp=require('sharp')
const {createHash}=require('node:crypto')
const {readFile,writeFile,unlink}=require('node:fs/promises')
const path=require('node:path')
// Pass --recruitment to rebuild just the hiring apps and report.
const hiring=process.argv.includes('--recruitment')
const {render}=hiring ? require('./crystal-studio.cjs') : require('./studio-render.cjs')
const scenes=hiring ? require('./recruitment.cjs') :
  {...require('./workforce-time.cjs'),...require('./workforce-people.cjs')}

async function main(){
  const root=path.resolve(__dirname,'../..'),catalog=path.join(root,'public/images/modules/catalog'),manifest=path.join(root,'app/config/module-icon-files.ts')
  let source=await readFile(manifest,'utf8');const obsolete=[]
  for(const [key,scene] of Object.entries(scenes)){
    const pattern=new RegExp(`(  ${key}: ")(${key}\\.[a-f0-9]{12}\\.webp)(",)`),old=source.match(pattern)?.[2]
    if(!old)throw new Error(`No existing artwork entry: ${key}`)
    const {data,raw}=render(scene)
    const bytes=await sharp(data,{raw}).resize(256,256).webp({quality:95,effort:6}).toBuffer()
    const file=`${key}.${createHash('sha256').update(bytes).digest('hex').slice(0,12)}.webp`
    await writeFile(path.join(catalog,file),bytes);source=source.replace(pattern,`$1${file}$3`)
    if(file!==old)obsolete.push(old)
    console.log(file)
  }
  await writeFile(manifest,source)
  for(const old of obsolete)if(!source.includes(`"${old}"`))await unlink(path.join(catalog,old))
}
main().catch(err=>{console.error(err);process.exitCode=1})
