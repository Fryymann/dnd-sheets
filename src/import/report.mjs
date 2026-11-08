// The import report (docs/imports/<date>-<slug>.md), shared by scripts/import.mjs and scripts/sync-apply.mjs.
// r is importCharacter's result. planText (formatPlan output), decisions and recorded are given by the guided path.
export function formatImportReport({ slug, file, envelope, r, dryRun = false, now = new Date(), planText = null, decisions = null, recorded = null }) {
  const L = [
    `# Import: ${slug} from ${String(file).split(/[\\/]/).pop()}${dryRun ? " (dry run)" : ""}`, "",
    `Exported ${envelope.exportedAt}; imported ${now.toISOString()}. Character Build page: ${r.buildPageId}`, "",
  ];
  if (planText) L.push("## Plan", "", "```", planText, "```", "");
  L.push(
    "| Database | Created | Updated | Unchanged |", "| --- | --- | --- | --- |",
    ...Object.keys(r.created).map((db) => `| ${db} | ${r.created[db]} | ${r.updated[db]} | ${r.unchanged[db]} |`), "",
    "## Shared rows with changed definitions (not updated)", "",
    ...(r.pendingChanged.length ? r.pendingChanged.map((x) => `- ${x.db}: ${x.name} (\`${x.ddbKey}\`)`) : ["- none"]), "",
    "## Export checks", "", ...(r.checks.length ? r.checks.map((c) => `- **${c.code}** (${c.field}): ${c.note}`) : ["- none"]), "",
    "## Orphaned overrides and play steps", "", ...(r.orphans.length ? r.orphans.map((k) => `- \`${k}\``) : ["- none"]), "",
  );
  if (decisions) {
    const d = decisions;
    const n = (x) => (x ? (Array.isArray(x) ? x.length : Object.keys(x).length) : 0);
    L.push("## Decisions", "",
      `- linked: ${n(d.link)}; kept separate: ${n(d.separate)}; accepted changes: ${n(d.acceptChanged)}; declined changes: ${n(d.declineChanged)}; character answers: ${n(d.character)}; reviews: ${n(d.review)}`);
    if (recorded) L.push(`- ${recorded.dryRun ? "would record" : "recorded"}: ${recorded.rows} row(s) with new Sync Decisions, ${recorded.character} character answer(s), ${recorded.reviewed} Sheet Support value(s)`
      + (recorded.missing && recorded.missing.length ? `; no row yet for ${recorded.missing.join(", ")}` : ""));
    L.push("");
  }
  return L.join("\n");
}
