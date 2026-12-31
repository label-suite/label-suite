// Makes the page of a step replay from what recorder.ts left (#1549): puts the
// parts together, refuses what would play wrong without anybody noticing, and
// writes a folder that can be uploaded as it is: index.html and shots/.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const TEMPLATE = new URL("player.html", import.meta.url);
const ISSUES = "https://github.com/label-suite/label-suite/issues/";

/** What must not be published, and does not belong in a text for the maintainer. */
const FORBIDDEN = [
  [/(?:\/Users|\/home|\/private|\/tmp)\/|\b[A-Z]:\\/, "本機的檔案路徑"],
  [/[\w.+-]+@(?!example\.(?:com|org|net|test)\b)[\w-]+\.\w+/, "自編網域以外的 Email"],
  [/\b(?:TODO|FIXME|CANARY|undefined|NaN)\b|\[object /, "沒有填好的字"],
];

/** @typedef {{ shot: string, at?: { x: number, y: number }, typed?: true }} Frame */
/** @typedef {{ who: string, say: string, check: string, frames: Frame[] }} Step */
/** @typedef {{ title: string, about: string, steps: Step[] }} Scene */
/** @typedef {{ issue: number, pr: number, name: string, heading: string, lead: string, limits: string[], notRecorded: string[], notRecordedNote?: string, tryIt: string[] }} About */

/** @param {string} text */
const escape = (text) =>
  text.replace(/[&<>"']/g, (sign) => `&#${/** @type {number} */ (sign.codePointAt(0))};`);

/**
 * A text of an issue as HTML: `#123` links to that issue, and what stands
 * between backticks is code. Everything else is text, whatever it looks like.
 *
 * @param {string} text
 */
export function toHtml(text) {
  return text
    .split(/(`[^`]+`)/)
    .map((piece) =>
      /^`[^`]+`$/.test(piece)
        ? `<code>${escape(piece.slice(1, -1))}</code>`
        : piece
            .split(/(#\d+)/)
            .map((part) =>
              /^#\d+$/.test(part)
                ? `<a href="${ISSUES}${part.slice(1)}">${part}</a>`
                : escape(part),
            )
            .join(""),
    )
    .join("");
}

/**
 * Everything that is wrong with a recording; none when it can be played.
 *
 * @param {About} about
 * @param {Scene[]} scenes
 * @param {(shot: string) => boolean} hasPicture
 * @returns {string[]}
 */
export function problemsOf(about, scenes, hasPicture) {
  /** @type {string[]} */
  const problems = [];
  /** @param {string} where @param {string | undefined} text */
  const words = (where, text) => {
    if (typeof text !== "string" || text.trim() === "") return void problems.push(`${where}沒有寫`);
    for (const [pattern, what] of FORBIDDEN)
      if (pattern.test(text)) problems.push(`${where}有${what}：${text}`);
  };
  for (const key of /** @type {const} */ (["name", "heading", "lead"]))
    words(`頁面的 ${key} `, about[key]);
  for (const key of /** @type {const} */ (["issue", "pr"]))
    if (!Number.isInteger(about[key]) || about[key] < 1) problems.push(`頁面的 ${key} 不是編號`);
  for (const key of /** @type {const} */ (["notRecorded", "tryIt"]))
    if (about[key].length === 0) problems.push(`頁面的 ${key} 沒有寫`);
  for (const text of [...about.limits, ...about.notRecorded, ...about.tryIt])
    words("頁面下方的說明", text);
  if (about.notRecordedNote !== undefined) words("頁面的 notRecordedNote ", about.notRecordedNote);

  if (scenes.length === 0) problems.push("沒有任何情境");
  scenes.forEach((scene, i) => {
    words(`情境 ${i + 1} 的標題`, scene.title);
    words(`情境 ${i + 1} 的說明`, scene.about);
    if (scene.steps.length === 0) problems.push(`情境 ${i + 1}「${scene.title}」沒有步驟`);
    scene.steps.forEach((step, j) => {
      const where = `步驟 ${i + 1}.${j + 1} `;
      words(`${where}的角色`, step.who);
      words(`${where}的動作`, step.say);
      words(`${where}的「要看到」`, step.check);
      if (step.frames.length === 0) problems.push(`${where}沒有圖`);
      for (const { shot } of step.frames)
        if (!hasPicture(shot)) problems.push(`${where}少了圖 ${shot}.webp`);
    });
  });
  return problems;
}

/**
 * The page.
 *
 * @param {About} about
 * @param {Scene[]} scenes
 * @param {string} [template]
 */
export function pageOf(about, scenes, template = readFileSync(TEMPLATE, "utf8")) {
  /** @param {string[]} items */
  const list = (items) => `<ul>${items.map((item) => `<li>${toHtml(item)}</li>`).join("")}</ul>`;
  const note = about.notRecordedNote;
  /** @type {Record<string, string>} */
  const values = {
    NAME: escape(about.name),
    SEARCH: escape(`Label Suite #${about.issue} ${about.heading}，驗收用的步驟回放`),
    HEADING: toHtml(about.heading),
    LEAD: toHtml(about.lead),
    ISSUE: `<a href="${ISSUES}${about.issue}">#${about.issue}</a>`,
    PR: `<a href="${ISSUES.replace("issues", "pull")}${about.pr}">PR #${about.pr}</a>`,
    LIMITS:
      about.limits.length === 0
        ? ""
        : `<section class="card limit"><h2>目前的限制</h2>${list(about.limits)}</section>`,
    NOT_RECORDED:
      list(about.notRecorded) + (note === undefined ? "" : `<p class="note">${toHtml(note)}</p>`),
    TRY_IT: about.tryIt.map((text) => `<p>${toHtml(text)}</p>`).join(""),
    // No "<" can end the script element early.
    '"SCENES"': JSON.stringify(scenes).replaceAll("<", "\\u003c"),
  };
  // One pass, so that a text that looks like a mark stays a text.
  const html = template.replace(/\{\{(\w+)\}\}|"SCENES"/g, (mark, name) => {
    const value = values[name ?? mark];
    if (value === undefined) throw new Error(`player.html has an unknown mark: ${mark}`);
    return value;
  });
  return html;
}

/**
 * Builds the folder from a recording.
 *
 * @param {string} recording Where recorder.ts left its pictures and parts.
 * @param {string} folder The folder to write; what is there is replaced.
 * @param {number} issue Whose page it is; a recording of another issue is refused.
 */
export function buildFolder(recording, folder, issue) {
  const parts = existsSync(recording)
    ? readdirSync(recording)
        .filter((name) => /^part-.*\.json$/.test(name))
        .map((name) => JSON.parse(readFileSync(path.join(recording, name), "utf8")))
        .sort((a, b) => a.index - b.index)
    : [];
  if (parts.length === 0) throw new Error("沒有錄到任何東西");
  const other = parts.find((part) => part.about.issue !== issue);
  if (other !== undefined)
    throw new Error(`錄到的是 #${other.about.issue}，不是 #${issue}；請重新錄製`);
  if (parts.length !== parts[0].parts)
    throw new Error(`${parts[0].parts} 段只錄到 ${parts.length} 段`);
  /** @type {{ about: About }} */
  const { about } = parts[0];
  /** @type {Scene[]} */
  const scenes = parts.flatMap((part) => part.scenes);
  /** @param {string} shot */
  const picture = (shot) => path.join(recording, `${shot}.webp`);
  const problems = problemsOf(
    about,
    scenes,
    (shot) => existsSync(picture(shot)) && statSync(picture(shot)).size > 0,
  );
  if (problems.length > 0) throw new Error(problems.join("\n"));

  rmSync(folder, { recursive: true, force: true });
  mkdirSync(path.join(folder, "shots"), { recursive: true });
  const shots = scenes.flatMap(({ steps }) =>
    steps.flatMap(({ frames }) => frames.map((f) => f.shot)),
  );
  for (const shot of shots) copyFileSync(picture(shot), path.join(folder, "shots", `${shot}.webp`));
  writeFileSync(path.join(folder, "index.html"), pageOf(about, scenes));
  const bytes = ["index.html", ...shots.map((shot) => `shots/${shot}.webp`)]
    .map((name) => statSync(path.join(folder, name)).size)
    .reduce((sum, size) => sum + size, 0);
  return { scenes, files: shots.length + 1, bytes };
}
