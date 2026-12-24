import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { check, classifier, compilePatterns, findLines, loadSkills, summary } from "./check.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const skills = loadSkills(readFileSync(join(here, "SKILL.md"), "utf8"));
const UI = ["src/styles/tokens.css", "README.md"];
const run = (body, files = UI) => check({ body, files, skills });
const GOOD = "Ask-emil: /prototype then /break-ui — the options were hard to settle in words";

test("skills come from the vendored SKILL.md and exclude the router", () => {
  for (const s of ["ui-research", "prototype", "animate", "break-ui", "interrupt-ui", "fix-layout-shift", "mobile-native", "emil-design-eng", "review-animations"]) {
    assert.ok(skills.includes(s), s);
  }
  assert.ok(!skills.includes("ask-emil"));
  assert.deepEqual(loadSkills("Use `/foo` then `/ask-emil` or `/bar-baz`. Not /plain."), ["bar-baz", "foo"]);
});

test("default UI classification", () => {
  const isUi = classifier();
  for (const f of [
    "src/pages/index.astro", "app/Button.tsx", "web/App.vue", "lib/Card.svelte", "public/index.html", "styles/legacy.scss",
    "theme.less", "src/components/forms/external.js", "app/layouts/root.ts", "src/lib/motion.ts", "src/useGesture.ts",
    "src/hooks/use-page-transition.ts",
  ]) assert.equal(isUi(f), true, f);
  for (const f of [
    "README.md", "docs/design.css", "src/pages/blog/post.md", "node_modules/x/style.css", "packages/a/node_modules/b/c.tsx",
    "tests/visual/page.html", "src/components/Button.test.tsx", ".github/workflows/ci.yml", "package.json", "src/lib/seo.ts",
    "astro.config.mjs",
  ]) assert.equal(isUi(f), false, f);
});

test("custom patterns: globs, braces, regex lines, comments; ignore wins", () => {
  const isUi = classifier("# site UI\nsrc/**/*.astro\n**/*.{css,scss}\nsrc/components/**\n/^src\\/.*scroll/i\n", "src/assets/**\nsrc/pages/**/*.{xml,txt}.ts\n");
  assert.equal(isUi("src/pages/a.astro"), true);
  assert.equal(isUi("src/components/kit/x.js"), true);
  assert.equal(isUi("src/lib/Scroll-lock.ts"), true);
  assert.equal(isUi("src/assets/scroll-cue.css"), false);
  assert.equal(isUi("src/pages/sitemap.xml.ts"), false);
  assert.equal(isUi("api/scroll.ts"), false);
  assert.equal(compilePatterns("\n  \n# x\n").length, 0);
});

test("non-UI PR passes with a notice and no line", () => {
  const r = run("Just docs.", ["docs/plan.md", ".github/workflows/ci.yml"]);
  assert.equal(r.ok, true);
  assert.equal(r.ui, false);
  assert.match(r.notice, /No UI files changed/);
  assert.match(summary(r), /No UI files changed/);
});

test("non-UI PR with a bad line still passes but warns", () => {
  const r = run("Ask-emil: /nope — whatever it is here", ["docs/a.md"]);
  assert.equal(r.ok, true);
  assert.match(r.warnings.join(), /Unknown skill \/nope/);
});

test("UI PR without the line fails with the exact fix", () => {
  const r = check({ body: "## What\nNew token.\n", files: UI, skills, docsUrl: "https://example.test/docs" });
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /no Ask-emil line/);
  assert.match(r.errors[0], /Ask-emil: \/ui-research then \/prototype — /);
  assert.match(r.errors[0], /https:\/\/example\.test\/docs/);
  assert.equal(run("").ok, false);
  assert.equal(run(null).ok, false);
});

test("design-gate fixtures: good passes, no-ask-emil and vague-ask-emil fail", () => {
  const review = (line) => `---\ndate: 2026-12-24\npages: [/party]\n---\n${line}\nemil-design-eng: SHIP sha256:0123456789ab — checked hierarchy\n`;
  const good = run(review(GOOD));
  assert.equal(good.ok, true, good.errors.join("\n"));
  assert.deepEqual(good.lines[0].skills, ["prototype", "break-ui"]);
  assert.equal(good.lines[0].why, "the options were hard to settle in words");
  const none = run(review("").replace(/\n\n/, "\n"));
  assert.equal(none.ok, false);
  assert.match(none.errors[0], /no Ask-emil line/);
  const vague = run(review("Ask-emil: done, followed it"));
  assert.equal(vague.ok, false);
  assert.match(vague.errors[0], /No skill named/);
});

