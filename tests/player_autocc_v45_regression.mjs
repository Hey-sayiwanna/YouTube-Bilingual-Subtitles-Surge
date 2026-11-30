import assert from "node:assert/strict";
import {
	concatBytes,
	decodeUtf8,
	detectMaaseaEnabledFromModulesPayload,
	encodeLenField,
	encodeStringField,
	encodeVarint,
	encodeVarintField,
	executeSurgeAutoCCRuntime,
	parseFields,
	patchGetWatchRequestBinary,
	patchGetWatchResponseBinary,
	patchPlayerRequestBinary,
	patchPlayerResponseBinary,
	patchPlayerResponseJson,
	selectBestOriginalTrackIndex,
} from "../src/YouTube.PlayerAutoCC.mjs";

// Helper builders for real YouTube InnerTube Protobuf messages
function buildCaptionTrack({ baseUrl, lang, vssId, kind = "", isTranslatable = false }) {
	const parts = [
		encodeStringField(1, baseUrl),
		encodeLenField(2, encodeLenField(1, encodeStringField(1, lang))),
		encodeStringField(3, vssId),
		encodeStringField(4, lang),
	];
	if (kind) parts.push(encodeStringField(5, kind));
	if (isTranslatable) parts.push(encodeVarintField(7, 1));
	return concatBytes(parts);
}

function buildAudioTrack({ indices = [], packed = false, audioTrackId = "", visibility = 1 }) {
	const parts = [];
	if (packed && indices.length > 0) {
		parts.push(encodeLenField(2, concatBytes(indices.map((i) => encodeVarint(i)))));
	} else {
		for (const i of indices) parts.push(encodeVarintField(2, i));
	}
	parts.push(encodeVarintField(5, visibility));
	if (audioTrackId) parts.push(encodeStringField(8, audioTrackId));
	return concatBytes(parts);
}

function buildPlayerResponse({ captionTracks, audioTracks = [], extraUnknownField = true }) {
	const tlrParts = [
		...captionTracks.map((ct) => encodeLenField(1, ct)),
		...audioTracks.map((at) => encodeLenField(2, at)),
	];
	const tlr = concatBytes(tlrParts);
	const captions = encodeLenField(51621377, tlr);
	const top = [encodeLenField(10, captions)];
	if (extraUnknownField) top.push(encodeStringField(99, "preserve-unknown-player-field"));
	return concatBytes(top);
}

// 1. Test Original-Language Selection (English video with uploaded zh-Hans track MUST pick English, NOT single-line zh-Hans!)
{
	const idx = selectBestOriginalTrackIndex([
		{ languageCode: "zh-Hans", kind: "", vssId: ".zh-Hans" },
		{ languageCode: "en", kind: "", vssId: ".en" },
		{ languageCode: "en", kind: "asr", vssId: "a.en" },
	]);
	assert.equal(idx, 1, "ASR a.en proves spoken language is English -> prefer manual English track (index 1) over zh-Hans (index 0)");

	const zhSpokenIdx = selectBestOriginalTrackIndex([
		{ languageCode: "en", kind: "", vssId: ".en" },
		{ languageCode: "zh-Hant", kind: "", vssId: ".zh-Hant" },
		{ languageCode: "zh-Hans", kind: "", vssId: ".zh-Hans" },
		{ languageCode: "zh-CN", kind: "asr", vssId: "a.zh-CN" },
	]);
	assert.equal(zhSpokenIdx, 2, "ASR a.zh-CN proves spoken language is Chinese -> prefer manual zh-Hans (index 2)");
}

