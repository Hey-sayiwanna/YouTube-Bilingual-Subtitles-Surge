/**
 * Hey-sayiwanna YouTube Bilingual Subtitles v45 — Player & GetWatch Auto-Caption Engine
 *
 * 职责说明:
 * 1. 请求侧 (http-request):
 *    - 支持二进制 Protobuf (/youtubei/v1/player 与 /youtubei/v1/get_watch) 及 Web JSON (/youtubei/v1/player)。
 *    - 自动开启 PlaybackContext.ContentPlaybackContext 中的自动字幕请求标志 (id4=1, id6=1, id8=1, id9=1 / autoCaptionsDefaultOn=true)。
 *    - 对 GetWatchRequest.field 2 (PlayerRequest) 采用 11 位 ASCII videoId 结构校验守卫，绝不误改未知字段。
 *
 * 2. 响应侧 (http-response):
 *    - 完整遍历 /youtubei/v1/get_watch (StreamingWatchResponse) 的所有 contents[] 分块（修复旧版 v18 仅读 contents[0] 的漏改缺陷）。
 *    - 智能识别视频原声语言（优先依据 AudioTrack.audioTrackId 语言前缀与 ASR 自动识别轨语种反推视频原声），
 *      即使外语视频附带创作者上传的单语中文字幕，也优先默认挂载原声语言轨道以交由 timedtext 合成「原文+简中」双语字幕；
 *      若视频原声本身为中文，则优先挂载简中或繁中原生轨道。
 *    - 完整写入 iOS YouTube 20.x 必需的全部自动开启字段：
 *      AudioTrack.captionTrackIndices (field 2, unpacked varint)、
 *      AudioTrack.defaultCaptionTrackIndex (field 3)、
 *      AudioTrack.visibility = 2 (field 5, ON)、
 *      AudioTrack.hasDefaultTrack = true (field 6)、
 *      AudioTrack.captionsInitialState = 3 (field 11, CAPTIONS_INITIAL_STATE_ON_REQUIRED)；
 *      若响应缺失 audioTracks 则自动补齐默认 AudioTrack。
 *    - 仅向 Surge $done 返回 { body }，绝不回传带旧 Content-Length 的 $response.headers。
 *
 * 3. 智能可选去广告联动 (AdBlockLink = auto | on | off):
 *    - 默认 auto：通过 Surge 本地零网络开销接口 $httpAPI("GET", "/v1/modules") 检测本机是否启用了 Maasea「Youtube (Music) Enhance」。
 *    - 未安装或未启用该模块的用户：100% 纯本地独立运行，零外部网络请求，不影响任何 YouTube Premium 或纯字幕用户。
 *    - 已启用该模块的用户：自动缓存并以 captionLang="off" 先执行 Maasea 的 player/get_watch 去广告与后台播放/画中画逻辑，
 *      再叠加本脚本的原声自动双语字幕补丁；任何网络超时或异常均自动 try/catch 降级回纯本地字幕逻辑，确保字幕永不中断。
 */

const MAASEA_DETECT_CACHE_KEY = "yt_bilingual_maasea_enabled_v45";
const MAASEA_DETECT_TTL_MS = 30 * 1000;
const MAASEA_CODE_CACHE_KEY = "yt_bilingual_maasea_code_v45";
const MAASEA_CODE_TS_KEY = "yt_bilingual_maasea_ts_v45";
const MAASEA_SCRIPT_URL = "https://raw.githubusercontent.com/Maasea/sgmodule/master/Script/Youtube/youtube.response.js";
const MAASEA_CODE_TTL_MS = 24 * 3600 * 1000;

const CHINESE_PRIMARY_CODES = new Set(["zh", "cmn", "yue", "wuu", "nan", "hak", "gan", "hsn", "cdo"]);

const DEFAULT_TRANSLATION_LANGUAGES = [
	["zh-Hans", "中文（简体）"],
	["zh-Hant", "中文（繁體）"],
	["en", "English"],
	["ja", "日本語"],
	["ko", "한국어"],
	["es", "Español"],
	["fr", "Français"],
	["de", "Deutsch"],
	["ru", "Русский"],
];

// ---------------- UTF-8 编解码 ----------------
const utf8Decoder = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8", { fatal: false }) : null;
const utf8Encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

export function decodeUtf8(u8) {
	if (!u8 || u8.length === 0) return "";
	if (utf8Decoder) return utf8Decoder.decode(u8);
	let out = "";
	let i = 0;
	while (i < u8.length) {
		const c = u8[i++];
		if (c < 128) out += String.fromCharCode(c);
		else if (c > 191 && c < 224) out += String.fromCharCode(((c & 31) << 6) | (u8[i++] & 63));
		else if (c > 239 && c < 365) {
			const u = (((c & 7) << 18) | ((u8[i++] & 63) << 12) | ((u8[i++] & 63) << 6) | (u8[i++] & 63)) - 0x10000;
			out += String.fromCharCode(0xd800 + (u >> 10), 0xdc00 + (u & 1023));
		} else {
			out += String.fromCharCode(((c & 15) << 12) | ((u8[i++] & 63) << 6) | (u8[i++] & 63));
		}
	}
	return out;
}

