import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToText } from "../../src/ddb/html-text.mjs";

test("paragraphs, bold and list items", () => {
  assert.equal(htmlToText("<p>Hit <strong>1d8</strong></p><ul><li>a</li></ul>"), "Hit 1d8\n• a");
});

test("entities decode and blank lines collapse", () => {
  assert.equal(htmlToText("<p>Tom&rsquo;s &amp; Jerry&#39;s</p>\r\n\r\n<p>next&nbsp;line</p>"), "Tom’s & Jerry's\nnext line");
});

test("links keep their text; tables become tab-separated rows", () => {
  assert.equal(htmlToText('<p>See <a href="https://x">Alert</a>.</p><table><tr><th>Lvl</th><th>Die</th></tr><tr><td>1</td><td>d6</td></tr></table>'), "See Alert.\nLvl\tDie\n1\td6");
});

test("empty and missing input give an empty string", () => {
  assert.equal(htmlToText(""), "");
  assert.equal(htmlToText(null), "");
});
