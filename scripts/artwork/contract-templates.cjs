// Offline studio scene for the Sales template library.
const {box,group,rod}=require('./studio-shapes.cjs')
const {render}=require('./studio-render.cjs')
const sharp=require('sharp')
const {createHash}=require('node:crypto')
const {writeFile}=require('node:fs/promises')
const path=require('node:path')

const indigo='#4941bd',violet='#7464f3',gold='#ffae32'
const plate=(x,y,z,w,h,d,color)=>box([x,y,z],[w,h,d],.08,color,.14,.33)
const stroke=(a,b,y,r,color)=>rod([a,y,.35],[b,y,.35],r,color,.16,.28)
const scene={background:'#b9eee4',view:[.47,.31,1],shapes:group([
  ...group([plate(0,0,0,2.12,2.72,.19,indigo)], [0,0,13],[-.32,.13,-.31]),
  ...group([plate(0,0,0,2.12,2.72,.17,violet)], [0,0,6],[-.16,.06,-.09]),
  plate(0,0,.17,2.14,2.73,.28,'#fff8e5'),
  plate(-.48,.87,.34,.63,.4,.12,indigo),
  stroke(.06,.72,.98,.066,violet),stroke(.06,.52,.76,.066,violet),
  ...[.35,.05,-.25].map(y=>stroke(-.72,y===-.25?.22:.72,y,.07,'#776cbf')),
  stroke(-.72,-.04,-.86,.065,indigo),
  ...group([plate(0,0,0,.49,.84,.18,gold),plate(0,0,.09,.21,.56,.07,'#fff8e5'),
    plate(0,0,.14,.075,.4,.06,indigo)], [0,0,-22],[.65,-.87,.43]),
],[-5,-2,-6])}
async function main(){
  const {data,raw}=render(scene)
  const bytes=await sharp(data,{raw}).resize(256,256).webp({quality:95,effort:6}).toBuffer()
  const file=`contractTemplates.${createHash('sha256').update(bytes).digest('hex').slice(0,12)}.webp`
  await writeFile(path.resolve(__dirname,'../../public/images/modules/catalog',file),bytes)
  console.log(file)
}
main().catch(error=>{console.error(error);process.exitCode=1})