export function encodeUtf8(str) {
	if (utf8Encoder) return utf8Encoder.encode(str);
	const arr = [];
	for (let i = 0; i < str.length; i++) {
		let c = str.charCodeAt(i);
		if (c < 0x80) arr.push(c);
		else if (c < 0x800) arr.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
		else if (c >= 0xd800 && c <= 0xdbff) {
			const low = str.charCodeAt(++i);
			c = 0x10000 + (((c & 0x3ff) << 10) | (low & 0x3ff));
			arr.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
		} else {
			arr.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
		}
	}
	return new Uint8Array(arr);
}

// ---------------- 零依赖 Protobuf Wire 编解码 ----------------
export function readVarint(buf, pos) {
	let val = 0;
	let mult = 1;
	const n = buf.length;
	while (pos < n) {
		const b = buf[pos++];
		val += (b & 0x7f) * mult;
		if ((b & 0x80) === 0) return { val, pos };
		mult *= 128;
	}
	throw new Error("Truncated varint");
}

export function encodeVarint(num) {
	const bytes = [];
	let v = Math.floor(num);
	if (v < 0) {
		// Protobuf 负数 int32 标准 10 字节补码 varint
		let big = BigInt(v) & ((1n << 64n) - 1n);
		while (big >= 128n) {
			bytes.push(Number(big & 0x7fn) | 0x80);
			big >>= 7n;
		}
		bytes.push(Number(big));
		return new Uint8Array(bytes);
	}
	while (v >= 128) {
		bytes.push((v % 128) | 0x80);
		v = Math.floor(v / 128);
	}
	bytes.push(v);
	return new Uint8Array(bytes);
}

export function concatBytes(chunks) {
	let total = 0;
	for (let i = 0; i < chunks.length; i++) total += chunks[i].length;
	const out = new Uint8Array(total);
	let offset = 0;
	for (let i = 0; i < chunks.length; i++) {
		out.set(chunks[i], offset);
		offset += chunks[i].length;
	}
	return out;
}

export function encodeVarintField(fieldNum, val) {
	return concatBytes([encodeVarint(fieldNum * 8 + 0), encodeVarint(val)]);
}

export function encodeLenField(fieldNum, payloadBytes) {
	return concatBytes([encodeVarint(fieldNum * 8 + 2), encodeVarint(payloadBytes.length), payloadBytes]);
}

export function encodeStringField(fieldNum, str) {
	return encodeLenField(fieldNum, encodeUtf8(str));
}

export function parseFields(buf) {
	const fields = [];
	let pos = 0;
	const n = buf.length;
	while (pos < n) {
		const start = pos;
		const t = readVarint(buf, pos);
		pos = t.pos;
		const wt = t.val % 8;
		const fn = Math.floor(t.val / 8);
		if (fn <= 0) throw new Error("Invalid field number 0");
		let val;
		if (wt === 0) {
			const v = readVarint(buf, pos);
			val = v.val;
			pos = v.pos;
		} else if (wt === 1) {
			if (pos + 8 > n) throw new Error("Truncated fixed64");
			val = buf.subarray(pos, pos + 8);
			pos += 8;
		} else if (wt === 2) {
			const l = readVarint(buf, pos);
			pos = l.pos;
			if (pos + l.val > n) throw new Error("Truncated length-delimited field");
			val = buf.subarray(pos, pos + l.val);
			pos += l.val;
		} else if (wt === 5) {
			if (pos + 4 > n) throw new Error("Truncated fixed32");
			val = buf.subarray(pos, pos + 4);
			pos += 4;
		} else {
			throw new Error("Unsupported wireType " + wt);
		}
		fields.push({ fn, wt, val, raw: buf.subarray(start, pos) });
	}
	return fields;
}

// ---------------- 参数解析 ----------------
export function parseAutoCCArgs(rawArg) {
	const cfg = {
		autoCC: true,
		adblockLink: "auto", // auto | on | off
		debug: false,
	};
	if (!rawArg) return cfg;

	let obj = null;
	if (typeof rawArg === "object") {
		obj = rawArg;
	} else if (typeof rawArg === "string") {
		const s = rawArg.trim();
		if (s.startsWith("{")) {
			try {
				obj = JSON.parse(s);
			} catch (_) {}
		}
		if (!obj) {
			obj = {};
			for (const part of s.split("&")) {
				const eq = part.indexOf("=");
				if (eq > 0) {
					const k = decodeURIComponent(part.slice(0, eq).trim());
					const v = decodeURIComponent(part.slice(eq + 1).trim()).replace(/^"|"$/g, "");
					obj[k] = v;
				}
			}
		}
	}
	if (!obj) return cfg;

	const rawAuto = obj.AutoCC ?? obj.autoCC;
	if (rawAuto !== undefined) {
		const v = String(rawAuto).trim().toLowerCase();
		if (v === "false" || v === "0" || v === "off" || v === "关闭" || v === "否") cfg.autoCC = false;
		else if (v === "true" || v === "1" || v === "on" || v === "开启" || v === "是") cfg.autoCC = true;
	}

	const rawLink = obj.AdBlockLink ?? obj.adblockLink;
	if (rawLink !== undefined) {
		const v = String(rawLink).trim().toLowerCase();
		if (v === "off" || v === "false" || v === "0" || v === "关闭" || v === "禁用") cfg.adblockLink = "off";
		else if (v === "on" || v === "true" || v === "1" || v === "开启" || v === "强制") cfg.adblockLink = "on";
		else cfg.adblockLink = "auto";
	}

	const rawDebug = obj.Debug ?? obj.debug ?? obj.LogLevel;
	if (rawDebug !== undefined) {
		const v = String(rawDebug).trim().toLowerCase();
		cfg.debug = v === "true" || v === "1" || v === "debug" || v === "all";
	}
	return cfg;
}

