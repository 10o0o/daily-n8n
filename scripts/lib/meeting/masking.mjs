import { normalizeSpeakerLabels } from "./transcript-merge.mjs";

const CANONICAL_SPEAKER_RE = /^(?:화자|speaker)\s*([A-Z])$/i;

const SECRET_RE = new RegExp(
  [
    "Bearer\\s+[A-Za-z0-9._~+/\\-]{12,}=*",
    "\\bAIza[0-9A-Za-z_\\-]{20,}\\b",
    "\\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_\\-]{16,}\\b",
    "\\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\\b",
    "\\bgithub_pat_[A-Za-z0-9_]{20,}\\b",
    "\\bAKIA[0-9A-Z]{16}\\b",
    "\\bxox[baprs]-[A-Za-z0-9\\-]{16,}\\b",
    "\\beyJ[A-Za-z0-9_\\-]{10,}\\.eyJ[A-Za-z0-9_\\-]{10,}\\.[A-Za-z0-9_\\-]{10,}\\b",
  ].join("|"),
  "gi",
);

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

// Korean Resident Registration Number (13 digits with hyphen) or Business Registration Number (3-2-5)
const ID_NUM_RE = /(?<!\d)(?:\d{6}-[1-8]\d{6}|\d{3}-\d{2}-\d{5})(?!\d)/g;

// Korean mobile (010/011/016/017/018/019) and landline/VoIP (02, 031-064, 070, 050x)
const PHONE_RE =
  /(?<!\d)(?:01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}|(?:02|0[3-6][1-5]|070|050\d)[-.\s]\d{3,4}[-.\s]\d{4})(?!\d)/g;

// Credit card (4-4-4-4 or 4-6-5)
const CARD_RE = /(?<!\d)(?:\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}|\d{4}-\d{6}-\d{5})(?!\d)/g;

// Korean bank account number candidate (3-4 hyphenated groups; digit length validated 10..14 in callback)
const BANK_ACCOUNT_RE = /(?<!\d)\d{2,6}(?:-\d{2,7}){2,3}(?!\d)/g;

// IPv4 address (4 octets 0..255)
const IPV4_RE =
  /(?<!\d)(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?!\d)/g;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function createEmptyMaskedCounts() {
  return {
    phone: 0,
    email: 0,
    id_num: 0,
    account: 0,
    secret: 0,
    ip: 0,
    custom: 0,
  };
}

function addMaskedCounts(target, delta) {
  for (const key of Object.keys(target)) {
    target[key] += delta[key] ?? 0;
  }
}

function sumMaskedCounts(counts) {
  let total = 0;
  for (const value of Object.values(counts)) {
    total += value;
  }
  return total;
}

/**
 * Parse and validate optional custom masking-rules.json ({ replacements: [{ from, to }] }).
 * Missing or empty input succeeds without warnings; malformed JSON/schema returns a warning
 * flag and safely falls back to an empty rule list (never leaking raw input).
 */
export function parseMaskingRules(input) {
  if (input === null || input === undefined) {
    return { rules: [], valid: true, warning: null };
  }

  let parsed = input;
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) {
      return { rules: [], valid: true, warning: null };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { rules: [], valid: false, warning: "INVALID_JSON" };
    }
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    !Array.isArray(parsed.replacements)
  ) {
    return { rules: [], valid: false, warning: "INVALID_SCHEMA" };
  }

  const deduped = new Map();
  let invalidEntryCount = 0;

  for (const item of parsed.replacements) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.from !== "string" ||
      item.from.length === 0 ||
      typeof item.to !== "string"
    ) {
      invalidEntryCount += 1;
      continue;
    }
    if (!deduped.has(item.from)) {
      deduped.set(item.from, item.to);
    }
  }

  const rules = Array.from(deduped.entries())
    .map(([from, to]) => ({ from, to }))
    .sort((a, b) => {
      if (b.from.length !== a.from.length) {
        return b.from.length - a.from.length;
      }
      return a.from.localeCompare(b.from);
    });

  if (invalidEntryCount > 0) {
    return {
      rules,
      valid: false,
      warning: rules.length > 0 ? "PARTIAL_INVALID_RULES" : "INVALID_SCHEMA",
    };
  }

  return { rules, valid: true, warning: null };
}

function buildCustomRuleMatcher(rules) {
  if (!Array.isArray(rules) || rules.length === 0) {
    return null;
  }
  const sorted = [...rules]
    .filter((r) => typeof r?.from === "string" && r.from.length > 0 && typeof r?.to === "string")
    .sort((a, b) => {
      if (b.from.length !== a.from.length) {
        return b.from.length - a.from.length;
      }
      return a.from.localeCompare(b.from);
    });
  if (sorted.length === 0) {
    return null;
  }
  const lookup = new Map();
  for (const rule of sorted) {
    if (!lookup.has(rule.from)) {
      lookup.set(rule.from, rule.to);
    }
  }
  const pattern = Array.from(lookup.keys()).map(escapeRegex).join("|");
  return {
    regex: new RegExp(pattern, "g"),
    lookup,
  };
}

