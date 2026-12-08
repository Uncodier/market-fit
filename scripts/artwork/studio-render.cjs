// Orthographic mesh rasterizer: smooth normals, studio softboxes and surface-only occlusion.
const {unit,dot,cross}=require('./studio-shapes.cjs')
const rgb=s=>{const hex=s.replace('#','');return (hex.length===3?[...hex].map(x=>x+x).join(''):hex).match(/../g).map(x=>parseInt(x,16))}
const smooth=x=>Math.max(0,Math.min(1,x))
const discs=Array.from({length:24},(_,i)=>{const a=i*2.39996,r=2+15*Math.sqrt((i+.5)/24);return [Math.round(r*Math.cos(a)),Math.round(r*Math.sin(a))]})
function render(scene,size=640) {
  const eye=unit(scene.view??[.55,.40,1]),right=unit(cross([0,1,0],eye)),up=cross(eye,right)
  const count=size*size,out=Buffer.alloc(count*3),zbuf=new Float32Array(count).fill(-Infinity),normals=new Float32Array(count*3),ids=new Uint16Array(count)
  let xmin=Infinity,ymin=Infinity,xmax=-Infinity,ymax=-Infinity
  const shapes=scene.shapes.map(shape=>({...shape, rgb:rgb(shape.color).map(v=>(v/255)**2.2),vertices:shape.vertices.map(([p,input])=>{const n=input.map((v,i)=>v+.13*Math.tanh(p[i]*1.8));const x=dot(p,right),y=-dot(p,up);xmin=Math.min(x,xmin);xmax=Math.max(x,xmax);ymin=Math.min(y,ymin);ymax=Math.max(y,ymax);return [x,y,dot(p,eye),...n]})}))
  const fit=.905*size/Math.max(xmax-xmin,ymax-ymin),midX=(xmin+xmax)/2,midY=(ymin+ymax)/2
  for(const [id,s] of shapes.entries()) {
    for(const v of s.vertices){v[0]=(v[0]-midX)*fit+size/2;v[1]=(v[1]-midY)*fit+size/2;v[2]*=fit}
    for(const face of s.faces){const [a,b,c]=face.map(i=>s.vertices[i]);const bx=b[0]-a[0],by=b[1]-a[1],cx=c[0]-a[0],cy=c[1]-a[1],det=bx*cy-by*cx;if(Math.abs(det)<1e-6)continue
      const endX=Math.min(size-1,Math.ceil(Math.max(a[0],b[0],c[0]))),endY=Math.min(size-1,Math.ceil(Math.max(a[1],b[1],c[1])))
      for(let y=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1])));y<=endY;y++)for(let x=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0])));x<=endX;x++){
        const dx=x+.5-a[0],dy=y+.5-a[1],u=(dx*cy-dy*cx)/det,v=(bx*dy-by*dx)/det,w=1-u-v;if(Math.min(w,u,v)<0)continue
        const i=x+y*size,z=w*a[2]+u*b[2]+v*c[2];if(z<zbuf[i])continue;zbuf[i]=z;ids[i]=id
        for(let j=0;j<3;j++)normals[3*i+j]=a[3+j]*w+b[3+j]*u+c[3+j]*v
      }
    }
  }
  const bg=rgb(scene.background),light=unit([-.42,.68,.82]); const lamps=[[-.44,.52,.73,2.8],[.8,.25,-.36,2.5],[.08,.93,-.2,2.1]].map(([x,y,z,k])=>[unit([x,y,z]),k])
  for(let i=0;i<count;i++){const ofs=3*i,z=zbuf[i];if(!Number.isFinite(z)){for(let j=0;j<3;j++)out[ofs+j]=bg[j];continue}
    const s=shapes[ids[i]],n=unit([normals[ofs],normals[ofs+1],normals[ofs+2]]),nv=Math.max(.001,dot(n,eye)),r=n.map((x,j)=>2*nv*x-eye[j]); const fresnel=(1-Math.min(1,nv))**5
    let occ=0;for(const [dx,dy] of discs){const dz=zbuf[i+dx+size*dy]-z;if(dz>1&&dz<32)occ+=Math.min(1,dz/8)*(1-dz/32)}
    const ao=1-.46*occ/discs.length,diffuse=.58+.95*Math.max(0,dot(n,light))+.24*Math.max(0,n[1]);let spec=0
    for(const [dir,k] of lamps){const h=Math.max(0,dot(r,dir));spec+=k*(.52*h**(5+10*(1-s.roughness))+.85*h**(12+110*(1-s.roughness)**2))}
    // A broad white strip and a dark horizon read as reflected studio cards on polished metal.
    const band=Math.exp(-((r[1]-.48)**2)/(.003+.04*s.roughness))*smooth(.55-r[0]),env=.44+1.1*Math.max(0,r[1])+.95*band+1.6*spec
    for(let j=0;j<3;j++){const base=s.rgb[j],metal=s.metal,gloss=.25+.55*(1-s.roughness),F=.055+.94*fresnel;let val=ao*((1-metal)*base*diffuse+metal*base*env+(1-metal)*gloss*(F*env+.31*spec)+metal*F*.33*env);val=val<=.82?val:.82+.18*(1-Math.exp(-Math.max(0,val-.82)/.18));out[ofs+j]=Math.round(255*smooth(val)**(1/2.2))}
  }
  return {data:out,raw:{width:size,height:size,channels:3}}
}
module.exports={render}
