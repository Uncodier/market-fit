const { box, ellipsoid, group } = require('./studio-shapes.cjs')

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

module.exports = { employee }
