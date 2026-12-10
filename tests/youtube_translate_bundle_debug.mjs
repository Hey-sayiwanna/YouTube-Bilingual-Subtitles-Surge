import assert from "node:assert/strict";
import XML from "../src/XML/XML.mjs";
import { readFileSync } from "node:fs";

// v39+: pick the bundle exactly like Surge does, from the module's own patterns.
const moduleRules = readFileSync(new URL("../YouTube.Bilingual.sgmodule", import.meta.url), "utf8")
	.split("\n")
	.filter(line => line.startsWith("DualSubs.AutoZH.TimedText.Translate.response"))
	.map(line => ({
		pattern: new RegExp(line.match(/pattern=([^,]+),/)[1]),
		bundle: line.match(/script-path=\S*\/(Translate\.response\.youtube-fix-v\d+[a-z]*-[a-z]+\.bundle\.js)/)[1],
	}));
export function routeBundle(url) {
	const matches = moduleRules.filter(rule => rule.pattern.test(url));
	assert.equal(matches.length, 1, `exactly one timedtext rule must match ${url}, got ${matches.length}`);
	return matches[0].bundle;
}
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&lang=en&kind=asr&subtype=Translate"), "Translate.response.youtube-fix-v51-en.bundle.js");
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&caps=asr&lang=en-GB&tlang=zh-Hans&subtype=Translate"), "Translate.response.youtube-fix-v51-en.bundle.js");
assert.equal(routeBundle("https://m.youtube.com/api/timedtext?lang=ja&v=a&subtype=Translate"), "Translate.response.youtube-fix-v51-cjk.bundle.js");
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&lang=ko&subtype=Translate&kind=asr"), "Translate.response.youtube-fix-v51-cjk.bundle.js");
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&lang=es&tlang=en&subtype=Translate"), "Translate.response.youtube-fix-v51-other.bundle.js", "tlang=en must not route to the English bundle");
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&lang=eng&subtype=Translate"), "Translate.response.youtube-fix-v51-other.bundle.js");
assert.equal(routeBundle("https://www.youtube.com/api/timedtext?v=a&subtype=Translate"), "Translate.response.youtube-fix-v51-other.bundle.js");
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
	globalThis.$argument = "";
	globalThis.$request = { method: "GET", url, headers: {} };
	globalThis.$response = {
		status: 200,
		headers: { "Content-Type": "text/xml; charset=utf-8" },
		body,
	};
	globalThis.$httpClient = {
		get(request, callback) {
			if (request.url.includes("/api/timedtext")) {
				// v46 native Chinese prefetch for long captions: not available in these scenarios
				setTimeout(() => callback(null, { status: 404, headers: {} }, ""), 1);
				return;
			}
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
assert.equal(automatic.output.headers["X-Hey-Sayiwanna-YouTube-Fix"], "51");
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

assert.equal(official.output.headers["X-Hey-Sayiwanna-YouTube-Fix"], "51");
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

// v42 (minimal): real iOS request (com.google.ios.youtube, 2026-11-04,
// caps=asr without kind=asr). A Chinese upload whose every line is wrapped in
// literal <b>...</b> is passed through untranslated with the markup removed.
const realURL = (extra) => `https://www.youtube.com/api/timedtext?v=0IAmHD_S2uY&ei=iRHqatTDD_vI3LUPncS7yA0&caps=asr&opi=112496729&xoaf=5&xowf=1&xospf=1&hl=zh-CN&ip=0.0.0.0&ipbits=0&expire=1793750009&sparams=ip%2Cipbits%2Cexpire%2Cv%2Cei%2Ccaps%2Copi%2Cxoaf&signature=A12B47FAFE87A2CE4FB09694F7D1829991CFF770.40FA5EE2C500CC4A3FC778C3F20487CF0A0DFF13&key=yt8${extra}&format=srv3&subtype=Translate`;
const realZhBody = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3">\n<body>\n<p t="0" d="1559">&lt;b&gt;自己一个人带娃就很孤单&lt;/b&gt;</p>\n<p t="1559" d="2160">&lt;b&gt;就这样抱着他每天自言自语&lt;/b&gt;</p>\n<p t="3719" d="2241">&lt;b&gt;A &amp;amp; B &lt;/b&gt;</p>\n<p t="5960" d="500"><s>&lt;i&gt;分段&lt;/i&gt;</s><s t="200">字幕</s></p>\n</body>\n</timedtext>\n`;
const noTranslate = () => {
	throw new Error("Chinese source must not call Google Translate");
};
for (const language of ["zh-CN", "zh-Hans", "zh-TW"]) {
	const zh = await runBundle({ url: realURL(`&lang=${language}`), translation: noTranslate, testName: `v42-zh-tags-${language}`, body: realZhBody });
	assert.equal(zh.translateRequestURLs.length, 0);
	assert.equal(zh.output.headers["X-Hey-Sayiwanna-Caption-Mode"], "chinese-pass-through");
	assert.equal(zh.output.headers["X-Hey-Sayiwanna-YouTube-Fix"], "51");
	assert.equal(zh.output.headers["X-Hey-Sayiwanna-Formatting-Tags"], "4");
	assert.doesNotMatch(zh.output.body, /&lt;\/?[bi]&gt;|<\/?[bi]>/, zh.output.body);
	assert.match(zh.output.body, /<p t="0" d="1559">自己一个人带娃就很孤单<\/p><p t="1559" d="2160">就这样抱着他每天自言自语<\/p>/);
	assert.match(zh.output.body, /<p t="3719" d="2241">A &amp;amp; B<\/p>/, "text is re-escaped, never written raw");
	assert.match(zh.output.body, /<s>分段<\/s><s t="200">字幕<\/s>/, "segment structure and timing are kept");
	assert.doesNotMatch(zh.output.body, /&#x000A;/, "still a single row");
}
// Chinese without markup: byte-for-byte unchanged (as v41).
const zhPlain = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3">\n<body>\n<p t="0" d="3000">这是简体中文字幕，不需要再次翻译。</p>\n</body>\n</timedtext>\n`;
const zhPlainRun = await runBundle({ url: realURL("&lang=zh-CN"), translation: noTranslate, testName: "v42-zh-plain", body: zhPlain });
assert.equal(zhPlainRun.output.body, zhPlain);
// Explicit automatic Chinese track: never touched (as v41).
const zhAsr = await runBundle({ url: realURL("&kind=asr&lang=zh-CN"), translation: noTranslate, testName: "v42-zh-asr", body: realZhBody });
assert.equal(zhAsr.output.body, realZhBody);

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
	assert.ok(oversizedOfficial.translateRequestURLs.every(url => encodeURIComponent(new URL(url).searchParams.get("q")).length <= 8000), "no multi-row official query should remain above the oversize guard threshold");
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
	v42ChinesePassThroughTagsRemoved: "passed",
}, null, 2));