// ---------------- 原声语言字幕轨智能选择算法 ----------------
function normalizeLang(code) {
	return String(code || "").trim().replaceAll("_", "-").toLowerCase();
}

function primarySubtag(code) {
	return normalizeLang(code).split("-")[0] || "";
}

function isChinesePrimary(code) {
	return CHINESE_PRIMARY_CODES.has(primarySubtag(code));
}

function isSimplifiedChineseCode(code) {
	const norm = normalizeLang(code);
	return norm === "zh-hans" || norm === "zh-cn" || norm === "zh-sg" || norm === "zh";
}

function isTraditionalChineseCode(code) {
	const norm = normalizeLang(code);
	return norm === "zh-hant" || norm === "zh-tw" || norm === "zh-hk" || norm === "zh-mo";
}

/**
 * 为给定的字幕轨道数组与当前音轨选择最佳默认字幕轨道索引
 * tracks: Array<{ languageCode: string, kind: string, vssId: string, nameText?: string }>
 * audioTrackId?: string (例如 "en.4", "ja.0", "zh-Hans.2")
 */
export function selectBestOriginalTrackIndex(tracks, audioTrackId = "") {
	if (!Array.isArray(tracks) || tracks.length === 0) return -1;

	const enriched = tracks.map((t, idx) => {
		const lang = normalizeLang(t.languageCode);
		const primary = primarySubtag(lang);
		const vss = String(t.vssId || "").trim();
		const kind = String(t.kind || "").trim().toLowerCase();
		const isAsr = kind === "asr" || vss.toLowerCase().startsWith("a.");
		return { idx, lang, primary, isAsr };
	});

	// 1. 从 audioTrackId (如 "en.4") 或 ASR 自动语音识别轨反推视频真实原声语种
	let spokenLang = "";
	if (audioTrackId && typeof audioTrackId === "string") {
		const dot = audioTrackId.indexOf(".");
		const prefix = normalizeLang(dot > 0 ? audioTrackId.slice(0, dot) : audioTrackId);
		if (prefix && enriched.some((t) => t.primary === primarySubtag(prefix))) {
			spokenLang = prefix;
		}
	}
	if (!spokenLang) {
		const asrTrack = enriched.find((t) => t.isAsr && t.primary);
		if (asrTrack) spokenLang = asrTrack.lang;
	}

	if (spokenLang) {
		const spokenPrimary = primarySubtag(spokenLang);
		// 原声为中文：优先简中人工轨 -> 繁中人工轨 -> 中文 ASR 轨
		if (isChinesePrimary(spokenPrimary)) {
			const zhSimpManual = enriched.find((t) => !t.isAsr && isSimplifiedChineseCode(t.lang));
			if (zhSimpManual) return zhSimpManual.idx;
			const zhTradManual = enriched.find((t) => !t.isAsr && isTraditionalChineseCode(t.lang));
			if (zhTradManual) return zhTradManual.idx;
			const zhAnyManual = enriched.find((t) => !t.isAsr && isChinesePrimary(t.primary));
			if (zhAnyManual) return zhAnyManual.idx;
			const zhAsr = enriched.find((t) => isChinesePrimary(t.primary));
			if (zhAsr) return zhAsr.idx;
		} else {
			// 原声为外语（如 en / ja / ko / es）：优先同语种精确匹配人工轨 -> 同主语种人工轨 -> 同主语种 ASR 轨
			// 绝不误选创作者附带上传的单语 zh-Hans 轨，从而确保由 timedtext 稳定输出「原声+简中」双语字幕
			const exactManual = enriched.find((t) => !t.isAsr && t.lang === spokenLang);
			if (exactManual) return exactManual.idx;
			const primaryManual = enriched.find((t) => !t.isAsr && t.primary === spokenPrimary);
			if (primaryManual) return primaryManual.idx;
			const primaryAsr = enriched.find((t) => t.isAsr && t.primary === spokenPrimary);
			if (primaryAsr) return primaryAsr.idx;
		}
	}

	// 2. 无 audioTrackId 且无 ASR 轨（纯人工上传多语字幕视频）：
	// 若存在非中文外语轨，优先常见外语原声 (en -> ja -> ko -> 首条非中文轨)；仅当全部轨道均为中文时才选简中/繁中
	const nonChinese = enriched.filter((t) => t.primary && !isChinesePrimary(t.primary));
	if (nonChinese.length > 0) {
		for (const pref of ["en", "ja", "ko"]) {
			const hit = nonChinese.find((t) => t.primary === pref);
			if (hit) return hit.idx;
		}
		return nonChinese[0].idx;
	}

	const zhSimp = enriched.find((t) => isSimplifiedChineseCode(t.lang));
	if (zhSimp) return zhSimp.idx;
	return 0;
}

