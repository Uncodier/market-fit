import { frameMediaPlayback } from './frame-media-script'

// Static, pinned runtime@1. This is NOT an authored script evaluator. The only
// window message accepted is one authenticated bind from the actual parent.
export const frameRuntimeV1 = String.raw`(() => {
 'use strict';
 const config=document.currentScript.dataset, token=config.session, design=config.mode==='design';
 const stage=document.getElementById('cv-stage'), layers=Array.from(stage.querySelectorAll('[data-cv-l]'));
 const slots=new Map(layers.map(el=>[Number(el.dataset.cvL),el]));
 const w=Number(config.width), h=Number(config.height); let port=null;
 const urls=new Set(), fonts=new Set(), installed=new Set(); let used=0, retired=false;
 const cleanup=()=>{retired=true; if(port)port.close(); for(const u of urls)URL.revokeObjectURL(u); for(const f of fonts)document.fonts.delete(f); urls.clear(); fonts.clear(); installed.clear()};
 addEventListener('pagehide',cleanup,{once:true});
 const outline=design?document.getElementById('cv-nested-selection'):null; let highlighted=null;
 function drawHighlight(){
   if(!outline||!highlighted)return;
   const rect=highlighted.getBoundingClientRect(), bounds=stage.getBoundingClientRect();
   const left=Math.max(rect.left,bounds.left), top=Math.max(rect.top,bounds.top);
   const width=Math.min(rect.right,bounds.right)-left, height=Math.min(rect.bottom,bounds.bottom)-top;
   outline.hidden=width<=0||height<=0||getComputedStyle(highlighted).visibility!=='visible';
   if(!outline.hidden)Object.assign(outline.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
 }
 function highlight(layerIndex,elementIndex){
   if(!outline||!Number.isInteger(layerIndex)||!Number.isInteger(elementIndex))return;
   const el=elementIndex>=0?slots.get(layerIndex)?.querySelector('[data-cv-e="'+elementIndex+'"]'):null;
   highlighted=el?.closest('[data-cv-l]')===slots.get(layerIndex)?el:null;
   outline.hidden=true;drawHighlight();
 }
 const resize=()=>{const z=Math.min(innerWidth/w,innerHeight/h); stage.style.transform='translate(-50%,-50%) scale('+z+')';drawHighlight()};
 addEventListener('resize',resize); resize();
 const mediaSlots=new Map();
 for(const el of layers){
   if(el.dataset.cvFilter)el.style.filter=el.dataset.cvFilter;
   const m=el.querySelector('[data-cv-media]');
   if(m instanceof HTMLMediaElement && m.closest('[data-cv-l]')===el)mediaSlots.set(el,m);
 }
 ${frameMediaPlayback}
 function draw(data,playing,gain){
   if(!(data instanceof Float64Array)||data.length!==Number(config.layers)*9||data.length>512*9)return;
   for(const [index,el] of slots){const i=index*9, x=data[i],y=data[i+1],w=data[i+2],h=data[i+3],r=data[i+4],o=data[i+5],s=data[i+6],show=data[i+7]===1,t=data[i+8];
    if(![x,y,w,h,r,o,s,t].every(Number.isFinite)||[x,y,w,h,r].some(n=>Math.abs(n)>1000024)||s<0||s>1||o<0||o>1)continue;
    el.style.display=show&&!el.hasAttribute('data-cv-audio')?'block':'none';el.style.width=w+'px';el.style.height=h+'px';el.style.opacity=String(o);el.style.transform='translate('+x+'px,'+y+'px) rotate('+r+'deg) scale('+s+')';
    const m=mediaSlots.get(el);
    if(m&&m.getAttribute('src'))syncMedia(m,t,playing&&show,gain);
   }
 }
 let last=null;function refresh(){if(last)draw(...last);drawHighlight()}
 function attach(msg){const [, , indices, mime, bytes, role]=msg;
   if(!Array.isArray(indices)||indices.length>512||!(bytes instanceof ArrayBuffer)||bytes.byteLength>16777216||used+bytes.byteLength>33554432||!['font','media'].includes(role))return;
   if(!/^(?:image\/(?:jpeg|png|webp|svg\+xml)|audio\/(?:wav|mpeg|mp4|webm|ogg)|video\/(?:mp4|webm)|font\/woff2?)$/.test(mime))return;
   const targets=indices.map(i=>Number.isInteger(i)&&slots.get(i)).filter(Boolean);if(!targets.length)return;
   if((role==='font')!==mime.startsWith('font/'))return;
   const key=role+':'+indices.join(',');if(installed.has(key))return;installed.add(key);used+=bytes.byteLength;
   if(role==='font'){
     const face=new FontFace('cvFont'+fonts.size,bytes); fonts.add(face); face.load().then(f=>{if(retired)return;document.fonts.add(f);for(const el of targets){el.style.fontFamily=f.family;el.removeAttribute('data-cv-font')}drawHighlight()}).catch(()=>{}); return;
   }
   const url=URL.createObjectURL(new Blob([bytes],{type:mime}));urls.add(url);
   for(const el of targets){const m=el.querySelector('[data-cv-media]'),fallback=el.querySelector('[data-cv-fallback]');if(!m||!fallback)continue;
     const status=fallback.querySelector('[data-cv-status]'),unavailable=status.textContent;
     const failed=()=>{status.textContent=unavailable;fallback.hidden=false};
     if(m instanceof HTMLImageElement){m.onload=()=>{if(m.naturalWidth*m.naturalHeight<=16777216)fallback.hidden=true;else m.removeAttribute('src')}}
     else if(m instanceof HTMLMediaElement){
       const video=m instanceof HTMLVideoElement;
       if(last)m.volume=last[2];
       if(video)status.textContent='Loading video…';
       m.onloadedmetadata=()=>{
         if(video&&m.videoWidth*m.videoHeight>16777216){m.removeAttribute('src');m.load();failed();return}
         if(!video)fallback.hidden=true;
         refresh();
       };
       if(video)m.onloadeddata=()=>{if(!m.error&&m.hasAttribute('src'))fallback.hidden=true};
       m.preload=video?'auto':'metadata';
     }
     else continue;
     m.onerror=failed;m.src=url;
   }
 }
 function pick(target,kind){
   const layer=target instanceof Element&&target.closest('[data-cv-l]');if(!layer||!stage.contains(layer))return;
   const el=target.closest('[data-cv-e]');port.postMessage([token,kind,Number(layer.dataset.cvL),el&&layer.contains(el)?Number(el.dataset.cvE):-1]);
 }
 const textSlots=new Map(Array.from(stage.querySelectorAll('[data-cv-text]'),el=>[Number(el.dataset.cvText),el]));
 let edit=null;
 function closeText(index){
   if(edit?.index!==index)return;
   const {el,initial}=edit;edit=null;
   el.removeAttribute('contenteditable');el.removeAttribute('role');el.removeAttribute('aria-label');
   if(el.childElementCount||el.textContent!==initial)el.textContent=initial;
 }
 function openText(index){
   const el=textSlots.get(index),layer=slots.get(index);
   if(edit||!(el instanceof HTMLElement)||!layer?.contains(el)||layer.style.display!=='block'){
     port.postMessage([token,'text-unavailable',index]);return;
   }
   edit={index,el,initial:el.textContent};
   el.setAttribute('contenteditable','plaintext-only');el.setAttribute('role','textbox');el.setAttribute('aria-label','Edit title on stage');
   el.focus({preventScroll:true});
   const range=document.createRange();range.selectNodeContents(el);range.collapse(false);
   const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
 }
 function sendText(kind){
   if(!edit)return;
   const {el,index}=edit;
   if(kind==='text-cancel'){port.postMessage([token,kind,index]);return}
   const text=el.childElementCount ? el.innerText : el.textContent;
   if(text.length<=262144)port.postMessage([token,kind,index,text]);
   else {el.textContent=edit.initial;port.postMessage([token,'text-overflow',index])}
 }
 function textEvents(){
   stage.addEventListener('input',e=>{if(e.target===edit?.el)sendText('text-input')});
   stage.addEventListener('focusout',e=>{if(e.target===edit?.el)sendText('text-commit')});
   // Moving focus out of the opaque iframe does not always blur its active element.
   addEventListener('blur',()=>sendText('text-commit'));
   stage.addEventListener('keydown',e=>{
     if(e.target!==edit?.el||e.isComposing||!['Enter','Escape'].includes(e.key))return;
     e.preventDefault();e.stopPropagation();sendText(e.key==='Escape'?'text-cancel':'text-commit');
   });
   stage.addEventListener('click',e=>{if(!edit?.el.contains(e.target))pick(e.target,'select')});
   stage.addEventListener('dblclick',e=>{if(!edit?.el.contains(e.target))pick(e.target,'text')});
 }
 function bind(event){if(event.source!==parent||!Array.isArray(event.data)||event.data.length!==2||event.data[0]!=='canvas-bind-v1'||event.data[1]!==token||event.ports.length!==1||port||retired)return;
   removeEventListener('message',bind);port=event.ports[0];
   port.onmessage=e=>{const m=e.data;if(!Array.isArray(m)||m[0]!==token)return;
     if(m[1]==='seek'&&m.length===5&&typeof m[3]==='boolean'&&Number.isFinite(m[4])&&m[4]>=0&&m[4]<=1&&m[2] instanceof Float64Array&&m[2].length===Number(config.layers)*9){last=[m[2],m[3],m[4]];refresh()}
     else if(m[1]==='asset'&&m.length===6)attach(m);
     else if(design&&m[1]==='highlight'&&m.length===4)highlight(m[2],m[3]);
     else if(design&&m[1]==='pick'&&m.length===5&&['select','text'].includes(m[2])&&[m[3],m[4]].every(n=>Number.isFinite(n)&&n>=0&&n<1))
       pick(document.elementFromPoint(m[3]*innerWidth,m[4]*innerHeight),m[2]);
     else if(design&&m.length===3&&Number.isInteger(m[2])){
       if(m[1]==='text-open')openText(m[2]);else if(m[1]==='text-close')closeText(m[2]);
     }
   };
   if(design)textEvents();
   // Keyboard events do not bubble out of an iframe. Forward only the playback intent, never typed text.
   if(config.playbackShortcut!==undefined)addEventListener('keydown',e=>{
     if(edit||e.key!==' '||e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
     e.preventDefault();if(!e.repeat)port.postMessage([token,'toggle-playback']);
   });
   port.postMessage([token,'ready']);
 }
 addEventListener('message',bind);
})()`