'use strict'

// Offline orthographic product photography. Each solid has its own local
// coordinate frame so a transmitted ray can exit through a different face.
const { dot, unit, group } = require('./studio-shapes.cjs')
const add = (a,b) => [a[0]+b[0],a[1]+b[1],a[2]+b[2]]
const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const mul = (a,b) => [a[0]*b[0],a[1]*b[1],a[2]*b[2]]
const scale = (a,b) => [a[0]*b,a[1]*b,a[2]*b]
const mix = (a,b,t) => add(scale(a,1-t),scale(b,t))
const clamp = t => Math.min(1,Math.max(0,t))
const rgb = hex => hex.slice(1).match(/../g).map(s=>(parseInt(s,16)/255)**2.2)
const white = [1,1,1]
const axes = [[1,0,0],[0,1,0],[0,0,1]]
const eps = .00006
const glass = (hex,depth=.5,frost=.25) => ({absorb:rgb(hex).map(c=>Math.log(c)/depth),frost})
const metal = hex => ({color:rgb(hex),metal:true})
const matte = hex => ({color:rgb(hex)})

function solid(center,half,material,distance) {
  return {center,half,material,distance,axes}
}
function pose(objects,angles,offset=[0,0,0]) {
  // Reuse the workforce studio's rotation convention, +Z front and +Y up.
  return group(objects.map(o=>({ ...o, vertices:o.axes.map(axis=>[o.center,axis]) })),angles,offset)
    .map(({vertices,...o})=>({...o,center:vertices[0][0],axes:vertices.map(v=>v[1])}))
}
const length2 = (x,y) => Math.sqrt(x*x+y*y)
const corner = (x,y) => x>0 && y>0 ? length2(x,y) : Math.max(x,y)
function slab(center,size,radius,bevel,material,tail=false) {
  const [w,h,d]=scale(size,.5)
  const r=Math.min(radius,w,h), b=Math.min(bevel,r,d)
  const outline=(x,y)=>{
    const body=corner(Math.abs(x)-w+r,Math.abs(y)-h+r)-r
    if (!tail) return body
    // Join the tapered tail to the calendar's speech bubble before beveling.
    const v=y+h, u=x+w*.48
    const triangle=Math.max(-u-.12-.12*v,.68*(u-.23)-.73*v,v-.21)
    return Math.min(body,triangle)
  }
  const shape=solid(center,[w,tail?h+.38:h,d],material,(x,y,z)=>
    corner(outline(x,y)+b,Math.abs(z)-d+b)-b)
  return {...shape,outline}
}
function ball(center,radii,material) {
  return solid(center,radii,material,null)
}
// Domed shoulders with a rounded, nearly flat base instead of a second orb.
function bust(center,r,material) {
  const [x,y,z]=center
  const shoulders=solid([x,y-.62*r,z],[.64*r,.59*r,.26*r],material,(u,v,w)=>{
    const dome=(Math.hypot(u/.64,v/.59)-r)*.59
    const base=-v-.12*r
    const outline=corner(dome+.105*r,base+.105*r)-.105*r
    return corner(outline+.16*r,Math.abs(w)-.1*r)-.16*r
  })
  return [ball([x,y+.416*r,z],[.355*r,.365*r,.32*r],material),shoulders]
}
function ring(center,r,t,material) {
  return solid(center,[r+t,r+t,t],material,(x,y,z)=>length2(length2(x,y)-r,z)-t)
}
function arch(center,r,t,material) {
  return solid(center,[r+t,r+t,t],material,(x,y,z)=>
    y>=0 ? length2(length2(x,y)-r,z)-t : Math.hypot(Math.abs(x)-r,y,z)-t)
}
function disc(center,r,d,bevel,material) {
  return slab(center,[r*2,r*2,d],r,bevel,material)
}
function edge(a,b,r,material) {
  const [x,y,z]=sub(b,a)
  const length=Math.hypot(x,y,z)
  const angle=180/Math.PI
  return pose([disc([0,0,0],r,length+2*r,r,material)],
    [0,angle*Math.acos(z/length),angle*Math.atan2(y,x)],scale(add(a,b),.5))[0]
}

const local = (s,v) => [dot(s.axes[0],v),dot(s.axes[1],v),dot(s.axes[2],v)]
const world = (s,v) => add(add(scale(s.axes[0],v[0]),scale(s.axes[1],v[1])),scale(s.axes[2],v[2]))