/**
 * Deterministically mask regex PII patterns and optional custom replacement rules in a string.
 */
export function maskPiiText(inputText, customRulesOrMatcher = null) {
  const counts = createEmptyMaskedCounts();
  if (typeof inputText !== "string" || inputText.length === 0) {
    return { text: "", masked_counts: counts };
  }

  let text = inputText;

  text = text.replace(SECRET_RE, () => {
    counts.secret += 1;
    return "[SECRET]";
  });

  text = text.replace(EMAIL_RE, () => {
    counts.email += 1;
    return "[EMAIL]";
  });

  text = text.replace(ID_NUM_RE, () => {
    counts.id_num += 1;
    return "[ID_NUM]";
  });

  text = text.replace(PHONE_RE, () => {
    counts.phone += 1;
    return "[PHONE]";
  });

  text = text.replace(CARD_RE, () => {
    counts.account += 1;
    return "[ACCOUNT]";
  });

  text = text.replace(BANK_ACCOUNT_RE, (match) => {
    const digitsOnly = match.replace(/\D/g, "");
    if (digitsOnly.length < 10 || digitsOnly.length > 14) {
      return match;
    }
    counts.account += 1;
    return "[ACCOUNT]";
  });

  text = text.replace(IPV4_RE, () => {
    counts.ip += 1;
    return "[IP]";
  });

  const matcher =
    customRulesOrMatcher && customRulesOrMatcher.regex instanceof RegExp
      ? customRulesOrMatcher
      : buildCustomRuleMatcher(customRulesOrMatcher);

  if (matcher) {
    text = text.replace(matcher.regex, (matched) => {
      counts.custom += 1;
      return matcher.lookup.get(matched) ?? matched;
    });
  }

  return { text, masked_counts: counts };
}

function countUniqueNonCanonicalSpeakers(segments) {
  const nonCanonical = new Set();
  for (const seg of segments) {
    const raw = typeof seg?.speaker === "string" ? seg.speaker.trim() : "";
    if (!raw) {
      continue;
    }
    if (!CANONICAL_SPEAKER_RE.test(raw)) {
      nonCanonical.add(raw.toLowerCase().replace(/\s+/g, " "));
    }
  }
  return nonCanonical.size;
}

/**
 * Deterministic Step 1 -> Step 2 privacy masking pipeline:
 * 1. Anonymize non-canonical speaker labels into 화자 A, 화자 B, ...
 * 2. Mask regex PII patterns (secret, email, id_num, phone, account, ip)
 * 3. Apply optional custom replacement dictionary (longest-first, single-pass)
 * 4. Return only masked content and numeric count statistics (never raw PII or raw speaker names)
 */
export function maskTranscript({ segments = [], text = "", maskingRules = null } = {}) {
  const parsedRules = parseMaskingRules(maskingRules);
  const customMatcher = buildCustomRuleMatcher(parsedRules.rules);
  const totalCounts = createEmptyMaskedCounts();

  const inputSegments = Array.isArray(segments) ? segments : [];
  const speakersRemapped = countUniqueNonCanonicalSpeakers(inputSegments);
  const { segments: normalizedSegments, speakerCount } = normalizeSpeakerLabels(inputSegments);

  const maskedSegments = normalizedSegments.map((seg) => {
    const { text: maskedSegText, masked_counts } = maskPiiText(seg.text ?? "", customMatcher);
    addMaskedCounts(totalCounts, masked_counts);
    return {
      ...seg,
      text: maskedSegText,
    };
  });

  let maskedText = "";
  if (maskedSegments.length > 0) {
    maskedText = maskedSegments
      .map((seg) => {
        const ts = seg.start ? `[${seg.start}] ` : "";
        return `${ts}${seg.speaker}: ${seg.text}`;
      })
      .join("\n");
  } else if (typeof text === "string" && text.length > 0) {
    const { text: fallbackMasked, masked_counts } = maskPiiText(text, customMatcher);
    addMaskedCounts(totalCounts, masked_counts);
    maskedText = fallbackMasked;
  }

  return {
    segments: maskedSegments,
    text: maskedText,
    masking_applied: true,
    masked_counts: totalCounts,
    total_masked_count: sumMaskedCounts(totalCounts),
    speaker_count: speakerCount,
    speakers_remapped: speakersRemapped,
    custom_rules_loaded: parsedRules.rules.length,
    custom_rules_warning: parsedRules.warning,
  };
}
