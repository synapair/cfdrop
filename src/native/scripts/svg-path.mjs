/**
 * Rewrites SVG shapes as absolute move / line / cubic / close commands. SwiftUI, GTK, and WPF
 * each have their own path APIs; four plain commands work in all of them without an SVG parser.
 */

const round = (n) => {
  const value = Math.round(n * 1000) / 1000;
  return Object.is(value, -0) ? 0 : value;
};

const ARG_COUNT = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Splits path data into [command, args] pairs. Arc flags may be packed ("0 01.33 1.82"). */
function parse(d) {
  const segments = [];
  let i = 0;
  let command = "";
  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++;
  };
  const number = () => {
    skip();
    const match = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(d.slice(i));
    if (!match) throw new Error(`Bad number at ${i} in path "${d}"`);
    i += match[0].length;
    return Number(match[0]);
  };
  const flag = () => {
    skip();
    return Number(d[i++]);
  };
  for (skip(); i < d.length; skip()) {
    if (/[a-z]/i.test(d[i])) command = d[i++];
    const upper = command.toUpperCase();
    const args = Array.from({ length: ARG_COUNT[upper] }, (_, k) =>
      upper === "A" && (k === 3 || k === 4) ? flag() : number(),
    );
    segments.push([command, args]);
    // Extra coordinates after a move are lines.
    if (command === "M") command = "L";
    if (command === "m") command = "l";
  }
  return segments;
}

/** Elliptical arc to cubic curves (SVG 1.1 appendix F.6). */
function arcToCubics(x1, y1, rx, ry, rotation, large, sweep, x2, y2) {
  if (rx === 0 || ry === 0) return [["L", [x2, y2]]];
  if (x1 === x2 && y1 === y2) return [];
  const phi = (rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const xp = cos * dx + sin * dy;
  const yp = -sin * dx + cos * dy;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const scale = (xp / rx) ** 2 + (yp / ry) ** 2;
  if (scale > 1) {
    rx *= Math.sqrt(scale);
    ry *= Math.sqrt(scale);
  }
  const denominator = (rx * yp) ** 2 + (ry * xp) ** 2;
  const factor =
    (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - denominator) / denominator));
  const cxp = (factor * rx * yp) / ry;
  const cyp = (-factor * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const start = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
  let delta = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - start;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  if (!sweep && delta > 0) delta -= 2 * Math.PI;

  const steps = Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9);
  const step = delta / steps;
  const k = (4 / 3) * Math.tan(step / 4);
  const point = (x, y) => [cx + rx * x * cos - ry * y * sin, cy + rx * x * sin + ry * y * cos];
  return Array.from({ length: steps }, (_, n) => {
    const a = start + n * step;
    const b = a + step;
    const last = n === steps - 1;
    return [
      "C",
      [
        ...point(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)),
        ...point(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)),
        ...(last ? [x2, y2] : point(Math.cos(b), Math.sin(b))),
      ],
    ];
  });
}

/** Returns path data that uses only absolute M, L, C, and Z. */
export function normalizePath(d) {
  const out = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  let lastControl = null;
  for (const [command, raw] of parse(d)) {
    const upper = command.toUpperCase();
    const relative = command !== upper;
    const abs = (n, axis) => (relative ? n + (axis === 0 ? x : y) : n);
    let control = null;
    if (upper === "Z") {
      out.push(["Z", []]);
      [x, y] = [startX, startY];
    } else if (upper === "H" || upper === "V") {
      if (upper === "H") x = abs(raw[0], 0);
      else y = abs(raw[0], 1);
      out.push(["L", [x, y]]);
    } else if (upper === "A") {
      const [rx, ry, rotation, large, sweep] = raw;
      const [ex, ey] = [abs(raw[5], 0), abs(raw[6], 1)];
      out.push(...arcToCubics(x, y, rx, ry, rotation, large, sweep, ex, ey));
      [x, y] = [ex, ey];
    } else {
      let args = raw.map((n, index) => abs(n, index % 2));
      if (upper === "S") {
        const mirrored = lastControl ? [2 * x - lastControl[0], 2 * y - lastControl[1]] : [x, y];
        args = [...mirrored, ...args];
      } else if (upper === "Q" || upper === "T") {
        throw new Error("Quadratic curves are not used by any CF Drop icon.");
      }
      if (args.length === 6) control = [args[2], args[3]];
      [x, y] = args.slice(-2);
      if (upper === "M") [startX, startY] = [x, y];
      out.push([args.length === 6 ? "C" : upper, args]);
    }
    lastControl = control;
  }
  return out.map(([command, args]) => [command, ...args.map(round)].join(" ")).join(" ");
}

/** Path data for a basic SVG element, given its attributes as strings. */
export function elementToPath(tag, attrs) {
  const n = (name) => Number(attrs[name] ?? 0);
  switch (tag) {
    case "path":
      return attrs.d;
    case "line":
      return `M${n("x1")} ${n("y1")}L${n("x2")} ${n("y2")}`;
    case "polyline":
      return `M${attrs.points}`;
    case "circle": {
      const [cx, cy, r] = [n("cx"), n("cy"), n("r")];
      return `M${cx - r} ${cy}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0z`;
    }
    case "rect": {
      const [x, y, w, h, r] = [n("x"), n("y"), n("width"), n("height"), n("rx")];
      return (
        `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}` +
        `a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}` +
        `v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`
      );
    }
    default:
      throw new Error(`Unsupported SVG element <${tag}>`);
  }
}