// v43/v48: Google 302 -> www.google.com/sorry/index circuit-breaker + 1-step keyless Microsoft Edge translatetext failover
{
	const seenRequests = [];
	let googleHits = 0;
	let msTranslateHits = 0;
	let activeMs = 0;
	let maxActiveMs = 0;
	globalThis.$environment = { "surge-version": "5.0" };
	globalThis.$script = { startTime: Date.now() / 1000 };
	globalThis.$argument = "LogLevel=WARN";
	globalThis.$request = {
		method: "GET",
		url: "https://www.youtube.com/api/timedtext?v=sorry-storm&kind=asr&lang=en&format=srv3&subtype=Translate",
		headers: {},
	};
	globalThis.$response = {
		status: 200,
		headers: { "Content-Type": "text/xml; charset=utf-8" },
		body: largeSrv3,
	};
	globalThis.$httpClient = {
		get(request, callback) {
			seenRequests.push({ method: "GET", url: request.url, autoRedirect: request["auto-redirect"] });
			if (request.url.includes("www.google.com/sorry/index")) {
				callback(new Error("Must NEVER follow redirect to www.google.com/sorry/index"));
				return;
			}
			if (request.url.includes("edge.microsoft.com/translate/auth")) {
				callback(new Error("Must NEVER call retired edge.microsoft.com/translate/auth endpoint"));
				return;
			}
			if (request.url.includes("translate.googleapis.com")) {
				googleHits += 1;
				setTimeout(() => {
					callback(null, { status: 302, headers: { Location: "https://www.google.com/sorry/index?continue=https://translate.googleapis.com/" } }, "");
				}, 5);
				return;
			}
			callback(new Error(`Unexpected GET URL: ${request.url}`));
		},
		post(request, callback) {
			seenRequests.push({ method: "POST", url: request.url, autoRedirect: request["auto-redirect"] });
			if (request.url.includes("edge.microsoft.com/translate/translatetext")) {
				const parsedUrl = new URL(request.url);
				assert.equal(parsedUrl.searchParams.get("from"), "", "from must be empty string for auto language detection");
				assert.equal(parsedUrl.searchParams.get("to"), "zh-Hans");
				msTranslateHits += 1;
				activeMs += 1;
				maxActiveMs = Math.max(maxActiveMs, activeMs);
				const payload = JSON.parse(request.body);
				assert.ok(Array.isArray(payload) && payload.every(item => typeof item === "string"), "Microsoft translatetext payload must be pure string array");
				assert.ok(payload.length <= 250, `Microsoft sub-batch must stay <=250 items, got ${payload.length}`);
				const body = JSON.stringify(payload.map((_, idx) => ({ translations: [{ text: `微软兜底译文${idx + 1}`, to: "zh-Hans" }] })));
				setTimeout(() => {
					activeMs -= 1;
					callback(null, { status: 200, headers: { "Content-Type": "application/json" } }, body);
				}, 8);
				return;
			}
			callback(new Error(`Unexpected POST URL: ${request.url}`));
		},
	};
	let finishSorryTest;
	const sorryDone = new Promise(resolve => {
		finishSorryTest = resolve;
	});
	globalThis.$done = value => finishSorryTest(value);
	await import(`../Translate.response.youtube-fix-v51-en.bundle.js?test=v48-sorry-failover-${Date.now()}`);
	const sorryOutput = await sorryDone;
	assert.ok(seenRequests.every(item => item.autoRedirect === false), "all translation requests must set auto-redirect=false");
	const googleURLs = seenRequests.filter(item => item.url.includes("translate.googleapis.com")).map(item => item.url);
	assert.equal(new Set(googleURLs).size, googleURLs.length, "a rate-limited batch must never be retried");
	assert.ok(googleHits >= 1 && googleHits <= 24, `Google 302 must stop after the first wave (one request per batch, no bisect), got ${googleHits} hits`);
	assert.ok(msTranslateHits >= 2, "Microsoft Edge translatetext fallback must translate all batches");
	assert.ok(maxActiveMs > 6, `after probe succeeds, remaining ASR batches must run in 1 parallel wave (>6), got ${maxActiveMs}`);
	assert.equal(sorryOutput.headers["X-Hey-Sayiwanna-Translate-Provider"], "microsoft-fallback");
	assertEveryCueTranslated({ output: sorryOutput }, "微软兜底译文", "v48-sorry-failover");
	console.log("PASS: v48 Google 302 sorry/index circuit-breaker + 1-step keyless Microsoft Edge translatetext failover");
}

