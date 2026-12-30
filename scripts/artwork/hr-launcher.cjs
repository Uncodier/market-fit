'use strict'

// Glass thicknesses and optical density are in the same studio units.
const {glass,metal,matte,pose,slab,ball,bust,disc,ring,edge,scene,plate}=require('./crystal-studio.cjs')
const champagne=metal('#f6c7a3'), silver=metal('#cad9ee'), brass=metal('#ca834a')
const ink=metal('#255375'), ivory=matte('#fffaf0')
const blue=glass('#4478b7',.85), jade=glass('#23ad9a',.46), smoke=glass('#cbe5f1',.6)
const amber=glass('#ff8b49',.77), violet=glass('#8861db',.81)
const bar=(x,y,z,w,h,m)=>plate(x,y,z,w,h,.025,m,h*.43,.009)
const check=(x,y,z,s,m)=>[
  edge([x-.49*s,y,z],[x-.14*s,y-.34*s,z],s*.093,m),
  edge([x-.14*s,y-.34*s,z],[x+.5*s,y+.36*s,z],s*.093,m),
]
const portrait=(x,y,z,r,m)=>bust([x,y,z],r,m)

// A convex lens suspended in a turned brass bezel with a crystal grip.
const recruitment=scene('#eae7e5',[.255,-.255,3.67],[
  ...portrait(0,0,-.46,.79,glass('#0140b3',.33)),
  ball([0,0,0],[1.02,1.02,.135],glass('#74d6fb',.42,.09)),
  ring([0,0,0],1.039,.081,champagne),
  ring([0,0,.047],.994,.017,silver),
  ring([0,0,-.045],1.062,.023,brass),
  ...pose([
    disc([0,0,1.2],.091,.31,.014,brass),
    disc([0,0,1.36],.175,.2,.024,champagne),
    disc([0,0,1.82],.171,.73,.043,glass('#1a49ab',.28)),
    disc([0,0,2.22],.177,.11,.04,champagne),
    ...[1.27,1.41,1.49,2.14].map(z=>ring([0,0,z],.169,.012,brass)),
  ],[0,90,-45]),
])

// A fitted case with a translucent shell, central seam and paired latches.
const hrJobs=scene('#e0ebe6',[0,.15,3.93],[
  plate(0,0,0,2.88,1.94,.73,glass('#ffa133',.74),.27,.16),
  ...[-1,1].flatMap(side=>[
    plate(.47*side,1.02,0,.24,.135,.29,brass,.05),
    plate(.47*side,1.19,0,.119,.37,.162,champagne,.054),
    plate(.84*side,.18,.417,.36,.49,.091,champagne,.082,.04),
    plate(.84*side,.136,.476,.214,.24,.045,brass,.043,.015),
    plate(1.192*side,.16,.374,.356,.043,.031,brass,.012,.01),
  ]),
  plate(0,.16,.394,1.61,.034,.031,brass,.012,.01),
  plate(0,1.374,0,1.06,.162,.19,brass,.078,.064),
  plate(0,1.38,0,.805,.194,.219,glass('#af3a17',.159),.085,.076),
])

// A fine spring clip, bevelled glass writing surface and a single ivory sheet.
const hrApplications=scene('#e5e4ef',[0,.075,3.86],[
  plate(0,0,0,2.095,2.72,.29,glass('#00b9ae',.32),.2,.088),
  plate(0,-.02,.205,1.72,2.32,.09,ivory,.12,.044),
  ring([0,1.326,.22],.175,.05,champagne),
  plate(0,1.133,.258,1.11,.267,.085,champagne,.06,.03),
  plate(0,1.015,.32,1.18,.066,.067,brass,.03),
  ...portrait(-.47,.53,.371,.37,glass('#018978',.2)),
  bar(.342,.58,.26,.682,.085,ink),bar(.24,.36,.26,.478,.062,ink),
  ...[-.058,-.438,-.818].flatMap((y,i)=>[
    ...check(-.536,y,.277,.36,matte('#168a83')),
    bar(.234-i*.085,y,.26,.939-i*.17,.072,ink),
  ]),
])

// Candidates and the hiring report retain their original crystal portraits.
const crystalPortrait=(x,y,z,r,m)=>[
  ball([x,y+.42*r,z],[.355*r,.395*r,.32*r],m),
  ball([x,y-.37*r,z],[.64*r,.40*r,.39*r],m),
]
const hrCandidates={background:'#fff1db',frame:[0,-.024,3.66],shapes:pose([
  ...[-1,1].flatMap(s=>pose([
    plate(0,0,0,1.56,2.098,.176,s<0?jade:amber,.175,.047),
    ...crystalPortrait(s*.234,.235,.26,.61,s<0?jade:amber),
  ],[0,-s*9,-s*17],[s*.746,.093,-.604])),
  plate(0,-.154,.135,1.894,2.474,.198,glass('#c1bafb',.431),.212,.067),
  ...crystalPortrait(0,.036,.624,1.048,violet),
  bar(0,-1.021,.258,.915,.068,champagne),
],[4,-9,0])}

const hrInterviews=scene('#e1e9ef',[0,.106,3.53],[
  plate(0,0,0,2.485,2.335,.38,smoke,.215,.082),
  plate(0,.826,.221,2.497,.67,.231,glass('#ff5344',.196),.148,.066),
  ...[-.728,.728].flatMap(x=>[
    disc([x,.946,.34],.139,.039,.015,brass),
    plate(x,1.168,.455,.158,.584,.17,champagne,.078,.07),
  ]),
  slab([0,-.217,.342],[1.824,.923,.222],.31,.064,glass('#135ce8',.219),true),
  ...[-.439,0,.439].map(x=>ball([x,-.215,.477],[.101,.101,.072],ivory)),
])