function intersect(s,origin,dir,limit,inside=false) {
  const o=local(s,sub(origin,s.center)), d=local(s,dir), h=s.half
  if (!s.distance) {
    const a=[o[0]/h[0],o[1]/h[1],o[2]/h[2]], b=[d[0]/h[0],d[1]/h[1],d[2]/h[2]]
    const u=dot(b,b),v=dot(a,b),det=v*v-u*(dot(a,a)-1)
    if (det<0) return limit
    const t=(-v+(inside?1:-1)*Math.sqrt(det))/u
    return t>eps && t<limit?t:limit
  }
  let enter=eps, exit=limit
  for (let i=0;i<3;i++) {
    const inv=1/(d[i]||1e-12), near=(-h[i]-o[i])*inv, far=(h[i]-o[i])*inv
    enter=Math.max(enter,Math.min(near,far));exit=Math.min(exit,Math.max(near,far))
    if (enter>exit) return limit
  }
  // March only the short interval inside the oriented bounding box.
  for(let j=0;j<55 && enter<=exit+eps;j++) {
    const step=s.distance(o[0]+d[0]*enter,o[1]+d[1]*enter,o[2]+d[2]*enter)*(inside?-1:1)
    if (step<eps) return Math.min(enter,limit)
    enter+=step
  }
  return limit
}

function normal(s,p) {
  const [x,y,z]=local(s,sub(p,s.center)), f=s.distance, h=s.half
  if (!f) return unit(world(s,[x/h[0]**2,y/h[1]**2,z/h[2]**2]))
  const e=.0003
  const n=unit([f(x+e,y,z)-f(x-e,y,z),f(x,y+e,z)-f(x,y-e,z),f(x,y,z+e)-f(x,y,z-e)])
  // Subtle convex polish on the large faces keeps reflections from being flat.
  const bow=s.material.metal ? .142 : .073
  return unit(world(s,add(n,[bow*x/h[0],bow*y/h[1],.025*z/h[2]])))
}

// Rectangular light panels, black flags and warm/cool bounce cards. Evaluate
// them in the reflected direction, not as painted highlights on the objects.
function studio([x,y,z],p) {
  x+=p[0]*.12;y+=p[1]*.16
  const card=(cx,cy,w,h,soft=.021)=>clamp((w-Math.abs(cx-x))/soft)*clamp((h-Math.abs(cy-y))/soft)
  const band=(v,width)=>Math.exp(-((v/width)**2))
  let light=.018+.24*clamp(y+.5)+.095*clamp(-y)
  light+=1.35*band(y+.76,.21)+.62*band(y-.62,.19)
  light*=1-.95*band(y+.30+.1*x,.094)
  light+=z>0 ? 17*card(-.56,.45,.245,.245)+8*card(.68,.38,.095,.29)+6*card(.06,.91,.55,.075)
    +1.3*card(-.25,-.68,.54,.07)+.64*band(x+.21,.21) : .08+1.6*band(y+.62,.22)
  light+=5*band(z+.28,.055)*clamp(Math.abs(x)*3)+3*band(z-.12,.05)*clamp(3*y)
  // A long overhead diffuser reflected across the curved metal and glazing.
  const t=y-.33*x
  light+=.65*band(t+.04,.112)+1.7*band(t-.025,.013)+.56*band(t+.58,.063)
  return [light*(1-.09*Math.max(0,x)),light,light*(1+.12*x)]
}

// Broad, diffused lights for front-facing glass. Feathered edges avoid the
// dark stripes and square reflections of the hard studio cards at small sizes.
function softbox([x,y,z],p) {
  x+=p[0]*.22
  y+=p[1]*.24
  const glow=(u,v)=>Math.exp(-u*u-v*v)
  const key=glow((x+.39)/.36,(y-.41)/.32)
  const fill=glow((x-.44)/.28,(y+.32)/.27)
  const strip=glow((x+.54)/.16,(y-.5)/.7)
  const rim=glow((z-.15)/.25,0)
  const light=.42+.31*clamp(y+.4)+1.45*key+1.2*fill+5*strip+4.6*rim
  return [light+.32*key,light+.7*fill,light+.8*fill+.48*strip]
}

