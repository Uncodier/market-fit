'use strict'

// Glass thicknesses and optical density are in the same studio units.
const {glass,metal,matte,pose,slab,ball,disc,ring,edge}=require('./crystal-studio.cjs')
const champagne=metal('#f6c7a3'), silver=metal('#cad9ee'), brass=metal('#ca834a')
const ink=metal('#255375'), ivory=matte('#fffaf0')
const blue=glass('#4478b7',.85), jade=glass('#23ad9a',.46), smoke=glass('#cbe5f1',.6)
const amber=glass('#ff8b49',.77), violet=glass('#8861db',.81)
const scene=(background,frame,angles,objects)=>({background,frame,shapes:pose(objects,angles)})
const plate=(x,y,z,w,h,d,m,r=.09,b=.025)=>slab([x,y,z],[w,h,d],r,b,m)
const bar=(x,y,z,w,h,m)=>plate(x,y,z,w,h,.025,m,h*.43,.009)
const check=(x,y,z,s,m)=>[
  edge([x-.49*s,y,z],[x-.14*s,y-.34*s,z],s*.093,m),
  edge([x-.14*s,y-.34*s,z],[x+.5*s,y+.36*s,z],s*.093,m),
]
const portrait=(x,y,z,r,m)=>[
  ball([x,y+.42*r,z],[.355*r,.395*r,.32*r],m),
  ball([x,y-.37*r,z],[.64*r,.40*r,.39*r],m),
]

// A convex lens suspended in a turned brass bezel with a crystal grip.
const recruitment=scene('#f7e8d9',[.26,-.36,3.28],[6,-16,-4],[
  ...portrait(-.095,-.064,-.46,.793,blue),
  ball([0,0,0],[1.02,1.02,.135],glass('#95dcfb',.415)),
  ring([0,0,0],1.039,.081,champagne),
  ring([0,0,.047],.994,.017,silver),
  ring([0,0,-.045],1.062,.023,brass),
  ...pose([
    disc([0,0,1.2],.091,.31,.014,brass),
    disc([0,0,1.36],.175,.2,.024,champagne),
    disc([0,0,1.82],.171,.73,.043,glass('#1a49ab',.28)),
    disc([0,0,2.22],.177,.11,.04,champagne),
    ...[1.27,1.41,1.49,2.14].map(z=>ring([0,0,z],.169,.012,brass)),
  ],[46,90,0]),
])

// A fitted case: amber crystal shell, central metal seam, hinges and locks.
const hrJobs=scene('#d1eee7',[0,.19,3.43],[13,-24,4],[
  plate(0,0,0,2.88,1.94,.73,glass('#ff8132',.79),.24,.16),
  plate(0,0,-.02,2.895,1.955,.068,champagne,.215,.016),
  ...[-1,1].flatMap(side=>[
    plate(.47*side,1.02,0,.24,.135,.29,brass,.05),
    plate(.47*side,1.19,0,.119,.37,.162,champagne,.054),
    plate(.84*side,0,.362,.156,1.87,.074,glass('#8d2712',.083),.058,.029),
    plate(.84*side,.18,.417,.344,.45,.091,champagne,.061,.031),
    plate(.84*side,.136,.476,.224,.24,.045,brass,.043,.015),
    plate(.84*side,.106,.505,.159,.131,.035,ink,.032,.016),
    plate(1.117*side,.16,.374,.448,.032,.031,brass,.012,.01),
    ...[-1,1].map(end=>disc([.84*side,end*.801,.41],.037,.021,.01,champagne)),
  ]),
  plate(0,.16,.394,1.61,.034,.031,brass,.012,.01),
  plate(0,1.374,0,1.06,.162,.19,brass,.078,.064),
  plate(0,1.38,0,.805,.194,.219,glass('#af3a17',.159),.085,.076),
  plate(0,.165,.418,.4,.24,.092,champagne,.051,.025),
  disc([0,.158,.475],.065,.024,.01,ink),
])

