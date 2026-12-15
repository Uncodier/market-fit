// Static code in the nonce-bound frame runtime. No authored script or URL is interpolated.
export const frameMediaPlayback = String.raw`
 const players = new WeakMap();
 function seekMedia(m,target){
   if(Math.abs(m.currentTime-target)>.001){try{m.currentTime=target}catch{}}
 }
 function startMedia(m,state){
   state.pending=true;
   const requestedAudible=!m.muted;
   m.play().then(()=>{
     if(players.get(m)===state)state.pending=false;
   }).catch(error=>{
     if(retired||players.get(m)!==state)return; // An older play promise must not restart a paused/looped clip.
     state.pending=false;
     if(error.name==='NotAllowedError' && m instanceof HTMLVideoElement && requestedAudible && !state.silent){
       state.silent=true;m.muted=true;startMedia(m,state);
     }else{
       state.blocked=true;m.muted=true;
     }
   });
 }
 function syncMedia(m,time,playing,gain){
   if(m.volume!==gain)m.volume=gain;
   const target=Math.min(Math.max(0,time),Number.isFinite(m.duration)?m.duration:Infinity);
   if(!playing || m.error || target>=m.duration){
     players.delete(m);
     if(!m.paused)m.pause();
     if(!m.muted)m.muted=true;
     if(m.readyState>=1&&!m.error)seekMedia(m,target);
     return;
   }
   if(m.readyState<1)return;

   let state=players.get(m);
   const now=performance.now();
   if(!state || target<state.target){
     // Clip entry, resume, or composition loop. All use the current source-local offset.
     state={target,pending:false,blocked:false,silent:false,nextCorrection:now+1000};
     players.set(m,state);seekMedia(m,target);
   }else if(!state.blocked && !state.pending && !m.paused && !m.seeking && m.readyState>=3 &&
     now>=state.nextCorrection && Math.abs(m.currentTime-target)>.3){
     // The decoder owns the continuous clock. Correct real drift, not a pending seek or a slow start.
     seekMedia(m,target);state.nextCorrection=now+1000;
   }
   state.target=target;
   if(state.blocked)return;
   const muted=state.silent||gain===0;
   if(m.muted!==muted)m.muted=muted;
   if(m.paused&&!m.ended&&!state.pending)startMedia(m,state);
 }
`