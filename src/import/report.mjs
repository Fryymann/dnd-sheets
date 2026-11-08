// The import report (docs/imports/<date>-<slug>.md), shared by scripts/import.mjs and scripts/sync-apply.mjs.
// r is importCharacter's result. planText (formatPlan output), plan, decisions, decided (describeDecisions in
// src/sync/record.mjs), recorded and characterName are given by the guided path.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

// Review values that need no further design are not listed (spec 7).
const QUIET_REVIEW = new Set(["Nothing needed", "Unreviewed"]);
const answerText = (v) => (typeof v === "string" ? v : JSON.stringify(v));

export function formatImportReport({ slug, file, envelope, r, dryRun = false, now = new Date(), planText = null, plan = null, decisions = null, decided = null, recorded = null, characterName = null }) {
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
  if (decided) {
    const section = (title, lines) => { if (lines.length) L.push(`### ${title}`, "", ...lines, ""); };
    section("Links", decided.links.map((x) => `- ${x.name} (\`${x.ddbKey}\`) -> ${x.rowName ? `"${x.rowName}"` : "a row"} (${x.pageId})`));
    section("Kept separate", decided.separate.map((x) => `- ${x.name} (\`${x.ddbKey}\`) kept separate from "${x.otherName}" (\`${x.otherKey}\`)`));
    section("Changed definitions", [
      ...decided.accepted.map((x) => `- accepted: ${x.name} (\`${x.ddbKey}\`), hash ${x.hash}`),
      ...decided.declined.map((x) => `- declined: ${x.name} (\`${x.ddbKey}\`), hash ${x.hash}${x.byLink ? " (linked; the row's definition is kept)" : ""}`),
      ...decided.superseded.map((x) => `- superseded: ${x.name} (\`${x.ddbKey}\`), earlier hash ${x.hash}`),
    ]);
    section("Character answers", decided.character.map((a) => `- ${a.kind} \`${a.key}\`: ${answerText(a.answer)}${a.reason ? ` (${a.reason})` : ""}`));
    section("Feature review: needs sheet support", decided.review.filter((x) => !QUIET_REVIEW.has(x.value))
      .map((x) => `- ${x.name}: ${x.value}${characterName ? ` (${characterName})` : ""}`));
  }
  if (plan) {
    L.push("## Existing collisions (cleanup list)", "",
      ...(plan.collisions && plan.collisions.length
        ? plan.collisions.map((c) => `- ${c.db}: ${c.key ? `key \`${c.key}\` on ${c.rows.length} rows` : `"${c.name}" x${c.rows.length}`}: ${c.rows.map((x) => `\`${x.ddbKey}\` (${x.pageId})`).join(", ")}`)
        : ["- none"]), "");
  }
  return L.join("\n");
}

// Pushes every Markdown heading down two levels, outside code blocks, so a re-run sits under its "## Re-run" heading.
function demote(text) {
  let fenced = false;
  return text.split("\n").map((line) => {
    if (/^```/.test(line)) { fenced = !fenced; return line; }
    return !fenced && /^#{1,4} /.test(line) ? `##${line}` : line;
  }).join("\n");
}

/**
 * Writes the report to `path`. If a report for the same day and character is there already (a re-run), the new one
 * is appended under "## Re-run <ISO time>" and the earlier run is kept. Returns "written" or "appended".
 */
export function writeImportReport(path, text, now = new Date()) {
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path)) {
    writeFileSync(path, text);
    return "written";
  }
  const before = readFileSync(path, "utf8").replace(/\s*$/, "");
  writeFileSync(path, `${before}\n\n## Re-run ${now.toISOString()}\n\n${demote(text)}`);
  return "appended";
}
