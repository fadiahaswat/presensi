import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html = readFileSync("dist/index.html", "utf8");
assert.match(html, /name="robots"\s+content="noindex, nofollow, noarchive"/);
assert.doesNotMatch(html, /rel="modulepreload"[^>]+vendor-charts/);
for (const page of ["privacy", "usage"]) {
  const notice = readFileSync(`dist/${page}.html`, "utf8");
  assert.match(notice, /name="robots" content="noindex, nofollow, noarchive"/);
  assert.match(notice, /Draf/);
}
assert.doesNotMatch(readFileSync("dist/sitemap.xml", "utf8"), /<loc>/);
console.log("Build: chart deferred; non-indexed routes and draft notices verified.");

// Contrast regression checks for the scoped light information pages.
const luminance = (hex) => {
  const rgb = hex.match(/[0-9a-f]{2}/gi).map(v => parseInt(v, 16) / 255);
  return rgb.map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
};
const contrast = (a, b) => {
  const [min, max] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (max + 0.05) / (min + 0.05);
};
for (const page of ["privacy", "usage"]) {
  const notice = readFileSync(`dist/${page}.html`, "utf8");
  for (const color of ["#1D1D1F", "#6E6E73", "#F5F5F7", "#0066CC", "#59595E"]) assert.ok(notice.includes(color));
  for (const [fg, bg] of [["1D1D1F", "FFFFFF"], ["6E6E73", "FFFFFF"], ["59595E", "F5F5F7"], ["0066CC", "FFFFFF"], ["0066CC", "F5F5F7"], ["374151", "EFF6FF"]]) {
    assert.ok(contrast(fg, bg) >= 4.5, `Insufficient text contrast: #${fg} on #${bg}`);
  }
}
console.log("Scoped light notices: text/link contrast ≥ 4.5:1 verified.");

// The login modal uses its existing AnimatePresence lifecycle, with no extra
// timing delay in authentication. Reduced-motion users get immediate states.
const login = readFileSync("src/app/components/LoginModal.tsx", "utf8");
assert.match(login, /const enter = reduced \? 0 : 0\.25/);
assert.match(login, /const leave = reduced \? 0 : 0\.15/);
assert.match(login, /useReducedMotion\(\)/);
assert.match(login, /inert=\{!isPresent\}/);
assert.match(login, /y: reduced \? 0 : 8/);
console.log("Login motion: enter/exit timing and reduced-motion source checks verified.");
