import assert from "node:assert/strict";
import XML from "../src/XML/XML.mjs";
import { readFileSync } from "node:fs";

// v39: pick the bundle exactly like Surge does, from the module's own patterns.
const moduleRules = readFileSync(new URL("../YouTube.Bilingual.sgmodule", import.meta.url), "utf8")
	.split("\n")
	.filter(line => line.startsWith("DualSubs.AutoZH.TimedText.Translate.response"))
	.map(line => ({
		pattern: new RegExp(line.match(/pattern=([^,]+),/)[1]),
		bundle: line.match(/script-path=\S*\/(Translate\.response\.youtube-fix-v43-[a-z]+\.bundle\.js)/)[1],
	}));
export function routeBundle(url) {
	const matches = moduleRules.filter(rule => rule.pattern.test(url));
	assert.equal(matches.length, 1, `exactly one timedtext rule must match ${url}, got ${matches.length}`);
	return matches[0].bundle;
}
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&lang=en&kind=asr&subtype=Translate"), "Translate.response.youtube-fix-v43-en.bundle.js");
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&caps=asr&lang=en-GB&tlang=zh-Hans&subtype=Translate"), "Translate.response.youtube-fix-v43-en.bundle.js");
assert.equal(routeBundle("https://m.youtube.com/api/timedtext?lang=ja&v=a&subtype=Translate"), "Translate.response.youtube-fix-v43-cjk.bundle.js");
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&lang=ko&subtype=Translate&kind=asr"), "Translate.response.youtube-fix-v43-cjk.bundle.js");
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&lang=es&tlang=en&subtype=Translate"), "Translate.response.youtube-fix-v43-other.bundle.js", "tlang=en must not route to the English bundle");
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&lang=eng&subtype=Translate"), "Translate.response.youtube-fix-v43-other.bundle.js");
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&subtype=Translate"), "Translate.response.youtube-fix-v43-other.bundle.js");
assert.equal(moduleRules.filter(rule => rule.pattern.test("https://www.youtube.com/api/timedtext?v=a&lang=en")).length, 0, "requests without subtype=Translate are not touched");


const rollingSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><ws id="0"/><ws id="1" mh="2" ju="0" sd="3"/><wp id="0"/><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body><w t="0" id="1" wp="1" ws="1"/><p t="40" d="4200" w="1"><s>첫 번째 문장</s></p><p t="4230" w="1" a="1"></p><p t="4240" d="4200" w="1"><s>두 번째 문장</s></p></body></timedtext>`;
const plainOfficialSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><wp id="2" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body><p t="40" d="4200" wp="2"><s>첫 번째 문장</s></p><p t="4230" d="10" wp="2"></p><p t="4240" d="4200" wp="2"><s>두 번째 문장</s></p></body></timedtext>`;
const longSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><wp id="0"/><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body><p t="1000" d="9000" w="1"><s>This is a very long automatic caption, and it should be divided at a natural boundary before it overlaps.</s></p><p t="8500" d="2000" w="1"><s>Next caption.</s></p></body></timedtext>`;
const largeSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body>${Array.from({ length: 231 }, (_, index) => `<p t="${index * 2000}" d="1900" w="1"><s>자동 생성 자막 ${index + 1}: 화면 문장입니다.</s></p>`).join("")}</body></timedtext>`;
const multilineSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body>${Array.from({ length: 535 }, (_, index) => `<p t="${index * 2000}" d="1900">자동 자막 ${index + 1}${index % 3 === 0 ? "\n본문 두 번째 줄" : ""}</p>`).join("")}</body></timedtext>`;
const ipadMergedSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body>${Array.from({ length: 248 }, (_, index) => `<p t="${index * 8000}" d="7900" w="1"><s>${index < 126 ? "가".repeat(24) : `짧은 자동 자막 ${index + 1}`}</s></p>`).join("")}</body></timedtext>`;
const hugeSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body>${Array.from({ length: 3711 }, (_, index) => `<p t="${index * 2000}" d="1900" w="1"><s>자동 자막 ${index + 1}</s></p>`).join("")}</body></timedtext>`;
const shortOfficialFragmentsSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body><p t="1000" d="1000">This is one</p><p t="2000" d="1100">complete official</p><p t="3100" d="900">caption.</p><p t="4000" d="900">Next sentence.</p></body></timedtext>`;
const largeOfficialSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${Array.from({ length: 121 }, (_, index) => `<p t="${index * 2000}" d="1900">Official caption ${index + 1}.</p>`).join("")}</body></timedtext>`;
const officialConcurrencySrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${Array.from({ length: 481 }, (_, index) => `<p t="${index * 2000}" d="1900">Concurrency official caption ${index + 1}.</p>`).join("")}</body></timedtext>`;
const officialNetworkRecoverySrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${Array.from({ length: 121 }, (_, index) => `<p t="${index * 2000}" d="1900">Network recovery official caption ${index + 1}.</p>`).join("")}</body></timedtext>`;
const hugeOfficialSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${Array.from({ length: 5578 }, (_, index) => `<p t="${index * 2000}" d="1900">Long movie official caption ${index + 1}.</p>`).join("")}</body></timedtext>`;
const largeBroadcastSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><ws id="1" mh="2" ju="0" sd="3"/><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body><w t="0" id="1" wp="1" ws="1"/>${Array.from({ length: 3001 }, (_, index) => `<p t="${index * 2000}" d="1900" w="1"><s>Broadcast caption ${index + 1}</s></p>`).join("")}</body></timedtext>`;
const simplifiedChineseSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body><p t="0" d="3000">这是简体中文字幕，不需要再次翻译。</p></body></timedtext>`;
const ufcParagraphTimedSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body><p t="25910" d="1810"></p><p t="25920" d="1790"><s>instead of waiting for khabib to come at</s></p><p t="27710" d="3010"></p><p t="27720" d="3000"><s>him</s></p><p t="30749"></p><p t="30759" d="2831"><s>khabib got a hold of his ankles he's got</s></p><p t="33590" d="1930"></p><p t="33600" d="1910"><s>his</s></p><p t="35510" d="2250"></p><p t="35520" d="2230"><s>leg and what he's got to do is get his</s></p><p t="37750" d="2730"></p><p t="37760" d="2710"><s>left leg over the back ankle of khabib's</s></p></body></timedtext>`;
const northKoreaParagraphTimedSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body><p t="0" d="1680"><s>This is everything that happened at the</s></p><p t="1680" d="1720"><s>North Korean border. First, I took a</s></p><p t="3400" d="1680"><s>boat and crossed into the North Korean</s></p><p t="5080" d="2200"><s>border. I saw many apartments and</s></p><p t="7280" d="2000"><s>soldiers who waved at us, but no other</s></p><p t="9280" d="2200"><s>people or signs of life, which felt</s></p><p t="11480" d="1760"><s>strange.</s></p></body></timedtext>`;
const traditionalChineseSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body><p t="0" d="3000">這是繁體中文字幕，不需要再次翻譯。</p></body></timedtext>`;

