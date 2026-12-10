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
	// v46: long captions. The app gives up on a caption request after ~8 s, so
	// waiting for Google stops TranslateBudgetMs after the script started; cues
	// Google has not finished by then are filled from YouTube's own Chinese
	// translation of the same track (one extra request, started in parallel for
	// captions longer than NativePrefetchMinutes). Google results are cached per
	// track, so later loads of the same video show more Google-quality lines.
	TranslateBudgetMs: 5500,
	NativeExtraWaitMs: 1200,
	EmergencyNativeBudgetMs: 7000,
	// v47: two paths. Captions shorter than LongCaptionMinutes are translated
	// completely with no time limit and no YouTube Chinese when Google or
	// Microsoft succeeds. Only longer captions prefetch YouTube Chinese filler
	// (starting NativeStartDelayMs later so it does not compete with video start).
	// v48: if auto mode hits both Google and Microsoft failures on a <60m video,
	// YouTube's own Chinese track is fetched on demand as Tier-3 emergency fallback.
	// v49: Microsoft concurrency & sub-batch parallelism aligned 1:1 with Google
	// (direct 1-wave parallel launch with zero leader-probe serialization when
	// Engine=microsoft, and parallel sub-batch execution for 120-row official chunks).
	LongCaptionMinutes: 60,
	// v51: Microsoft is a JSON POST (no URL length limit like Google's GET), so
	// with Engine=microsoft the caption is packed into a few large batches. Each
	// request through the proxy pays ~0.5-1 s of fresh connection setup, so 1-2
	// big requests beat 10+ parallel small ones (and stop competing with video
	// start). A batch the server rejects is split in half and retried.
	MicrosoftBatchRows: 250,
	MicrosoftBatchChars: 8000,
	MicrosoftSplitMinRows: 40,
	NativeStartDelayMs: 2500,
	CacheKey: "HeySayiwanna.YouTubeBilingual.v46.captionCache",
	CacheMaxTracks: 8,
	CacheMaxChars: 400000,
});
const SCRIPT_STARTED_AT = Date.now();

// v43/v48/v49 module arguments (Surge module page):
//   Engine: auto (default: Google -> Microsoft Edge 1-step translatetext -> YouTube native tlang=zh-Hans)
//           google (Google only) | microsoft (Microsoft Edge only, 1-wave Google-aligned concurrency)
//   Policy: Surge policy / policy group name used only by this script's
//           translation requests ($httpClient "policy"); empty = follow rules.
const SCRIPT_ARGUMENTS = parseScriptArguments(typeof $argument === "string" ? $argument : "");
Console.logLevel = SCRIPT_ARGUMENTS.LogLevel || "WARN";
const TRANSLATE_ENGINE = normalizeTranslateEngine(SCRIPT_ARGUMENTS.Engine);
const TRANSLATE_POLICY = normalizeTranslatePolicy(SCRIPT_ARGUMENTS.Policy);
const TRANSLATE_DEADLINE_AT = SCRIPT_STARTED_AT + SETTINGS.TranslateBudgetMs;
Console.warn(`Hey-sayiwanna YouTube Translate FIX 51 active: engine=${TRANSLATE_ENGINE}, policy=${TRANSLATE_POLICY || "rule"}`);
Console.warn("YouTube standalone settings active; BoxJs bypassed");

let googleRateLimited = false;
let usedMicrosoftFallback = false;
let googleSucceededCount = 0;
let microsoftSucceededCount = 0;
let microsoftExhausted = false;
let microsoftVerified = false;
let microsoftProbePromise = null;
let activeTranslatePolicy = TRANSLATE_POLICY;
let policyUsable = Boolean(TRANSLATE_POLICY);
let translateDeadlineHit = false;
let longCaption = false;
let googleFinished = false;

