import { Console, done, fetch } from "@nsnanocat/util";
import XML from "./XML/XML.mjs";
import {
	disableYouTubeASRRollingWindow,
	disableYouTubeBroadcastRollingWindow,
	rebalanceYouTubeASRSentenceBoundaries,
	resegmentYouTubeASRByParagraphTiming,
	resegmentYouTubeASRBySegmentTiming,
	detectYouTubeChineseCaption,
	isSameYouTubeCaptionText,
	stripYouTubeFormattingTags,
	stripYouTubeFormattingTagsInBody,
	ensureYouTubeTimedTextRows,
	mergeYouTubeOfficialSentenceFragments,
	readYouTubeTimedTextParagraph,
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

Console.logLevel = "ALL";
Console.warn("Hey-sayiwanna YouTube Translate FIX 43 active");
Console.warn("YouTube standalone settings active; BoxJs bypassed");

(async () => {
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
	// v43 changes apply to official (creator-uploaded) captions only; automatic
	// and broadcast captions keep exactly their v41 behavior.
	const isOfficialCaption = !isAutomaticCaption && !isBroadcastCaption;
	const chineseSource = detectYouTubeChineseCaption(requestURL, body, { allowMislabeled: isOfficialCaption });
	if (chineseSource.detected) {
		$response.headers = $response.headers ?? {};
		$response.headers["X-Hey-Sayiwanna-YouTube-Fix"] = "43";
		$response.headers["X-Hey-Sayiwanna-Settings"] = "standalone-no-boxjs";
		$response.headers["X-Hey-Sayiwanna-Caption-Mode"] = "chinese-pass-through";
		$response.headers["X-Hey-Sayiwanna-Chinese-Source"] = chineseSource.reason;
		Console.info(`YouTube Chinese source detected; translation bypassed: ${chineseSource.reason}`);
		// v43 (official captions only): Chinese tracks are shown untranslated, so
		// their styling markup (&lt;b&gt;...&lt;/b&gt;) would otherwise be drawn as literal
		// text. Bodies without markup stay byte-for-byte unchanged.
		if (isOfficialCaption) {
			const cleanedNodes = stripYouTubeFormattingTagsInBody(body);
			$response.headers["X-Hey-Sayiwanna-Formatting-Tags"] = String(cleanedNodes);
			if (cleanedNodes) {
				$response.body = XML.stringify(body);
				Console.info(`YouTube v43 Chinese pass-through formatting cleanup: nodes=${cleanedNodes}`);
			}
		}
		return;
	}

	ensureYouTubeTimedTextRows(body, 2);
	let asrMode = "unchanged";
	if (isAutomaticCaption) {
		// v37 English / v38 Japanese + Korean / v39 generic standard for the rest.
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
			// Last-resort safety net only (crash / unreadable body): previous v36 path.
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
	// v43 (official captions only): creator-uploaded captions may carry styling
	// markup (<b>...</b>, <font color=...>, {\an8}). Remove it before display and
	// translation so it never appears as literal text in either row.
	let strippedFormatting = 0;
	if (isOfficialCaption) fullText.forEach((text, index) => {
		const cleaned = stripYouTubeFormattingTags(text);
		if (cleaned === text) return;
		strippedFormatting += 1;
		if (cleaned) fullText[index] = cleaned;
	});
	// v41: automatic captions never carry inline sound tags into the text that
	// is shown or translated ("even [music] the simplest..." -> "even the simplest...").
	// This also covers the v36 safety-net path. A cue that is only a tag becomes "[Music]".
	let strippedTags = 0;
	if (isAutomaticCaption) {
		fullText.forEach((text, index) => {
			const cleaned = stripSoundTags(text);
			if (!cleaned.tags.length) return;
			strippedTags += cleaned.tags.length;
			fullText[index] = cleaned.text || eventCueText(cleaned.tags) || text;
		});
	}
	// Event cues ([Music], [Applause], ...) get a fixed Chinese text and are not sent to Google.
	const fixedTranslation = fullText.map(text => (isEventCue(text) ? eventCueChinese(text) : ""));
	const sendIndexes = fullText.map((_, index) => index).filter(index => !fixedTranslation[index]);
	const sendText = sendIndexes.map(index => fullText[index]);
	Console.info(`YouTube v41 sound tags: stripped=${strippedTags}, eventCues=${fullText.length - sendIndexes.length}`);

	Console.info(`XML paragraph count: ${paragraphs.length}`);
	Console.info(`XML fullText count: ${fullText.length}`);
	Console.info(`YouTube srv3 segmented paragraph count: ${parsedParagraphs.filter(item => item.segmented).length}`);

	let sentTranslation = sendText.length ? await Translator(SETTINGS.Method, sendText, isAutomaticCaption, isBroadcastCaption) : [];
	Console.info(`XML translation count: ${sentTranslation?.length ?? 0}`);
	if (sendText.length && (!Array.isArray(sentTranslation) || sentTranslation.length !== sendText.length)) {
		Console.warn(`YouTube XML translation mismatch: origin=${sendText.length}, translated=${sentTranslation?.length ?? 0}; retry with Row`);
		sentTranslation = await Translator("Row", sendText, isAutomaticCaption, isBroadcastCaption);
	}
	if (!Array.isArray(sentTranslation)) sentTranslation = [];
	const translation = fixedTranslation.slice();
	let sameAsOrigin = 0;
	sendIndexes.forEach((index, position) => {
		if (!isOfficialCaption) {
			translation[index] = normalizeTranslation(sentTranslation[position]);
			return;
		}
		const translated = stripYouTubeFormattingTags(normalizeTranslation(sentTranslation[position]));
		// v43 (official captions only): a "translation" identical to the original
		// (Chinese sent to zh-CN, brand names, numbers) would only repeat the line.
		if (translated && isSameYouTubeCaptionText(fullText[index], translated)) {
			sameAsOrigin += 1;
			translation[index] = "";
		} else translation[index] = translated;
	});
	Console.info(`YouTube v43 official cleanup: enabled=${isOfficialCaption}, formattingTags=${strippedFormatting}, sameAsOrigin=${sameAsOrigin}`);

	paragraphs.forEach((paragraph, index) => {
		writeYouTubeTimedTextParagraph(paragraph, fullText[index], translation[index], {
			segmented: parsedParagraphs[index].segmented,
			showOnly: SETTINGS.ShowOnly,
			position: SETTINGS.Position,
		});
	});

	$response.body = XML.stringify(body);
	$response.headers = $response.headers ?? {};
	$response.headers["X-Hey-Sayiwanna-YouTube-Fix"] = "43";
	$response.headers["X-Hey-Sayiwanna-Settings"] = "standalone-no-boxjs";
	$response.headers["X-Hey-Sayiwanna-ASR-Mode"] = asrMode;
	$response.headers["X-Hey-Sayiwanna-Bundle"] = BUNDLE_ID;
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
		const translateRow = row => retry(() => googleTranslate(row), SETTINGS.Times, SETTINGS.Interval, SETTINGS.Exponential);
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
	// Keep established 120-row batches unless an ordinary official request is
	// unusually long. This is a conservative guard, not a Google API hard limit.
	// Split translation requests only; caption text, order and timing stay intact.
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

async function translateBatch(part, label, useBoundedQueue, captionType) {
	let translation;
	try {
		translation = await retry(() => googleTranslate(part), SETTINGS.Times, SETTINGS.Interval, SETTINGS.Exponential);
	} catch (error) {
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

async function googleTranslate(text) {
	text = Array.isArray(text) ? text : [text];
	const request = {
		url: `https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=auto&tl=zh-CN&q=${encodeURIComponent(text.join("\r"))}`,
		headers: {
			Accept: "*/*",
			"User-Agent": "Hey-sayiwanna-YouTube-Bilingual/43",
			Referer: "https://translate.google.com",
		},
		timeout: 15,
	};
	const response = await fetch(request);
	const body = JSON.parse(response.body);
	let translated;
	if (Array.isArray(body?.[0])) translated = body[0].map(item => item?.[0] ?? "").join("");
	else if (Array.isArray(body)) translated = body.join("");
	else if (Array.isArray(body?.sentences)) translated = body.sentences.map(item => item?.trans ?? "").join("");
	else throw new Error("Google Translate returned an unsupported response");
	return translated.split(/\r/);
}

function normalizeTranslation(text) {
	if (Array.isArray(text)) return text.flat(Number.POSITIVE_INFINITY).join("");
	if (text === undefined || text === null) return "";
	return typeof text === "string" ? text : String(text);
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
		if (!retriesLeft) throw error;
		await new Promise(resolve => setTimeout(resolve, interval));
		return retry(fn, retriesLeft - 1, exponential ? interval * 2 : interval, exponential);
	}
}