async function runBundle({ url, translation, testName, body = rollingSrv3, concurrentRequestLimit = Number.POSITIVE_INFINITY, responseDelay = 0, requestFailure = null }) {
	const translateRequestURLs = [];
	let activeRequests = 0;
	let maximumActiveRequests = 0;
	globalThis.$environment = { "surge-version": "5.0" };
	globalThis.$script = { startTime: Date.now() / 1000 };
	globalThis.$request = { method: "GET", url, headers: {} };
	globalThis.$response = {
		status: 200,
		headers: { "Content-Type": "text/xml; charset=utf-8" },
		body,
	};
	globalThis.$httpClient = {
		get(request, callback) {
			translateRequestURLs.push(request.url);
			if (activeRequests >= concurrentRequestLimit) {
				callback(new Error("Excessive concurrent requests"));
				return;
			}
			activeRequests += 1;
			maximumActiveRequests = Math.max(maximumActiveRequests, activeRequests);
			const sourceRows = new URL(request.url).searchParams.get("q").split(/\r/);
			const shouldFail = typeof requestFailure === "function" ? requestFailure(sourceRows, translateRequestURLs.length) : false;
			const translated = typeof translation === "function" ? translation(sourceRows) : translation;
			const respond = () => {
				activeRequests -= 1;
				if (shouldFail) {
					callback(new Error("Injected translation network failure"));
					return;
				}
				callback(null, { status: 200, headers: {} }, JSON.stringify([[[translated, "source", null, null]], null, "ko"]));
			};
			if (responseDelay > 0) setTimeout(respond, responseDelay);
			else respond();
		},
	};

	let finish;
	const completed = new Promise(resolve => {
		finish = resolve;
	});
	globalThis.$done = value => finish(value);

	await import(`../${routeBundle(url)}?test=${testName}-${Date.now()}`);
	let timeout;
	const output = await Promise.race([
		completed,
		new Promise((_, reject) => {
			timeout = setTimeout(() => reject(new Error(`${testName} bundle test timed out`)), 9000);
		}),
	]);
	clearTimeout(timeout);
	return { output, translateRequestURL: translateRequestURLs.at(-1), translateRequestURLs, maximumActiveRequests };
}

const automatic = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=test&kind=asr&lang=ko&format=srv3&subtype=Translate",
	translation: rows => rows.map((_, index) => index === 0 ? "第一句" : "第二句").join("\r"),
	testName: "automatic",
});

