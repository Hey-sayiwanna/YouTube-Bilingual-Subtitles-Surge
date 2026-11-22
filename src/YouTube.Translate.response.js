import { Console, done, fetch } from "@nsnanocat/util";
import XML from "./XML/XML.mjs";
import {
	disableYouTubeASRRollingWindow,
	disableYouTubeBroadcastRollingWindow,
	rebalanceYouTubeASRSentenceBoundaries,
	resegmentYouTubeASRByParagraphTiming,
	resegmentYouTubeASRBySegmentTiming,
	detectYouTubeChineseCaption,
	ensureYouTubeTimedTextRows,
	mergeYouTubeOfficialSentenceFragments,
	readYouTubeTimedTextParagraph,
	stripYouTubeFormattingTagsInBody,
	shortenYouTubeBroadcastOverlaps,
	splitYouTubeASRLongParagraphs,
	splitYouTubeOfficialLongParagraphs,
	writeYouTubeTimedTextParagraph,
} from "./function/youtubeTimedText.mjs";
import { resegmentYouTubeASR, ASR_SEGMENTER_VERSION } from "./function/asrCore.mjs";
import { stripSoundTags, eventCueText, eventCueChinese, isEventCue } from "./function/asrSoundTags.mjs";
// Resolved per bundle by rspack.config.js: src/profiles/{en,cjk,other}.mjs
import ASR_PROFILES, { BUNDLE_ID } from "asr-profiles";

const SETTINGS = Object.freeze({
	Source: "AUTO",
	Target: "ZH-HANS",
	ShowOnly: false,
	Position: "Forward",
	Method: "Part",
	Times: 3,
	Interval: 500,
	Exponential: true,
	ASRMaxEncodedLength: 2400,
	ASRMaxConcurrency: 6,
	ASRQueueThreshold: 24,
	OfficialOversizeThreshold: 6000,
	OfficialMaxEncodedLength: 2400,
	OfficialMaxConcurrency: 4,
	BroadcastBatchSize: 120,
	BroadcastMaxConcurrency: 6,
	BroadcastQueueThreshold: 24,
});

// v43 module arguments (Surge module page):
//   Engine: auto (default, Google first, Microsoft Edge after Google rate-limits)
//           google (Google only) | microsoft (Microsoft Edge only)
//   Policy: Surge policy / policy group name used only by this script's
//           translation requests ($httpClient "policy"); empty = follow rules.
const SCRIPT_ARGUMENTS = parseScriptArguments(typeof $argument === "string" ? $argument : "");
Console.logLevel = SCRIPT_ARGUMENTS.LogLevel || "WARN";
const TRANSLATE_ENGINE = normalizeTranslateEngine(SCRIPT_ARGUMENTS.Engine);
const TRANSLATE_POLICY = normalizeTranslatePolicy(SCRIPT_ARGUMENTS.Policy);
Console.warn(`Hey-sayiwanna YouTube Translate FIX 43 active: engine=${TRANSLATE_ENGINE}, policy=${TRANSLATE_POLICY || "rule"}`);
Console.warn("YouTube standalone settings active; BoxJs bypassed");

let googleRateLimited = false;
let usedMicrosoftFallback = false;
let googleSucceededCount = 0;
let microsoftSucceededCount = 0;
let microsoftExhausted = false;
let policyUsable = Boolean(TRANSLATE_POLICY);
let microsoftEdgeToken = "";
let microsoftTokenPromise = null;

