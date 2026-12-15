'use strict'

const { box, ellipsoid, cylinder, rod, group } = require('./studio-shapes.cjs')

const brass = '#C49A62'
const ivory = '#FFF2D7'
const ink = '#263E42'
const teal = '#158C89'
const rad = Math.PI / 180

// The front of the mounting surface is z. The movement, bezel and hands
// are kept in the same local coordinates for each size of clock.
function dial(x, y, z, r, bezel, face, hands, indices = 12) {
  const point = (angle, length, depth) => [
    x + Math.sin(angle * rad) * length * r,
    y + Math.cos(angle * rad) * length * r,
    z + depth * r,
  ]
  const shapes = [
    cylinder([x, y, z], r, r * .24, r * .065, bezel, .72, .22),
    cylinder(point(0, 0, .118), r * .89, r * .035, r * .012, face, .16, .33),
  ]
  for (let i = 0; i < indices; i++) {
    const angle = 360 * i / indices
    const major = angle % 90 === 0
    shapes.push(rod(point(angle, major ? .65 : .74, .15), point(angle, .80, .15),
      r * (major ? .036 : .022), hands, .28, .35))
  }
  shapes.push(
    rod(point(0, 0, .19), point(-54, .44, .19), r * .053, hands, .28),
    rod(point(0, 0, .22), point(52, .66, .22), r * .036, hands, .28),
    ellipsoid(point(0, 0, .25), [r * .084, r * .084, r * .046], brass, .75),
  )
  return shapes
}

function punchClock() {
  return [
    box([0, -.98, 0], [1.98, .19, 1.01], .085, '#185753', .4),
    box([0, -.12, 0], [1.90, 1.77, .95], .19, '#06cdbc', .46, .24),
    box([0, .762, -.11], [1.41, .065, .31], .028, '#18726C', .55),
    box([0, .795, -.11], [1.21, .016, .15], .007, '#20413E'),
    ...group([
      box([0, .30, 0], [1.05, .78, .060], .026, ivory, .02, .69),
      ...[.29, .46, .56].map((h, i) =>
        box([0, h, .032], [.83, i === 2 ? .036 : .015, .007], .003, '#B69173', .02, .67)),
      box([-.20, .33, .032], [.016, .41, .007], .003, '#B69173', .02, .67),
    ], [-5, 0, -3], [0, .76, -.11]),
    ...dial(0, .04, .48, .60, brass, ivory, ink),
    ...[-.68, -.78].map(y => rod([-.49, y, .474], [.49, y, .474], .023, '#218C84', .46)),
  ]
}

function employeeBadge() {
  // One clipped enamel staff credential. A portrait and a raised check remain
  // readable in the sidebar without relying on tiny lettering or clock hands.
  return group([
    box([0, -.12, 0], [2.38, 1.77, .27], .13, '#079d93', .43, .24),
    box([0, -.12, .115], [2.30, 1.69, .16], .078, '#12c0ac', .32, .27),
    box([-.46, -.10, .207], [1.04, 1.15, .075], .036, '#128c85', .40, .28),
    ellipsoid([-.46, .12, .254], [.224, .247, .15], ivory, .14, .25),
    ellipsoid([-.46, -.352, .252], [.384, .203, .135], ivory, .14, .27),
    rod([.20, -.10, .236], [.42, -.32, .236], .095, ivory, .18, .22),
    rod([.42, -.32, .236], [.88, .20, .236], .095, ivory, .18, .22),
    box([0, .692, .199], [.62, .11, .052], .024, '#146963', .27),
    box([0, .88, .146], [.32, .49, .16], .076, '#cfac78', .68, .23),
    rod([-.17, 1.10, .14], [.17, 1.10, .14], .081, '#efc989', .73, .20),
  ], [0, -7, -7])
}