assert.match(automatic.translateRequestURL, /translate\.googleapis\.com/);
assert.match(automatic.translateRequestURL, /[?&]sl=auto(?:&|$)/);
assert.match(automatic.translateRequestURL, /[?&]tl=zh-CN(?:&|$)/);
assert.equal(automatic.output.headers["X-Hey-Sayiwanna-YouTube-Fix"], "43");
assert.equal(automatic.output.headers["X-Hey-Sayiwanna-Settings"], "standalone-no-boxjs");
assert.equal(automatic.output.headers["X-Hey-Sayiwanna-ASR-Mode"], "asr-v41.0-ko");
const automaticBody = XML.parse(automatic.output.body).timedtext.body;
assert.equal(automaticBody.w, undefined);
assert.ok(automaticBody.p.every(paragraph => paragraph["@w"] === undefined && paragraph["@a"] === undefined));
assert.match(automatic.output.body, /첫 번째 문장\.?&#x000A;第一句/);
assert.match(automatic.output.body, /두 번째 문장\.?&#x000A;第二句/);
assert.match(automatic.output.body, /두 번째 문장&#x000A;第二句/);


const ufcParagraphTimed = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=ufc-real&caps=asr&lang=en&format=srv3&subtype=Translate",
	translation: rows => rows.map((row, index) => `UFC译文${index + 1}`).join("\r"),
	testName: "v36-ufc-paragraph-timing",
	body: ufcParagraphTimedSrv3,
});
const ufcBody = XML.parse(ufcParagraphTimed.output.body).timedtext.body;
assert.equal(ufcParagraphTimed.output.headers["X-Hey-Sayiwanna-ASR-Mode"], "asr-v41.0-en");
assert.ok(ufcBody.p.length < 6, "v36 must remove empty display events and merge continuous ASR fragments");
assert.match(ufcParagraphTimed.output.body, /instead of waiting for khabib to come at him\.?&#x000A;UFC译文1/i, "orphan 'him' must be translated together with 'come at'");
assert.doesNotMatch(ufcParagraphTimed.output.body, /<s>him&#x000A;/, "v36 must not leave 'him' as a standalone translated cue");
for (let index = 0; index < ufcBody.p.length - 1; index += 1) {
	const currentEnd = Number(ufcBody.p[index]["@t"]) + Number(ufcBody.p[index]["@d"] ?? 0);
	const nextStart = Number(ufcBody.p[index + 1]["@t"]);
	assert.ok(currentEnd <= nextStart, `v36 UFC cue ${index} overlaps cue ${index + 1}`);
}

const northKoreaParagraphTimed = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=north-korea&caps=asr&lang=en&format=srv3&subtype=Translate",
	translation: rows => rows.map((_, index) => `NK译文${index + 1}`).join("\r"),
	testName: "v36-north-korea-estimated-token-timing",
	body: northKoreaParagraphTimedSrv3,
});
const northBody = XML.parse(northKoreaParagraphTimed.output.body).timedtext.body;
const northParagraphs = Array.isArray(northBody.p) ? northBody.p : [northBody.p];
const northOrigins = northParagraphs.map(paragraph => {
	const text = paragraph?.s?.["#"] ?? paragraph?.["#"] ?? "";
	return String(text).split("\n")[0];
});
assert.ok(northOrigins.includes("This is everything that happened at the North Korean border."), "v36 should move the sentence tail across the original p boundary");
assert.ok(northOrigins.includes("First, I took a boat and crossed into the North Korean border."), "v36 should rebuild the next complete sentence across multiple p nodes");
assert.ok(northParagraphs.every(paragraph => Number(paragraph["@d"] ?? 0) > 0), "v36 rebuilt cues must keep positive duration");
for (let index = 0; index < northParagraphs.length - 1; index += 1) {
	const currentEnd = Number(northParagraphs[index]["@t"]) + Number(northParagraphs[index]["@d"] ?? 0);
	const nextStart = Number(northParagraphs[index + 1]["@t"]);
	assert.ok(currentEnd <= nextStart, `v36 North Korea cue ${index} overlaps cue ${index + 1}`);
}

const longAutomatic = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=test&kind=asr&lang=en&format=srv3&subtype=Translate",
	translation: rows => rows.map((_, index) => `长字幕译文${index + 1}`).join("\r"),
	testName: "long-automatic",
	body: longSrv3,
});
const longParagraphs = XML.parse(longAutomatic.output.body).timedtext.body.p;
const longOrigins = longParagraphs.map(paragraph => String(paragraph?.s?.["#"] ?? paragraph?.["#"] ?? "").split("\n")[0]);
assert.ok(longParagraphs.length >= 3);
assert.ok(longOrigins.every(text => Array.from(text).length <= 104), "v36 long ASR cues must stay inside the 104-character semantic safety limit");
assert.ok(
	longOrigins.every(text => (text.toLowerCase().match(/[a-z]+(?:['’][a-z]+)?/gu) ?? []).length <= 22),
	"v36 long ASR cues must stay inside the 22-word semantic safety limit"
);
assert.ok(
	longParagraphs.every(paragraph => {
		const duration = Number(paragraph?.["@d"] ?? 0);
		return duration > 0 && duration <= 9000;
	}),
	"v36 long ASR cues must stay inside the 9-second semantic safety limit"
);
assert.ok(longOrigins.some(text => text.endsWith("before it overlaps.")), "v36 must preserve the strong sentence boundary");
assert.equal(longOrigins.at(-1), "Next caption.", "v36 must not absorb a new sentence merely because it is short");
for (let index = 0; index < longParagraphs.length - 1; index += 1) {
	const currentEnd = Number(longParagraphs[index]["@t"]) + Number(longParagraphs[index]["@d"] ?? 0);
	const nextStart = Number(longParagraphs[index + 1]["@t"]);
	assert.ok(currentEnd <= nextStart, `bundle cue ${index} overlaps cue ${index + 1}`);
}

const official = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=test&lang=ko&format=srv3&subtype=Translate",
	translation: "第一句\r\u200b\r第二句",
	testName: "official",
	body: plainOfficialSrv3,
});

assert.equal(official.output.headers["X-Hey-Sayiwanna-YouTube-Fix"], "43");
assert.equal(official.output.headers["X-Hey-Sayiwanna-ASR-Mode"], "unchanged");
assert.equal(official.output.headers["X-Hey-Sayiwanna-Broadcast-Mode"], "unchanged");
assert.equal(official.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "official");
const officialBody = XML.parse(official.output.body).timedtext.body;
assert.equal(officialBody.p[0]["@wp"], "2");
assert.equal(officialBody.p[1]["@wp"], "2");
assert.match(official.output.body, /첫 번째 문장&#x000A;第一句/);
assert.match(official.output.body, /두 번째 문장&#x000A;第二句/);

for (const [testName, language, body] of [
	["simplified-chinese-pass-through", "zh-Hans", simplifiedChineseSrv3],
	["traditional-chinese-pass-through", "zh-Hant", traditionalChineseSrv3],
	["traditional-taiwan-pass-through", "zh-TW", traditionalChineseSrv3],
]) {
	const chinese = await runBundle({
		url: `https://www.youtube.com/api/timedtext?v=chinese&lang=${language}&format=srv3&subtype=Translate`,
		translation: () => {
			throw new Error("Chinese source must not call Google Translate");
		},
		testName,
		body,
	});
	assert.equal(chinese.output.body, body, `${language} source XML must remain byte-for-byte unchanged`);
	assert.equal(chinese.translateRequestURLs.length, 0, `${language} source must not send translation requests`);
	assert.equal(chinese.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "chinese-pass-through");
}

// v43: a Chinese vlog whose creator labelled the uploaded caption track as
// English (screenshot: "反正自己一个人带娃就很孤单" shown twice, second row with
// literal <b>...</b>). It must pass through untouched and never hit Google.
const mislabeledChineseSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body><p t="0" d="3000">&lt;b&gt;反正自己一个人带娃就很孤单&lt;/b&gt;</p><p t="3000" d="3000">&lt;b&gt;小孩子吃饱了还哭，要么是尿布要换了&lt;/b&gt;</p></body></timedtext>`;
for (const language of ["en", "es"]) {
	const mislabeled = await runBundle({
		url: `https://www.youtube.com/api/timedtext?v=mislabeled&lang=${language}&format=srv3&subtype=Translate`,
		translation: () => {
			throw new Error("mislabeled Chinese source must not call Google Translate");
		},
		testName: `v43-mislabeled-chinese-${language}`,
		body: mislabeledChineseSrv3,
	});
	assert.equal(mislabeled.translateRequestURLs.length, 0, `lang=${language} Chinese content must not be translated`);
	assert.equal(mislabeled.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "chinese-pass-through");
	assert.equal(mislabeled.output.headers["X-Hey-Sayiwanna-Chinese-Source"], `content-mislabeled:${language}`);
}

// v43: styling markup in an ordinary official track is removed from both rows.
const styledOfficialSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body><p t="0" d="2000">&lt;b&gt;Hello there.&lt;/b&gt;</p><p t="2000" d="2000">&lt;font color="#ffff00"&gt;{\\an8}Look up!&lt;/font&gt;</p><p t="4000" d="2000">iPhone 17.</p><p t="9000" d="2000">I &lt;3 you, a &lt; b.</p></body></timedtext>`;
const styledOfficial = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=styled&lang=en&format=srv3&subtype=Translate",
	translation: rows => {
		assert.ok(rows.every(row => !/<\/?(?:b|font)\b/.test(row) && !row.includes("{\\")), `formatting tags must not be sent to Google: ${rows.join(" | ")}`);
		return rows.map(row => (row === "iPhone 17." ? "iPhone 17。" : row === "Hello there." ? "<b>你好。</b>" : `译文:${row}`)).join("\r");
	},
	testName: "v43-styled-official",
	body: styledOfficialSrv3,
});
assert.doesNotMatch(styledOfficial.output.body, /&lt;\/?(?:b|font)/, "no literal formatting tags may remain");
assert.doesNotMatch(styledOfficial.output.body, /\{\\an8\}/, "ASS override tags must be removed");
assert.match(styledOfficial.output.body, /Hello there\.&#x000A;你好。/);
assert.match(styledOfficial.output.body, /Look up!&#x000A;译文:Look up!/);
assert.match(styledOfficial.output.body, />iPhone 17\.</, "a translation identical to the original is not shown twice");
assert.match(styledOfficial.output.body, /I &lt;3 you, a &lt; b\.&#x000A;/, "ordinary angle brackets are kept");
assert.equal(styledOfficial.output.headers["X-Hey-Sayiwanna-YouTube-Fix"], "43");

// v43: real capture (com.google.ios.youtube, lang=zh-CN). Chinese official
// tracks are passed through untranslated, but every line was wrapped in
// literal <b>...</b> that YouTube drew as text.
const zhCnStyledSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3">\n<body>\n<p t="0" d="2239">&lt;b&gt;当时家里还不是很同意我读这个大专 &lt;/b&gt;</p>\n<p t="8320" d="1879">&lt;b&gt;“你们专科生还是大学生吗？”&lt;/b&gt;</p>\n<p t="27000" d="719">&lt;b&gt;Hello 大家好&lt;/b&gt;</p>\n<p t="30000" d="719">&lt;b&gt;A &amp;amp; B&lt;/b&gt;</p>\n<p t="31000" d="500"><s>&lt;i&gt;分段&lt;/i&gt;</s><s t="200">字幕</s></p>\n</body>\n</timedtext>\n`;
for (const language of ["zh-CN", "zh-Hans", "zh-TW"]) {
	const zhStyled = await runBundle({
		url: `https://www.youtube.com/api/timedtext?v=zh-styled&lang=${language}&fmt=srv3&subtype=Translate`,
		translation: () => {
			throw new Error("Chinese source must not call Google Translate");
		},
		testName: `v43-zh-styled-${language}`,
		body: zhCnStyledSrv3,
	});
	const out = zhStyled.output.body;
	assert.equal(zhStyled.translateRequestURLs.length, 0);
	assert.equal(zhStyled.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "chinese-pass-through");
	assert.equal(zhStyled.output.headers["X-Hey-Sayiwanna-Formatting-Tags"], "5");
	assert.doesNotMatch(out, /&lt;\/?[bi]&gt;|<\/?[bi]>/, `${language}: no formatting tags may remain: ${out}`);
	assert.match(out, /<p t="0" d="2239">当时家里还不是很同意我读这个大专<\/p>/);
	assert.match(out, /<p t="8320" d="1879">“你们专科生还是大学生吗？”<\/p>/);
	assert.match(out, /<p t="27000" d="719">Hello 大家好<\/p>/);
	assert.match(out, /<p t="30000" d="719">A &amp;amp; B<\/p>/, "text is re-escaped, never written raw");
	assert.match(out, /<s>分段<\/s><s t="200">字幕<\/s>/, "segment structure and timing are kept");
	assert.doesNotMatch(out, /&#x000A;/, "Chinese pass-through stays a single row");
	assert.ok(XML.parse(out).timedtext.body.p.length === 5, "output is still valid timedtext XML");
}
// v43 scope guard: an automatic Chinese track keeps the untouched pass-through.
const zhAsrStyledSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body><p t="0" d="2000" w="1"><s>&lt;b&gt;自动字幕&lt;/b&gt;</s></p></body></timedtext>`;
const zhAsr = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=zh-asr&kind=asr&lang=zh-CN&fmt=srv3&subtype=Translate",
	translation: () => {
		throw new Error("Chinese source must not call Google Translate");
	},
	testName: "v43-zh-asr-scope",
	body: zhAsrStyledSrv3,
});
assert.equal(zhAsr.output.body, zhAsrStyledSrv3, "automatic Chinese captions are not touched by the official cleanup");

// v43 scope guard: automatic and broadcast captions keep v41 behavior.
const asrChineseLookingSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body><p t="0" d="3000" w="1"><s>反正自己一个人带娃就很孤单小孩子吃饱了还哭要么是尿布要换了</s></p></body></timedtext>`;
const asrScope = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=asr-scope&kind=asr&lang=en&format=srv3&subtype=Translate",
	translation: rows => rows.join("\r"),
	testName: "v43-asr-scope",
	body: asrChineseLookingSrv3,
});
assert.notEqual(asrScope.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "chinese-pass-through", "ASR must not use the official mislabeled-Chinese rule");
assert.ok(asrScope.translateRequestURLs.length > 0, "ASR keeps the v41 translation path");
const broadcastTagSrv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><ws id="1" mh="2" ju="0" sd="3"/><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body><w t="0" id="1" wp="1" ws="1"/><p t="0" d="1900" w="1"><s>&lt;i&gt;Broadcast line&lt;/i&gt;</s></p></body></timedtext>`;
const broadcastScope = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=broadcast-scope&lang=en&name=CC1&format=srv3&subtype=Translate",
	translation: rows => rows.map(row => `B:${row}`).join("\r"),
	testName: "v43-broadcast-scope",
	body: broadcastTagSrv3,
});
assert.equal(broadcastScope.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "broadcast");
assert.match(broadcastScope.output.body, /&lt;i&gt;Broadcast line&lt;\/i&gt;&#x000A;B:&lt;i&gt;/, "broadcast text is not touched by the v43 official cleanup");

const groupedOfficial = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=official-fragments&lang=en&format=srv3&subtype=Translate",
	translation: rows => rows.map((_, index) => `合并翻译${index + 1}`).join("\r"),
	testName: "official-short-sentence-grouping",
	body: shortOfficialFragmentsSrv3,
});
const groupedOfficialParagraphs = XML.parse(groupedOfficial.output.body).timedtext.body.p;
assert.equal(groupedOfficialParagraphs.length, 2);
assert.match(groupedOfficial.output.body, /This is one complete official caption\.&#x000A;合并翻译1/);
assert.match(groupedOfficial.output.body, /Next sentence\.&#x000A;合并翻译2/);

const broadcastCC2 = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=broadcast&lang=en&name=CC2&format=srv3&subtype=Translate",
	translation: "上一句翻译\r\u200b\r当前句翻译",
	testName: "broadcast-cc2-rolling-window",
});
assert.equal(broadcastCC2.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "broadcast");
const broadcastCC2Body = XML.parse(broadcastCC2.output.body).timedtext.body;
assert.equal(broadcastCC2Body.w, undefined);
assert.ok(broadcastCC2Body.p.every(paragraph => paragraph["@w"] === undefined && paragraph["@a"] === undefined));
assert.equal(broadcastCC2Body.p[0]["@d"], "4190", "the previous broadcast cue must end before the next roll-up event starts");
assert.match(broadcastCC2.output.body, /첫 번째 문장&#x000A;上一句翻译/);
assert.match(broadcastCC2.output.body, /두 번째 문장&#x000A;当前句翻译/);

const unnamedBroadcast = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=broadcast&lang=en&name=English&format=srv3&subtype=Translate",
	translation: "上一句翻译\r\u200b\r当前句翻译",
	testName: "broadcast-structure-fallback",
});
assert.equal(unnamedBroadcast.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "broadcast");
assert.equal(XML.parse(unnamedBroadcast.output.body).timedtext.body.w, undefined);

const broadcastTrackNameFamilies = [
	"CC1",
	"CC4",
	"DTVCC1",
	"DTVCC63",
	"SERVICE1",
	"Service 63",
	"CEA-608",
	"EIA 708",
	"Embedded 608/708",
	"Line 21",
];
for (const [index, trackName] of broadcastTrackNameFamilies.entries()) {
	const namedBroadcast = await runBundle({
		url: `https://www.youtube.com/api/timedtext?v=broadcast-name&lang=en&name=${encodeURIComponent(trackName)}&format=srv3&subtype=Translate`,
		translation: "第一句\r\u200b\r第二句",
		testName: `broadcast-name-family-${index}`,
		body: plainOfficialSrv3,
	});
	assert.equal(namedBroadcast.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "broadcast", `${trackName} should use the isolated broadcast path`);
}