test("design-gate template placeholder fails", () => {
  const r = run("Ask-emil: <the skill or sequence ask-emil recommended> — <why>");
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /template placeholder/);
});

test("accepted spellings", () => {
  for (const body of [
    "Ask-emil: /ui-research → /prototype — new pricing section, no settled direction yet",
    "Ask-emil: /animate — accordion has no open/close motion yet",
    "ASK-EMIL: /animate -> /interrupt-ui - accordion motion must survive fast toggles",
    "- Ask-emil: /fix-layout-shift — booking embed jumps when it loads",
    "* **Ask-emil:** `/mobile-native` — menu feels like a web page on iPhone",
    "**Ask-emil**: /review-animations, /interrupt-ui: reviewing the new hero motion",
    "  ask-emil : ui-research then prototype — nobody knows what the page should feel like",
  ]) {
    const r = run(body);
    assert.equal(r.ok, true, body + "\n" + r.errors.join("\n"));
  }
});

test("multi-line body with CRLF passes", () => {
  const body = "## Summary\r\nNew hero.\r\n\r\n## Ask-emil\r\nAsk-emil: /animate → /review-animations — new hero fade needs purpose and timing first\r\n\r\nThanks";
  const r = run(body);
  assert.equal(r.ok, true, r.errors.join("\n"));
  assert.deepEqual(r.lines[0].skills, ["animate", "review-animations"]);
  assert.ok(!r.lines[0].why.includes("\r"));
});

test("a line only inside an HTML comment does not count", () => {
  assert.equal(run(`Body\n<!--\n${GOOD}\n-->\n`).ok, false);
  assert.equal(run(`<!-- ${GOOD} -->`).ok, false);
  assert.equal(run(`<!-- unterminated\n${GOOD}`).ok, false);
  assert.equal(run(`<!-- example -->\n${GOOD}`).ok, true);
});

test("unknown skill fails, naming it and listing valid ones", () => {
  const r = run("Ask-emil: /make-it-pretty — the page should look nicer");
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /Unknown skill \/make-it-pretty/);
  assert.match(r.errors[0], /Valid skills: .*\/ui-research/);
  const mixed = run("Ask-emil: /animate then /sparkle — accordion needs motion now");
  assert.equal(mixed.ok, false);
  assert.match(mixed.errors[0], /\/sparkle/);
});

test("zero skills fails", () => {
  assert.match(run("Ask-emil: n/a, just a small tweak to colours").errors[0], /No skill named/);
  assert.equal(run("Ask-emil:").ok, false);
});

test("/ask-emil alone fails as the router", () => {
  const r = run("Ask-emil: /ask-emil — I read it like you asked");
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /router/);
  assert.equal(run("Ask-emil: ask-emil — I read it like you asked").ok, false);
});

test("why is required, at least 4 words", () => {
  assert.match(run("Ask-emil: /animate").errors[0], /Missing why/);
  assert.equal(run("Ask-emil: /animate — accordion motion").ok, false);
  assert.equal(run("Ask-emil: /animate — accordion needs open motion").ok, true);
});

test("unchanged template placeholder fails", () => {
  const r = run("Ask-emil: /skill → /next-skill — one-sentence why");
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /template placeholder/);
});

test("every Ask-emil line must be valid", () => {
  const r = run(`${GOOD}\nAsk-emil: /bogus — something else entirely here`);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(), /\/bogus/);
});

test("summary lists result, UI files and parsed skills", () => {
  const md = summary(run("Ask-emil: /ui-research → /prototype — new pricing section, no settled direction yet"));
  assert.match(md, /✅ pass/);
  assert.match(md, /src\/styles\/tokens\.css/);
  assert.match(md, /\/ui-research → \/prototype/);
  assert.match(summary(run("nothing")), /❌ fail/);
});

test("prose that mentions ask-emil is not a line", () => {
  assert.equal(findLines("I read ask-emil: it said animate.\nWe asked ask-emil").length, 0);
});
