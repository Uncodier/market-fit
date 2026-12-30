'use strict'

const { scene, plate, glass, matte, metal, bust, disc, arch, edge } = require('./crystal-studio.cjs')
const gold = metal('#efb251')
const ivory = matte('#fffaf0')

// Leave room between the engraved columns and the clasp at sidebar scale.
const payrollAccountingSettings = scene('#efe7e1', [.025, 0, 3.62], [
  plate(0, 0, 0, 2.22, 2.75, .36, glass('#009a72', .36), .22, .113),
  plate(-.846, 0, .202, .192, 2.69, .113, glass('#005447', .129), .082, .051),
  ...[.66, .22, -.22, -.66].map(y => edge([-.468, y, .211], [.588, y, .211], .044, ivory)),
  edge([.207, .828, .211], [.207, -.828, .211], .036, ivory),
  plate(.943, 0, .26, .484, .339, .159, gold, .079, .061),
  disc([.876, 0, .348], .066, .032, .014, metal('#b77c36')),
])

// The recessed tab and the upright portrait sit behind a translucent pocket.
const humanResources = scene('#e0e9f0', [0, .045, 3.77], [
  plate(0, -.19, -.29, 2.74, 1.787, .169, matte('#cd5647'), .164, .071),
  plate(-.809, .699, -.294, 1.114, .502, .149, matte('#cd5647'), .135, .059),
  plate(0, .598, -.087, 1.63, 1.291, .152, ivory, .141, .067),
  ...bust([0, .711, .169], .548, glass('#b5312b', .262)),
  plate(0, -.475, .248, 2.82, 1.26, .336, glass('#ff5945', .368), .202, .112),
  ...[-1, 1].map(s => disc([1.137 * s, -.835, .432], .068, .045, .022, gold)),
])

// The knobs alternate so the controls read as sliders rather than buttons.
const commerceSettings = scene('#e1ece6', [0, -.022, 3.58], [
  arch([0, .704, .112], .578, .092, gold),
  plate(0, -.31, .112, 2.387, 2.037, .41, glass('#7439d8', .407), .236, .138),
  ...[[-.333, .211], [.397, -.31], [-.166, -.831]].flatMap(([x, y]) => [
    edge([-.759, y, .352], [.759, y, .352], .062, ivory),
    disc([x, y, .456], .181, .146, .066, gold),
  ]),
])

module.exports = { payrollAccountingSettings, humanResources, commerceSettings }