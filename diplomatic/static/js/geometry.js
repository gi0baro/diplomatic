/* Order geometry for the board: where a line starts and stops, where its head sits.
 *
 * Extracted from the mockup (docs/design/template.html, `layoutOrder`). Pure functions over points in map
 * units ([x, y] arrays); no DOM. Glyphs are screen-constant, so every distance below is a GAP value in glyph
 * units multiplied by `kg` (map units per glyph unit at the current zoom, from ViewBox.relayout()).
 *
 * One global: Geometry.
 */
(function (global) {
  'use strict';

  // distances in glyph units (x kg = map units): where lines stop around units and inside heads
  var GAP = { start: 15, startDis: 18, end: 14, head: 5, rhead: 14, knob: 5, oct: 20 };

  // the point at distance d from p towards q
  function along(p, q, d) {
    var dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
    return [p[0] + dx / L * d, p[1] + dy / L * d];
  }

  // unit vector from p to q
  function dirOf(p, q) {
    var dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
    return [dx / L, dy / L];
  }

  // the point at distance d from p, backwards along the unit vector u
  function back(p, u, d) {
    return [p[0] - u[0] * d, p[1] - u[1] * d];
  }

  function pt(p) {
    return p[0].toFixed(1) + ',' + p[1].toFixed(1);
  }

  // Catmull-Rom through the points, as cubic Beziers: one [start, control, control, end] per leg
  function beziers(points) {
    var P = [points[0]].concat(points, [points[points.length - 1]]);
    var legs = [];
    for (var i = 1; i < P.length - 2; i++) {
      var a = P[i - 1], b = P[i], c = P[i + 1], e = P[i + 2];
      legs.push([
        b,
        [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6],
        [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6],
        c
      ]);
    }
    return legs;
  }

  // the convoy path through the convoying fleets
  function catmull(points) {
    var d = 'M' + pt(points[0]);
    beziers(points).forEach(function (leg) {
      d += ' C' + pt(leg[1]) + ' ' + pt(leg[2]) + ' ' + pt(leg[3]);
    });
    return d;
  }

  function bezierAt(leg, t) {
    var r = 1 - t, w = [r * r * r, 3 * r * r * t, 3 * r * t * t, t * t * t];
    return [0, 1].map(function (i) {
      return w[0] * leg[0][i] + w[1] * leg[1][i] + w[2] * leg[2][i] + w[3] * leg[3][i];
    });
  }

  // quadratic curve from start to end, bent sideways by k (support orders)
  function curve(start, end, k) {
    if (k === undefined) k = 0.16;
    var ctrl = [(start[0] + end[0]) / 2 + (end[1] - start[1]) * k, (start[1] + end[1]) / 2 - (end[0] - start[0]) * k];
    return 'M' + pt(start) + 'Q' + pt(ctrl) + ' ' + pt(end);
  }

  function shifted(p, on, kg, disOffset) {
    return on ? [p[0] + disOffset[0] * kg, p[1] + disOffset[1] * kg] : p;
  }

  function headOf(tip, u) {
    return { x: tip[0], y: tip[1], angle: Math.atan2(u[1], u[0]) * 180 / Math.PI };
  }

  // the points the line of a move runs through (both ends stop short of the units), its head's tip and direction
  function moveLine(geo, k, dis) {
    var p = geo.p.slice();
    p[0] = shifted(p[0], !!geo.d, k, dis);
    var s = along(p[0], p[1], GAP.start * k);
    var tip = along(p[p.length - 1], p[p.length - 2], GAP.end * k);
    var u = dirOf(p.length > 2 ? p[p.length - 2] : s, tip);
    return { pts: [s].concat(p.slice(1, -1), [back(tip, u, GAP.head * k)]), tip: tip, u: u };
  }

  /* Path data and head placement of one order.
   *
   * geo: { t: 'm',  p: [from, ...via, to], d }   move / convoy (d: the moving unit is dislodged)
   *      { t: 'sm', s: supporter, m: midpoint of the supported move, d }
   *      { t: 'sm', s: supporter, on: the geo of the supported move when it is convoyed, d }
   *      { t: 'sh', s: supporter, e: supported unit, d }
   *      { t: 'r',  s: dislodged unit, e: destination, d }   (d defaults to 1: a retreat starts at a dislodged unit)
   * kg: map units per glyph unit; disOffset: the dislodged offset [x, y] in glyph units.
   * Returns { d: path data, head: { x, y, angle (degrees) } | null, knob: [x, y] | null }. The knob of a support
   * for a convoyed move sits on the move's curve, in the middle of its last leg: the curve's ends follow the
   * zoom, so does the knob.
   */
  function layout(geo, kg, disOffset) {
    var k = kg || 1, dis = disOffset || [0, 0], d, tip = null, u = null, knob = null;
    if (geo.t === 'm') {
      var line = moveLine(geo, k, dis);
      tip = line.tip;
      u = line.u;
      d = line.pts.length > 2 ? catmull(line.pts) : 'M' + pt(line.pts[0]) + 'L' + pt(line.pts[1]);
    } else if (geo.t === 'sm') {
      var s0 = shifted(geo.s, !!geo.d, k, dis);
      knob = geo.on ? bezierAt(beziers(moveLine(geo.on, k, dis).pts).pop(), 0.5) : geo.m;
      d = curve(along(s0, knob, GAP.start * k), along(knob, s0, GAP.knob * k));
    } else if (geo.t === 'sh') {
      var h0 = shifted(geo.s, !!geo.d, k, dis);
      d = curve(along(h0, geo.e, GAP.start * k), along(geo.e, h0, GAP.oct * k));
    } else if (geo.t === 'r') {
      var on = geo.d === undefined ? true : !!geo.d;
      var r0 = shifted(geo.s, on, k, dis);
      var rs = along(r0, geo.e, (on ? GAP.startDis : GAP.start) * k);
      tip = along(geo.e, r0, GAP.end * k);
      u = dirOf(rs, tip);
      d = 'M' + pt(rs) + 'L' + pt(back(tip, u, GAP.rhead * k));
    } else {
      return { d: '', head: null, knob: null };
    }
    return { d: d, head: tip ? headOf(tip, u) : null, knob: knob };
  }

  global.Geometry = {
    GAP: GAP,
    along: along,
    dirOf: dirOf,
    back: back,
    pt: pt,
    catmull: catmull,
    curve: curve,
    layout: layout
  };
})(window);