const longBroadcast = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=broadcast-long&lang=en&name=DTVCC2&format=srv3&subtype=Translate",
	translation: rows => rows.map((_, index) => `广播字幕翻译${index + 1}`).join("\r"),
	testName: "broadcast-dtvcc-bounded-concurrency",
	body: largeBroadcastSrv3,
	concurrentRequestLimit: 6,
	responseDelay: 2,
});
assert.equal(longBroadcast.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "broadcast");
assert.equal((longBroadcast.output.body.match(/&#x000A;广播字幕翻译/gu) ?? []).length, 3001);
assert.ok(longBroadcast.maximumActiveRequests <= 6, `broadcast translation concurrency must stay bounded, received ${longBroadcast.maximumActiveRequests}`);

// v38+: Korean ASR is re-segmented by the model, so the cue count changes.
// The scheduler tests below only require that every output cue received
// exactly one translation and that nothing was lost.
function assertEveryCueTranslated(result, marker, label) {
	const output = result.output;
	const cues = [].concat(XML.parse(output.body).timedtext.body.p ?? []);
	const translated = (output.body.match(new RegExp(`&#x000A;${marker}`, "gu")) ?? []).length;
	assert.ok(cues.length > 0, `${label}: no cues`);
	assert.equal(translated, cues.length, `${label}: every cue must carry one translation`);
}

const capturedLike = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=ipad&kind=asr&lang=ko&format=srv3&subtype=Translate",
	translation: rows => rows.map((_, index) => `并发翻译${index + 1}`).join("\r"),
	testName: "ipad-large-automatic",
	body: largeSrv3,
	responseDelay: 2,
});
assert.ok(capturedLike.translateRequestURLs.length > 2);
assert.ok(capturedLike.maximumActiveRequests > 6, "normal automatic captions must keep the original direct scheduling path");
assert.ok(capturedLike.translateRequestURLs.every(url => {
	const query = new URL(url).searchParams.get("q");
	return encodeURIComponent(query).length <= 2400;
}));
assertEveryCueTranslated(capturedLike, "并发翻译", "ipad-large-automatic");

const multilineAutomatic = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=multiline&kind=asr&lang=ko&format=srv3&subtype=Translate",
	translation: rows => rows.map((_, index) => `翻译${index + 1}\n翻译正文第二行`).join("\r"),
	testName: "automatic-multiline-body",
	body: multilineSrv3,
});
assert.ok(multilineAutomatic.translateRequestURLs.length > 2);
assert.ok(multilineAutomatic.translateRequestURLs.every(url => encodeURIComponent(new URL(url).searchParams.get("q")).length <= 2400));
assertEveryCueTranslated(multilineAutomatic, "翻译", "automatic-multiline-body");

