// The colours the figures wear, as the desktop game has them: each runner's
// number its own hue, and the shaded figures on the scale the player chooses
// (betting/play/project/colour_scale.gd, race_card_screen.gd).

/** A runner's number colour, by its 1-based place on the card: hues round the wheel, as the desktop's. */
export function runnerColour(number) {
  const [r, g, b] = hsv(((number - 1) % 10) / 10, 0.65, 0.85);
  return hex(r, g, b);
}

/** Words on a runner's square: black on a light colour, white on a dark one. */
export function inkOn(colour) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 ? "#000000" : "#ffffff";
}

/** WCAG's contrast between two colours, "#rrggbb": 1 to 21. */
export function contrast(a, b) {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * A ground and its ink that read at 4.5:1 (WCAG AA): the ink the game chose (inkOn), and the ground as it is where it
 * reads already; where it doesn't, moved as little as it takes - darker under white, lighter under black, its hue
 * kept (the a11y pass, 24 Dec: a few bands and runner 1 read at 3.7 to 4.2).
 */
export function readable(ground) {
  const ink = inkOn(ground);
  if (contrast(ground, ink) >= 4.5) return { ground, ink };
  const rgb = [1, 3, 5].map((at) => parseInt(ground.slice(at, at + 2), 16) / 255);
  const toward = ink === "#ffffff" ? (t) => rgb.map((c) => c * (1 - t)) : (t) => rgb.map((c) => c + (1 - c) * t);
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (contrast(hex(...toward(mid)), ink) >= 4.5) hi = mid; else lo = mid; }
  // rounding to whole steps can fall back under the line: one more step each time until it holds
  let t = hi, made = hex(...toward(t));
  while (contrast(made, ink) < 4.5 && t < 1) { t = Math.min(1, t + 0.002); made = hex(...toward(t)); }
  return { ground: made, ink };
}

function luminance(colour) {
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((at) => lin(parseInt(colour.slice(at, at + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The three scales a player may choose, bad, middle and good, as the desktop's. */
export const SCALES = Object.freeze({
  red_to_green: { name: "Red to green", stops: [[0.8, 0.22, 0.2], [0.78, 0.68, 0.24], [0.2, 0.7, 0.3]] },
  orange_to_blue: { name: "Orange to blue", stops: [[0.9, 0.48, 0.1], [0.62, 0.62, 0.66], [0.16, 0.5, 0.9]] },
  dark_to_light: { name: "Dark to light", stops: [[0.14, 0.13, 0.26], [0.42, 0.44, 0.66], [0.86, 0.9, 1.0]] },
});
export const DEFAULT_SCALE = "red_to_green";

/** A share from bad (0) to good (1) on a scale: bad to middle, then middle to good. */
export function shade(scale, share) {
  const [bad, mid, good] = (SCALES[scale] ?? SCALES[DEFAULT_SCALE]).stops;
  const s = Math.max(0, Math.min(1, share));
  const [from, to, t] = s < 0.5 ? [bad, mid, s * 2] : [mid, good, s * 2 - 1];
  return hex(...from.map((c, i) => c + (to[i] - c) * t));
}

/** A percentile band, 0 to 99, shaded. */
export const bandColour = (scale, band) => shade(scale, band / 99);

/** Ten samples of a scale, bad to good: what the settings show. */
export const samples = (scale) => Array.from({ length: 10 }, (_, i) => shade(scale, i / 9));

function hsv(h, s, v) {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const [p, q, t] = [v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)];
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
}

function hex(r, g, b) {
  return `#${[r, g, b].map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255).toString(16).padStart(2, "0")).join("")}`;
}