// A fine spring clip, bevelled glass writing surface and a real paper stack.
const hrApplications=scene('#e1dafa',[0,.019,3.36],[10,-17,-9],[
  plate(0,0,0,2.095,2.72,.29,jade,.16,.088),
  ...pose([plate(0,0,.175,1.73,2.32,.032,matte('#ddd6bd'),.026,.006)],[0,0,4]),
  plate(0,-.02,.205,1.72,2.32,.021,ivory,.018,.005),
  ring([0,1.326,.22],.175,.05,champagne),
  plate(0,1.133,.258,1.11,.267,.085,champagne,.06,.03),
  plate(0,1.015,.32,1.18,.066,.067,brass,.03),
  ...portrait(-.426,.482,.294,.383,glass('#088573',.26)),
  bar(.342,.58,.223,.682,.077,ink),bar(.24,.36,.223,.478,.048,ink),
  ...[.015,-.385,-.785].flatMap((y,i)=>[
    ...check(-.536,y,.24,.335,metal('#148f84')),
    bar(.234-i*.042,y+.06,.225,.939-i*.084,.046,ink),
    bar(.075,y-.058,.225,.62,.029,silver),
  ]),
])

const hrCandidates=scene('#fff1db',[0,-.024,3.66],[4,-9,0],[
  ...[-1,1].flatMap(s=>pose([
    plate(0,0,0,1.56,2.098,.176,s<0?jade:amber,.175,.047),
    ...portrait(s*.234,.235,.26,.61,s<0?jade:amber),
  ],[0,-s*9,-s*17],[s*.746,.093,-.604])),
  plate(0,-.154,.135,1.894,2.474,.198,glass('#c1bafb',.431),.212,.067),
  ...portrait(0,.036,.624,1.048,violet),
  bar(0,-1.021,.258,.915,.068,champagne),
])

const hrInterviews=scene('#dceafa',[0,.146,3.145],[11,-19,-6],[
  plate(0,0,0,2.485,2.335,.38,smoke,.215,.082),
  plate(0,.826,.221,2.497,.67,.231,glass('#ff241f',.151),.148,.066),
  ...[-.728,.728].flatMap(x=>[
    disc([x,.946,.34],.139,.039,.015,brass),
    ...pose([ring([0,0,0],.329,.073,champagne)],[0,90,0],[x,1.168,.072]),
  ]),
  slab([0,-.217,.342],[1.824,.923,.222],.31,.064,glass('#135ce8',.219),true),
  ...[-.439,0,.439].map(x=>ball([x,-.215,.477],[.101,.101,.072],ivory)),
])

const hrOffers=scene('#fae2e8',[.075,.019,3.452],[12,-16,7],[
  plate(0,-.42,-.145,2.8,1.646,.134,blue,.097,.042),
  ...pose([
    plate(0,0,0,2.173,1.68,.034,ivory,.03,.012),
    bar(-.43,.50,.024,.85,.096,ink),
    ...[.249,.084,-.081].map(y=>bar(-.02,y,.024,1.659,.044,brass)),
  ],[0,0,5],[0,.451,.018]),
  plate(0,-.454,.17,2.799,1.599,.232,glass('#216eee',.241),.103,.052),
  ...[-1,1].flatMap(s=>[
    edge([1.329*s,.279,.288],[0,-.548,.288],.026,silver),
    edge([1.309*s,-1.169,.286],[0,-.41,.286],.017,silver),
  ]),
  disc([0,-.505,.366],.463,.12,.032,champagne),
  disc([0,-.505,.456],.399,.11,.05,glass('#fc902e',.087)),
  ring([0,-.505,.512],.378,.024,brass),
  ...check(0,-.496,.537,.465,ivory),
])

const reportRecruitment=scene('#eef5cf',[0,.03,3.38],[12,-19,3],[
  plate(0,-1.15,0,2.95,.17,.86,champagne,.08,.04),
  ...[jade,blue,violet].flatMap((material,i)=>{
    const x=(i-1)*.93,h=.65+i*.48
    return [plate(x,-1.07+h/2,0,.76,h,.65,material,.1,.06),
      ...portrait(x,h-.62,0,.56,material)]
  }),
])

module.exports={recruitment,hrJobs,hrApplications,hrCandidates,hrInterviews,hrOffers,reportRecruitment}