#!/usr/bin/env node
// Ask-emil PR check. See README.md at the repository root.
import { readFileSync, appendFileSync, existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const DEFAULT_UI_PATHS = `
**/*.{astro,css,scss,sass,less,tsx,jsx,vue,svelte,html}
**/components/**
**/layouts/**
**/pages/**
**/styles/**
/motion|animat|transition|gesture/i
`;

export const DEFAULT_IGNORE_PATHS = `
**/node_modules/**
docs/**
**/*.md
**/tests/**
**/test/**
**/__tests__/**
**/*.{test,spec}.*
.github/**
`;

export const ROUTER = "ask-emil";
export const EXAMPLE = "Ask-emil: /ui-research then /prototype — new pricing section, no settled direction yet";
export const FORMAT = "Ask-emil: <recommended skill(s)> — <why>";

// Same line rule as the design gate it mirrors: ^\s*[-*]?\s*Ask-emil\s*:\s*(.+)$ (multiline, case-insensitive),
// plus optional bold markers around the key.
const LINE_RE = /^\s*[-*]?\s*(?:\*\*|__)?\s*Ask-emil\s*(?:\*\*|__)?\s*:\s*(?:\*\*|__)?(.*)$/i;
const SEPARATORS = new Set(["→", "->", "=>", ">", ",", "+", "&", "then", "and"]);
const PLACEHOLDER_RE = /<[^>]*>|one-sentence why|\/next-skill\b|^\/skill\b/i;

export function globToRegExp(glob) {
  let re = "";
  let braces = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") {
        i++;
        re += "(?:.*/)?";
      } else {
        re += ".*";
      }
    } else if (c === "*") {
      re += "[^/]*";
    } else if (c === "?") {
      re += "[^/]";
    } else if (c === "{") {
      braces++;
      re += "(?:";
    } else if (c === "}" && braces) {
      braces--;
      re += ")";
    } else if (c === "," && braces) {
      re += "|";
    } else {
      re += c.replace(/[.+^$()|[\]\\{}]/g, "\\$&");
    }
  }
  return new RegExp("^" + re + "$");
}

// One pattern per line: a glob, or /regex/flags tested against the whole path. Blank lines and # comments are skipped.
export function compilePatterns(text) {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith("#"))
    .map((s) => {
      const rx = s.match(/^\/(.+)\/([a-z]*)$/);
      return rx ? new RegExp(rx[1], rx[2].replace(/[gy]/g, "")) : globToRegExp(s);
    });
}

export function classifier(uiPaths = DEFAULT_UI_PATHS, ignorePaths = DEFAULT_IGNORE_PATHS) {
  const ui = compilePatterns(uiPaths);
  const ignore = compilePatterns(ignorePaths);
  return (path) => !ignore.some((r) => r.test(path)) && ui.some((r) => r.test(path));
}

export function loadSkills(skillMd) {
  const names = new Set();
  for (const m of skillMd.matchAll(/`\/([a-z0-9][a-z0-9-]*)`/g)) names.add(m[1]);
  names.delete(ROUTER);
  return [...names].sort();
}

export function stripComments(body) {
  return String(body ?? "").replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?(?:-->|$)/g, "");
}

export function findLines(body) {
  const out = [];
  for (const line of stripComments(body).split("\n")) {
    const m = line.match(LINE_RE);
    if (m) out.push({ raw: line.trim(), value: m[1].trim() });
  }
  return out;
}

function words(text) {
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
}