const hrOffers=scene('#efe4e8',[0,0,3.87],[
  plate(0,-.42,-.145,2.8,1.646,.134,blue,.097,.042),
  ...pose([
    plate(0,0,0,2.173,1.68,.034,ivory,.03,.012),
    bar(-.43,.50,.024,.85,.096,ink),
    ...[.249,.084,-.081].map(y=>bar(-.02,y,.024,1.659,.044,brass)),
  ],[0,0,0],[0,.451,.018]),
  plate(0,-.454,.17,2.799,1.599,.232,glass('#237fee',.241),.153,.082),
  ...[-1,1].flatMap(s=>[
    edge([1.329*s,.279,.288],[0,-.548,.288],.026,silver),
    edge([1.309*s,-1.169,.286],[0,-.41,.286],.017,silver),
  ]),
  disc([0,-.505,.366],.463,.12,.032,champagne),
  disc([0,-.505,.456],.399,.11,.05,glass('#fc902e',.087)),
  ring([0,-.505,.512],.378,.024,brass),
  ...check(0,-.496,.537,.465,ivory),
])

const payroll=scene('#efe6e6',[0,.04,3.84],[
  plate(0,-.36,-.14,2.82,1.61,.17,matte('#14856d'),.16,.08),
  plate(0,.801,0,2.13,.88,.09,ivory,.11,.04),
  bar(-.47,.97,.056,.74,.11,matte('#197c6a')),
  ...[.73,.54].flatMap(y=>[
    bar(-.445,y,.056,.79,.067,matte('#77a995')),
    bar(.62,y,.056,.43,.067,matte('#77a995')),
  ]),
  plate(0,-.36,.26,2.82,1.61,.38,glass('#0fde9e',.44),.18,.11),
  ...[-1,1].flatMap(s=>[
    edge([1.31*s,.35,.449],[0,-.44,.449],.036,matte('#83eac0')),
    edge([1.31*s,-1.05,.449],[0,-.34,.449],.024,matte('#088565')),
  ]),
  disc([0,-.37,.51],.509,.131,.056,metal('#ecac46')),
  disc([0,-.37,.59],.42,.069,.032,matte('#e9a338')),
  ring([0,-.37,.635],.399,.024,champagne),
  ...pose([plate(0,0,0,.313,.313,.068,metal('#ffdc81'),.047)], [0,0,45],[0,-.37,.656]),
])

// One continuous stroke under a fountain pen. Only the pen is diagonal;
// the paper, heading and inset lines share the same horizontal axis.
const signature=[[-.77,-.64],[-.46,-.38],[-.57,-.69],[-.31,-.53],[-.23,-.64],[.07,-.58]]
const contracts=scene('#e6e2ee',[.085,0,3.72],[
  plate(0,0,-.11,2.12,2.78,.23,glass('#78549e',.32),.19,.085),
  plate(0,0,.044,1.96,2.62,.112,ivory,.115,.048),
  bar(0,.91,.11,.84,.122,metal('#8a598e')),
  ...[.55,.295,.04].map((y,i)=>bar(-i*.036,y,.11,1.49-i*.072,.068,matte('#a78eb1'))),
  ...signature.slice(1).map(([x,y],i)=>edge([...signature[i],.124],[x,y,.124],.026,matte('#66316f'))),
  ...pose([
    plate(0,0,0,.334,1.67,.318,glass('#681474',.173),.153,.148),
    ...[-.62,.49,.585].map(y=>plate(0,y,0,.344,.066,.329,champagne,.03)),
    plate(0,-.81,0,.277,.26,.243,brass,.08,.069),
    ...[-1,1].map(s=>edge([s*.094,-.884,0],[0,-1.171,0],.048,metal('#ffc661'))),
    edge([0,-1.08,.04],[0,-1.186,.04],.016,ink),
    edge([0,.689,.171],[0,.29,.171],.032,champagne),
  ],[0,0,-36],[.72,-.19,.316]),
])

const attendance=scene('#efe8e3',[0,.035,3.54],[
  plate(0,-.142,0,2.71,1.929,.39,glass('#08bcae',.36),.26,.128),
  plate(-.598,-.155,.271,1.085,1.216,.118,glass('#047775',.194),.14,.051),
  ...portrait(-.598,-.155,.561,.609,ivory),
  ...check(.59,-.166,.28,.88,ivory),
  plate(0,.643,.204,.795,.13,.068,matte('#127975'),.06),
  plate(0,.911,.295,.387,.647,.16,champagne,.093,.06),
  plate(0,1.169,.362,.488,.161,.134,brass,.079,.052),
])

const reportRecruitment={background:'#eef5cf',frame:[0,.03,3.38],shapes:pose([
  plate(0,-1.15,0,2.95,.17,.86,champagne,.08,.04),
  ...[jade,blue,violet].flatMap((material,i)=>{
    const x=(i-1)*.93,h=.65+i*.48
    return [plate(x,-1.07+h/2,0,.76,h,.65,material,.1,.06),
      ...crystalPortrait(x,h-.62,0,.56,material)]
  }),
],[12,-19,3])}

const frontalHiring={recruitment,hrJobs,hrApplications,hrInterviews,hrOffers}
const hiring={...frontalHiring,hrCandidates}
const launcher={payroll,...frontalHiring,contracts,attendance}
module.exports={launcher,hiring,reportRecruitment}