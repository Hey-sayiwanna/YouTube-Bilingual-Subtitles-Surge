import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

const repository = "Hey-sayiwanna/YouTube-Bilingual-Subtitles-Surge";
const moduleSource = await readFile("YouTube.Bilingual.sgmodule", "utf8");
const runtimeBundles = [
	"player-autocc.v45.js",
	"Translate.response.youtube-fix-v50-en.bundle.js",
	"Translate.response.youtube-fix-v50-cjk.bundle.js",
	"Translate.response.youtube-fix-v50-other.bundle.js",
];

assert.match(moduleSource, /#!name=YouTube 自动简中双语字幕 v50/);
assert.match(moduleSource, /#!version=50\.0/);
assert.match(moduleSource, /^#!arguments=去广告联动:auto,翻译引擎:auto,翻译出口策略:跟随规则$/m);
assert.doesNotMatch(moduleSource, /^\[Rule\]/m);
assert.doesNotMatch(moduleSource, /自动开启字幕/, "自动开启字幕 parameter must be completely removed");
assert.equal((moduleSource.match(/argument=AutoCC=true&AdBlockLink=/g) ?? []).length, 4, "all 4 player-autocc scripts hardcode AutoCC=true");
assert.equal((moduleSource.match(/&Engine=\{\{\{翻译引擎\}\}\}&Policy=\{\{\{翻译出口策略\}\}\}/g) ?? []).length, 3, "all three translate response scripts receive Engine and Policy");
for (const line of moduleSource.split("\n").filter(line => /^#!arguments-desc=/.test(line))) assert.doesNotMatch(line, /\n/);
assert.doesNotMatch(moduleSource, /github\.com\/DualSubs|raw\.githubusercontent\.com\/DualSubs/);
assert.doesNotMatch(moduleSource, /Hey-sayiwanna\/Universal/);
assert.doesNotMatch(moduleSource, /standalone-v18/);
assert.match(moduleSource, new RegExp(`${repository}/main/player-autocc\\.v45\\.js`));
assert.match(moduleSource, new RegExp(`${repository}/main/force_translate_request\\.js`));
assert.match(moduleSource, /youtubei\(\?:-att\)\?\\\.googleapis\\\.com/);

const bundleFile = { en: "v50-en", cjk: "v50-cjk", other: "v50-other" };
for (const name of ["en", "cjk", "other"]) {
	assert.ok(moduleSource.includes(`${repository}@main/Translate.response.youtube-fix-${bundleFile[name]}.bundle.js`), name);
}

// Transition policy: keep exactly the previous release (v47 module = v47 translate bundles + player-autocc.v45.js)
// so devices that have not refreshed the module yet keep working; everything older is removed.
const rootEntries = await readdir(".");
for (const keep of ["Translate.response.youtube-fix-v48-en.bundle.js", "Translate.response.youtube-fix-v48-cjk.bundle.js", "Translate.response.youtube-fix-v48-other.bundle.js", "Translate.response.youtube-fix-v47-en.bundle.js", "Translate.response.youtube-fix-v47-cjk.bundle.js", "Translate.response.youtube-fix-v47-other.bundle.js", "player-autocc.v45.js"]) {
	assert.ok(rootEntries.includes(keep), `previous-release file kept for not-yet-updated devices: ${keep}`);
}
for (const entry of rootEntries) {
	assert.doesNotMatch(entry, /youtube-fix-v(?:[1-3]\d|4[0-6]|49)-|standalone-v\d+/, `pre-v47 bundle must be removed: ${entry}`);
}
assert.deepEqual(await readdir("vendor/dualsubs-youtube-v1.5.11"), ["LICENSE"], "only the DualSubs license is kept (attribution)");
assert.match(await readFile("THIRD_PARTY_NOTICES.md", "utf8"), /DualSubs YouTube/);

for (const path of runtimeBundles) {
	const source = await readFile(path, "utf8");
	assert.doesNotMatch(source, /@DualSubs|"DualSubs"/);
	assert.doesNotMatch(source, /github\.com\/DualSubs|raw\.githubusercontent\.com\/DualSubs/);
}

for (const name of ["en", "cjk", "other"]) {
	const translateBundle = await readFile(`Translate.response.youtube-fix-${bundleFile[name]}.bundle.js`, "utf8");
	assert.match(translateBundle, /Hey-sayiwanna YouTube Translate FIX 50 active/);
	assert.match(translateBundle, /YouTube v46 caption plan/);
	assert.match(translateBundle, /HeySayiwannaNativeZH/);
	assert.match(translateBundle, /YouTube standalone settings active; BoxJs bypassed/);
	assert.match(translateBundle, /YouTube Chinese source detected; translation bypassed/);
	assert.match(translateBundle, /YouTube ASR v41 segmentation/);
	assert.match(translateBundle, /YouTube ASR fixed two-line mode/);
	assert.match(translateBundle, /YouTube ASR translation batches/);
	assert.match(translateBundle, /YouTube official translation batches/);
	assert.match(translateBundle, /YouTube Row fallback scheduler/);
	assert.match(translateBundle, /YouTube broadcast fixed two-line mode/);
	assert.match(translateBundle, /YouTube broadcast overlap trim/);
	assert.match(translateBundle, /YouTube broadcast translation batches/);
	assert.match(translateBundle, /edge\.microsoft\.com\/translate\/translatetext/);
	assert.doesNotMatch(translateBundle, /edge\.microsoft\.com\/translate\/auth/);
	assert.doesNotMatch(translateBundle, /api-edge\.cognitive\.microsofttranslator\.com/);
	assert.doesNotMatch(translateBundle, /getStorage|@DualSubs/);
	assert.doesNotMatch(translateBundle, /translation deadline fallback|translateBatchesWithinBudget/);
	const hasEnglishModel = translateBundle.includes("TED transcripts") || translateBundle.includes("p:the\t");
	const hasCjkModel = translateBundle.includes("j:す|");
	assert.equal(hasEnglishModel, name === "en", `${name}: English model presence`);
	assert.equal(hasCjkModel, name === "cjk", `${name}: Japanese/Korean model presence`);
}

console.log("PASS: v50 module layout, cleanup invariants, and runtime bundles verified");