(async () => {
	googleRateLimited = false;
	usedMicrosoftFallback = false;
	googleSucceededCount = 0;
	microsoftSucceededCount = 0;
	microsoftExhausted = false;
	microsoftVerified = false;
	microsoftProbePromise = null;
	activeTranslatePolicy = TRANSLATE_POLICY;
	policyUsable = Boolean(TRANSLATE_POLICY);
	translateDeadlineHit = false;
	const policyResolvePromise = TRANSLATE_POLICY ? resolvePolicyViaSurgeAPI(TRANSLATE_POLICY) : null;

	const originalXML = $response.body ?? "";
	const originalXMLLength = originalXML.length;
	const body = XML.parse(originalXML);
	const requestURL = new URL($request.url);
	const isAutomaticCaption = detectYouTubeAutomaticCaption(requestURL);
	const isBroadcastCaption = !isAutomaticCaption && detectYouTubeBroadcastCaption(requestURL, body);
	if (!body?.timedtext) {
		Console.warn("YouTube FIX 51 skipped: response is not timedtext XML");
		return;
	}
	const chineseSource = detectYouTubeChineseCaption(requestURL, body);
	if (chineseSource.detected) {
		$response.headers = $response.headers ?? {};
		$response.headers["X-Hey-Sayiwanna-YouTube-Fix"] = "51";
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

	// v47: only captions of an hour or more prefetch YouTube's Chinese track at 2.5 s;
	// shorter ones translate completely with zero YouTube prefetch unless Tier 1 + Tier 2 both fail.
	longCaption = captionLastStart(body) >= SETTINGS.LongCaptionMinutes * 60000;
	googleFinished = false;
	const nativePromise = longCaption ? delay(SETTINGS.NativeStartDelayMs).then(() => (googleFinished ? null : fetchNativeChineseCaption(requestURL))) : null;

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

	// v46: reuse cached translations of this track, translate the rest (in time
	// order) until finished or budget used up, then fill any remaining gaps from
	// YouTube's own Chinese translation when eligible.
	const cacheKey = buildCaptionCacheKey(requestURL, BUNDLE_ID);
	const textHash = hashRows(sendText);
	const cachedRows = readCaptionCache(cacheKey, textHash);
	const known = sendText.map((_, position) => {
		const value = cachedRows?.[position];
		return typeof value === "string" ? value : "";
	});
	const cachedCount = known.filter(Boolean).length;
	const pending = [];
	known.forEach((value, position) => {
		if (!value) pending.push(position);
	});
	const pendingText = pending.map(position => sendText[position]);
	Console.info(`YouTube v46 caption plan: rows=${sendText.length}, cached=${cachedCount}, pending=${pendingText.length}, nativePrefetch=${Boolean(nativePromise)}`);

	if (pendingText.length && policyResolvePromise) activeTranslatePolicy = await policyResolvePromise;
	let pendingResult = pendingText.length ? await translateWithinBudget(SETTINGS.Method, pendingText, isAutomaticCaption, isBroadcastCaption) : { rows: [], complete: true };
	let sentTranslation = pendingResult.rows;
	Console.info(`XML translation count: ${sentTranslation?.length ?? 0}, complete=${pendingResult.complete}`);
	if (pendingResult.complete && !translateDeadlineHit && !googleRateLimited && !microsoftExhausted && pendingText.length && (!Array.isArray(sentTranslation) || sentTranslation.length !== pendingText.length)) {
		Console.warn(`YouTube XML translation mismatch: origin=${pendingText.length}, translated=${sentTranslation?.length ?? 0}; retry with Row`);
		pendingResult = await translateWithinBudget("Row", pendingText, isAutomaticCaption, isBroadcastCaption);
		sentTranslation = pendingResult.rows;
	}
	if (!Array.isArray(sentTranslation)) sentTranslation = [];
	if (pendingResult.complete && !translateDeadlineHit && !googleRateLimited && !microsoftExhausted) googleFinished = true;
	let newlyTranslated = 0;
	pending.forEach((position, offset) => {
		const value = normalizeTranslation(sentTranslation[offset]);
		if (value) {
			known[position] = value;
			newlyTranslated += 1;
		}
	});
	if (newlyTranslated) writeCaptionCache(cacheKey, textHash, known);
	const translation = fixedTranslation.slice();
	sendIndexes.forEach((index, position) => {
		translation[index] = known[position];
	});
	const translatedTotal = known.filter(Boolean).length;

	// Fill cues external translators did not finish:
	// - Long captions (>= 60 min): from the 2.5s prefetched nativePromise (v46/v47).
	// - Short captions (< 60 min): on demand as Tier-3 emergency rescue in auto mode
	//   ONLY when both Google and Microsoft failed (v48).
	let nativeFilled = 0;
	let nativeState = nativePromise ? "unused" : "off";
	if (translatedTotal < sendText.length) {
		const missing = sendIndexes.filter(index => !translation[index]);
		let nativeCues = null;
		if (nativePromise) {
			nativeCues = await waitNative(nativePromise);
			nativeState = nativeCues ? "ok" : "failed";
		} else if (TRANSLATE_ENGINE === "auto" && googleRateLimited && microsoftExhausted) {
			Console.warn("YouTube v48 Tier-3 fallback: Google and Microsoft both unavailable; fetching YouTube native Chinese track");
			nativeCues = await waitEmergencyNative(fetchNativeChineseCaption(requestURL));
			nativeState = nativeCues ? "ok" : "failed";
		}
		if (nativeCues?.length) {
			const fills = mapNativeCuesToParagraphs(paragraphs, missing, nativeCues);
			for (const [index, text] of fills) {
				translation[index] = text;
				nativeFilled += 1;
			}
		}
	}
	Console.info(`YouTube v46 caption result: google=${translatedTotal}/${sendText.length}, new=${newlyTranslated}, nativeFilled=${nativeFilled} (${nativeState}), deadlineHit=${translateDeadlineHit}, elapsed=${Date.now() - SCRIPT_STARTED_AT}ms`);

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
					? nativeFilled > 0 && translatedTotal === 0
						? "youtube-native-fallback"
						: nativeFilled > 0
							? "google+youtube-native-fallback"
							: "rate-limited-passthrough"
					: "google";

	$response.body = XML.stringify(body);
	$response.headers = $response.headers ?? {};
	$response.headers["X-Hey-Sayiwanna-YouTube-Fix"] = "51";
	$response.headers["X-Hey-Sayiwanna-Settings"] = "standalone-no-boxjs";
	$response.headers["X-Hey-Sayiwanna-ASR-Mode"] = asrMode;
	$response.headers["X-Hey-Sayiwanna-Bundle"] = BUNDLE_ID;
	$response.headers["X-Hey-Sayiwanna-Translate-Provider"] = translateProvider;
	$response.headers["X-Hey-Sayiwanna-Translate-Engine"] = TRANSLATE_ENGINE;
	$response.headers["X-Hey-Sayiwanna-Translate-Policy"] = TRANSLATE_POLICY ? (policyUsable ? "custom" : "custom-failed-rule-fallback") : "rule";
	$response.headers["X-Hey-Sayiwanna-Broadcast-Mode"] = isBroadcastCaption ? "fixed-two-lines-no-roll-up" : "unchanged";
	$response.headers["X-Hey-Sayiwanna-Caption-Mode"] = isAutomaticCaption ? "automatic" : isBroadcastCaption ? "broadcast" : "official";
	$response.headers["X-Hey-Sayiwanna-Caption-Fill"] = `google=${translatedTotal}/${sendText.length}; cached=${cachedCount}; new=${newlyTranslated}; native=${nativeFilled}(${nativeState}); deadline=${translateDeadlineHit ? "hit" : "ok"}`;
	$response.headers["X-Hey-Sayiwanna-XML-Original-Length"] = String(originalXMLLength);
	$response.headers["X-Hey-Sayiwanna-XML-Modified-Length"] = String($response.body.length);
	Console.info(`XML write-back length: origin=${originalXMLLength}, modified=${$response.body.length}`);
	Console.info("XML write-back finished");
})()
	.catch(error => Console.error(error))
	.finally(() => done($response));

async function Translator(method = "Part", text = [], isAutomaticCaption = false, isBroadcastCaption = false, sink = null) {
	Console.info(`YouTube standalone translator: method=${method}, source=${SETTINGS.Source}, target=${SETTINGS.Target}`);
	const maximumConcurrency = isBroadcastCaption ? SETTINGS.BroadcastMaxConcurrency : isAutomaticCaption ? SETTINGS.ASRMaxConcurrency : SETTINGS.OfficialMaxConcurrency;
	const queueThreshold = isBroadcastCaption ? SETTINGS.BroadcastQueueThreshold : isAutomaticCaption ? SETTINGS.ASRQueueThreshold : 0;
	if (method === "Row") {
		const translateRow = (row, index) =>
			translateWithFallback([row]).then(res => {
				const value = res[0] ?? "";
				if (sink) sink[index] = value;
				return value;
			});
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
	if (TRANSLATE_ENGINE === "microsoft") {
		parts = chunkForMicrosoft(text, SETTINGS.MicrosoftBatchRows, SETTINGS.MicrosoftBatchChars);
		Console.info(`YouTube v51 Microsoft batches: rows=${text.length}, batches=${parts.length}`);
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
	const partOffsets = [];
	parts.reduce((offset, part) => {
		partOffsets.push(offset);
		return offset + part.length;
	}, 0);
	const translatePart = (part, index) =>
		translateBatch(part, `${index + 1}/${parts.length}`, useBoundedQueue, captionType).then(result => {
			if (sink && Array.isArray(result) && result.length === part.length) result.forEach((value, row) => (sink[partOffsets[index] + row] = value));
			return result;
		});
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
	// Once Microsoft has failed its retry budget for this caption, later batches
	// skip it immediately instead of repeating failing requests.
	if (microsoftExhausted) throw createExhaustedError("Microsoft Edge Translate already failed for this caption");

	// v49: When Engine=microsoft is chosen directly, skip the solo leader probe
	// and extra semaphore completely so all batches fire in 1 single parallel wave
	// at t=0ms — 100% aligned with Google's Translator() scheduler (~565ms vs 2256ms).
	// Only use the single-leader probe in Engine=auto fallback after Google ALREADY
	// failed with 302, so a completely broken proxy node won't storm both APIs.
	if (TRANSLATE_ENGINE !== "microsoft" && !microsoftVerified) {
		if (!microsoftProbePromise) {
			let releaseProbe;
			microsoftProbePromise = new Promise(resolve => {
				releaseProbe = resolve;
			});
			try {
				const result = await retry(() => microsoftTranslate(part), 1, 300, true);
				microsoftVerified = true;
				microsoftSucceededCount += 1;
				return result;
			} catch (error) {
				microsoftExhausted = true;
				throw createExhaustedError(`Microsoft Edge Translate failed: ${error?.message ?? error}`);
			} finally {
				microsoftProbePromise = null;
				releaseProbe();
			}
		}
		await microsoftProbePromise;
		if (microsoftExhausted) throw createExhaustedError("Microsoft Edge Translate already failed for this caption");
	}

	try {
		const result = await retry(() => microsoftTranslate(part), TRANSLATE_ENGINE === "microsoft" ? SETTINGS.Times : 1, TRANSLATE_ENGINE === "microsoft" ? SETTINGS.Interval : 300, true);
		microsoftVerified = true;
		microsoftSucceededCount += 1;
		return result;
	} catch (error) {
		if (TRANSLATE_ENGINE !== "microsoft" || error?.rateLimited || microsoftSucceededCount === 0) {
			microsoftExhausted = true;
			throw createExhaustedError(`Microsoft Edge Translate failed: ${error?.message ?? error}`);
		}
		throw error;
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

async function microsoftTranslateSubBatch(sub) {
	const response = await translateFetch({
		method: "POST",
		url: "https://edge.microsoft.com/translate/translatetext?from=&to=zh-Hans&isEnterpriseClient=false",
		headers: {
			Accept: "*/*",
			"Content-Type": "application/json; charset=utf-8",
			"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
		},
		body: JSON.stringify(sub),
		redirection: false,
		timeout: 15,
	});
	const status = Number(response?.statusCode ?? response?.status ?? 200);
	const rawBody = String(response?.body ?? "");
	if (status === 429 || status === 403 || (status >= 300 && status < 400)) {
		throw createRateLimitError(`Microsoft HTTP ${status}`);
	}
	if (status < 200 || status >= 300 || rawBody.trimStart().startsWith("<")) {
		const error = new Error(`Microsoft HTTP ${status}`);
		// v51: only "request too big / malformed" answers are worth splitting.
		error.splittable = status === 400 || status === 413 || status === 414;
		throw error;
	}
	const parsed = JSON.parse(rawBody || "[]");
	if (!Array.isArray(parsed) || parsed.length !== sub.length) {
		const error = new Error(`Microsoft Translate row mismatch: expected=${sub.length}, received=${Array.isArray(parsed) ? parsed.length : -1}`);
		error.splittable = true;
		throw error;
	}
	return parsed.map(item => String(item?.translations?.[0]?.text ?? "").replace(/\r\n?/g, "\n"));
}

// v48/v49: 1-step keyless Microsoft Edge endpoint (replaces closed /translate/auth + cognitive API).
// v49 runs subBatches in parallel via Promise.all so a 120-row official batch (60+60) completes in 1 RTT just like Google.
async function microsoftTranslate(text) {
	const rows = (Array.isArray(text) ? text : [text]).map(item => String(item ?? ""));
	const subBatches = chunkForMicrosoft(rows, SETTINGS.MicrosoftBatchRows, SETTINGS.MicrosoftBatchChars);
	if (subBatches.length === 1) return await microsoftTranslateAdaptive(subBatches[0]);
	const parts = await Promise.all(subBatches.map(sub => microsoftTranslateAdaptive(sub)));
	return parts.flat();
}

// v51: if Microsoft rejects a big batch as too large/malformed (400/413/414) or
// returns the wrong number of rows, split it in half instead of failing the whole
// caption. Rate limits, server errors and network errors are passed through.
async function microsoftTranslateAdaptive(sub) {
	try {
		return await microsoftTranslateSubBatch(sub);
	} catch (error) {
		if (!error?.splittable || sub.length <= SETTINGS.MicrosoftSplitMinRows) throw error;
		const middle = Math.ceil(sub.length / 2);
		Console.warn(`YouTube v51 Microsoft batch of ${sub.length} rows failed (${error?.message ?? error}); splitting in half`);
		const [first, second] = await Promise.all([microsoftTranslateAdaptive(sub.slice(0, middle)), microsoftTranslateAdaptive(sub.slice(middle))]);
		return first.concat(second);
	}
}

function normalizeTranslation(text) {
	if (Array.isArray(text)) return text.flat(Number.POSITIVE_INFINITY).join("");
	if (text === undefined || text === null) return "";
	return typeof text === "string" ? text : String(text);
}

const CANONICAL_POLICY_CASES = Object.freeze({
	youtube: "YouTube",
	google: "Google",
	gemini: "Gemini",
	microsoft: "Microsoft",
	apple: "Apple",
	openai: "OpenAI",
	netflix: "Netflix",
	telegram: "Telegram",
	direct: "DIRECT",
});

function resolvePolicyViaSurgeAPI(desired) {
	if (!desired || typeof $httpAPI !== "function") return Promise.resolve(desired);
	return new Promise(resolve => {
		let settled = false;
		const finish = value => {
			if (!settled) {
				settled = true;
				resolve(value);
			}
		};
		const timer = setTimeout(() => finish(desired), 120);
		try {
			$httpAPI("GET", "/v1/policies", null, data => {
				if (timer !== null && typeof clearTimeout === "function") clearTimeout(timer);
				try {
					const groups = Array.isArray(data?.["policy-groups"]) ? data["policy-groups"] : [];
					const proxies = Array.isArray(data?.proxies) ? data.proxies : [];
					const all = [...groups, ...proxies, "DIRECT"].map(item => String(item ?? "").trim()).filter(Boolean);
					if (all.includes(desired)) return finish(desired);
					const lower = desired.toLowerCase();
					const exactCase = all.find(item => item.toLowerCase() === lower);
					if (exactCase) return finish(exactCase);
					const stripped = all.filter(item => item.replace(/^[^\p{L}\p{N}]+/u, "").trim().toLowerCase() === lower);
					if (stripped.length === 1) return finish(stripped[0]);
				} catch {}
				finish(desired);
			});
		} catch {
			if (timer !== null && typeof clearTimeout === "function") clearTimeout(timer);
			finish(desired);
		}
	});
}

async function translateFetch(request) {
	if (!policyUsable || !activeTranslatePolicy) return await fetch(request);
	try {
		return await fetch({ ...request, policy: activeTranslatePolicy });
	} catch (error) {
		const fallbackCase = CANONICAL_POLICY_CASES[activeTranslatePolicy.toLowerCase()];
		if (fallbackCase && fallbackCase !== activeTranslatePolicy) {
			try {
				const retryResponse = await fetch({ ...request, policy: fallbackCase });
				activeTranslatePolicy = fallbackCase;
				return retryResponse;
			} catch {}
		}
		// Unknown policy name or that policy cannot connect: use the normal
		// rule routing for the rest of this caption instead of failing.
		policyUsable = false;
		Console.warn(`Translate policy "${activeTranslatePolicy}" failed (${error?.message ?? error}); falling back to rule routing`);
		return await fetch(request);
	}
}

// v46: wait for translations only until TRANSLATE_DEADLINE_AT; rows finished
// before that are kept, the rest stay untranslated for this response (and are
// picked up by the next request of the same track through the cache).
async function translateWithinBudget(method, text, isAutomaticCaption, isBroadcastCaption) {
	const sink = new Array(text.length);
	if (!longCaption) {
		// v47: shorter than an hour → wait for external translator to finish, no time limit.
		return Translator(method, text, isAutomaticCaption, isBroadcastCaption, sink).then(
			rows => ({ rows, complete: true }),
			error => {
				Console.error(`YouTube v50 translation failed: ${error?.message ?? error}`);
				return { rows: sink, complete: false };
			},
		);
	}
	const remaining = TRANSLATE_DEADLINE_AT - Date.now();
	if (remaining <= 0) {
		translateDeadlineHit = true;
		return { rows: sink, complete: false };
	}
	const TIMEOUT = {};
	let timer = null;
	const timeout = new Promise(resolve => {
		timer = setTimeout(() => resolve(TIMEOUT), remaining);
	});
	const work = Translator(method, text, isAutomaticCaption, isBroadcastCaption, sink).then(
		rows => {
			// Workers stop taking new batches once the budget is used up; a run
			// that ended that way is partial even if it resolved before the timer.
			if (translateDeadlinePassed()) {
				translateDeadlineHit = true;
				return { rows: sink, complete: false };
			}
			return { rows, complete: true };
		},
		error => {
			Console.error(`YouTube v46 translation failed: ${error?.message ?? error}`);
			return { rows: sink, complete: false };
		},
	);
	const result = await Promise.race([work, timeout]);
	if (timer !== null && typeof clearTimeout === "function") clearTimeout(timer);
	if (result === TIMEOUT) {
		translateDeadlineHit = true;
		Console.warn(`YouTube v46 translate budget reached (${SETTINGS.TranslateBudgetMs}ms); returning finished rows only`);
		return { rows: sink, complete: false };
	}
	return result;
}

function translateDeadlinePassed() {
	return longCaption && Date.now() >= TRANSLATE_DEADLINE_AT;
}

function parseCueStart(value) {
	const number = Number.parseInt(String(value ?? "0"), 10);
	return Number.isFinite(number) && number >= 0 ? number : 0;
}

function captionLastStart(body) {
	let paragraphs = body?.timedtext?.body?.p;
	paragraphs = Array.isArray(paragraphs) ? paragraphs : paragraphs ? [paragraphs] : [];
	let last = 0;
	for (const paragraph of paragraphs) last = Math.max(last, parseCueStart(paragraph?.["@t"]));
	return last;
}

// YouTube's own machine translation of this exact track: same signed URL plus
// tlang=zh-Hans. The marker subtype keeps this module's request script from
// touching it and keeps the translate response scripts from matching it.
const NATIVE_SUBTYPE = "HeySayiwannaNativeZH";
async function fetchNativeChineseCaption(requestURL) {
	try {
		const url = new URL(requestURL.toString());
		url.searchParams.set("subtype", NATIVE_SUBTYPE);
		url.searchParams.set("tlang", "zh-Hans");
		const headers = { ...($request?.headers ?? {}) };
		for (const name of Object.keys(headers)) {
			if (["content-length", "accept-encoding", "host"].includes(name.toLowerCase())) delete headers[name];
		}
		const response = await fetch({ url: url.toString(), headers, timeout: 6 });
		const status = Number(response?.statusCode ?? response?.status ?? 200);
		const raw = String(response?.body ?? "");
		if (status !== 200 || !raw.includes("<timedtext")) return null;
		const native = XML.parse(raw);
		let paragraphs = native?.timedtext?.body?.p;
		paragraphs = Array.isArray(paragraphs) ? paragraphs : paragraphs ? [paragraphs] : [];
		const cues = [];
		let previousText = "";
		for (const paragraph of paragraphs) {
			const text = String(readYouTubeTimedTextParagraph(paragraph).text ?? "").replace(/[\u200b\s]+/gu, " ").trim();
			if (!text || text === previousText) continue;
			previousText = text;
			const start = parseCueStart(paragraph?.["@t"]);
			const duration = Number.parseInt(String(paragraph?.["@d"] ?? "0"), 10);
			cues.push({ start, duration: Number.isFinite(duration) && duration > 0 ? duration : 0, text });
		}
		// must really be Chinese (if anything stripped tlang we would get the original language back)
		const sample = cues.slice(0, 80).map(cue => cue.text).join("");
		const han = (sample.match(/[\u3400-\u9fff]/gu) ?? []).length;
		if (!cues.length || han < Math.max(4, sample.replace(/\s/gu, "").length * 0.3)) return null;
		return cues;
	} catch (error) {
		Console.warn(`YouTube v46 native Chinese caption failed: ${error?.message ?? error}`);
		return null;
	}
}

async function waitNative(promise) {
	const remaining = Math.max(0, TRANSLATE_DEADLINE_AT + SETTINGS.NativeExtraWaitMs - Date.now());
	let timer = null;
	const timeout = new Promise(resolve => {
		timer = setTimeout(() => resolve(null), remaining);
	});
	const result = await Promise.race([promise, timeout]);
	if (timer !== null && typeof clearTimeout === "function") clearTimeout(timer);
	return result;
}

async function waitEmergencyNative(promise) {
	const remaining = Math.max(1500, Math.min(4500, SETTINGS.EmergencyNativeBudgetMs - (Date.now() - SCRIPT_STARTED_AT)));
	let timer = null;
	const timeout = new Promise(resolve => {
		timer = setTimeout(() => resolve(null), remaining);
	});
	const result = await Promise.race([promise, timeout]);
	if (timer !== null && typeof clearTimeout === "function") clearTimeout(timer);
	return result;
}

// Each native cue goes to the paragraph that contains its midpoint (or the
// closest earlier paragraph); only paragraphs listed in `missing` are filled.
function mapNativeCuesToParagraphs(paragraphs, missing, nativeCues) {
	const order = paragraphs.map((paragraph, index) => ({ index, start: parseCueStart(paragraph?.["@t"]) })).sort((a, b) => a.start - b.start || a.index - b.index);
	const missingSet = new Set(missing);
	const fills = new Map();
	for (const cue of nativeCues) {
		const point = cue.start + Math.floor((cue.duration || 0) / 2);
		let low = 0;
		let high = order.length - 1;
		let found = -1;
		while (low <= high) {
			const middle = (low + high) >> 1;
			if (order[middle].start <= point) {
				found = middle;
				low = middle + 1;
			} else high = middle - 1;
		}
		if (found < 0) found = 0;
		const target = order[found]?.index;
		if (target === undefined || !missingSet.has(target)) continue;
		const previous = fills.get(target);
		if (previous && previous.endsWith(cue.text)) continue;
		fills.set(target, previous ? `${previous}${/[\u3400-\u9fff]$/u.test(previous) ? "" : " "}${cue.text}` : cue.text);
	}
	// v47: a missing paragraph that no native cue's midpoint fell into (short cue
	// between two native lines) takes the native line it overlaps most in time.
	const sortedNative = nativeCues.slice().sort((a, b) => a.start - b.start);
	for (const index of missing) {
		if (fills.has(index)) continue;
		const start = parseCueStart(paragraphs[index]?.["@t"]);
		const duration = Number.parseInt(String(paragraphs[index]?.["@d"] ?? "0"), 10);
		const end = start + (Number.isFinite(duration) && duration > 0 ? duration : 0);
		let best = null;
		let bestOverlap = 0;
		for (const cue of sortedNative) {
			const cueEnd = cue.start + (cue.duration || 0);
			if (cue.start > end) break;
			const overlap = Math.min(end, cueEnd) - Math.max(start, cue.start);
			if (overlap > bestOverlap) {
				bestOverlap = overlap;
				best = cue;
			}
		}
		if (best) fills.set(index, best.text);
	}
	return fills;
}

function delay(ms) {
	return new Promise(resolve => setTimeout(resolve, ms));
}

function buildCaptionCacheKey(requestURL, bundleId) {
	const params = requestURL.searchParams;
	return ["v", "lang", "kind", "name", "tlang"].map(name => params.get(name) ?? "").concat(bundleId ?? "").join("|");
}

function hashRows(rows) {
	let hash = 0x811c9dc5;
	let length = 0;
	for (const row of rows) {
		const text = String(row ?? "");
		length += text.length + 1;
		for (let index = 0; index < text.length; index++) {
			hash ^= text.charCodeAt(index);
			hash = Math.imul(hash, 0x01000193) >>> 0;
		}
		hash ^= 0x0a;
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return `${hash.toString(36)}_${rows.length}_${length}`;
}

function captionStore() {
	return typeof $persistentStore !== "undefined" && $persistentStore && typeof $persistentStore.read === "function" ? $persistentStore : null;
}

function loadCaptionCache() {
	const store = captionStore();
	if (!store) return null;
	try {
		const parsed = JSON.parse(store.read(SETTINGS.CacheKey) || "{}");
		if (parsed && typeof parsed === "object" && Array.isArray(parsed.order) && parsed.items && typeof parsed.items === "object") return parsed;
	} catch {}
	return { order: [], items: {} };
}

function readCaptionCache(key, hash) {
	const cache = loadCaptionCache();
	const entry = cache?.items?.[key];
	if (!entry || entry.h !== hash || !Array.isArray(entry.r)) return null;
	return entry.r;
}

function writeCaptionCache(key, hash, rows) {
	const store = captionStore();
	if (!store) return;
	try {
		const cache = loadCaptionCache() ?? { order: [], items: {} };
		cache.order = cache.order.filter(item => item !== key && cache.items[item]);
		cache.items[key] = { h: hash, r: rows };
		cache.order.push(key);
		while (cache.order.length > SETTINGS.CacheMaxTracks) delete cache.items[cache.order.shift()];
		let serialized = JSON.stringify(cache);
		while (serialized.length > SETTINGS.CacheMaxChars && cache.order.length > 1) {
			delete cache.items[cache.order.shift()];
			serialized = JSON.stringify(cache);
		}
		if (serialized.length > SETTINGS.CacheMaxChars) return;
		store.write(serialized, SETTINGS.CacheKey);
	} catch (error) {
		Console.warn(`YouTube v46 caption cache write failed: ${error?.message ?? error}`);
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
			if (translateDeadlinePassed()) break;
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
		if (!retriesLeft || error?.rateLimited || translateDeadlinePassed()) throw error;
		await new Promise(resolve => setTimeout(resolve, interval));
		return retry(fn, retriesLeft - 1, exponential ? interval * 2 : interval, exponential);
	}
}
