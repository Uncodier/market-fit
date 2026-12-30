// Offline authoring tool (never used at runtime): node scripts/artwork/workforce-icons.cjs
// Use --hr for the eight front-facing tiles, --settings for the three settings
// shortcuts or --recruitment for hiring and its report.
const sharp=require('sharp')
const {createHash}=require('node:crypto')
const {readFile,writeFile,unlink}=require('node:fs/promises')
const path=require('node:path')
const crystal=require('./crystal-studio.cjs')
const {launcher,hiring,reportRecruitment}=require('./hr-launcher.cjs')
const settings=require('./settings-launcher.cjs')
const groups={
  '--hr':launcher,
  '--settings':settings,
  '--recruitment':{...hiring,reportRecruitment},
}
const option=process.argv[2]
if(option && !Object.hasOwn(groups,option))throw new Error(`Unknown artwork group: ${option}`)
const scenes=groups[option] ?? {
  ...require('./workforce-time.cjs'),...require('./workforce-people.cjs'),...launcher,...settings,
}

// Build shadows from the silhouette, not a color threshold: transparent glass
// and light paper still cast a soft shadow, with no rectangular halo.
async function backdrop({data,raw,distances}) {
  const size=raw.width
  const mask=Buffer.alloc(distances.length)
  for(let i=0;i<mask.length;i++) mask[i]=distances[i] ? 255 : 0
  const blur=sigma=>sharp(mask,{raw:{...raw,channels:1}}).blur(sigma*size).greyscale().raw().toBuffer()
  const ambient=await blur(.064), contact=await blur(.018)
  function shadowLayer(pixels,x,y,opacity) {
    const dx=Math.round(x*size), shift=Math.round(y*size)*size+dx
    return i=>i<shift || i%size<dx ? 0 : pixels[i-shift]*opacity
  }
  const soft=shadowLayer(ambient,.017,.046,.15)
  const near=shadowLayer(contact,.004,.014,.2)
  const tint=[data[0],data[1],data[2]]
  for(let i=0;i<mask.length;i++) {
    if(mask[i]) continue
    const x=(i%size)/size-.5, y=Math.floor(i/size)/size-.5
    const glow=Math.exp(-4*x*x-8*(y-.09)**2)
    const light=17*glow-10*(x+y)-14*(x*x+y*y)
    const shadow=soft(i)+near(i)
    for(let c=0;c<3;c++) data[i*3+c]=Math.min(255,tint[c]+light-shadow*(1-c*.13))
  }
}

async function main(){
  const root=path.resolve(__dirname,'../..'),catalog=path.join(root,'public/images/modules/catalog'),manifest=path.join(root,'app/config/module-icon-files.ts')
  let source=await readFile(manifest,'utf8');const obsolete=[]
  for(const [key,scene] of Object.entries(scenes)){
    const pattern=new RegExp(`(  ${key}: ")(${key}\\.[a-f0-9]{12}\\.webp)(",)`),old=source.match(pattern)?.[2]
    if(!old)throw new Error(`No existing artwork entry: ${key}`)
    const render=scene.frame ? crystal.render : require('./studio-render.cjs').render
    const image=render(scene)
    if(scene.softbox)await backdrop(image)
    const {data,raw}=image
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