// ---------------- 请求侧补丁 (PlayerRequest & GetWatchRequest) ----------------
function patchContentPlaybackContextBinary(cpcBytes) {
	const fields = parseFields(cpcBytes);
	const keep = fields.filter((f) => f.fn !== 4 && f.fn !== 6 && f.fn !== 8 && f.fn !== 9).map((f) => f.raw);
	keep.push(
		encodeVarintField(4, 1),
		encodeVarintField(6, 1),
		encodeVarintField(8, 1),
		encodeVarintField(9, 1),
	);
	return concatBytes(keep);
}

export function patchPlayerRequestBinary(reqBytes) {
	try {
		const top = parseFields(reqBytes);
		const f4Idx = top.findIndex((f) => f.fn === 4 && f.wt === 2);
		if (f4Idx < 0) return { bytes: reqBytes, changed: false };

		const pcFields = parseFields(top[f4Idx].val);
		const f1Idx = pcFields.findIndex((f) => f.fn === 1 && f.wt === 2);
		if (f1Idx < 0) return { bytes: reqBytes, changed: false };

		const newCpc = patchContentPlaybackContextBinary(pcFields[f1Idx].val);
		pcFields[f1Idx] = { raw: encodeLenField(1, newCpc) };
		const newPc = encodeLenField(4, concatBytes(pcFields.map((x) => x.raw)));
		const out = top.map((f, idx) => (idx === f4Idx ? newPc : f.raw));
		return { bytes: concatBytes(out), changed: true };
	} catch (_) {
		return { bytes: reqBytes, changed: false };
	}
}

function isValidYoutubeVideoIdBytes(u8) {
	if (!u8 || u8.length !== 11) return false;
	for (let i = 0; i < 11; i++) {
		const c = u8[i];
		const ok =
			(c >= 0x30 && c <= 0x39) || // 0-9
			(c >= 0x41 && c <= 0x5a) || // A-Z
			(c >= 0x61 && c <= 0x7a) || // a-z
			c === 0x2d ||               // -
			c === 0x5f;                 // _
		if (!ok) return false;
	}
	return true;
}

export function patchGetWatchRequestBinary(reqBytes) {
	try {
		const top = parseFields(reqBytes);
		const f2Idx = top.findIndex((f) => f.fn === 2 && f.wt === 2);
		if (f2Idx < 0) return { bytes: reqBytes, changed: false };

		// 结构校验守卫：确认 field 2 确实是携带 11 位合法 videoId 的嵌套 PlayerRequest
		const innerFields = parseFields(top[f2Idx].val);
		const vidField = innerFields.find((f) => f.fn === 2 && f.wt === 2);
		if (!vidField || !isValidYoutubeVideoIdBytes(vidField.val)) {
			return { bytes: reqBytes, changed: false };
		}

		const patchedInner = patchPlayerRequestBinary(top[f2Idx].val);
		if (!patchedInner.changed) return { bytes: reqBytes, changed: false };

		const out = top.map((f, idx) => (idx === f2Idx ? encodeLenField(2, patchedInner.bytes) : f.raw));
		return { bytes: concatBytes(out), changed: true };
	} catch (_) {
		return { bytes: reqBytes, changed: false };
	}
}

export function patchPlayerRequestJson(jsonStr) {
	try {
		const obj = JSON.parse(jsonStr);
		if (obj?.playbackContext?.contentPlaybackContext && typeof obj.playbackContext.contentPlaybackContext === "object") {
			obj.playbackContext.contentPlaybackContext.autoCaptionsDefaultOn = true;
			return { body: JSON.stringify(obj), changed: true };
		}
	} catch (_) {}
	return { body: jsonStr, changed: false };
}

// ---------------- 响应侧补丁 (PlayerResponse & GetWatchResponse) ----------------
function encodeTranslationLanguage(langCode, displayText) {
	const run = encodeStringField(1, displayText);
	const formattedStr = encodeLenField(1, run);
	return concatBytes([encodeStringField(1, langCode), encodeLenField(2, formattedStr)]);
}