// 2. Test /youtubei/v1/get_watch multi-chunk response where contents[0] is watchNext & contents[1] is playerResponse!
{
	const playerBytes = buildPlayerResponse({
		captionTracks: [
			buildCaptionTrack({ baseUrl: "https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=zh-Hans", lang: "zh-Hans", vssId: ".zh-Hans" }),
			buildCaptionTrack({ baseUrl: "https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en&kind=asr", lang: "en", vssId: "a.en", kind: "asr" }),
		],
		audioTracks: [buildAudioTrack({ indices: [0], packed: true, audioTrackId: "en.4", visibility: 1 })],
	});

	// Chunk 0: watchNextResponse only (field 3)
	const chunk0 = encodeLenField(3, encodeStringField(1, "watch-next-only"));
	// Chunk 1: playerResponse (field 2) + watchNextResponse (field 3)
	const chunk1 = concatBytes([encodeLenField(2, playerBytes), encodeLenField(3, encodeStringField(1, "watch-next-2"))]);
	const getWatchBytes = concatBytes([encodeLenField(1, chunk0), encodeLenField(1, chunk1)]);

	const res = patchGetWatchResponseBinary(getWatchBytes);
	assert.equal(res.changed, true, "must detect and patch playerResponse in contents[1]");

	const top = parseFields(res.bytes);
	const c1Fields = parseFields(top[1].val);
	const pFields = parseFields(c1Fields.find((f) => f.fn === 2).val);
	assert.equal(decodeUtf8(pFields.find((f) => f.fn === 99).val), "preserve-unknown-player-field");

	const tlrFields = parseFields(parseFields(pFields.find((f) => f.fn === 10).val).find((f) => f.fn === 51621377).val);
	const audioField = tlrFields.find((f) => f.fn === 2);
	const af = parseFields(audioField.val);
	const indices = af.filter((x) => x.fn === 2).map((x) => x.val);
	assert.deepEqual(indices, [0, 1], "packed index 0 preserved and target index 1 (en ASR) appended");
	assert.equal(af.find((x) => x.fn === 3).val, 1, "AudioTrack.defaultCaptionTrackIndex MUST be set to 1");
	assert.equal(af.find((x) => x.fn === 5).val, 2, "AudioTrack.visibility MUST be 2 (ON)");
	assert.equal(af.find((x) => x.fn === 6).val, 1, "AudioTrack.hasDefaultTrack MUST be 1 (true)");
	assert.equal(af.find((x) => x.fn === 11).val, 3, "AudioTrack.captionsInitialState MUST be 3");
	assert.equal(tlrFields.find((x) => x.fn === 6).val, 1, "Tracklist.defaultCaptionTrackIndex MUST be 1");
}

// 3. Test empty audioTracks synthesis (server sends captionTracks with zero audioTracks)
{
	const playerNoAudio = buildPlayerResponse({
		captionTracks: [buildCaptionTrack({ baseUrl: "https://www.youtube.com/api/timedtext?v=test&lang=ja", lang: "ja", vssId: "a.ja", kind: "asr" })],
		audioTracks: [],
	});
	const res = patchPlayerResponseBinary(playerNoAudio);
	assert.equal(res.changed, true);
	const tlr = parseFields(parseFields(parseFields(res.bytes).find((f) => f.fn === 10).val).find((f) => f.fn === 51621377).val);
	assert.ok(tlr.some((f) => f.fn === 2), "synthesized AudioTrack must exist");
	assert.equal(tlr.find((f) => f.fn === 4).val, 0, "defaultAudioTrackIndex synthesized as 0");
}

// 4. Test GetWatchRequest structural guard (patches valid 11-char videoId, ignores unrelated binary)
{
	const cpc = encodeVarintField(1, 0);
	const pc = encodeLenField(1, cpc);
	const validPlayerReq = concatBytes([encodeStringField(2, "dQw4w9WgXcQ"), encodeLenField(4, pc)]);
	const validGwReq = concatBytes([encodeLenField(1, encodeStringField(1, "ctx")), encodeLenField(2, validPlayerReq)]);
	const rOk = patchGetWatchRequestBinary(validGwReq);
	assert.equal(rOk.changed, true);

	const invalidGwReq = concatBytes([encodeLenField(2, concatBytes([encodeStringField(2, "not-a-vid"), encodeLenField(4, pc)]))]);
	const rSkip = patchGetWatchRequestBinary(invalidGwReq);
	assert.equal(rSkip.changed, false, "must not touch field 2 when videoId guard fails");
}