(async () => {
	googleRateLimited = false;
	usedMicrosoftFallback = false;
	googleSucceededCount = 0;
	microsoftSucceededCount = 0;
	microsoftExhausted = false;
	policyUsable = Boolean(TRANSLATE_POLICY);

	const originalXML = $response.body ?? "";
	const originalXMLLength = originalXML.length;
	const body = XML.parse(originalXML);
	const requestURL = new URL($request.url);
	const isAutomaticCaption = detectYouTubeAutomaticCaption(requestURL);
	const isBroadcastCaption = !isAutomaticCaption && detectYouTubeBroadcastCaption(requestURL, body);
	if (!body?.timedtext) {
		Console.warn("YouTube FIX 43 skipped: response is not timedtext XML");
		return;
	}
	const chineseSource = detectYouTubeChineseCaption(requestURL, body);
	if (chineseSource.detected) {
		$response.headers = $response.headers ?? {};
		$response.headers["X-Hey-Sayiwanna-YouTube-Fix"] = "43";
		$response.headers["X-Hey-Sayiwanna-Settings"] = "standalone-no-boxjs";
		$response.headers["X-Hey-Sayiwanna-Caption-Mode"] = "chinese-pass-through";
		$response.headers["X-Hey-Sayiwanna-Chinese-Source"] = chineseSource.reason;
		Console.info(`YouTube Chinese source detected; translation bypassed: ${chineseSource.reason}`);
		if ((requestURL.searchParams.get("kind") ?? "").trim().toLowerCase() !== "asr") {
			const cleanedNodes = stripYouTubeFormattingTagsInBody(body);
			$response.headers["X-Hey-Sayiwanna-Formatting-Tags"] = String(cleanedNodes);
			if (cleanedNodes) {
				$response.body = XML.stringify(body);
				Console.info(`YouTube v42 Chinese pass-through formatting cleanup: nodes=${cleanedNodes}`);
			}
		}
		return;
	}

	ensureYouTubeTimedTextRows(body, 2);
	let asrMode = "unchanged";
	if (isAutomaticCaption) {
		let modelResegment;
		try {
			modelResegment = resegmentYouTubeASR(body, { profiles: ASR_PROFILES, languageHint: requestURL.searchParams.get("lang") ?? "" });
		} catch (error) {
			Console.error(`YouTube ASR v41 segmentation crashed, using v36 fallback: ${error?.message ?? error}`);
			modelResegment = { applied: false, reason: "exception" };
		}
		Console.info(`YouTube ASR v41 segmentation: bundle=${BUNDLE_ID}, applied=${modelResegment.applied}, language=${modelResegment.language}, profile=${modelResegment.profile}, reason=${modelResegment.reason}, input=${modelResegment.input ?? 0}, words=${modelResegment.words ?? 0}, output=${modelResegment.output ?? 0}`);
		asrMode = modelResegment.applied ? `asr-v${ASR_SEGMENTER_VERSION}-${modelResegment.profile === modelResegment.language ? modelResegment.language : `generic-${modelResegment.language}`}` : "unified-semantic-asr-v36";
		if (modelResegment.applied) {
			disableYouTubeASRRollingWindow(body);
		} else {
			const paragraphResegment = resegmentYouTubeASRByParagraphTiming(body);
			Console.info(`YouTube ASR v36 unified-semantic-asr rebuild: applied=${paragraphResegment.applied}, reason=${paragraphResegment.reason}, input=${paragraphResegment.input}, visible=${paragraphResegment.visible}, output=${paragraphResegment.output}, removedEmpty=${paragraphResegment.removedEmpty}, merged=${paragraphResegment.merged}`);
			const normalizedParagraphs = disableYouTubeASRRollingWindow(body);
			Console.info(`YouTube ASR fixed two-line mode: ${normalizedParagraphs} paragraphs`);
			if (!paragraphResegment.applied) {
				const timedResegment = resegmentYouTubeASRBySegmentTiming(body);
				Console.info(`YouTube ASR v36 exact-timing semantic fallback: applied=${timedResegment.applied}, reason=${timedResegment.reason}, segments=${timedResegment.timedSegments}/${timedResegment.segments}, explicit=${timedResegment.explicitTimedSegments ?? 0}, coverage=${Number(timedResegment.coverage ?? 0).toFixed(2)}, input=${timedResegment.input}, output=${timedResegment.output}, boundaries=${timedResegment.boundaries}`);
				if (!timedResegment.applied) {
					const boundaryResult = rebalanceYouTubeASRSentenceBoundaries(body, 450);
					Console.info(`YouTube ASR v29 fallback sentence rebalance: movedTail=${boundaryResult.movedTail}, movedHead=${boundaryResult.movedHead}`);
					const splitResult = splitYouTubeASRLongParagraphs(body, 40);
					Console.info(`YouTube ASR v29 fallback long-cue split: input=${splitResult.input}, output=${splitResult.output}, split=${splitResult.split}, shortened=${splitResult.shortened}`);
				}
			}
		}
	} else if (isBroadcastCaption) {
		const normalizedParagraphs = disableYouTubeBroadcastRollingWindow(body);
		Console.info(`YouTube broadcast fixed two-line mode: ${normalizedParagraphs} paragraphs`);
		const shortenedOverlaps = shortenYouTubeBroadcastOverlaps(body);
		Console.info(`YouTube broadcast overlap trim: shortened=${shortenedOverlaps}`);
	} else {
		const mergeResult = mergeYouTubeOfficialSentenceFragments(body, 52);
		Console.info(`YouTube official sentence grouping: input=${mergeResult.input}, output=${mergeResult.output}, merged=${mergeResult.merged}`);
		const officialSplit = splitYouTubeOfficialLongParagraphs(body, 70);
		Console.info(`YouTube official long-cue split: input=${officialSplit.input}, output=${officialSplit.output}, split=${officialSplit.split}`);
	}
	let paragraphs = body?.timedtext?.body?.p;
	paragraphs = Array.isArray(paragraphs) ? paragraphs : paragraphs ? [paragraphs] : [];
	const parsedParagraphs = paragraphs.map(paragraph => readYouTubeTimedTextParagraph(paragraph));
	const fullText = parsedParagraphs.map(item => item.text);

	let strippedTags = 0;
	if (isAutomaticCaption) {
		fullText.forEach((text, index) => {
			const cleaned = stripSoundTags(text);
			if (!cleaned.tags.length) return;
			strippedTags += cleaned.tags.length;
			fullText[index] = cleaned.text || eventCueText(cleaned.tags) || text;
		});
	}
	const fixedTranslation = fullText.map(text => (isEventCue(text) ? eventCueChinese(text) : ""));
	const sendIndexes = fullText.map((_, index) => index).filter(index => !fixedTranslation[index]);
	const sendText = sendIndexes.map(index => fullText[index]);
	Console.info(`YouTube v41 sound tags: stripped=${strippedTags}, eventCues=${fullText.length - sendIndexes.length}`);

	Console.info(`XML paragraph count: ${paragraphs.length}`);
	Console.info(`XML fullText count: ${fullText.length}`);
	Console.info(`YouTube srv3 segmented paragraph count: ${parsedParagraphs.filter(item => item.segmented).length}`);

	let sentTranslation = sendText.length ? await Translator(SETTINGS.Method, sendText, isAutomaticCaption, isBroadcastCaption) : [];
	Console.info(`XML translation count: ${sentTranslation?.length ?? 0}`);
	if (!googleRateLimited && !microsoftExhausted && sendText.length && (!Array.isArray(sentTranslation) || sentTranslation.length !== sendText.length)) {
		Console.warn(`YouTube XML translation mismatch: origin=${sendText.length}, translated=${sentTranslation?.length ?? 0}; retry with Row`);
		sentTranslation = await Translator("Row", sendText, isAutomaticCaption, isBroadcastCaption);
	}
	if (!Array.isArray(sentTranslation)) sentTranslation = [];
	const translation = fixedTranslation.slice();
	sendIndexes.forEach((index, position) => {
		translation[index] = normalizeTranslation(sentTranslation[position]);
	});

	paragraphs.forEach((paragraph, index) => {
		writeYouTubeTimedTextParagraph(paragraph, fullText[index], translation[index], {
			segmented: parsedParagraphs[index].segmented,
			showOnly: SETTINGS.ShowOnly,
			position: SETTINGS.Position,
		});
	});

	const translateProvider =
		TRANSLATE_ENGINE === "microsoft"
			? microsoftExhausted && microsoftSucceededCount === 0
				? "microsoft-failed-passthrough"
				: "microsoft"
			: usedMicrosoftFallback
				? googleSucceededCount > 0
					? "google+microsoft-fallback"
					: "microsoft-fallback"
				: googleRateLimited
					? "rate-limited-passthrough"
					: "google";

	$response.body = XML.stringify(body);
	$response.headers = $response.headers ?? {};
	$response.headers["X-Hey-Sayiwanna-YouTube-Fix"] = "43";
	$response.headers["X-Hey-Sayiwanna-Settings"] = "standalone-no-boxjs";
	$response.headers["X-Hey-Sayiwanna-ASR-Mode"] = asrMode;
	$response.headers["X-Hey-Sayiwanna-Bundle"] = BUNDLE_ID;
	$response.headers["X-Hey-Sayiwanna-Translate-Provider"] = translateProvider;
	$response.headers["X-Hey-Sayiwanna-Translate-Engine"] = TRANSLATE_ENGINE;
	$response.headers["X-Hey-Sayiwanna-Translate-Policy"] = TRANSLATE_POLICY ? (policyUsable ? "custom" : "custom-failed-rule-fallback") : "rule";
	$response.headers["X-Hey-Sayiwanna-Broadcast-Mode"] = isBroadcastCaption ? "fixed-two-lines-no-roll-up" : "unchanged";
	$response.headers["X-Hey-Sayiwanna-Caption-Mode"] = isAutomaticCaption ? "automatic" : isBroadcastCaption ? "broadcast" : "official";
	$response.headers["X-Hey-Sayiwanna-XML-Original-Length"] = String(originalXMLLength);
	$response.headers["X-Hey-Sayiwanna-XML-Modified-Length"] = String($response.body.length);
	Console.info(`XML write-back length: origin=${originalXMLLength}, modified=${$response.body.length}`);
	Console.info("XML write-back finished");
})()
	.catch(error => Console.error(error))
	.finally(() => done($response));

