import assert from "node:assert/strict";

async function run(url) {
	globalThis.$request = { url, headers: { "User-Agent": "YouTube" } };
	let output;
	globalThis.$done = value => {
		output = value;
	};
	await import(`../force_translate_request.js?test=${Date.now()}-${Math.random()}`);
	return output;
}

const translated = await run("https://www.youtube.com/api/timedtext?v=test&lang=en&kind=asr&format=srv3");
const translatedURL = new URL(translated.url);
assert.equal(translatedURL.searchParams.get("subtype"), "Translate");
assert.equal(translatedURL.searchParams.get("lang"), "en");
assert.equal(translatedURL.searchParams.get("kind"), "asr");
assert.equal(translatedURL.searchParams.get("format"), "srv3");

const preserved = await run("https://www.youtube.com/api/timedtext?v=test&lang=ko&subtype=Official");
assert.equal(new URL(preserved.url).searchParams.get("subtype"), "Official");

// v43: tlang=zh* on a non-Chinese source is removed so the original text is
// fetched and translated bilingually (Maasea captionLang / YouTube auto-translate).
for (const [source, tlang] of [["en", "zh-Hans"], ["ja", "zh-Hans"], ["ko", "zh-CN"], ["en-US", "zh_Hant"]]) {
	const stripped = new URL((await run(`https://www.youtube.com/api/timedtext?v=test&lang=${source}&kind=asr&tlang=${tlang}&format=srv3`)).url);
	assert.equal(stripped.searchParams.has("tlang"), false, `${source}->${tlang}`);
	assert.equal(stripped.searchParams.get("lang"), source);
	assert.equal(stripped.searchParams.get("kind"), "asr");
	assert.equal(stripped.searchParams.get("subtype"), "Translate");
}
// Chinese or unknown sources keep tlang (e.g. 繁 -> 简), and non-Chinese targets are untouched.
for (const [source, tlang] of [["zh-Hant", "zh-Hans"], ["zh-CN", "zh-Hans"], ["und", "zh-Hans"], ["en", "ja"], ["ja", "en"]]) {
	const kept = new URL((await run(`https://www.youtube.com/api/timedtext?v=test&lang=${source}&tlang=${tlang}`)).url);
	assert.equal(kept.searchParams.get("tlang"), tlang, `${source}->${tlang}`);
}
const noLang = new URL((await run("https://www.youtube.com/api/timedtext?v=test&tlang=zh-Hans")).url);
assert.equal(noLang.searchParams.get("tlang"), "zh-Hans");

// v46: the translate script's own fetch of YouTube's Chinese track keeps tlang and its marker subtype.
const native = new URL((await run("https://www.youtube.com/api/timedtext?v=test&lang=en&kind=asr&subtype=HeySayiwannaNativeZH&tlang=zh-Hans")).url);
assert.equal(native.searchParams.get("tlang"), "zh-Hans");
assert.equal(native.searchParams.get("subtype"), "HeySayiwannaNativeZH");

console.log("PASS: TimedText request adds Translate without changing existing subtitle parameters");