export function parseValue(value, skills) {
  const known = new Set(skills);
  const cleaned = value.replace(/`/g, "").replace(/(\*\*|__)\s*$/, "").trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const named = [];
  const unknown = [];
  let router = false;
  let i = 0;
  for (; i < tokens.length; i++) {
    let t = tokens[i];
    if (SEPARATORS.has(t.toLowerCase())) continue;
    const trail = t.match(/[,;:.]+$/);
    if (trail) t = t.slice(0, -trail[0].length);
    const slash = t.match(/^\/([A-Za-z0-9][A-Za-z0-9_-]*)$/);
    const bare = t.toLowerCase();
    if (slash) {
      const name = slash[1].toLowerCase();
      if (name === ROUTER) router = true;
      else if (known.has(name)) named.push(name);
      else unknown.push("/" + slash[1]);
    } else if (bare === ROUTER) {
      router = true;
    } else if (known.has(bare)) {
      named.push(bare);
    } else {
      break;
    }
    if (trail && /[:;.]/.test(trail[0])) {
      i++;
      break;
    }
  }
  const why = tokens.slice(i).join(" ").replace(/^[\s—–\-:;|]+/, "").trim();
  return { skills: named, unknown, router, why, placeholder: PLACEHOLDER_RE.test(cleaned) };
}

export function validateLine(line, skills) {
  const p = parseValue(line.value, skills);
  const errors = [];
  const valid = skills.map((s) => "/" + s).join(", ");
  const quoted = JSON.stringify(line.raw);
  if (p.placeholder) {
    errors.push(`The Ask-emil line is still the template placeholder (${quoted}). Replace it with the skill or sequence ask-emil recommended and why, e.g. "${EXAMPLE}".`);
    return { ...p, raw: line.raw, errors };
  }
  if (p.unknown.length) {
    errors.push(`Unknown skill${p.unknown.length > 1 ? "s" : ""} ${p.unknown.join(", ")} in ${quoted}. Valid skills: ${valid}.`);
  }
  if (!p.skills.length && !p.unknown.length) {
    errors.push(
      p.router
        ? `/ask-emil is the router, not an answer (${quoted}). Name the skill or sequence it recommended, e.g. "${EXAMPLE}".`
        : `No skill named in ${quoted}. Start the line with the skill(s) ask-emil recommended as /name, e.g. "${EXAMPLE}". Valid skills: ${valid}.`,
    );
  }
  if (words(p.why).length < 4) {
    errors.push(`Missing why in ${quoted}: after the skill(s), add one sentence of at least 4 words saying why, e.g. "${EXAMPLE}".`);
  }
  return { ...p, raw: line.raw, errors };
}

export function check({ body, files, skills, isUi = classifier(), docsUrl = "README.md" }) {
  const uiFiles = files.filter(isUi);
  const lines = findLines(body).map((l) => validateLine(l, skills));
  const ui = uiFiles.length > 0;
  const errors = [];
  const warnings = [];
  if (!ui) {
    for (const l of lines) warnings.push(...l.errors);
    return { ok: true, ui, uiFiles, lines, errors, warnings, notice: "No UI files changed; no Ask-emil line required." };
  }
  if (!lines.length) {
    errors.push(
      `This PR changes ${uiFiles.length} UI file${uiFiles.length > 1 ? "s" : ""} but its body has no Ask-emil line. ` +
        `Read ask-emil, follow its recommendation, then add one line to the PR body (outside any HTML comment), e.g.: ${EXAMPLE}. See ${docsUrl}`,
    );
  }
  for (const l of lines) errors.push(...l.errors);
  if (errors.length && lines.length) errors.push(`Format: ${FORMAT}. See ${docsUrl}`);
  return { ok: errors.length === 0, ui, uiFiles, lines, errors, warnings, notice: null };
}

export function summary(result) {
  const out = [`## Ask-emil check: ${result.ok ? "✅ pass" : "❌ fail"}`, ""];
  if (result.notice) out.push(result.notice, "");
  for (const e of result.errors) out.push(`- ❌ ${e}`);
  for (const w of result.warnings) out.push(`- ⚠️ ${w}`);
  if (result.errors.length || result.warnings.length) out.push("");
  out.push(`**UI files matched (${result.uiFiles.length}):**`);
  if (!result.uiFiles.length) out.push("- none");
  for (const f of result.uiFiles.slice(0, 50)) out.push(`- \`${f}\``);
  if (result.uiFiles.length > 50) out.push(`- … and ${result.uiFiles.length - 50} more`);
  out.push("", `**Ask-emil lines parsed (${result.lines.length}):**`);
  if (!result.lines.length) out.push("- none");
  for (const l of result.lines) {
    out.push(`- ${l.raw}`);
    out.push(`  - skills: ${l.skills.length ? l.skills.map((s) => "/" + s).join(" → ") : "none"}${l.unknown.length ? ` (unknown: ${l.unknown.join(", ")})` : ""}`);
    out.push(`  - why: ${l.why || "missing"}`);
  }
  return out.join("\n") + "\n";
}

function main() {
  const env = process.env;
  const here = dirname(fileURLToPath(import.meta.url));
  const skills = loadSkills(readFileSync(join(here, "SKILL.md"), "utf8"));
  if (!env.CHANGED_FILES || !existsSync(env.CHANGED_FILES)) {
    console.log("::error title=Ask-emil::Changed-file list missing (CHANGED_FILES).");
    process.exit(1);
  }
  const files = readFileSync(env.CHANGED_FILES, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const isUi = classifier(env.UI_PATHS?.trim() ? env.UI_PATHS : DEFAULT_UI_PATHS, env.IGNORE_PATHS?.trim() ? env.IGNORE_PATHS : DEFAULT_IGNORE_PATHS);
  const result = check({ body: env.PR_BODY ?? "", files, skills, isUi, docsUrl: env.DOCS_URL || "README.md" });
  const md = summary(result);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, md);
  console.log(md);
  const esc = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  for (const w of result.warnings) console.log(`::warning title=Ask-emil::${esc(w)}`);
  if (result.notice) console.log(`::notice title=Ask-emil::${esc(result.notice)}`);
  for (const e of result.errors) console.log(`::error title=Ask-emil::${esc(e)}`);
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();
