// A short content hash of a saved play. The sheet engine has an identical copy (playHash in src/sheet.html);
// tests/standalone.spec.js checks they agree.
export function playHash(p) {
  const canon = JSON.stringify({
    name: p.name || "", note: p.note || "", vsDragon: !!p.vsDragon,
    steps: (p.steps || []).map((s) => ({ k: s.k, lvl: s.lvl == null ? null : s.lvl, amt: s.amt ? String(s.amt) : "" })),
  });
  let h = 5381;
  for (let i = 0; i < canon.length; i++) h = ((h << 5) + h + canon.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}
