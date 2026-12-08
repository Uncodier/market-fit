const { box, ellipsoid, cylinder, rod, group } = require('./studio-shapes.cjs')

// Shoulder-to-shoulder coworkers, with a small enamel name tag on each uniform.
function teammate(x, z, jacket, face) {
  return group([
    ellipsoid([0, -.33, 0], [.54, .44, .30], jacket, .08, .72),
    ellipsoid([0, .42, 0], [.33, .37, .30], face, .03, .74),
    box([.18, -.25, .28], [.17, .11, .046], .019, '#fff5df', .20, .28),
  ], [0, 0, 0], [x, 0, z])
}

const organizationChart = {
  background: '#f2eee5',
  shapes: group([
    ...teammate(-.78, 0, '#087e79', '#bd805b'),
    ...teammate(0, .34, '#183458', '#dfab82'),
    ...teammate(.78, 0, '#bc512f', '#87583e'),
  ], [0, 24, 0]),
}

// A personal profile card, without the clip or checkmark of the attendance badge.
const employee = {
  background: '#ffdec9',
  shapes: group([
    box([0, 0, 0], [2.62, 1.72, .34], .15, '#17468a', .35, .27),
    box([0, 0, .155], [2.56, 1.66, .17], .12, '#377de1', .22, .28),
    box([-.59, 0, .24], [1.03, 1.19, .10], .046, '#173f85', .20, .31),
    ellipsoid([-.59, .20, .309], [.201, .224, .11], '#fff3df', .10, .31),
    ellipsoid([-.59, -.227, .309], [.359, .18, .115], '#fff3df', .10, .31),
    box([.595, .24, .247], [.87, .158, .082], .035, '#fff3df', .11, .33),
    box([.48, -.075, .247], [.64, .101, .067], .026, '#accbff', .13, .36),
    box([.42, -.315, .247], [.52, .101, .067], .026, '#accbff', .13, .36),
  ], [-4, -8, 8]),
}

// Two pressed panels meet at a slight dihedral. Their folded hems converge at
// the metal seal rather than treating the coin as a separate floating prop.
function envelopeWing(side) {
  const x = side * .70
  return group([
    box([0, 0, 0], [1.43, 1.43, .14], .064, side < 0 ? '#0aa572' : '#08b780', .1, .43),
    rod([x * .91, .64, .065], [-x, -.16, .08], .03, '#57b48b', .13, .38),
    rod([x * .92, -.64, .065], [-x * .54, -.06, .07], .018, '#116847', .1, .47),
  ], [0, side * 8, 0], [x, -.46, .22])
}

const payroll = {
  background: '#ffbdca',
  shapes: [
    box([0, -.43, -.14], [2.82, 1.51, .23], .105, '#096448', .1, .41),
    ...group([
      box([0, 0, 0], [2.16, 1.45, .092], .042, '#fff2d7', .02, .7),
      box([-.49, .48, .052], [.71, .10, .025], .01, '#277f66', .07, .51),
      ...[.24, .07].flatMap((y, i) => [
        box([-.43, y, .05], [.83 - i * .14, .047, .019], .009, '#8cae9e', .03, .56),
        box([.63, y, .05], [.37, .047, .019], .009, '#8cae9e', .03, .56),
      ]),
    ], [-7, 0, 5], [.01, .53, .024]),
    ...envelopeWing(-1), ...envelopeWing(1),
    cylinder([0, -.55, .377], .357, .161, .04, '#bc8036', .72, .24),
    cylinder([0, -.55, .449], .338, .081, .028, '#f7c467', .68, .21),
    cylinder([0, -.55, .488], .269, .025, .011, '#d79b42', .58, .30),
    ...group([box([0, 0, 0], [.208, .208, .043], .02, '#ffda86', .71, .2)],
      [0, 0, 45], [0, -.55, .504]),
  ],
}

const humanResources = {
  background: '#a1d8ff',
  shapes: [
    box([0, -.24, -.23], [2.76, 1.69, .21], .097, '#b6493f', .07, .51),
    box([-.88, .53, -.234], [.99, .48, .197], .092, '#b6493f', .07, .51),
    box([0, -.99, .015], [2.7, .24, .61], .108, '#b64e42', .05, .48),
    ...group([
      box([0, 0, 0], [1.64, 1.67, .124], .057, '#fff1d9', .035, .58),
      box([0, .25, .069], [1.25, .89, .059], .026, '#d99078', .09, .38),
      ellipsoid([0, .056, .102], [.37, .176, .069], '#965347', .12, .39),
      ellipsoid([0, .398, .102], [.186, .212, .089], '#965347', .12, .39),
    ], [-9, 0, -7], [.16, .48, .022]),
    ...group([
      box([0, 0, 0], [2.78, 1.24, .192], .089, '#ff6954', .055, .45),
      rod([-1.278, .48, .095], [1.278, .48, .095], .026, '#ffa791', .08, .42),
      ...[-1.17, 1.17].map(x => cylinder([x, -.41, .097], .063, .044, .018, '#d99c6d', .62, .25)),
    ], [10, 0, 0], [0, -.47, .265]),
  ],
}

// A bound accounting ledger with a brass clasp and two engraved columns.
const payrollAccountingSettings = {
  background: '#ffdeba',
  shapes: group([
    box([0,0,0],[1.70,2.04,.30],.13,'#18584c',.22),
    box([.045,0,.10],[1.55,1.92,.20],.075,'#fff2d7',.04,.5),
    box([0,.015,.22],[1.70,2.04,.13],.06,'#139376',.38),
    box([-.65,.015,.286],[.16,1.96,.052],.025,'#155e50',.24),
    ...[-.42,-.14,.14,.42].map(y=>rod([-.37,y,.30],[.52,y,.30],.025,'#93cfac',.35)),
    rod([.20,-.53,.30],[.20,.54,.30],.025,'#93cfac',.35),
    box([.70,-.06,.31],[.36,.24,.10],.046,'#efbe66',.72),
  ],[0,-7,-8]),
}

module.exports = { organizationChart, employee, payroll, humanResources, payrollAccountingSettings }