async function Translator(method = "Part", text = [], isAutomaticCaption = false, isBroadcastCaption = false) {
	Console.info(`YouTube standalone translator: method=${method}, source=${SETTINGS.Source}, target=${SETTINGS.Target}`);
	const maximumConcurrency = isBroadcastCaption ? SETTINGS.BroadcastMaxConcurrency : isAutomaticCaption ? SETTINGS.ASRMaxConcurrency : SETTINGS.OfficialMaxConcurrency;
	const queueThreshold = isBroadcastCaption ? SETTINGS.BroadcastQueueThreshold : isAutomaticCaption ? SETTINGS.ASRQueueThreshold : 0;
	if (method === "Row") {
		const translateRow = row => translateWithFallback([row]).then(res => res[0] ?? "");
		if (text.length > queueThreshold) {
			if (isBroadcastCaption) Console.info(`YouTube broadcast Row fallback scheduler: rows=${text.length}, concurrency=${maximumConcurrency}`);
			else Console.info(`YouTube Row fallback scheduler: rows=${text.length}, concurrency=${maximumConcurrency}`);
			return await mapWithConcurrency(text, maximumConcurrency, translateRow);
		}
		return await Promise.all(text.map(translateRow));
	}
	let parts = isAutomaticCaption
		? chunkByEncodedLength(text, SETTINGS.ASRMaxEncodedLength)
		: chunk(text, isBroadcastCaption ? SETTINGS.BroadcastBatchSize : 120);
	if (!isAutomaticCaption && !isBroadcastCaption) {
		let oversizedBatches = 0;
		parts = parts.flatMap(part => {
			if (part.length <= 1 || encodeURIComponent(part.join("\r")).length <= SETTINGS.OfficialOversizeThreshold) return [part];
			oversizedBatches += 1;
			return chunkByEncodedLength(part, SETTINGS.OfficialMaxEncodedLength);
		});
		if (oversizedBatches) Console.info(`YouTube official oversized batch guard: split=${oversizedBatches}, batches=${parts.length}, splitMaxEncoded=${SETTINGS.OfficialMaxEncodedLength}`);
	}
	const captionType = isAutomaticCaption ? "ASR" : isBroadcastCaption ? "broadcast" : "official";
	const useBoundedQueue = isAutomaticCaption || isBroadcastCaption ? parts.length > queueThreshold : parts.length > 1;
	if (isAutomaticCaption) {
		Console.info(`YouTube ASR translation batches: rows=${text.length}, batches=${parts.length}, maxEncoded=${SETTINGS.ASRMaxEncodedLength}, scheduler=${useBoundedQueue ? `bounded-${SETTINGS.ASRMaxConcurrency}` : "direct"}`);
	} else if (isBroadcastCaption) {
		Console.info(`YouTube broadcast translation batches: rows=${text.length}, batches=${parts.length}, batchSize=${SETTINGS.BroadcastBatchSize}, scheduler=${useBoundedQueue ? `bounded-${SETTINGS.BroadcastMaxConcurrency}` : "direct"}`);
	} else if (useBoundedQueue) {
		Console.info(`YouTube official translation batches: rows=${text.length}, batches=${parts.length}, maxBatchRows=120, scheduler=bounded-${SETTINGS.OfficialMaxConcurrency}`);
	}
	const translatePart = (part, index) => translateBatch(part, `${index + 1}/${parts.length}`, useBoundedQueue, captionType);
	const translatedParts = useBoundedQueue
		? await mapWithConcurrency(parts, maximumConcurrency, translatePart)
		: await Promise.all(parts.map(translatePart));
	return translatedParts.flat(Number.POSITIVE_INFINITY);
}