let droppedAutomaticRow = false;
const ipadMergedMismatch = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=ipad-merged&kind=asr&lang=ko&format=srv3&subtype=Translate",
	translation: rows => {
		const translated = rows.map((_, index) => `局部重试翻译${index + 1}`);
		if (!droppedAutomaticRow && rows.length > 1) {
			droppedAutomaticRow = true;
			translated.pop();
		}
		return translated.join("\r");
	},
	testName: "ipad-merged-single-batch-mismatch",
	body: ipadMergedSrv3,
});
assertEveryCueTranslated(ipadMergedMismatch, "局部重试翻译", "ipad-merged-mismatch");
assert.ok(ipadMergedMismatch.translateRequestURLs.length < 80, "a single bad batch must not retry every subtitle row");

let droppedHugeAutomaticRow = false;
const hugeAutomatic = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=huge&kind=asr&lang=ko&format=srv3&subtype=Translate",
	translation: rows => {
		const translated = rows.map((_, index) => `超长视频翻译${index + 1}`);
		if (!droppedHugeAutomaticRow && rows.length > 1) {
			droppedHugeAutomaticRow = true;
			translated.pop();
		}
		return translated.join("\r");
	},
	testName: "automatic-bounded-concurrency",
	body: hugeSrv3,
	concurrentRequestLimit: 6,
	responseDelay: 2,
});
assertEveryCueTranslated(hugeAutomatic, "超长视频翻译", "huge-automatic");
assert.ok(hugeAutomatic.translateRequestURLs.length > 60);
assert.ok(hugeAutomatic.maximumActiveRequests <= 6, `automatic translation concurrency must stay bounded, received ${hugeAutomatic.maximumActiveRequests}`);

