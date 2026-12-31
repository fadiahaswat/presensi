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