async function translateWithFallback(part) {
	if (TRANSLATE_ENGINE === "microsoft") return await translateWithMicrosoft(part);
	if (!googleRateLimited) {
		try {
			const result = await retry(() => googleTranslate(part), SETTINGS.Times, SETTINGS.Interval, SETTINGS.Exponential);
			googleSucceededCount += 1;
			return result;
		} catch (error) {
			if (!error?.rateLimited) throw error;
			googleRateLimited = true;
			if (TRANSLATE_ENGINE === "google") {
				Console.warn(`Google Translate rate-limited (${error.message}); Google-only mode, remaining rows keep original text`);
				throw error;
			}
			Console.warn(`Google Translate rate-limited (${error.message}); switching to Microsoft Edge Translate fallback`);
		}
	} else if (TRANSLATE_ENGINE === "google") {
		throw createRateLimitError("Google Translate rate-limited earlier in this caption (Google-only mode)");
	}
	const fallbackResult = await translateWithMicrosoft(part);
	usedMicrosoftFallback = true;
	return fallbackResult;
}

async function translateWithMicrosoft(part) {
	// Once Microsoft has failed every retry for this caption, later batches
	// skip it immediately instead of repeating the same failing requests.
	if (microsoftExhausted) throw createExhaustedError("Microsoft Edge Translate already failed for this caption");
	try {
		const result = await retry(() => microsoftTranslate(part), 2, 400, true);
		microsoftSucceededCount += 1;
		return result;
	} catch (error) {
		microsoftExhausted = true;
		throw createExhaustedError(`Microsoft Edge Translate failed: ${error?.message ?? error}`);
	}
}