function patchCaptionTrackBinary(ctBytes) {
	const fields = parseFields(ctBytes);
	let languageCode = "";
	let kind = "";
	let vssId = "";

	const outChunks = [];
	for (const f of fields) {
		if (f.fn === 3 && f.wt === 2) vssId = decodeUtf8(f.val);
		else if (f.fn === 4 && f.wt === 2) languageCode = decodeUtf8(f.val);
		else if (f.fn === 5 && f.wt === 2) kind = decodeUtf8(f.val);
		if (f.fn === 7) continue; // 重写 isTranslatable = true
		outChunks.push(f.raw);
	}
	outChunks.push(encodeVarintField(7, 1));
	return {
		meta: { languageCode, kind, vssId },
		bytes: concatBytes(outChunks),
	};
}

function parseAudioTrackIndices(fields) {
	const indices = [];
	for (const f of fields) {
		if (f.fn !== 2) continue;
		if (f.wt === 0) {
			indices.push(f.val);
		} else if (f.wt === 2) {
			let pos = 0;
			while (pos < f.val.length) {
				const v = readVarint(f.val, pos);
				indices.push(v.val);
				pos = v.pos;
			}
		}
	}
	return indices;
}

function patchAudioTrackBinary(atBytes, captionMetas) {
	const fields = parseFields(atBytes);
	let audioTrackId = "";
	for (const f of fields) {
		if (f.fn === 8 && f.wt === 2) {
			audioTrackId = decodeUtf8(f.val);
			break;
		}
	}

	const targetIdx = selectBestOriginalTrackIndex(captionMetas, audioTrackId);
	if (targetIdx < 0) return { bytes: atBytes, targetIdx: 0 };

	const indices = parseAudioTrackIndices(fields);
	if (!indices.includes(targetIdx)) {
		indices.push(targetIdx);
	}

	const outChunks = [];
	// 使用 unpacked varint 写入 field 2 (兼容 YouTube Protobuf2 AudioTrack 定义)
	for (const idxVal of indices) {
		outChunks.push(encodeVarintField(2, idxVal));
	}
	outChunks.push(encodeVarintField(3, targetIdx)); // defaultCaptionTrackIndex = targetIdx
	for (const f of fields) {
		if (f.fn === 2 || f.fn === 3 || f.fn === 5 || f.fn === 6 || f.fn === 11) continue;
		outChunks.push(f.raw);
	}
	outChunks.push(
		encodeVarintField(5, 2),  // visibility = ON (2)
		encodeVarintField(6, 1),  // hasDefaultTrack = true
		encodeVarintField(11, 3), // captionsInitialState = CAPTIONS_INITIAL_STATE_ON_REQUIRED (3)
	);
	return { bytes: concatBytes(outChunks), targetIdx };
}

function buildSynthesizedAudioTrack(targetIdx) {
	return concatBytes([
		encodeVarintField(2, targetIdx),
		encodeVarintField(3, targetIdx),
		encodeVarintField(5, 2),
		encodeVarintField(6, 1),
		encodeVarintField(11, 3),
	]);
}

function patchTracklistRendererBinary(tlrBytes) {
	const fields = parseFields(tlrBytes);
	const captionMetas = [];
	const patchedCaptionRaws = [];
	const origAudioFields = [];
	const existingTransLangs = [];
	const existingTransCodes = new Set();
	let defaultAudioIdx = null;
	const unknownOtherRaws = [];

	for (const f of fields) {
		if (f.fn === 1 && f.wt === 2) {
			const patched = patchCaptionTrackBinary(f.val);
			captionMetas.push(patched.meta);
			patchedCaptionRaws.push(encodeLenField(1, patched.bytes));
		} else if (f.fn === 2 && f.wt === 2) {
			origAudioFields.push(f.val);
		} else if (f.fn === 3 && f.wt === 2) {
			existingTransLangs.push(f.raw);
			try {
				const tf = parseFields(f.val);
				const lc = tf.find((x) => x.fn === 1 && x.wt === 2);
				if (lc) existingTransCodes.add(normalizeLang(decodeUtf8(lc.val)));
			} catch (_) {}
		} else if (f.fn === 4 && f.wt === 0) {
			defaultAudioIdx = f.val;
		} else if (f.fn === 6) {
			// defaultCaptionTrackIndex 在下方统一写入
			continue;
		} else {
			unknownOtherRaws.push(f.raw);
		}
	}

	if (captionMetas.length === 0) {
		return { bytes: tlrBytes, changed: false };
	}

	const globalTargetIdx = selectBestOriginalTrackIndex(captionMetas, "");
	const patchedAudioRaws = [];
	let primaryTargetIdx = globalTargetIdx;

	if (origAudioFields.length > 0) {
		const activeAudioPos =
			defaultAudioIdx !== null && defaultAudioIdx >= 0 && defaultAudioIdx < origAudioFields.length
				? defaultAudioIdx
				: 0;
		for (let i = 0; i < origAudioFields.length; i++) {
			const pAudio = patchAudioTrackBinary(origAudioFields[i], captionMetas);
			if (i === activeAudioPos) primaryTargetIdx = pAudio.targetIdx;
			patchedAudioRaws.push(encodeLenField(2, pAudio.bytes));
		}
	} else {
		// 若服务端未下发 audioTracks，合成一条默认开启的 AudioTrack 并设 defaultAudioTrackIndex = 0
		patchedAudioRaws.push(encodeLenField(2, buildSynthesizedAudioTrack(globalTargetIdx)));
		defaultAudioIdx = 0;
	}

	// 确保翻译菜单中至少包含简体中文与常用语言
	for (const [code, label] of DEFAULT_TRANSLATION_LANGUAGES) {
		if (!existingTransCodes.has(normalizeLang(code))) {
			existingTransLangs.push(encodeLenField(3, encodeTranslationLanguage(code, label)));
		}
	}

	const outChunks = [
		...patchedCaptionRaws,
		...patchedAudioRaws,
		...existingTransLangs,
	];
	if (defaultAudioIdx !== null) {
		outChunks.push(encodeVarintField(4, defaultAudioIdx));
	}
	outChunks.push(encodeVarintField(6, primaryTargetIdx));
	for (const unk of unknownOtherRaws) outChunks.push(unk);

	return { bytes: concatBytes(outChunks), changed: true };
}