// 5. Test Smart Coexistence Isolation:
//    Case A: User WITHOUT Maasea installed -> ZERO network calls to Maasea, 100% standalone auto-captions!
//    Case B: User WITH Maasea enabled -> runs Maasea first (stripping ad field 7), then applies v45 auto-captions!
//    Case C: Maasea throws exception -> v45 catches cleanly and still delivers working auto-captions!
{
	const samplePlayer = concatBytes([
		encodeLenField(7, encodeStringField(1, "preroll-ad-slot")), // field 7 adPlacements
		buildPlayerResponse({
			captionTracks: [buildCaptionTrack({ baseUrl: "https://www.youtube.com/api/timedtext?v=1&lang=ko", lang: "ko", vssId: "a.ko", kind: "asr" })],
			audioTracks: [buildAudioTrack({ indices: [0], visibility: 1 })],
		}),
	]);

	// Case A: Non-Maasea user
	let externalGetCalls = 0;
	const nonMaaseaOut = await new Promise((resolve) => {
		const mem = new Map();
		executeSurgeAutoCCRuntime({
			argument: "AutoCC=true&AdBlockLink=auto",
			request: { url: "https://youtubei-att.googleapis.com/youtubei/v1/player?prettyPrint=false" },
			response: { status: 200, headers: { "Content-Length": "999" }, body: samplePlayer },
			storeRead: (k) => mem.get(k) ?? null,
			storeWrite: (v, k) => { mem.set(k, v); return true; },
			httpAPI: (method, path, body, cb) => {
				assert.equal(path, "/v1/modules");
				cb({ enabled: ["YouTube 自动简中双语字幕 v45", " router.com "] });
			},
			httpClient: { get: () => { externalGetCalls++; } },
			done: resolve,
		});
	});
	assert.equal(externalGetCalls, 0, "Users without Maasea MUST NEVER trigger external Maasea fetch");
	assert.equal("headers" in nonMaaseaOut, false, "MUST NOT leak stale Content-Length headers to $done");
	assert.ok(nonMaaseaOut.body instanceof Uint8Array);
	assert.equal(parseFields(nonMaaseaOut.body).some((f) => f.fn === 7), true, "Standalone mode leaves non-caption fields untouched");

	// Case B: User WITH Maasea enabled
	const mockMaaseaCode = `
		const arg = JSON.parse($argument);
		if (arg.captionLang !== "off") throw new Error("captionLang must be forced off");
		// Strip field 7 (tag 0x3a = 58) from top-level mock response
		$done({ body: $response.body });
	` + " ".repeat(1100);

	let maaseaRan = false;
	const withMaaseaOut = await new Promise((resolve) => {
		const mem = new Map([
			["yt_bilingual_maasea_code_v45", mockMaaseaCode.replace("$done({ body: $response.body });", "globalThis.__maaseaRan = true; $done({ body: $response.body });")],
			["yt_bilingual_maasea_ts_v45", String(Date.now())],
		]);
		globalThis.$response = { body: samplePlayer };
		executeSurgeAutoCCRuntime({
			argument: "AutoCC=true&AdBlockLink=auto",
			request: { url: "https://youtubei.googleapis.com/youtubei/v1/player" },
			response: { status: 200, body: samplePlayer },
			storeRead: (k) => mem.get(k) ?? null,
			storeWrite: (v, k) => { mem.set(k, v); return true; },
			httpAPI: (_m, _p, _b, cb) => cb({ enabled: ["YouTube 自动简中双语字幕 v45", "Youtube (Music) Enhance"] }),
			httpClient: { get: () => {} },
			done: (res) => {
				maaseaRan = Boolean(globalThis.__maaseaRan);
				delete globalThis.__maaseaRan;
				delete globalThis.$response;
				resolve(res);
			},
		});
	});
	assert.equal(maaseaRan, true, "When Youtube (Music) Enhance is enabled, Maasea chain runs first");
	assert.ok(withMaaseaOut.body instanceof Uint8Array);

	// Case C: Maasea throws runtime error -> AutoCC still succeeds!
	const brokenMaaseaOut = await new Promise((resolve) => {
		const mem = new Map([
			["yt_bilingual_maasea_code_v45", "throw new Error('upstream maasea broken');" + " ".repeat(1100)],
			["yt_bilingual_maasea_ts_v45", String(Date.now())],
		]);
		executeSurgeAutoCCRuntime({
			argument: "AutoCC=true&AdBlockLink=on",
			request: { url: "https://youtubei.googleapis.com/youtubei/v1/player" },
			response: { status: 200, body: samplePlayer },
			storeRead: (k) => mem.get(k) ?? null,
			storeWrite: () => true,
			done: resolve,
		});
	});
	assert.ok(brokenMaaseaOut.body instanceof Uint8Array, "Even if Maasea crashes, v45 AutoCC must still succeed");
}

// 6. Test Web JSON Player response patching
{
	const jsonRes = patchPlayerResponseJson(JSON.stringify({
		captions: {
			playerCaptionsTracklistRenderer: {
				captionTracks: [{ baseUrl: "https://www.youtube.com/api/timedtext?lang=en", languageCode: "en", vssId: "a.en", kind: "asr" }],
			},
		},
	}));
	assert.equal(jsonRes.changed, true);
	const parsed = JSON.parse(jsonRes.body);
	assert.equal(parsed.captions.playerCaptionsTracklistRenderer.audioTracks[0].defaultCaptionTrackIndex, 0);
	assert.equal(parsed.captions.playerCaptionsTracklistRenderer.audioTracks[0].visibility, "ON");
}

console.log("PASS: v45 Player & GetWatch AutoCC binary/JSON + Maasea isolation regression suite");