function createExhaustedError(message) {
	const exhausted = new Error(message);
	exhausted.rateLimited = true;
	exhausted.fallbackExhausted = true;
	return exhausted;
}

async function translateBatch(part, label, useBoundedQueue, captionType) {
	let translation;
	try {
		translation = await translateWithFallback(part);
	} catch (error) {
		if (error?.rateLimited || error?.fallbackExhausted || googleRateLimited) {
			Console.error(`YouTube ${captionType} batch aborted due to rate limit: batch=${label}, rows=${part.length}`);
			return part.map(() => "");
		}
		if (part.length <= 1) throw error;
		Console.warn(`YouTube ${captionType} batch failed after retries: batch=${label}, rows=${part.length}; retry smaller`);
		return await translateSmallerBatch(part, label, useBoundedQueue, captionType);
	}
	if (translation.length === part.length) return translation;
	Console.warn(`YouTube ${captionType} batch mismatch: batch=${label}, expected=${part.length}, received=${translation.length}; retry smaller`);
	if (part.length <= 1) return [normalizeTranslation(translation)];
	return await translateSmallerBatch(part, label, useBoundedQueue, captionType);
}

async function translateSmallerBatch(part, label, useBoundedQueue, captionType) {
	const middle = Math.ceil(part.length / 2);
	const halves = [part.slice(0, middle), part.slice(middle)];
	if (useBoundedQueue) {
		// Stay inside the current bounded worker: splitting one failed batch must
		// not multiply the global request concurrency.
		const first = await translateBatch(halves[0], `${label}.1`, true, captionType);
		const second = await translateBatch(halves[1], `${label}.2`, true, captionType);
		return [...first, ...second];
	}
	return await Promise.all(halves.map((half, index) => translateBatch(half, `${label}.${index + 1}`, false, captionType))).then(result => result.flat(Number.POSITIVE_INFINITY));
}