export function patchPlayerResponseBinary(playerBytes) {
	try {
		const top = parseFields(playerBytes);
		const f10Idx = top.findIndex((f) => f.fn === 10 && f.wt === 2);
		if (f10Idx < 0) return { bytes: playerBytes, changed: false };

		const capFields = parseFields(top[f10Idx].val);
		const tlrIdx = capFields.findIndex((f) => f.fn === 51621377 && f.wt === 2);
		if (tlrIdx < 0) return { bytes: playerBytes, changed: false };

		const patchedTlr = patchTracklistRendererBinary(capFields[tlrIdx].val);
		if (!patchedTlr.changed) return { bytes: playerBytes, changed: false };

		capFields[tlrIdx] = { raw: encodeLenField(51621377, patchedTlr.bytes) };
		const newF10 = encodeLenField(10, concatBytes(capFields.map((x) => x.raw)));
		const out = top.map((f, idx) => (idx === f10Idx ? newF10 : f.raw));
		return { bytes: concatBytes(out), changed: true };
	} catch (_) {
		return { bytes: playerBytes, changed: false };
	}
}

export function patchGetWatchResponseBinary(watchBytes) {
	try {
		const top = parseFields(watchBytes);
		let anyChanged = false;
		const out = [];

		// 完整遍历 StreamingWatchResponse 的所有 contents (field 1) 分块
		for (const f of top) {
			if (f.fn === 1 && f.wt === 2) {
				try {
					const cFields = parseFields(f.val);
					let chunkChanged = false;
					const newCFields = cFields.map((cf) => {
						if (cf.fn === 2 && cf.wt === 2) {
							const pRes = patchPlayerResponseBinary(cf.val);
							if (pRes.changed) {
								chunkChanged = true;
								anyChanged = true;
								return encodeLenField(2, pRes.bytes);
							}
						}
						return cf.raw;
					});
					if (chunkChanged) {
						out.push(encodeLenField(1, concatBytes(newCFields)));
						continue;
					}
				} catch (_) {}
			}
			out.push(f.raw);
		}
		return anyChanged ? { bytes: concatBytes(out), changed: true } : { bytes: watchBytes, changed: false };
	} catch (_) {
		return { bytes: watchBytes, changed: false };
	}
}

export function patchPlayerResponseJson(jsonStr) {
	try {
		const obj = JSON.parse(jsonStr);
		const tlr = obj?.captions?.playerCaptionsTracklistRenderer;
		if (!tlr || !Array.isArray(tlr.captionTracks) || tlr.captionTracks.length === 0) {
			return { body: jsonStr, changed: false };
		}
		tlr.captionTracks = tlr.captionTracks.map((ct) => ({ ...ct, isTranslatable: true }));
		const targetIdx = selectBestOriginalTrackIndex(tlr.captionTracks, "");
		if (Array.isArray(tlr.audioTracks) && tlr.audioTracks.length > 0) {
			tlr.audioTracks = tlr.audioTracks.map((at) => {
				const idx = selectBestOriginalTrackIndex(tlr.captionTracks, at?.audioTrackId || "");
				const indices = Array.isArray(at.captionTrackIndices) ? [...at.captionTrackIndices] : [];
				if (!indices.includes(idx)) indices.push(idx);
				return {
					...at,
					captionTrackIndices: indices,
					defaultCaptionTrackIndex: idx,
					visibility: "ON",
					hasDefaultTrack: true,
					captionsInitialState: "CAPTIONS_INITIAL_STATE_ON_REQUIRED",
				};
			});
		} else {
			tlr.audioTracks = [
				{
					captionTrackIndices: [targetIdx],
					defaultCaptionTrackIndex: targetIdx,
					visibility: "ON",
					hasDefaultTrack: true,
					captionsInitialState: "CAPTIONS_INITIAL_STATE_ON_REQUIRED",
				},
			];
			tlr.defaultAudioTrackIndex = 0;
		}
		tlr.defaultCaptionTrackIndex = targetIdx;
		return { body: JSON.stringify(obj), changed: true };
	} catch (_) {
		return { body: jsonStr, changed: false };
	}
}