const largeOfficial = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=official&lang=en&format=srv3&subtype=Translate",
	translation: rows => rows.map((_, index) => `官方翻译${index + 1}`).join("\r"),
	testName: "official-v16-batching",
	body: largeOfficialSrv3,
});
assert.equal(largeOfficial.translateRequestURLs.length, 2);
assert.equal(new URL(largeOfficial.translateRequestURLs[0]).searchParams.get("q").split(/\r/).length, 120);
assert.equal(new URL(largeOfficial.translateRequestURLs[1]).searchParams.get("q").split(/\r/).length, 1);

// Representative official-track sizes from the iPad logs; these are synthetic
// captions, not uploaded transcripts or an exact replay of the failed response.
for (const count of [205, 282]) {
	const paragraphs = Array.from({ length: count }, (_, index) => `<p t="${index * 3000}" d="2000" wp="2">공식 자막 문장 ${index + 1}.</p>`).join("");
	const oversizedOfficial = await runBundle({
		url: "https://www.youtube.com/api/timedtext?v=official-long-query&lang=ko&format=srv3&subtype=Translate",
		translation: rows => rows.map(row => `译文:${row}`).join("\r"),
		testName: `official-oversized-query-${count}`,
		body: `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${paragraphs}</body></timedtext>`,
	});
	assert.ok(encodeURIComponent(new URL(oversizedOfficial.translateRequestURLs[0]).searchParams.get("q")).length <= 2400, "the oversized first official batch must be split before sending the translation request");
	assert.ok(oversizedOfficial.translateRequestURLs.every(url => encodeURIComponent(new URL(url).searchParams.get("q")).length <= 6000), "no multi-row official query should remain above the oversize guard threshold");
	assert.equal(new URL(oversizedOfficial.translateRequestURLs.at(-1)).searchParams.get("q").split(/\r/).length, count % 120, "the original short remainder batch must remain unchanged");
	const output = XML.parse(oversizedOfficial.output.body).timedtext.body.p;
	assert.equal(output.length, count);
	output.forEach((paragraph, index) => {
		assert.equal(paragraph["@t"], String(index * 3000));
		assert.equal(paragraph["@d"], "2000");
		assert.equal(paragraph["@wp"], "2");
		assert.match(paragraph["#"], new RegExp(`译文:공식 자막 문장 ${index + 1}\\.`));
	});
}