function createRateLimitError(message) {
	const error = new Error(message);
	error.rateLimited = true;
	return error;
}

async function googleTranslate(text) {
	const rows = (Array.isArray(text) ? text : [text]).map(item => String(item ?? "").replace(/\r\n?/g, "\n"));
	const request = {
		url: `https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=auto&tl=zh-CN&q=${encodeURIComponent(rows.join("\r"))}`,
		headers: {
			Accept: "*/*",
			"User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
			Referer: "https://translate.google.com/",
		},
		redirection: false,
		timeout: 15,
	};
	const response = await translateFetch(request);
	const status = Number(response?.statusCode ?? response?.status ?? 200);
	const location = String(response?.headers?.Location ?? response?.headers?.location ?? "");
	const rawBody = String(response?.body ?? "");
	if (
		status === 301 || status === 302 || status === 303 || status === 307 || status === 308 ||
		status === 403 || status === 429 || status === 503 ||
		location.includes("sorry/index") ||
		rawBody.includes("sorry/index") ||
		rawBody.trimStart().startsWith("<")
	) {
		throw createRateLimitError(`Google HTTP ${status}${location ? ` -> ${location.slice(0, 64)}` : ""}`);
	}
	const body = JSON.parse(rawBody);
	let translated;
	if (Array.isArray(body?.[0])) translated = body[0].map(item => item?.[0] ?? "").join("");
	else if (Array.isArray(body)) translated = body.join("");
	else if (Array.isArray(body?.sentences)) translated = body.sentences.map(item => item?.trans ?? "").join("");
	else throw new Error("Google Translate returned an unsupported response");
	return translated.split(/\r/);
}

async function getMicrosoftEdgeToken() {
	if (microsoftEdgeToken) return microsoftEdgeToken;
	if (!microsoftTokenPromise) {
		microsoftTokenPromise = translateFetch({
			method: "GET",
			url: "https://edge.microsoft.com/translate/auth",
			headers: {
				"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
			},
			redirection: false,
			timeout: 10,
		})
			.then(response => {
				const status = Number(response?.statusCode ?? response?.status ?? 200);
				const token = String(response?.body ?? "").trim();
				if (status === 429) throw createRateLimitError("Edge auth HTTP 429");
				if (status < 200 || status >= 300 || !token || token.startsWith("<") || !token.includes(".")) {
					throw new Error(`Edge auth HTTP ${status}`);
				}
				microsoftEdgeToken = token;
				return token;
			})
			.finally(() => {
				microsoftTokenPromise = null;
			});
	}
	return await microsoftTokenPromise;
}