function render(scene,size=864) {
  const {shapes}=scene, bg=rgb(scene.background), data=Buffer.alloc(size*size*3)
  const lighting=scene.softbox?softbox:studio
  const key=unit([-.53,.81,.63]), distances=new Float32Array(size*size)
  let pixel=0
  const shift=(p,dir)=>add(p,scale(dir,eps*8))
  function trace(origin,dir,depth,medium=null) {
    let hit=medium, distance=10
    if (medium) distance=intersect(medium,origin,dir,10,true)
    else for(const s of shapes) {
      const t=intersect(s,origin,dir,distance)
      if (t<distance) {hit=s;distance=t}
    }
    if (!hit || distance===10 || depth>13) {
      if (depth===0) return bg
      const bounce=lighting(dir,origin)
      const sky=clamp((origin[1]+1.4)/2.8)
      return dir[2]<-.72 ? mix(scale(bg,.74+.35*sky),bounce,.09) : scale(bounce,.46)
    }
    if (!depth) distances[pixel]=distance
    const p=add(origin,scale(dir,distance)), mat=hit.material
    const n=scale(normal(hit,p),medium?-1:1), cos=clamp(-dot(n,dir))
    const reflected=add(dir,scale(n,2*cos)), light=lighting(reflected,p)
    const fresnel=.047+.953*(1-cos)**5
    if (mat.absorb) {
      const ratio=medium?1.51:1/1.51, k=1-ratio*ratio*(1-cos*cos)
      let color
      if (k<0) color=trace(shift(p,reflected),reflected,depth+1,medium)
      else {
        const transmitted=add(scale(dir,ratio),scale(n,ratio*cos-Math.sqrt(k)))
        const behind=trace(shift(p,transmitted),transmitted,depth+1,medium?null:hit)
        color=mix(behind,light,medium ? fresnel*.34 : fresnel)
      }
      if (medium) color=mul(color,mat.absorb.map(c=>Math.exp(c*distance)))
      else if (scene.softbox && depth===0) {
        // Diffuse light scattered back by the frosted surface. Smooth the
        // transition into the bevel instead of a dark outline or a hard band.
        const [x,y]=local(hit,sub(p,hit.center)),[w,h,d]=hit.half
        const tint=mat.absorb.map(c=>Math.exp(c*d*1.45))
        const sheen=Math.exp(-((y/h-.34*x/w-.76)**2)/.063)
        const glint=hit.outline ? Math.exp(-((hit.outline(x,y)+.048)**2)/.00043) : 0
        color=mix(color,tint,mat.frost+.17*(1-cos))
        color=scale(color,1.05+.18*y/h)
        color=mix(color,white,.064*sheen+.22*glint+.21*(1-cos)**3)
      }
      else if (hit.outline && depth===0) {
        const [x,y]=local(hit,sub(p,hit.center)),[w,h]=hit.half
        const rim=-hit.outline(x,y)
        const edge=clamp(rim/.13), streak=clamp((y/h-.51*x/w-.49)*14)
        color=scale(color,(.38+.62*edge)*(.97+.12*y/h))
        const glint=.235*Math.exp(-((rim-.052)**2)/.000084)+.055*streak+.025*(1-edge)
        color=mix(color,white,glint)
      }
      return color
    }
    const reflectedColor=mul(mix(mat.color,white,fresnel),light)
    if (mat.metal) return add(reflectedColor,scale(mat.color,.068))
    if (scene.softbox) return add(scale(mat.color,.52+.54*Math.max(0,dot(n,key))),scale(light,fresnel*.64))
    return add(scale(mat.color,.56+.73*Math.max(0,dot(n,key))),scale(light,fresnel*.34))
  }
  const [cx,cy,span]=scene.frame
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    pixel=y*size+x
    const color=trace([cx+span*((x+.5)/size-.5),cy+span*(.5-(y+.5)/size),4],[0,0,-1],0)
    for(let i=0;i<3;i++) {
      const c=color[i], mapped=c<.88?c:.88+.12*(1-Math.exp((.88-c)/.12))
      data[pixel*3+i]=Math.round(255*clamp(mapped)**(1/2.2))
    }
  }
  // Contact shading under clasps, folded seams and paper, never on the backdrop.
  const offsets=Array.from({length:32},(_,i)=>{
    const radius=(i+2)*size/1360, a=i*2.39996
    return Math.round(Math.cos(a)*radius)+size*Math.round(Math.sin(a)*radius)
  })
  for(let i=0;i<distances.length;i++) {
    if (!distances[i]) continue
    let occlusion=0
    for(const offset of offsets) {
      const delta=distances[i]-distances[i+offset]
      if (delta>.007 && delta<.39) occlusion+=Math.min(1,delta*19)*(1-delta/.39)
    }
    const intensity=1-(scene.softbox ? .63 : .85)*occlusion/offsets.length
    for(let j=0;j<3;j++) data[i*3+j]=Math.round(data[i*3+j]*intensity)
  }
  return {data,raw:{width:size,height:size,channels:3},distances}
}

// Keep the camera square to the face. Frame offsets balance off-center details
// such as the handle of the lens, the clip of a badge or a pen nib.
const scene=(background,frame,shapes)=>({background,frame,shapes,softbox:true})
const plate=(x,y,z,w,h,d,m,r=.09,b=.025)=>slab([x,y,z],[w,h,d],r,b,m)
module.exports={glass,metal,matte,pose,slab,ball,bust,disc,ring,arch,edge,scene,plate,render}