// ---------------- Surge 本地模块状态检测与可选 Maasea 链式联动 ----------------
export function detectMaaseaEnabledFromModulesPayload(apiRes) {
	if (!apiRes || typeof apiRes !== "object") return false;
	const maaseaRe = /youtube\s*\(music\)\s*enhance|youtube\.enhance|maasea\/sgmodule/i;

	if (Array.isArray(apiRes.enabled)) {
		for (const name of apiRes.enabled) {
			if (typeof name === "string" && maaseaRe.test(name)) return true;
		}
	}
	if (Array.isArray(apiRes.modules)) {
		for (const mod of apiRes.modules) {
			if (!mod || mod.enabled !== true) continue;
			if (
				(typeof mod.name === "string" && maaseaRe.test(mod.name)) ||
				(typeof mod.path === "string" && maaseaRe.test(mod.path)) ||
				(typeof mod.header?.name === "string" && maaseaRe.test(mod.header.name))
			) {
				return true;
			}
		}
	}
	return false;
}

function checkShouldChainMaasea(cfg, env, cb) {
	if (cfg.adblockLink === "off") return cb(false);
	if (cfg.adblockLink === "on") return cb(true);

	// auto 模式：优先检查 30s 本地短期缓存，随后调用 Surge 内置零网络开销的 $httpAPI("GET", "/v1/modules")
	try {
		const rawCache = env.storeRead(MAASEA_DETECT_CACHE_KEY);
		if (rawCache) {
			const parsed = JSON.parse(rawCache);
			if (parsed && typeof parsed.ts === "number" && Date.now() - parsed.ts < MAASEA_DETECT_TTL_MS) {
				return cb(Boolean(parsed.enabled));
			}
		}
	} catch (_) {}

	if (typeof env.httpAPI !== "function") {
		// 非 Surge 环境或无 $httpAPI 时默认不加载外部脚本，确保 100% 独立安全
		return cb(false);
	}

	let settled = false;
	const timer = setTimeout(() => {
		if (!settled) {
			settled = true;
			cb(false);
		}
	}, 400);

	try {
		env.httpAPI("GET", "/v1/modules", null, (res) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			const enabled = detectMaaseaEnabledFromModulesPayload(res);
			try {
				env.storeWrite(JSON.stringify({ ts: Date.now(), enabled }), MAASEA_DETECT_CACHE_KEY);
			} catch (_) {}
			cb(enabled);
		});
	} catch (_) {
		if (!settled) {
			settled = true;
			clearTimeout(timer);
			cb(false);
		}
	}
}

function loadMaaseaScript(env, cb) {
	let cachedCode = null;
	let cachedTs = 0;
	try {
		cachedCode = env.storeRead(MAASEA_CODE_CACHE_KEY);
		cachedTs = Number(env.storeRead(MAASEA_CODE_TS_KEY) || "0");
	} catch (_) {}

	const now = Date.now();
	if (cachedCode && cachedCode.length > 1000 && now - cachedTs < MAASEA_CODE_TTL_MS) {
		return cb(cachedCode);
	}
	if (!env.httpClient || typeof env.httpClient.get !== "function") {
		return cb(cachedCode || null);
	}
	if (cachedCode && cachedCode.length > 1000) {
		// 已有可用缓存时立即返回，后台异步刷新
		env.httpClient.get({ url: MAASEA_SCRIPT_URL, timeout: 5 }, (err, resp, data) => {
			if (!err && resp && resp.status === 200 && typeof data === "string" && data.length > 1000) {
				try {
					env.storeWrite(data, MAASEA_CODE_CACHE_KEY);
					env.storeWrite(String(Date.now()), MAASEA_CODE_TS_KEY);
				} catch (_) {}
			}
		});
		return cb(cachedCode);
	}

	env.httpClient.get({ url: MAASEA_SCRIPT_URL, timeout: 3.5 }, (err, resp, data) => {
		if (!err && resp && resp.status === 200 && typeof data === "string" && data.length > 1000) {
			try {
				env.storeWrite(data, MAASEA_CODE_CACHE_KEY);
				env.storeWrite(String(Date.now()), MAASEA_CODE_TS_KEY);
			} catch (_) {}
			return cb(data);
		}
		return cb(null);
	});
}