// v43/v48: user-selectable engine (Engine=auto|google|microsoft), translation-only Surge policy,
// and Tier-3 YouTube native fallback when both Google and Microsoft fail in auto mode.
const largeSrv3NativeChinese = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${Array.from({ length: 231 }, (_, index) => `<p t="${index * 2000}" d="1900">官方机翻兜底${index + 1}</p>`).join("")}</body></timedtext>`;

async function runEngineScenario({ argument, google = "ok", microsoft = "ok", native = "404", policyFails = false, body = largeSrv3, testName }) {
	const seen = [];
	globalThis.$environment = { "surge-version": "5.0" };
	globalThis.$script = { startTime: Date.now() / 1000 };
	globalThis.$argument = argument;
	globalThis.$request = { method: "GET", url: `https://www.youtube.com/api/timedtext?v=${testName}&kind=asr&lang=en&format=srv3&subtype=Translate`, headers: {} };
	globalThis.$response = { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" }, body };
	const reply = (callback, ...args) => setTimeout(() => callback(...args), 2);
	const handle = (method, request, callback) => {
		seen.push({ method, url: request.url, policy: request.policy, autoRedirect: request["auto-redirect"] });
		if (request.url.includes("/api/timedtext")) {
			if (native === "ok") return reply(callback, null, { status: 200, headers: {} }, largeSrv3NativeChinese);
			return reply(callback, null, { status: 404, headers: {} }, "");
		}
		if (request.policy && policyFails) return reply(callback, `Policy not found: ${request.policy}`);
		if (request.url.includes("translate.googleapis.com")) {
			if (google === "302") return reply(callback, null, { status: 302, headers: { Location: "https://www.google.com/sorry/index" } }, "");
			const rows = new URL(request.url).searchParams.get("q").split(/\r/);
			return reply(callback, null, { status: 200, headers: {} }, JSON.stringify([[[rows.map((_, i) => `谷歌译文${i + 1}`).join("\r"), "src", null, null]]]));
		}
		if (request.url.includes("edge.microsoft.com/translate/translatetext")) {
			if (microsoft === "fail") return reply(callback, null, { status: 503, headers: {} }, "");
			if (microsoft === "429") return reply(callback, null, { status: 429, headers: {} }, "");
			const payload = JSON.parse(request.body);
			assert.ok(Array.isArray(payload) && payload.length <= 250);
			return reply(callback, null, { status: 200, headers: {} }, JSON.stringify(payload.map((_, i) => ({ translations: [{ text: `微软译文${i + 1}` }] }))));
		}
		reply(callback, `Unexpected ${method} ${request.url}`);
	};
	globalThis.$httpClient = { get: (r, c) => handle("GET", r, c), post: (r, c) => handle("POST", r, c) };
	let finish;
	const done = new Promise(resolve => (finish = resolve));
	globalThis.$done = value => finish(value);
	await import(`../Translate.response.youtube-fix-v51-en.bundle.js?test=${testName}-${Date.now()}`);
	const output = await done;
	const count = pattern => seen.filter(item => pattern.test(item.url)).length;
	return { output, seen, google: count(/translate\.googleapis\.com/), microsoft: count(/edge\.microsoft\.com\/translate\/translatetext/), native: count(/\/api\/timedtext/) };
}
{
	// Engine=microsoft (v51): Google is never contacted; all 121 official rows go out in ONE large Microsoft POST.
	const msOfficial = await runEngineScenario({ argument: "LogLevel=WARN&Engine=microsoft&Policy=跟随规则", body: largeOfficialSrv3, testName: "engine-microsoft-official-121" });
	assert.equal(msOfficial.google, 0, "Microsoft-only mode must not call Google");
	assert.equal(msOfficial.microsoft, 1, `121 official rows must fit in 1 Microsoft POST, got ${msOfficial.microsoft}`);
	assert.equal(msOfficial.output.headers["X-Hey-Sayiwanna-Translate-Provider"], "microsoft");
	assert.equal(msOfficial.output.headers["X-Hey-Sayiwanna-Translate-Engine"], "microsoft");
	assert.equal(msOfficial.output.headers["X-Hey-Sayiwanna-Translate-Policy"], "rule");
	assert.ok(msOfficial.seen.every(item => item.policy === undefined), "跟随规则 means no $httpClient policy");
	assertEveryCueTranslated(msOfficial, "微软译文", "engine-microsoft-official-121");

	// Chinese aliases work too.
	const msZh = await runEngineScenario({ argument: "Engine=微软", testName: "engine-microsoft-zh" });
	assert.equal(msZh.google, 0);
	assertEveryCueTranslated(msZh, "微软译文", "engine-microsoft-zh");

	// Engine=google: Google only; on 302 it stops quickly, never calls Microsoft or YouTube native, keeps original text.
	const g302 = await runEngineScenario({ argument: "Engine=google", google: "302", native: "ok", testName: "engine-google-302" });
	assert.ok(g302.google >= 1 && g302.google <= 24, `Google-only 302 must circuit-break, got ${g302.google}`);
	assert.equal(g302.microsoft + g302.native, 0, "Google-only mode must not call Microsoft or YouTube native");
	assert.equal(g302.output.headers["X-Hey-Sayiwanna-Translate-Provider"], "rate-limited-passthrough");
	assert.match(g302.output.body, /자동 생성 자막 1/);

	// Engine=google, healthy Google.
	const gOk = await runEngineScenario({ argument: "Engine=谷歌", testName: "engine-google-ok" });
	assert.equal(gOk.microsoft, 0);
	assert.equal(gOk.output.headers["X-Hey-Sayiwanna-Translate-Provider"], "google");
	assertEveryCueTranslated(gOk, "谷歌译文", "engine-google-ok");

	// Default / unknown engine = auto: Google 302 -> Microsoft new 1-step endpoint succeeds -> YouTube native NOT touched.
	const auto302 = await runEngineScenario({ argument: "Engine={{{翻译引擎}}}", google: "302", native: "ok", testName: "engine-auto-302" });
	assert.equal(auto302.output.headers["X-Hey-Sayiwanna-Translate-Engine"], "auto");
	assert.equal(auto302.output.headers["X-Hey-Sayiwanna-Translate-Provider"], "microsoft-fallback");
	assert.equal(auto302.native, 0, "YouTube native must NOT be touched when Microsoft succeeds");
	assertEveryCueTranslated(auto302, "微软译文", "engine-auto-302");

	// Google 302 + Microsoft 503 + YouTube native available: Tier-3 YouTube native rescues 100% of cues!
	const tier3Rescue = await runEngineScenario({ argument: "Engine=auto", google: "302", microsoft: "fail", native: "ok", testName: "engine-tier3-native-rescue" });
	assert.ok(tier3Rescue.google <= 24, `got ${tier3Rescue.google} Google hits`);
	assert.equal(tier3Rescue.microsoft, 2, `single-leader probe must make exactly 2 attempts (1 + 1 retry) when Microsoft 503s, got ${tier3Rescue.microsoft}`);
	assert.equal(tier3Rescue.native, 1, "exactly 1 YouTube native tlang=zh-Hans request");
	assert.equal(tier3Rescue.output.headers["X-Hey-Sayiwanna-Translate-Provider"], "youtube-native-fallback");
	assertEveryCueTranslated(tier3Rescue, "官方机翻兜底", "engine-tier3-native-rescue");

	// All 3 tiers down (Google 302 + Microsoft 429 + YouTube native 404): bounded request count, original text shown.
	const allThreeDown = await runEngineScenario({ argument: "Engine=auto", google: "302", microsoft: "429", native: "404", testName: "engine-all-three-down" });
	assert.ok(allThreeDown.google <= 24, `got ${allThreeDown.google} Google hits`);
	assert.equal(allThreeDown.microsoft, 1, `Microsoft 429 must fail fast on the single probe with 0 retries, got ${allThreeDown.microsoft}`);
	assert.equal(allThreeDown.native, 1, "1 YouTube native attempt");
	assert.equal(allThreeDown.output.headers["X-Hey-Sayiwanna-Translate-Provider"], "rate-limited-passthrough");
	assert.match(allThreeDown.output.body, /자동 생성 자막 231/);

	// Policy: external translation requests carry the chosen policy (names with emoji / "+" kept intact).
	const policyName = "🇸🇬 YouTube+SG";
	const withPolicy = await runEngineScenario({ argument: `Engine=auto&Policy=${policyName}`, google: "302", testName: "policy-custom" });
	const externalSeen = withPolicy.seen.filter(item => !item.url.includes("/api/timedtext"));
	assert.ok(externalSeen.length > 0 && externalSeen.every(item => item.policy === policyName), JSON.stringify(externalSeen.slice(0, 2)));
	assert.ok(externalSeen.every(item => item.autoRedirect === false));
	assert.equal(withPolicy.output.headers["X-Hey-Sayiwanna-Translate-Policy"], "custom");
	assertEveryCueTranslated(withPolicy, "微软译文", "policy-custom");

	// Policy name that does not exist: falls back to rule routing instead of failing.
	const badPolicy = await runEngineScenario({ argument: "Engine=google&Policy=不存在的策略", policyFails: true, testName: "policy-missing" });
	assert.equal(badPolicy.output.headers["X-Hey-Sayiwanna-Translate-Policy"], "custom-failed-rule-fallback");
	assert.equal(badPolicy.output.headers["X-Hey-Sayiwanna-Translate-Provider"], "google");
	assertEveryCueTranslated(badPolicy, "谷歌译文", "policy-missing");
	console.log("PASS: v48 3-tier engine failover (Google -> Microsoft 1-step -> YouTube native) + Surge policy");
}