function chunkForMicrosoft(rows, maxItems = 80, maxChars = 4000) {
	const batches = [];
	let current = [];
	let currentChars = 0;
	for (const item of rows) {
		const str = String(item ?? "");
		if (current.length > 0 && (current.length >= maxItems || currentChars + str.length > maxChars)) {
			batches.push(current);
			current = [];
			currentChars = 0;
		}
		current.push(str);
		currentChars += str.length;
	}
	if (current.length > 0) batches.push(current);
	return batches;
}

async function microsoftTranslate(text) {
	const rows = Array.isArray(text) ? text : [text];
	const subBatches = chunkForMicrosoft(rows, 80, 4000);
	const results = [];
	for (const sub of subBatches) {
		const token = await getMicrosoftEdgeToken();
		const response = await translateFetch({
			method: "POST",
			url: "https://api-edge.cognitive.microsofttranslator.com/translate?api-version=3.0&to=zh-Hans",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json; charset=utf-8",
				"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
			},
			body: JSON.stringify(sub.map(item => ({ Text: item }))),
			redirection: false,
			timeout: 15,
		});
		const status = Number(response?.statusCode ?? response?.status ?? 200);
		if (status === 401 || status === 403) {
			microsoftEdgeToken = "";
			throw new Error(`Microsoft HTTP ${status}`);
		}
		if (status === 429) throw createRateLimitError("Microsoft HTTP 429");
		if (status < 200 || status >= 300) throw new Error(`Microsoft HTTP ${status}`);
		const parsed = JSON.parse(String(response?.body ?? "[]"));
		if (!Array.isArray(parsed) || parsed.length !== sub.length) {
			throw new Error(`Microsoft Translate row mismatch: expected=${sub.length}, received=${Array.isArray(parsed) ? parsed.length : -1}`);
		}
		for (const item of parsed) {
			results.push(item?.translations?.[0]?.text ?? "");
		}
	}
	return results;
}

function normalizeTranslation(text) {
	if (Array.isArray(text)) return text.flat(Number.POSITIVE_INFINITY).join("");
	if (text === undefined || text === null) return "";
	return typeof text === "string" ? text : String(text);
}

async function translateFetch(request) {
	if (!policyUsable) return await fetch(request);
	try {
		return await fetch({ ...request, policy: TRANSLATE_POLICY });
	} catch (error) {
		// Unknown policy name or that policy cannot connect: use the normal
		// rule routing for the rest of this caption instead of failing.
		policyUsable = false;
		Console.warn(`Translate policy "${TRANSLATE_POLICY}" failed (${error?.message ?? error}); falling back to rule routing`);
		return await fetch(request);
	}
}

function parseScriptArguments(source) {
	// Not URLSearchParams: a policy name may contain "+" which must stay "+".
	const target = {};
	for (const pair of String(source ?? "").split("&")) {
		if (!pair) continue;
		const separator = pair.indexOf("=");
		const key = separator < 0 ? pair : pair.slice(0, separator);
		const raw = separator < 0 ? "" : pair.slice(separator + 1);
		let value = raw;
		try {
			value = decodeURIComponent(raw);
		} catch {}
		target[key] = value;
	}
	return target;
}

function normalizeTranslateEngine(value) {
	const engine = String(value ?? "").trim().toLowerCase();
	if (["google", "谷歌", "gtx"].includes(engine)) return "google";
	if (["microsoft", "微软", "edge", "bing", "必应", "ms"].includes(engine)) return "microsoft";
	if (engine && !["auto", "自动"].includes(engine) && !engine.startsWith("{{{")) Console.warn(`Unknown translate engine "${value}", using auto`);
	return "auto";
}

