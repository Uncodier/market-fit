// Parametric solids for the offline module-icon studio. Front is +Z, up is +Y.
const add = (a,b) => a.map((v,i)=>v+b[i])
const sub = (a,b) => a.map((v,i)=>v-b[i])
const scale = (a,s) => a.map(v=>v*s)
const dot = (a,b) => a.reduce((sum,v,i)=>sum+v*b[i],0)
const unit = a => scale(a,1/(Math.hypot(...a)||1))
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const clamp = (v,lo,hi) => Math.min(hi,Math.max(lo,v))
const tau = Math.PI*2

function grid(n,m,vertex) {
  const vertices=[],faces=[]
  for(let j=0;j<=m;j++) for(let i=0;i<=n;i++) {
    const a=vertices.push(vertex(i/n,j/m))-1
    if(i&&j) faces.push([a-n-2,a-n-1,a],[a-n-2,a,a-1])
  }
  return {vertices,faces}
}
function surface(mesh,c,color,metal,roughness) {
  return {...mesh,vertices:mesh.vertices.map(([p,n])=>[add(p,c),n]),color,metal,roughness}
}
function box(c,size,r,color,metal=.15,roughness=.25) {
  const h=scale(size,.5);r=clamp(r,0,Math.min(...h)); const vertices=[],faces=[]
  const steps=8,n=steps*2+1
  const coord=(i,h)=>i<=steps ? -h+r*i/steps : h-r+r*(i-steps-1)/steps
  for(let k=0;k<3;k++) for(const sign of [-1,1]) {
    const mesh=grid(n,n,(u,v)=>{
      const p=[0,0,0];p[k]=sign*h[k];p[(k+1)%3]=coord(Math.round(n*u),h[(k+1)%3]);p[(k+2)%3]=coord(Math.round(n*v),h[(k+2)%3])
      const core=p.map((v,i)=>clamp(v,-h[i]+r,h[i]-r));const normal=r?unit(sub(p,core)):p.map((_,i)=>i===k?sign:0)
      return [add(core,scale(normal,r)),normal]
    });const off=vertices.length;vertices.push(...mesh.vertices);faces.push(...mesh.faces.map(f=>f.map(i=>off+i)))
  }
  return surface({vertices,faces},c,color,metal,roughness)
}
function ellipsoid(c,r,color,metal=.15,roughness=.25) {
  return surface(grid(48,24,(u,v)=>{const a=tau*u,b=Math.PI*(v-.5),q=[Math.cos(a)*Math.cos(b),Math.sin(b),Math.sin(a)*Math.cos(b)];return [q.map((x,i)=>x*r[i]),unit(q.map((x,i)=>x/r[i]))]}),c,color,metal,roughness)
}
function cylinder(c,r,depth,b,color,metal=.15,roughness=.25) {
  const half=depth/2;b=clamp(b,0,Math.min(r,half));const rings=[[0,-half,0,-1]]
  for(const sign of [-1,1]) for(let j=0;j<=8;j++) {const a=Math.PI/2*(sign===1?j/8:1-j/8);rings.push([r-b+b*Math.cos(a),sign*(half-b+b*Math.sin(a)),Math.cos(a),sign*Math.sin(a)])}
  rings.push([0,half,0,1]);return surface(grid(60,rings.length-1,(u,v)=>{const [rad,z,dr,dz]=rings[Math.round(v*(rings.length-1))],x=Math.cos(u*tau),y=Math.sin(u*tau);return [[rad*x,rad*y,z],[dr*x,dr*y,dz]]}),c,color,metal,roughness)
}
function rod(a,b,r,color,metal=.15,roughness=.25) {
  const axis=unit(sub(b,a)), x=unit(cross(axis,Math.abs(axis[0])<.8?[1,0,0]:[0,1,0])),y=cross(axis,x)
  return surface(grid(28,17,(u,v)=>{const j=Math.round(v*17),t=j<=8?(j/8-1)*Math.PI/2:(j-9)/8*Math.PI/2, radial=add(scale(x,Math.cos(tau*u)),scale(y,Math.sin(tau*u))),n=add(scale(radial,Math.cos(t)),scale(axis,Math.sin(t)));return [add(j<=8?a:b,scale(n,r)),n]}),[0,0,0],color,metal,roughness)
}
function group(shapes,degrees,translation=[0,0,0]) {
  const [a,b,c]=degrees.map(x=>x*Math.PI/180),[cx,cy,cz]=[a,b,c].map(Math.cos),[sx,sy,sz]=[a,b,c].map(Math.sin)
  function rotate([x,y,z]) {const v=y*cx-z*sx,w=y*sx+z*cx,h=x*cy+w*sy;return [h*cz-v*sz,h*sz+v*cz,-x*sy+w*cy]}
  return shapes.map(s=>({...s,vertices:s.vertices.map(([p,n])=>[add(rotate(p),translation),rotate(n)])}))
}
module.exports={box,ellipsoid,cylinder,rod,group,unit,dot,cross}