const borderlineOfficial = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=official-short-query&lang=en&format=srv3&subtype=Translate",
	translation: rows => rows.map(() => "短批次译文").join("\r"),
	testName: "official-short-query-preserves-120-row-batch",
	body: `<timedtext format="3"><body>${Array.from({ length: 120 }, (_, index) => `<p t="${index * 3000}" d="2000">${"a".repeat(45)}.</p>`).join("")}</body></timedtext>`,
});
assert.equal(borderlineOfficial.translateRequestURLs.length, 1, "ordinary official batches below the oversize threshold must retain the original scheduling");
assert.equal(XML.parse(borderlineOfficial.output.body).timedtext.body.p.length, 120);

const oversizedBroadcast = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=broadcast-long-query&lang=ko&name=CC1&format=srv3&subtype=Translate",
	translation: rows => rows.map(() => "广播译文").join("\r"),
	testName: "official-query-guard-does-not-change-broadcast",
	body: `<timedtext format="3"><body>${Array.from({ length: 205 }, (_, index) => `<p t="${index * 3000}" d="2000">공식 자막 문장 ${index + 1}.</p>`).join("")}</body></timedtext>`,
});
assert.equal(oversizedBroadcast.translateRequestURLs.length, 2, "broadcast batches must not enter the new ordinary-official guard");
assert.equal(new URL(oversizedBroadcast.translateRequestURLs[0]).searchParams.get("q").split(/\r/).length, 120);