function wristwatch() {
  const band = []
  // Sweep the strap around an empty wrist, leaving a gap for the case.
  const arcPoint = a => [0, 1.29 * Math.sin(a * rad), .56 * Math.cos(a * rad) - .35]
  for (let a = 33; a < 327; a += 14) {
    const p = arcPoint(a), q = arcPoint(a + 14)
    const dy = q[1] - p[1], dz = q[2] - p[2]
    band.push(...group([
      box([0, 0, 0], [.68, Math.hypot(dy, dz) + .07, .16], .065, '#215bd8', .08, .42),
    ], [Math.atan2(dz, dy) / rad, 0, 0], [0, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]))
  }
  for (const y of [-.63, .63]) {
    for (const x of [-.35, .35]) {
      band.push(box([x, y, .13], [.15, .32, .21], .07, '#315298', .68))
    }
  }
  return group([
    ...band,
    cylinder([0, 0, .20], .75, .29, .089, '#254186', .65),
    ...dial(0, 0, .36, .715, '#A2B7C8', '#104ab9', '#FFF0CE'),
    ...group([cylinder([0, 0, 0], .14, .17, .032, '#9CADBF', .8)], [0, 90, 0], [.77, 0, .23]),
  ], [0, -8, -19])
}

function pencil() {
  // Build along +Z from point to eraser, then lay the pencil across the sheet.
  const sections = []
  const coneLength = .42, radius = .133
  for (let i = 0; i < 18; i++) {
    const step = coneLength / 18
    sections.push(cylinder([0, 0, step * (i + .5)], radius * (i + 1) / 18,
      step + .002, .003, i < 5 ? '#444044' : '#E8B87C', .02, .53))
  }
  sections.push(
    cylinder([0, 0, 1.29], radius, 1.74, .012, '#F19B23', .23, .23),
    cylinder([0, 0, 2.25], .14, .20, .018, '#CFB389', .78),
    cylinder([0, 0, 2.42], .131, .19, .039, '#C96853', .02, .56),
  )
  return group(group(sections, [-84, 0, 0]), [0, 0, -34], [-.46, -.91, .119])
}

function correctionCard() {
  const rule = '#B8A887'
  return [
    box([0, 0, -.055], [1.74, 2.14, .12], .055, '#BB8552', .08, .52),
    box([0, .013, .051], [1.65, 2.07, .10], .046, ivory, .02, .71),
    box([0, .76, .103], [1.36, .10, .009], .004, '#DBAE69', .02, .62),
    ...[.53, .20, -.13, -.46, -.79].map(y =>
      box([0, y, .103], [1.36, .021, .009], .004, rule, .02, .68)),
    ...[-.27, .29].map(x =>
      box([x, -.13, .104], [.019, 1.33, .009], .004, rule, .02, .68)),
    ...pencil(),
  ]
}

function flipCalendar() {
  const panel = [
    box([0, 0, 0], [2.23, 1.64, .19], .09, teal, .38),
    // Left-hand leaves turn over the spine; the movement stays fixed on the right.
    box([-.45, -.03, .135], [1.01, 1.27, .12], .052, '#D5C6A5', .02, .63),
    box([-.45, -.003, .207], [1.03, 1.28, .055], .025, ivory, .02, .66),
    ...[.36, .05, -.26].flatMap((y, i) => [
      box([-.77, y, .236], [.105, .11, .011], .005, '#DFAD69', .04, .58),
      box([-.41, y, .236], [i === 1 ? .29 : .42, .048, .011], .005, '#80A9A0', .04, .58),
    ]),
    ...dial(.56, -.06, .10, .421, '#376D68', '#E8F2DF', ink, 4),
  ]
  for (const x of [-.75, -.17]) {
    // Bent binding wire travels through the leaf and over the top edge.
    const path = [[.51, .22], [.55, .28], [.76, .28], [.87, .20], [.89, .01], [.82, -.10], [.67, -.11]]
    path.slice(1).forEach(([y, z], i) => panel.push(
      rod([x, ...path[i]], [x, y, z], .043, brass, .78)))
  }
  return [
    box([0, -.82, -.02], [2.32, .15, 1.04], .069, '#196C66', .42),
    ...group([box([0, 0, 0], [2.14, 1.64, .13], .061, '#227974', .34)], [16, 0, 0], [0, -.01, -.26]),
    ...group(panel, [-16, 0, 0], [0, -.01, .20]),
  ]
}

module.exports = {
  attendance: { background: '#ffc9a8', shapes: employeeBadge() },
  attendanceSettings: { background: '#ffc9a8', shapes: punchClock() },
  personalClock: { background: '#ffdf95', shapes: wristwatch() },
  attendanceCorrections: { background: '#aeeacc', shapes: correctionCard() },
  attendanceOpenShifts: { background: '#d3baf4', shapes: flipCalendar() },
}