function normalizeTranslatePolicy(value) {
	const policy = String(value ?? "").trim();
	if (!policy || policy.startsWith("{{{")) return "";
	if (["跟随规则", "rule", "rules", "auto", "自动", "default", "none", "off"].includes(policy.toLowerCase())) return "";
	return policy;
}

function detectYouTubeAutomaticCaption(requestURL) {
	const kind = (requestURL.searchParams.get("kind") ?? "").trim().toLowerCase();
	const caps = (requestURL.searchParams.get("caps") ?? "").trim().toLowerCase();
	const trackName = (requestURL.searchParams.get("name") ?? "").normalize("NFKC");
	return (
		kind === "asr" ||
		caps === "asr" ||
		/(?:auto(?:matic)?[- _]?generated|auto[- _]?caption|自动生成|自動生成)/iu.test(trackName)
	);
}

function detectYouTubeBroadcastCaption(requestURL, body) {
	const trackName = requestURL.searchParams.get("name") ?? "";
	const normalizedTrackName = trackName.normalize("NFKC").toUpperCase();
	const namedBroadcastTrack =
		/(?:^|[^A-Z0-9])CC[1-4](?:$|[^0-9])/u.test(normalizedTrackName) ||
		/(?:^|[^A-Z0-9])(?:DTVCC|SERVICE)[\s._#:-]*(?:[1-9]|[1-5]\d|6[0-3])(?:$|[^0-9])/u.test(normalizedTrackName) ||
		/(?:CEA|EIA)[\s._/-]*(?:608|708)/u.test(normalizedTrackName) ||
		/(?:EMBEDDED[\s._-]*(?:608(?:\s*[/+&]\s*708)?|708)|(?:608(?:\s*[/+&]\s*708)?|708)[\s._-]*EMBEDDED|LINE[\s._-]*21)/u.test(normalizedTrackName);
	const timedTextBody = body?.timedtext?.body;
	let paragraphs = timedTextBody?.p;
	paragraphs = Array.isArray(paragraphs) ? paragraphs : paragraphs ? [paragraphs] : [];
	const hasRollUpWindow = Boolean(timedTextBody?.w) && paragraphs.some(paragraph => paragraph?.["@w"] !== undefined || paragraph?.["@a"] !== undefined);
	return namedBroadcastTrack || hasRollUpWindow;
}

function chunk(source, length) {
	let index = 0;
	const target = [];
	while (index < source.length) target.push(source.slice(index, (index += length)));
	return target;
}

function chunkByEncodedLength(source, maximumLength) {
	const target = [];
	let current = [];
	for (const row of source) {
		const candidate = [...current, row];
		if (current.length && encodeURIComponent(candidate.join("\r")).length > maximumLength) {
			target.push(current);
			current = [];
		}
		current.push(row);
	}
	if (current.length) target.push(current);
	return target;
}

async function mapWithConcurrency(source, maximumConcurrency, mapper) {
	const target = new Array(source.length);
	let nextIndex = 0;
	const workerCount = Math.min(Math.max(1, maximumConcurrency), source.length);
	const workers = Array.from({ length: workerCount }, async () => {
		while (nextIndex < source.length) {
			const index = nextIndex;
			nextIndex += 1;
			target[index] = await mapper(source[index], index);
		}
	});
	await Promise.all(workers);
	return target;
}

async function retry(fn, retriesLeft = 3, interval = 500, exponential = true) {
	try {
		return await fn();
	} catch (error) {
		if (!retriesLeft || error?.rateLimited) throw error;
		await new Promise(resolve => setTimeout(resolve, interval));
		return retry(fn, retriesLeft - 1, exponential ? interval * 2 : interval, exponential);
	}
}