const officialConcurrencyProbe = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=official-concurrency&lang=en&format=srv3&subtype=Translate",
	translation: rows => rows.map((_, index) => `并发探针译文${index + 1}`).join("\r"),
	testName: "official-concurrency-four",
	body: officialConcurrencySrv3,
	concurrentRequestLimit: 50,
	responseDelay: 20,
});
assert.equal(officialConcurrencyProbe.maximumActiveRequests, 4, `official translation must actually schedule four concurrent requests, received ${officialConcurrencyProbe.maximumActiveRequests}`);

const officialNetworkRecovery = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=official-network-recovery&lang=en&format=srv3&subtype=Translate",
	translation: rows => rows.map((_, index) => `网络恢复译文${index + 1}`).join("\r"),
	testName: "official-network-failed-batch-split",
	body: officialNetworkRecoverySrv3,
	requestFailure: rows => rows.length === 120 && rows[0]?.includes("Network recovery official caption 1."),
});
const recoveryRequestRowCounts = officialNetworkRecovery.translateRequestURLs.map(url => new URL(url).searchParams.get("q").split(/\r/).length);
assert.equal(recoveryRequestRowCounts.filter(count => count === 120).length, 4, "failed 120-row batch should exhaust its initial request plus three retries");
assert.equal(recoveryRequestRowCounts.filter(count => count === 60).length, 2, "only the failed batch should be bisected into two 60-row retries");
assert.equal(recoveryRequestRowCounts.filter(count => count === 1).length, 1, "the neighboring healthy batch must not be replayed");
assert.equal((officialNetworkRecovery.output.body.match(/&#x000A;网络恢复译文/gu) ?? []).length, 121, "failed-batch recovery must preserve all official subtitle rows");

let droppedOfficialRow = false;
const hugeOfficialMismatch = await runBundle({
	url: "https://www.youtube.com/api/timedtext?v=movie&lang=en&format=srv3&subtype=Translate",
	translation: rows => {
		const translated = rows.map((_, index) => `超长官方字幕翻译${index + 1}`);
		if (!droppedOfficialRow && rows.length > 1) {
			droppedOfficialRow = true;
			translated.pop();
		}
		return translated.join("\r");
	},
	testName: "official-long-movie-single-batch-mismatch",
	body: hugeOfficialSrv3,
	concurrentRequestLimit: 50,
	responseDelay: 2,
});
assert.equal(
	(hugeOfficialMismatch.output.body.match(/&#x000A;超长官方字幕翻译/gu) ?? []).length,
	5578,
	"a single malformed long-movie batch should be recovered locally without retrying every subtitle row",
);
assert.ok(
	hugeOfficialMismatch.maximumActiveRequests <= 4,
	`long official captions must use bounded concurrency, received ${hugeOfficialMismatch.maximumActiveRequests}`,
);

console.log(JSON.stringify({
	standaloneBundle: "passed",
	googleAutoToZhHans: "passed",
	autoGeneratedFixedTwoLines: "passed",
	autoGeneratedLongCueSplit: "passed",
	autoGeneratedNonOverlappingTiming: "passed",
	officialCaptionsUnchanged: "passed",
	simplifiedAndTraditionalChinesePassThrough: "passed",
	officialShortSentenceFragmentsGrouped: "passed",
	broadcastCCFamilyFixedTwoLines: "passed",
	broadcastOverlapsShortenedOnlyWhenProven: "passed",
	broadcastStandardNameFamiliesDetected: "passed",
	unknownBroadcastNameDetectedByStructure: "passed",
	longBroadcastCaptionsUseBoundedConcurrency: "passed",
	ipadLargeASRSmallBatching: "passed",
	automaticMultilineRowsPreserved: "passed",
	ipadMergedBatchMismatchRecoveredLocally: "passed",
	hugeAutomaticCaptionsUseBoundedConcurrency: "passed",
	officialV16BatchingPreserved: "passed",
	officialOversizedQueriesSplitWithTimingAndOrderPreserved: "passed",
	officialShortQueriesKeepOriginalBatching: "passed",
	broadcastOversizedQueriesUnchanged: "passed",
	hugeOfficialMismatchRecoveredLocally: "passed",
	mislabeledChinesePassThrough: "passed",
	formattingTagsStrippedAndDuplicatesHidden: "passed",
	v43OnlyAffectsOfficialCaptions: "passed",
	v43ChineseOfficialPassThroughCleaned: "passed",
}, null, 2));
