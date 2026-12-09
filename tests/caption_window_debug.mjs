// v46/v47/v48: long captions never hit the app's ~8 s caption timeout and stay
// fully bilingual without any user action, and v48 adds Tier-3 YouTube native
// emergency rescue on < 1 h captions when both Google and Microsoft fail.
import assert from "node:assert/strict";
import XML from "../src/XML/XML.mjs";

const official = (count, step, label = "Official caption number") =>
	`<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${Array.from({ length: count }, (_, i) => `<p t="${i * step}" d="${step - 100}">${label} ${i + 1}.</p>`).join("")}</body></timedtext>`;
// YouTube's own Chinese track for the same timings
const nativeChinese = (count, step) =>
	`<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${Array.from({ length: count }, (_, i) => `<p t="${i * step}" d="${step - 100}">官方机翻第${i + 1}句。</p>`).join("")}</body></timedtext>`;

function makeStore() {
	const data = {};
	return { data, read: key => data[key] ?? null, write: (value, key) => ((data[key] = value), true) };
}

async function run({ url, body, store = null, googleStatus = 200, googleDelay = 2, msStatus = 503, native = null, nativeDelay = 50, nativeStatus = 200, testName }) {
	const sentRows = [];
	const nativeURLs = [];
	const msRequests = [];
	let active = 0;
	let maxActive = 0;
	const begun = Date.now();
	let nativeAt = null;
	globalThis.$environment = { "surge-version": "5.0" };
	globalThis.$script = { startTime: Date.now() / 1000 };
	globalThis.$argument = "";
	globalThis.$request = { method: "GET", url, headers: { "User-Agent": "com.google.ios.youtube/20.50.9", "Accept-Encoding": "gzip" } };
	globalThis.$response = { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" }, body };
	if (store) globalThis.$persistentStore = store;
	else delete globalThis.$persistentStore;
	globalThis.$httpClient = {
		get(request, callback) {
			if (request.url.includes("/api/timedtext")) {
				nativeURLs.push(request);
				nativeAt = Date.now() - begun;
				setTimeout(() => callback(null, { status: nativeStatus, headers: {} }, native ?? ""), nativeDelay);
				return;
			}
			if (googleStatus === 302) {
				setTimeout(() => callback(null, { status: 302, headers: { Location: "https://www.google.com/sorry/index" } }, ""), googleDelay);
				return;
			}
			const rows = new URL(request.url).searchParams.get("q").split(/\r/);
			sentRows.push(...rows);
			active += 1;
			maxActive = Math.max(maxActive, active);
			setTimeout(() => {
				active -= 1;
				callback(null, { status: 200, headers: {} }, JSON.stringify([[[rows.map(row => `译:${row}`).join("\r"), "src", null, null]]]));
			}, googleDelay);
		},
		post(request, callback) {
			if (request.url.includes("edge.microsoft.com/translate/translatetext")) {
				msRequests.push(request);
				if (msStatus !== 200) {
					setTimeout(() => callback(null, { status: msStatus, headers: {} }, ""), 5);
					return;
				}
				const payload = JSON.parse(request.body);
				setTimeout(() => callback(null, { status: 200, headers: {} }, JSON.stringify(payload.map(row => ({ translations: [{ text: `微软:${row}` }] })))), 5);
				return;
			}
			callback(new Error(`unexpected POST ${request.url}`));
		},
	};
	let finish;
	const done = new Promise(resolve => (finish = resolve));
	globalThis.$done = value => finish(value);
	const started = Date.now();
	await import(`../Translate.response.youtube-fix-v50-en.bundle.js?test=${testName}-${Date.now()}`);
	const output = await done;
	const elapsed = Date.now() - started;
	const cues = [].concat(XML.parse(output.body).timedtext.body.p ?? []);
	const google = (output.body.match(/&#x000A;译:/gu) ?? []).length;
	const nativeLines = (output.body.match(/&#x000A;官方机翻/gu) ?? []).length;
	return { output, cues, google, nativeLines, sentRows, nativeURLs, msRequests, nativeAt, maxActive, elapsed, header: output.headers["X-Hey-Sayiwanna-Caption-Fill"] };
}

// 1) Long caption, fast Google: everything by Google, native fetched in parallel but unused.
{
	const r = await run({ url: "https://www.youtube.com/api/timedtext?v=long1&lang=en&format=srv3&subtype=Translate", body: official(1500, 3400), native: nativeChinese(1500, 3400), testName: "fast-google" });
	assert.equal(r.cues.length, 1500);
	assert.equal(r.google, 1500);
	assert.equal(r.nativeLines, 0);
	await new Promise(resolve => setTimeout(resolve, 2700));
	assert.equal(r.nativeURLs.length, 0, "Google finished before 2.5 s → YouTube's Chinese is never requested");
	assert.match(r.header, /google=1500\/1500; cached=0; new=1500; native=0\(unused\)/);
	console.log("PASS: long caption, fast Google", r.header, `${r.elapsed}ms`);
}

// 2) Long caption, slow Google: returns before the app timeout, every cue is bilingual
//    (start by Google, rest by YouTube's Chinese), translations stay aligned.
let slowStore;
{
	slowStore = makeStore();
	const url = "https://www.youtube.com/api/timedtext?v=slow1&lang=en&format=srv3&subtype=Translate";
	const r = await run({ url, body: official(1500, 3400), native: nativeChinese(1500, 3400), store: slowStore, googleDelay: 2200, testName: "slow-google" });
	assert.ok(r.elapsed < 6500, `must answer before the app's ~8 s timeout, took ${r.elapsed}ms`);
	assert.ok(r.google > 0 && r.google < 1500, `partial Google expected, got ${r.google}`);
	assert.equal(r.google + r.nativeLines, 1500, "every cue carries a Chinese line");
	for (const m of r.output.body.matchAll(/Official caption number (\d+)\.&#x000A;(?:译:Official caption number (\d+)\.|官方机翻第(\d+)句。)/gu)) {
		assert.equal(m[1], m[2] ?? m[3], `cue ${m[1]} got the translation of another cue`);
	}
	// Google lines come first in time, native lines after them
	const firstNative = r.output.body.search(/官方机翻/u);
	const lastGoogle = r.output.body.lastIndexOf("译:");
	assert.ok(lastGoogle < firstNative, "Google covers the beginning, YouTube's Chinese the rest");
	assert.match(r.header, /deadline=hit/);
	assert.equal(r.nativeURLs.length, 1, "native Chinese requested for a long caption Google cannot finish in time");
	const nativeURL = new URL(r.nativeURLs[0].url);
	assert.equal(nativeURL.searchParams.get("tlang"), "zh-Hans");
	assert.equal(nativeURL.searchParams.get("subtype"), "HeySayiwannaNativeZH");
	assert.equal(nativeURL.searchParams.get("v"), "slow1");
	assert.ok(!Object.keys(r.nativeURLs[0].headers).some(name => name.toLowerCase() === "accept-encoding"));
	console.log("PASS: slow Google filled seamlessly", r.header, `${r.elapsed}ms`);

	// next load of the same video: cached Google lines + more Google, still no user action
	const next = await run({ url, body: official(1500, 3400), native: nativeChinese(1500, 3400), store: slowStore, googleDelay: 5, testName: "slow-google-next" });
	assert.equal(next.google, 1500, "next load finishes with Google using the cache");
	assert.equal(next.sentRows.length, 1500 - r.google, "cached rows are not sent again");
	console.log("PASS: next load improves from cache", next.header);
}

// 3) Native track missing / not Chinese → Google part only, still in time.
{
	const r = await run({ url: "https://www.youtube.com/api/timedtext?v=slow2&lang=en&format=srv3&subtype=Translate", body: official(1500, 3400), native: official(1500, 3400, "Still English"), googleDelay: 2200, testName: "native-not-chinese" });
	assert.ok(r.elapsed < 6500);
	assert.equal(r.nativeLines, 0);
	assert.doesNotMatch(r.output.body, /Still English/u, "a non-Chinese 'native' track must never be used");
	assert.match(r.header, /native=0\(failed\)/);
	const failed = await run({ url: "https://www.youtube.com/api/timedtext?v=slow3&lang=en&format=srv3&subtype=Translate", body: official(1500, 3400), nativeStatus: 404, googleDelay: 2200, testName: "native-404" });
	assert.ok(failed.elapsed < 6500);
	assert.match(failed.header, /native=0\(failed\)/);
	// native answering too late does not hold the caption back
	const late = await run({ url: "https://www.youtube.com/api/timedtext?v=slow4&lang=en&format=srv3&subtype=Translate", body: official(1500, 3400), native: nativeChinese(1500, 3400), nativeDelay: 20000, googleDelay: 2200, testName: "native-late" });
	assert.ok(late.elapsed < 7000, `late native must not block, took ${late.elapsed}ms`);
	console.log("PASS: native unavailable → Google part only, still in time");
}

// 4) Short caption: no native request when Google succeeds.
{
	const r = await run({ url: "https://www.youtube.com/api/timedtext?v=short&lang=en&format=srv3&subtype=Translate", body: official(300, 3000), native: nativeChinese(300, 3000), testName: "short" });
	assert.equal(r.nativeURLs.length, 0, "no extra request for captions under 60 minutes when Google succeeds");
	assert.equal(r.google, r.cues.length);
	assert.match(r.header, /deadline=ok/);
	console.log("PASS: short caption unchanged", r.header);
}

// 5) Cache is bounded and per track.
{
	assert.ok(slowStore.data["HeySayiwanna.YouTubeBilingual.v46.captionCache"].length < 400000);
	const other = await run({ url: "https://www.youtube.com/api/timedtext?v=other&lang=en&format=srv3&subtype=Translate", body: official(300, 3000), store: slowStore, testName: "cache-other" });
	assert.equal(other.sentRows.length, other.cues.length, "another video does not reuse a different track's cache");
	console.log("PASS: cache per track");
}

// 6) Automatic (ASR) captions are re-segmented into sentences, so the native
//    cues do not line up 1:1: each re-segmented cue without Google gets the
//    Chinese of the native cues that fall inside it, in order, without repeats.
{
	const words = i => ["we", "talked", "about", `topic${i + 1}`, "for", "a", "while", "today"];
	const asr = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><head><wp id="1" ap="6" ah="20" av="100" rc="2" cc="40"/></head><body>${Array.from({ length: 1400 }, (_, i) => `<p t="${i * 2700}" d="1900" w="1">${words(i).map((w, k) => `<s${k ? ` t="${k * 230}"` : ""}>${k ? " " : ""}${w}</s>`).join("")}</p>`).join("")}</body></timedtext>`;
	const native = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${Array.from({ length: 1400 }, (_, i) => `<p t="${i * 2700}" d="1900">话题${i + 1}聊了一会儿</p>`).join("")}</body></timedtext>`;
	const r = await run({ url: "https://www.youtube.com/api/timedtext?v=asr1&lang=en&kind=asr&format=srv3&subtype=Translate", body: asr, native, googleDelay: 2200, testName: "asr-native" });
	assert.ok(r.elapsed < 6500, `ASR long caption in time, took ${r.elapsed}ms`);
	const parsed = [].concat(XML.parse(r.output.body).timedtext.body.p ?? []);
	const texts = parsed.map(p => JSON.stringify(p));
	const withChinese = texts.filter(t => /译:|话题/u.test(t)).length;
	const nativeNumbers = [...r.output.body.matchAll(/话题(\d+)聊/gu)].map(m => Number(m[1]));
	assert.ok(nativeNumbers.length > 0, "native fill used for ASR");
	assert.equal(new Set(nativeNumbers).size, nativeNumbers.length, "no native line used twice");
	for (let i = 1; i < nativeNumbers.length; i++) assert.ok(nativeNumbers[i] > nativeNumbers[i - 1], "native lines stay in time order");
	assert.ok(withChinese >= parsed.filter(p => JSON.stringify(p).includes("topic")).length * 0.98, `almost every ASR cue has Chinese (${withChinese}/${parsed.length})`);
	console.log(`PASS: ASR re-segmented cues filled (${r.header}, cues=${parsed.length}, ${r.elapsed}ms)`);
}

// 7) v47: official captions keep 4 concurrent Google requests (long ones too),
//    and YouTube's Chinese is requested only after ~2.5 s (does not compete with video start).
{
	const long = await run({ url: "https://www.youtube.com/api/timedtext?v=conc1&lang=en&format=srv3&subtype=Translate", body: official(1500, 3400), native: nativeChinese(1500, 3400), googleDelay: 800, testName: "long-concurrency" });
	assert.equal(long.maxActive, 4, `long official concurrency stays 4, got ${long.maxActive}`);
	assert.ok(long.nativeAt >= 2400, `native request must wait ~2.5 s, sent after ${long.nativeAt}ms`);
	const short = await run({ url: "https://www.youtube.com/api/timedtext?v=conc2&lang=en&format=srv3&subtype=Translate", body: official(700, 3000), googleDelay: 300, testName: "short-concurrency" });
	assert.equal(short.maxActive, 4, `short official concurrency unchanged, got ${short.maxActive}`);
	console.log(`PASS: concurrency long=${long.maxActive} short=${short.maxActive}, native sent at ${long.nativeAt}ms`);
}

// 8) v47: short cues between two native lines still get Chinese (largest time overlap).
{
	const own = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${Array.from({ length: 2000 }, (_, i) => `<p t="${i * 2000}" d="900">Short line ${i + 1}.</p>`).join("")}</body></timedtext>`;
	// native cues every 4 s, 3.9 s long: every second own cue gets no midpoint
	const native = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${Array.from({ length: 1000 }, (_, i) => `<p t="${i * 4000}" d="3900">中文第${i + 1}句</p>`).join("")}</body></timedtext>`;
	const r = await run({ url: "https://www.youtube.com/api/timedtext?v=gap1&lang=en&format=srv3&subtype=Translate", body: own, native, googleDelay: 2600, testName: "gap-fill" });
	const parsed = [].concat(XML.parse(r.output.body).timedtext.body.p ?? []);
	const withChinese = parsed.filter(p => /译:|中文第/u.test(JSON.stringify(p))).length;
	assert.equal(withChinese, parsed.length, `every cue has Chinese (${withChinese}/${parsed.length})`);
	console.log(`PASS: gap fill (${r.header})`);
}

// 9) v47: under an hour → all Google when Google is merely slow, YouTube's Chinese is never requested.
{
	const r = await run({ url: "https://www.youtube.com/api/timedtext?v=under1h&lang=en&format=srv3&subtype=Translate", body: official(1000, 3400), native: nativeChinese(1000, 3400), googleDelay: 2200, testName: "under-hour-slow" });
	await new Promise(resolve => setTimeout(resolve, 1700));
	assert.equal(r.nativeURLs.length, 0, "no YouTube Chinese under an hour when Google succeeds");
	assert.match(r.header, /google=1000\/1000; cached=0; new=1000; native=0\(off\); deadline=ok/);
	assert.ok(r.elapsed > 5500, `waited for Google past the long-caption limit (${r.elapsed}ms)`);
	console.log(`PASS: under an hour all Google (${r.header}, ${r.elapsed}ms)`);
}

// 10) v48: under an hour, Google 302 + Microsoft 503 → Tier-3 YouTube native rescues 100% of cues without caching machine translation!
{
	const emergencyStore = makeStore();
	const r = await run({
		url: "https://www.youtube.com/api/timedtext?v=under1h-rescue&lang=en&format=srv3&subtype=Translate",
		body: official(80, 3000),
		native: nativeChinese(80, 3000),
		store: emergencyStore,
		googleStatus: 302,
		msStatus: 503,
		testName: "under-hour-tier3-rescue",
	});
	assert.equal(r.nativeURLs.length, 1, "Tier-3 YouTube native requested on demand when Google + Microsoft both fail");
	assert.equal(r.nativeLines, 80, "all 80 cues rescued by YouTube native Chinese track");
	assert.ok(r.msRequests.length <= 2, `single-leader probe must cap failed Microsoft calls to <=2, got ${r.msRequests.length}`);
	assert.equal(r.output.headers["X-Hey-Sayiwanna-Translate-Provider"], "youtube-native-fallback");
	assert.match(r.header, /google=0\/80; cached=0; new=0; native=80\(ok\); deadline=ok/);
	assert.equal(emergencyStore.data["HeySayiwanna.YouTubeBilingual.v46.captionCache"], undefined, "emergency native fallback must not pollute persistent cache");
	console.log(`PASS: v48 Tier-3 YouTube native emergency rescue (${r.header}, msProbes=${r.msRequests.length}, ${r.elapsed}ms)`);
}

console.log("PASS: v48 two paths + Tier-3 emergency fallback verified");
process.exit(0);
