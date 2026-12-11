import { DEFAULT_MEETING_CONFIG } from "./config.mjs";

const EXPLICIT_SPEAKER_LETTER_RE = /^(?:화자|speaker)\s*([A-Z])$/i;

/**
 * Parse a timestamp string ("MM:SS", "HH:MM:SS", optional brackets/decimals) or number into seconds.
 */
export function parseTimestampToSeconds(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value !== "string") {
    return null;
  }
  const cleaned = value.trim().replace(/^\[/, "").replace(/\]$/, "").trim();
  if (!cleaned) {
    return null;
  }
  if (/^\d+(?:\.\d+)?$/.test(cleaned)) {
    const secs = Number(cleaned);
    return Number.isFinite(secs) && secs >= 0 ? secs : null;
  }
  const parts = cleaned.split(":");
  if (parts.length !== 2 && parts.length !== 3) {
    return null;
  }
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) {
    return null;
  }
  if (parts.length === 2) {
    return nums[0] * 60 + nums[1];
  }
  return nums[0] * 3600 + nums[1] * 60 + nums[2];
}

/**
 * Format seconds as "MM:SS" (< 1 hour) or "HH:MM:SS" (>= 1 hour).
 */
export function formatTimestamp(seconds) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad2 = (n) => String(n).padStart(2, "0");
  if (hrs > 0) {
    return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}`;
  }
  return `${pad2(mins)}:${pad2(secs)}`;
}

/**
 * Determine whether to switch to windowed transcription (25m window + 30s overlap).
 */
export function shouldUseWindowedTranscription({
  estimatedDurationSeconds = null,
  firstPassResult = null,
  interactionStatus = "",
  config = DEFAULT_MEETING_CONFIG,
} = {}) {
  const thresholdMinutes =
    config?.chunking?.thresholdMinutes ?? DEFAULT_MEETING_CONFIG.chunking.thresholdMinutes;
  const thresholdSeconds = thresholdMinutes * 60;

  if (
    typeof estimatedDurationSeconds === "number" &&
    Number.isFinite(estimatedDurationSeconds) &&
    estimatedDurationSeconds > thresholdSeconds
  ) {
    return true;
  }
  if (firstPassResult && firstPassResult.reachedEnd === false) {
    return true;
  }
  if (typeof interactionStatus === "string" && interactionStatus.trim().toLowerCase() === "incomplete") {
    return true;
  }
  return false;
}

function buildWindowDescriptor(index, startSeconds, windowSeconds) {
  const endSeconds = startSeconds + windowSeconds;
  return {
    index,
    startSeconds,
    endSeconds,
    startLabel: formatTimestamp(startSeconds),
    endLabel: formatTimestamp(endSeconds),
  };
}

/**
 * Create an initial sliding-window cursor (default: 25m window, 30s overlap, max 24 windows).
 */
export function createWindowCursor(options = {}) {
  const defaults = DEFAULT_MEETING_CONFIG.chunking;
  const windowMinutes =
    typeof options.windowMinutes === "number" && options.windowMinutes > 0
      ? options.windowMinutes
      : defaults.windowMinutes;
  const overlapSeconds =
    typeof options.overlapSeconds === "number" && options.overlapSeconds >= 0
      ? options.overlapSeconds
      : defaults.overlapSeconds;
  const maxWindows =
    typeof options.maxWindows === "number" && options.maxWindows > 0
      ? Math.floor(options.maxWindows)
      : defaults.maxWindows;
  const initialStartSeconds =
    typeof options.startSeconds === "number" && Number.isFinite(options.startSeconds) && options.startSeconds >= 0
      ? Math.floor(options.startSeconds)
      : 0;

  const windowSeconds = Math.round(windowMinutes * 60);
  if (windowSeconds <= overlapSeconds) {
    throw new Error("windowMinutes must be strictly greater than overlapSeconds");
  }
  const stepSeconds = windowSeconds - overlapSeconds;

  return {
    windowSeconds,
    overlapSeconds,
    stepSeconds,
    maxWindows,
    index: 0,
    windowsProcessed: 0,
    done: false,
    stopReason: null,
    currentWindow: buildWindowDescriptor(0, initialStartSeconds, windowSeconds),
  };
}

/**
 * Advance the sliding-window cursor based on the previous window's result.
 */
export function advanceWindowCursor(cursor, lastResult = {}) {
  if (!cursor || cursor.done) {
    return cursor;
  }

  const windowsProcessed = cursor.windowsProcessed + 1;

  if (lastResult?.reachedEnd === true) {
    return {
      ...cursor,
      windowsProcessed,
      done: true,
      stopReason: "REACHED_END",
      currentWindow: null,
    };
  }

  if (windowsProcessed >= cursor.maxWindows) {
    return {
      ...cursor,
      index: cursor.index + 1,
      windowsProcessed,
      done: true,
      stopReason: "MAX_WINDOWS_REACHED",
      currentWindow: null,
    };
  }

  const nextIndex = cursor.index + 1;
  const nextStartSeconds = cursor.currentWindow.startSeconds + cursor.stepSeconds;
  return {
    ...cursor,
    index: nextIndex,
    windowsProcessed,
    done: false,
    stopReason: null,
    currentWindow: buildWindowDescriptor(nextIndex, nextStartSeconds, cursor.windowSeconds),
  };
}

function indexToLetters(index) {
  let n = index;
  let result = "";
  do {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return result;
}

/**
 * Normalize speaker labels across segments into canonical "화자 A", "화자 B", ... form.
 * Preserves explicit single-letter labels (화자 A / Speaker A) without collisions.
 */
export function normalizeSpeakerLabels(segments) {
  if (!Array.isArray(segments) || segments.length === 0) {
    return { segments: [], speakerCount: 0 };
  }

  const usedLetters = new Set();
  for (const seg of segments) {
    const raw = typeof seg?.speaker === "string" ? seg.speaker.trim() : "";
    const match = EXPLICIT_SPEAKER_LETTER_RE.exec(raw);
    if (match) {
      usedLetters.add(match[1].toUpperCase());
    }
  }

  const assignedByKey = new Map();
  let nextLetterIdx = 0;

  function allocateNextLabel() {
    while (true) {
      const letters = indexToLetters(nextLetterIdx);
      nextLetterIdx += 1;
      if (!usedLetters.has(letters)) {
        usedLetters.add(letters);
        return `화자 ${letters}`;
      }
    }
  }

  const seenCanonical = new Set();
  const normalized = segments.map((seg) => {
    const raw = typeof seg?.speaker === "string" ? seg.speaker.trim() : "";
    let canonical;

    const explicitMatch = EXPLICIT_SPEAKER_LETTER_RE.exec(raw);
    if (explicitMatch) {
      canonical = `화자 ${explicitMatch[1].toUpperCase()}`;
    } else if (!raw) {
      canonical = "화자 A";
      usedLetters.add("A");
    } else {
      const key = raw.toLowerCase().replace(/\s+/g, " ");
      if (!assignedByKey.has(key)) {
        assignedByKey.set(key, allocateNextLabel());
      }
      canonical = assignedByKey.get(key);
    }

    seenCanonical.add(canonical);
    return {
      ...seg,
      speaker: canonical,
    };
  });

  return {
    segments: normalized,
    speakerCount: seenCanonical.size,
  };
}

function normalizeTextForComparison(text) {
  if (typeof text !== "string") {
    return "";
  }
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .trim();
}

function buildBigramCounts(str) {
  const counts = new Map();
  for (let i = 0; i < str.length - 1; i += 1) {
    const gram = str.slice(i, i + 2);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

/**
 * Compute normalized character-bigram Dice similarity between two utterances.
 * Space-insensitive normalization handles Korean ASR spacing drift across overlap windows.
 */
export function computeTextSimilarity(a, b) {
  const normA = normalizeTextForComparison(a);
  const normB = normalizeTextForComparison(b);
  if (!normA || !normB) {
    return 0;
  }
  if (normA === normB) {
    return 1;
  }

  const shorter = normA.length <= normB.length ? normA : normB;
  const longer = normA.length <= normB.length ? normB : normA;
  if (shorter.length >= 6 && longer.includes(shorter) && shorter.length / longer.length >= 0.6) {
    return 0.9;
  }
  if (shorter.length < 2) {
    return 0;
  }

  const gramsA = buildBigramCounts(normA);
  const gramsB = buildBigramCounts(normB);
  let overlap = 0;
  for (const [gram, countA] of gramsA.entries()) {
    const countB = gramsB.get(gram) ?? 0;
    overlap += Math.min(countA, countB);
  }
  const total = normA.length - 1 + (normB.length - 1);
  return total > 0 ? (2 * overlap) / total : 0;
}

function isDuplicateUtterance(existing, candidate, { maxTimestampDeltaSeconds, similarityThreshold }) {
  const timeDelta = Math.abs(candidate.startSeconds - existing.startSeconds);
  const fromDifferentWindow = existing._windowIndex !== candidate._windowIndex;

  const normA = normalizeTextForComparison(existing.text);
  const normB = normalizeTextForComparison(candidate.text);
  if (!normA || !normB) {
    return false;
  }

  if (!fromDifferentWindow) {
    const sameSpeaker =
      existing.speaker.toLowerCase().replace(/\s+/g, "") ===
      candidate.speaker.toLowerCase().replace(/\s+/g, "");
    return sameSpeaker && timeDelta <= 2 && normA === normB;
  }

  if (timeDelta > maxTimestampDeltaSeconds) {
    return false;
  }

  const minLen = Math.min(normA.length, normB.length);
  if (minLen <= 4) {
    return normA === normB && timeDelta <= 5;
  }

  const similarity = computeTextSimilarity(existing.text, candidate.text);
  return similarity >= similarityThreshold;
}

/**
 * Merge transcript windows: flatten, sort monotonically by timestamp, deduplicate
 * overlap-boundary utterances, and normalize speaker labels (화자 A, 화자 B, ...).
 */
export function mergeTranscriptWindows(windows, options = {}) {
  const maxTimestampDeltaSeconds =
    typeof options.maxTimestampDeltaSeconds === "number" && options.maxTimestampDeltaSeconds >= 0
      ? options.maxTimestampDeltaSeconds
      : 20;
  const similarityThreshold =
    typeof options.similarityThreshold === "number" && options.similarityThreshold > 0
      ? options.similarityThreshold
      : 0.72;

  if (!Array.isArray(windows) || windows.length === 0) {
    return {
      segments: [],
      duplicatesRemoved: 0,
      speakerCount: 0,
      lastTimestampSeconds: 0,
    };
  }

  const flattened = [];
  for (let wIdx = 0; wIdx < windows.length; wIdx += 1) {
    const win = windows[wIdx];
    const segs = Array.isArray(win) ? win : Array.isArray(win?.segments) ? win.segments : [];
    const windowStartFallback =
      typeof win?.startSeconds === "number" && Number.isFinite(win.startSeconds)
        ? win.startSeconds
        : 0;
    const windowIndex = typeof win?.windowIndex === "number" ? win.windowIndex : wIdx;

    let lastSeenSeconds = windowStartFallback;
    for (let sIdx = 0; sIdx < segs.length; sIdx += 1) {
      const seg = segs[sIdx];
      const text = typeof seg?.text === "string" ? seg.text.trim() : "";
      if (!text) {
        continue;
      }

      const parsedStart =
        parseTimestampToSeconds(seg.startSeconds) ?? parseTimestampToSeconds(seg.start);
      const startSeconds = parsedStart !== null ? parsedStart : lastSeenSeconds;
      lastSeenSeconds = startSeconds;

      const parsedEnd =
        parseTimestampToSeconds(seg.endSeconds) ?? parseTimestampToSeconds(seg.end);

      flattened.push({
        startSeconds,
        start: formatTimestamp(startSeconds),
        ...(parsedEnd !== null ? { endSeconds: parsedEnd, end: formatTimestamp(parsedEnd) } : {}),
        speaker: typeof seg.speaker === "string" ? seg.speaker.trim() : "",
        text,
        _windowIndex: windowIndex,
        _segIndex: sIdx,
      });
    }
  }

  flattened.sort((a, b) => {
    if (a.startSeconds !== b.startSeconds) {
      return a.startSeconds - b.startSeconds;
    }
    if (a._windowIndex !== b._windowIndex) {
      return a._windowIndex - b._windowIndex;
    }
    return a._segIndex - b._segIndex;
  });

  const merged = [];
  let duplicatesRemoved = 0;

  for (const cand of flattened) {
    let matchedIdx = -1;
    // Scan backwards while still within maxTimestampDeltaSeconds
    for (let i = merged.length - 1; i >= 0; i -= 1) {
      const prev = merged[i];
      if (cand.startSeconds - prev.startSeconds > maxTimestampDeltaSeconds) {
        break;
      }
      if (isDuplicateUtterance(prev, cand, { maxTimestampDeltaSeconds, similarityThreshold })) {
        matchedIdx = i;
        break;
      }
    }

    if (matchedIdx !== -1) {
      duplicatesRemoved += 1;
      if (cand.text.length > merged[matchedIdx].text.length) {
        merged[matchedIdx].text = cand.text;
      }
      continue;
    }

    merged.push(cand);
  }

  const cleaned = merged.map(({ _windowIndex, _segIndex, ...rest }) => rest);
  const { segments: normalizedSegments, speakerCount } = normalizeSpeakerLabels(cleaned);
  const lastTimestampSeconds =
    normalizedSegments.length > 0
      ? normalizedSegments[normalizedSegments.length - 1].startSeconds
      : 0;

  return {
    segments: normalizedSegments,
    duplicatesRemoved,
    speakerCount,
    lastTimestampSeconds,
  };
}

/**
 * Advance Step 1 transcription state across initial and windowed passes.
 * Guarantees truncated/broken JSON fallbacks never pollute collectedWindows or final mergedTranscript
 * once valid windowed segments are available.
 */
export function stepWindowedTranscriptionState({
  transcribeState = null,
  parsed = null,
  interactionStatus = "",
  config = DEFAULT_MEETING_CONFIG,
} = {}) {
  const safeParsed = parsed || { segments: [], reachedEnd: true, rawText: "", fallback: false };
  const ts = transcribeState || {
    cursor: null,
    collectedWindows: [],
    fallbackTexts: [],
    previousSpeakers: [],
    passCount: 0,
  };

  const collectedWindows = Array.isArray(ts.collectedWindows) ? [...ts.collectedWindows] : [];
  const fallbackTexts = Array.isArray(ts.fallbackTexts) ? [...ts.fallbackTexts] : [];
  const speakerSet = new Set(Array.isArray(ts.previousSpeakers) ? ts.previousSpeakers : []);
  const passCount = (typeof ts.passCount === "number" && Number.isFinite(ts.passCount) ? ts.passCount : 0) + 1;
  const currentRetryCount =
    typeof ts.windowRetryCount === "number" && Number.isFinite(ts.windowRetryCount)
      ? ts.windowRetryCount
      : 0;
  const maxWindowRetries =
    typeof config?.chunking?.maxWindowRetries === "number" && config.chunking.maxWindowRetries >= 0
      ? Math.floor(config.chunking.maxWindowRetries)
      : 2;

  const isFirstPass = !ts.cursor;
  const isFallback = safeParsed.fallback === true || safeParsed.ok === false;
  const isIncomplete = String(interactionStatus || "").trim().toLowerCase() === "incomplete";
  const windowStart = ts.cursor?.currentWindow?.startSeconds ?? 0;

  let nextCursor = ts.cursor;
  let hasMoreWindows = false;
  let nextWindowRetryCount = 0;

  if (isFirstPass) {
    const needsWindowing = shouldUseWindowedTranscription({
      estimatedDurationSeconds: safeParsed.estimatedDurationSeconds,
      firstPassResult: safeParsed,
      interactionStatus,
      config,
    });

    const fullyCoveredFirstPass =
      !isFallback &&
      safeParsed.reachedEnd === true &&
      !isIncomplete &&
      (safeParsed.estimatedDurationSeconds === null ||
        safeParsed.estimatedDurationSeconds === undefined ||
        safeParsed.lastTimestampSeconds >= safeParsed.estimatedDurationSeconds - 60);

    const willRestartWindowing = needsWindowing && !fullyCoveredFirstPass;

    if (isFallback && willRestartWindowing) {
      // Discard truncated/broken 1st-pass fallback segments when re-transcribing from 00:00
      if (typeof safeParsed.rawText === "string" && safeParsed.rawText.trim()) {
        fallbackTexts.push(safeParsed.rawText.trim());
      }
    } else if (
      (!isFallback || safeParsed.fallbackKind === "TIMESTAMPED_LINES") &&
      Array.isArray(safeParsed.segments) &&
      safeParsed.segments.length > 0
    ) {
      collectedWindows.push({
        windowIndex: collectedWindows.length,
        startSeconds: 0,
        segments: safeParsed.segments,
      });
      for (const seg of safeParsed.segments) {
        if (typeof seg?.speaker === "string" && seg.speaker.trim()) {
          speakerSet.add(seg.speaker.trim());
        }
      }
    } else if (typeof safeParsed.rawText === "string" && safeParsed.rawText.trim()) {
      fallbackTexts.push(safeParsed.rawText.trim());
    }

    if (willRestartWindowing) {
      const overlap = config?.chunking?.overlapSeconds ?? DEFAULT_MEETING_CONFIG.chunking.overlapSeconds;
      const nextStart =
        !isFallback && Array.isArray(safeParsed.segments) && safeParsed.segments.length > 0
          ? Math.max(0, Math.floor(safeParsed.lastTimestampSeconds || 0) - overlap)
          : 0;
      nextCursor = createWindowCursor({
        windowMinutes: config?.chunking?.windowMinutes ?? DEFAULT_MEETING_CONFIG.chunking.windowMinutes,
        overlapSeconds: overlap,
        maxWindows: config?.chunking?.maxWindows ?? DEFAULT_MEETING_CONFIG.chunking.maxWindows,
        startSeconds: nextStart,
      });
      hasMoreWindows = Boolean(nextCursor && !nextCursor.done && nextCursor.currentWindow);
    }
  } else {
    const canKeepSegments =
      (!isFallback || safeParsed.fallbackKind === "TIMESTAMPED_LINES") &&
      Array.isArray(safeParsed.segments) &&
      safeParsed.segments.length > 0;
    const currentWin = ts.cursor.currentWindow;
    const overlap = ts.cursor.overlapSeconds;
    const windowsProcessed = ts.cursor.windowsProcessed + 1;

    if (canKeepSegments) {
      collectedWindows.push({
        windowIndex: collectedWindows.length,
        startSeconds: windowStart,
        segments: safeParsed.segments,
      });
      for (const seg of safeParsed.segments) {
        if (typeof seg?.speaker === "string" && seg.speaker.trim()) {
          speakerSet.add(seg.speaker.trim());
        }
      }

      const lastTs = Math.floor(safeParsed.lastTimestampSeconds ?? windowStart);
      const normalNextStart = currentWin.startSeconds + ts.cursor.stepSeconds;

      if (isIncomplete && safeParsed.reachedEnd !== true && lastTs < normalNextStart) {
        if (windowsProcessed >= ts.cursor.maxWindows) {
          throw new Error(
            `STEP1_WINDOW_INCOMPLETE_MAX_WINDOWS: window ${currentWin.startLabel}~${currentWin.endLabel} stopped at ${formatTimestamp(lastTs)}`,
          );
        }
        if (lastTs > currentWin.startSeconds) {
          // Resume from last confirmed timestamp minus overlap instead of jumping ahead and omitting audio
          const resumeStart = Math.max(currentWin.startSeconds, lastTs - overlap);
          const nextIndex = ts.cursor.index + 1;
          nextCursor = {
            ...ts.cursor,
            index: nextIndex,
            windowsProcessed,
            done: false,
            stopReason: null,
            currentWindow: buildWindowDescriptor(nextIndex, resumeStart, ts.cursor.windowSeconds),
          };
          nextWindowRetryCount = 0;
          hasMoreWindows = true;
        } else if (currentRetryCount < maxWindowRetries) {
          // Zero forward progress on an incomplete window -> retry same window
          nextCursor = {
            ...ts.cursor,
            windowsProcessed,
          };
          nextWindowRetryCount = currentRetryCount + 1;
          hasMoreWindows = true;
        } else {
          throw new Error(
            `STEP1_WINDOW_INCOMPLETE_STALLED: window ${currentWin.startLabel}~${currentWin.endLabel} made no progress after ${currentRetryCount + 1} attempts`,
          );
        }
      } else {
        nextCursor = advanceWindowCursor(ts.cursor, { reachedEnd: safeParsed.reachedEnd });
        nextWindowRetryCount = 0;
        hasMoreWindows = Boolean(nextCursor && !nextCursor.done && nextCursor.currentWindow);
      }
    } else {
      if (typeof safeParsed.rawText === "string" && safeParsed.rawText.trim()) {
        fallbackTexts.push(safeParsed.rawText.trim());
      }

      const canRetrySameWindow =
        currentRetryCount < maxWindowRetries && windowsProcessed < ts.cursor.maxWindows;

      if (canRetrySameWindow) {
        // Retry the exact same window instead of skipping ahead and creating an audio gap
        nextCursor = {
          ...ts.cursor,
          windowsProcessed,
        };
        nextWindowRetryCount = currentRetryCount + 1;
        hasMoreWindows = true;
      } else if (collectedWindows.length > 0) {
        // Never silently publish a partial transcript with an omitted window gap
        throw new Error(
          `STEP1_WINDOW_FAILED: window ${currentWin.startLabel}~${currentWin.endLabel} failed (${safeParsed.parseError || "NO_SEGMENTS"}) after ${currentRetryCount + 1} attempts`,
        );
      } else {
        nextCursor = {
          ...ts.cursor,
          windowsProcessed,
          done: true,
          stopReason:
            windowsProcessed >= ts.cursor.maxWindows ? "MAX_WINDOWS_REACHED" : "WINDOW_RETRIES_EXHAUSTED",
          currentWindow: null,
        };
        nextWindowRetryCount = currentRetryCount + 1;
        hasMoreWindows = false;
      }
    }
  }

  const nextTranscribeState = {
    cursor: nextCursor,
    collectedWindows,
    fallbackTexts,
    previousSpeakers: Array.from(speakerSet),
    passCount,
    windowRetryCount: nextWindowRetryCount,
  };

  if (hasMoreWindows) {
    return {
      hasMoreWindows: true,
      transcribeState: nextTranscribeState,
      mergedTranscript: null,
    };
  }

  const merged = mergeTranscriptWindows(collectedWindows);
  return {
    hasMoreWindows: false,
    transcribeState: nextTranscribeState,
    mergedTranscript: {
      ...merged,
      fallbackText: merged.segments.length > 0 ? "" : fallbackTexts.join("\n").trim(),
    },
  };
}