export function executeSurgeAutoCCRuntime(customEnv = null) {
	const realDone = customEnv?.done ?? (typeof $done !== "undefined" ? $done : () => {});
	const req = customEnv?.request ?? (typeof $request !== "undefined" ? $request : {});
	const resp = customEnv?.response ?? (typeof $response !== "undefined" ? $response : undefined);
	const rawArg = customEnv?.argument ?? (typeof $argument !== "undefined" ? $argument : "");
	const env = {
		storeRead: customEnv?.storeRead ?? ((k) => (typeof $persistentStore !== "undefined" ? $persistentStore.read(k) : null)),
		storeWrite: customEnv?.storeWrite ?? ((v, k) => (typeof $persistentStore !== "undefined" ? $persistentStore.write(v, k) : false)),
		httpAPI: customEnv?.httpAPI ?? (typeof $httpAPI === "function" ? $httpAPI : undefined),
		httpClient: customEnv?.httpClient ?? (typeof $httpClient !== "undefined" ? $httpClient : undefined),
	};

	let finished = false;
	const safetyTimer = setTimeout(() => {
		if (!finished) {
			finished = true;
			realDone({});
		}
	}, 8500);

	function finish(out) {
		if (finished) return;
		finished = true;
		clearTimeout(safetyTimer);
		realDone(out || {});
	}

	const cfg = parseAutoCCArgs(rawArg);
	let pathname = "";
	try {
		pathname = new URL(req.url || "https://youtubei.googleapis.com").pathname;
	} catch (_) {}

	// 1) HTTP-REQUEST 处理
	if (resp === undefined) {
		if (!cfg.autoCC || !req.body) return finish({});
		if (typeof req.body === "string") {
			if (pathname === "/youtubei/v1/player") {
				const r = patchPlayerRequestJson(req.body);
				return finish(r.changed ? { body: r.body } : {});
			}
			return finish({});
		}
		if (req.body instanceof Uint8Array) {
			if (pathname === "/youtubei/v1/player") {
				const r = patchPlayerRequestBinary(req.body);
				return finish(r.changed ? { body: r.bytes } : {});
			}
			if (pathname === "/youtubei/v1/get_watch") {
				const r = patchGetWatchRequestBinary(req.body);
				return finish(r.changed ? { body: r.bytes } : {});
			}
		}
		return finish({});
	}

	// 2) HTTP-RESPONSE 处理 (Web JSON 分支无需链式调用二进制 Maasea)
	if (typeof resp.body === "string") {
		if (!cfg.autoCC || pathname !== "/youtubei/v1/player") return finish({});
		const r = patchPlayerResponseJson(resp.body);
		return finish(r.changed ? { body: r.body } : {});
	}

	if (!(resp.body instanceof Uint8Array) || resp.body.length === 0) {
		return finish({});
	}

	const applyAutoCaptionOnBinary = (inputBytes, maaseaModified) => {
		if (!cfg.autoCC) {
			return finish(maaseaModified ? { body: inputBytes } : {});
		}
		let patched = { bytes: inputBytes, changed: false };
		if (pathname === "/youtubei/v1/get_watch") {
			patched = patchGetWatchResponseBinary(inputBytes);
		} else if (pathname === "/youtubei/v1/player") {
			patched = patchPlayerResponseBinary(inputBytes);
		}
		if (patched.changed || maaseaModified) {
			return finish({ body: patched.bytes });
		}
		return finish({});
	};

	checkShouldChainMaasea(cfg, env, (shouldChain) => {
		if (!shouldChain) {
			return applyAutoCaptionOnBinary(resp.body, false);
		}
		loadMaaseaScript(env, (maaseaCode) => {
			if (!maaseaCode) {
				return applyAutoCaptionOnBinary(resp.body, false);
			}
			let maaseaSettled = false;
			const maaseaTimer = setTimeout(() => {
				if (!maaseaSettled) {
					maaseaSettled = true;
					applyAutoCaptionOnBinary(resp.body, false);
				}
			}, 3500);

			// 固定以 captionLang="off" 运行 Maasea，使其仅执行去广告与后台播放/画中画解锁，绝不抢改字幕轨
			const maaseaArg = JSON.stringify({
				captionLang: "off",
				blockUpload: true,
				blockImmersive: true,
				blockShorts: false,
				debug: cfg.debug,
			});

			try {
				const runner = new Function("$done", "$argument", maaseaCode);
				runner((maaseaRes) => {
					if (maaseaSettled) return;
					maaseaSettled = true;
					clearTimeout(maaseaTimer);

					let nextBytes = resp.body;
					let modified = false;
					if (maaseaRes && typeof maaseaRes === "object") {
						if (maaseaRes.body instanceof Uint8Array) {
							nextBytes = maaseaRes.body;
							modified = true;
						} else if (maaseaRes.bodyBytes instanceof Uint8Array) {
							nextBytes = maaseaRes.bodyBytes;
							modified = true;
						} else if (maaseaRes.bodyBytes instanceof ArrayBuffer) {
							nextBytes = new Uint8Array(maaseaRes.bodyBytes);
							modified = true;
						}
					}
					applyAutoCaptionOnBinary(nextBytes, modified);
				}, maaseaArg);
			} catch (err) {
				if (cfg.debug) console.log("[YT-AutoCC-v45] Maasea fallback:", String(err));
				if (!maaseaSettled) {
					maaseaSettled = true;
					clearTimeout(maaseaTimer);
					applyAutoCaptionOnBinary(resp.body, false);
				}
			}
		});
	});
}

// 当运行在真实 Surge 脚本环境（存在全局 $done 且非 Node.js 单元测试导入）时自动启动
if (typeof $done === "function" && (typeof process === "undefined" || !process.versions?.node)) {
	executeSurgeAutoCCRuntime();
}