// v51: Engine=microsoft packs a 231-cue ASR caption into 1-2 large POSTs (instead of 15 parallel
// small ones, each paying its own proxy connection setup); a batch the server rejects is split in half.
async function runMicrosoftBatching({ rejectOver = Infinity, testName }) {
	let calls = 0;
	let active = 0;
	let maxActive = 0;
	const sizes = [];
	globalThis.$environment = { "surge-version": "6.0.1" };
	globalThis.$script = { startTime: Date.now() / 1000 };
	globalThis.$argument = "Engine=microsoft&Policy=YouTube";
	globalThis.$request = { method: "GET", url: `https://www.youtube.com/api/timedtext?v=${testName}&kind=asr&lang=ko&format=srv3&subtype=Translate`, headers: {} };
	globalThis.$response = { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" }, body: largeSrv3 };
	globalThis.$httpClient = {
		get(req, cb) { cb(new Error(`Unexpected GET in Microsoft mode: ${req.url}`)); },
		post(req, cb) {
			calls += 1;
			active += 1;
			maxActive = Math.max(maxActive, active);
			const payload = JSON.parse(req.body);
			sizes.push(payload.length);
			setTimeout(() => {
				active -= 1;
				if (payload.length > rejectOver) return cb(null, { status: 413, headers: {} }, "");
				cb(null, { status: 200, headers: {} }, JSON.stringify(payload.map((_, i) => ({ translations: [{ text: `极速微软${i + 1}` }] }))));
			}, 30);
		},
	};
	const t0 = Date.now();
	const done = new Promise(r => (globalThis.$done = r));
	await import(`../Translate.response.youtube-fix-v51-cjk.bundle.js?test=${testName}-${Date.now()}`);
	const output = await done;
	return { output, calls, maxActive, sizes, elapsed: Date.now() - t0 };
}
{
	const big = await runMicrosoftBatching({ testName: "v51-ms-one-batch" });
	assert.ok(big.calls <= 2, `a 231-cue ASR caption must go out in at most 2 Microsoft POSTs (v50 sent 15), got ${big.calls} (${big.sizes})`);
	assert.equal(big.output.headers["X-Hey-Sayiwanna-Translate-Provider"], "microsoft");
	assertEveryCueTranslated({ output: big.output }, "极速微软", "v51-ms-one-batch");
	const split = await runMicrosoftBatching({ rejectOver: 100, testName: "v51-ms-adaptive-split" });
	assert.ok(split.sizes.every((size, index) => index === 0 || size <= Math.ceil(split.sizes[0] / 2)), `halves after a rejected batch: ${split.sizes}`);
	assert.equal(split.output.headers["X-Hey-Sayiwanna-Translate-Provider"], "microsoft");
	assertEveryCueTranslated({ output: split.output }, "极速微软", "v51-ms-adaptive-split");
	console.log(`PASS: v51 Microsoft large batches (${big.calls} POSTs: ${big.sizes.join(",")}, ${big.elapsed}ms) + adaptive split on rejection (${split.calls} POSTs: ${split.sizes.join(",")})`);
}

// v50: lowercase Policy=youtube must resolve to exact "YouTube" for BOTH Google and Microsoft (preventing custom-failed-rule-fallback!)
{
	for (const engineMode of ["google", "microsoft", "auto-no-httpapi"]) {
		const seenPolicies = [];
		globalThis.$environment = { "surge-version": "6.0.1" };
		globalThis.$request = { url: "https://www.youtube.com/api/timedtext?v=test50&lang=en&kind=asr&format=srv3&subtype=Translate", headers: {} };
		globalThis.$response = { status: 200, headers: { "Content-Type": "text/xml; charset=UTF-8" }, body: ufcParagraphTimedSrv3 };
		globalThis.$argument = `Engine=${engineMode === "auto-no-httpapi" ? "auto" : engineMode}&Policy=youtube`;
		if (engineMode !== "auto-no-httpapi") {
			globalThis.$httpAPI = (method, path, body, cb) => {
				assert.equal(method, "GET");
				assert.equal(path, "/v1/policies");
				cb({ "policy-groups": ["YouTube", "Google", "漏网之鱼"], proxies: ["🇭🇰 HK01", "🇺🇸 US03"] });
			};
		} else {
			delete globalThis.$httpAPI;
		}
		globalThis.$httpClient = {
			get: (req, cb) => {
				seenPolicies.push({ domain: new URL(req.url).hostname, policy: req.policy });
				if (req.policy !== "YouTube") return cb(`Policy not found: ${req.policy}`);
				if (engineMode === "auto-no-httpapi") return cb(null, { status: 302, headers: { Location: "https://www.google.com/sorry/index" } }, "");
				const q = decodeURIComponent((req.url.split("&q=")[1] ?? "").split("&")[0]);
				const lines = q.split("\r").map((_, idx) => `谷歌统一线路${idx + 1}`);
				cb(null, { status: 200, headers: {} }, JSON.stringify([[[lines.join("\r"), "src"]]]));
			},
			post: (req, cb) => {
				seenPolicies.push({ domain: new URL(req.url).hostname, policy: req.policy });
				if (req.policy !== "YouTube") return cb(`Policy not found: ${req.policy}`);
				const arr = JSON.parse(req.body);
				cb(null, { status: 200, headers: {} }, JSON.stringify(arr.map((_, idx) => ({ translations: [{ text: `微软统一线路${idx + 1}`, to: "zh-Hans" }] }))));
			},
		};
		const out = await new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`v50-${engineMode} timeout`)), 5000);
			globalThis.$done = res => {
				clearTimeout(timer);
				resolve(res);
			};
			import(`../Translate.response.youtube-fix-v51-en.bundle.js?test=v50-policy-${engineMode}-${Date.now()}`).catch(reject);
		});
		delete globalThis.$httpAPI;
		assert.equal(out.headers["X-Hey-Sayiwanna-Translate-Policy"], "custom", `${engineMode} policy must be custom, not fallback`);
		assert.ok(seenPolicies.length > 0, `${engineMode} must issue translation requests`);
		if (engineMode === "google") {
			assert.ok(seenPolicies.every(p => p.domain === "translate.googleapis.com" && p.policy === "YouTube"), JSON.stringify(seenPolicies));
		} else if (engineMode === "microsoft") {
			assert.ok(seenPolicies.every(p => p.domain === "edge.microsoft.com" && p.policy === "YouTube"), JSON.stringify(seenPolicies));
		} else {
			assert.ok(seenPolicies.some(p => p.domain === "translate.googleapis.com" && p.policy === "YouTube"), JSON.stringify(seenPolicies));
			assert.ok(seenPolicies.some(p => p.domain === "edge.microsoft.com" && p.policy === "YouTube"), JSON.stringify(seenPolicies));
		}
	}
	console.log("PASS: v50 unified Translate Policy (lowercase 'youtube' -> 'YouTube') verified for BOTH translate.googleapis.com and edge.microsoft.com");
}
