import test from "node:test";
import assert from "node:assert/strict";

import {
  parseMaskingRules,
  maskPiiText,
  maskTranscript,
} from "../scripts/lib/meeting/masking.mjs";

test("maskPiiText masks Korean mobile/landline phone numbers without touching dates or timestamps", () => {
  const input =
    "2026-12-11 [00:15] 담당자 연락처는 010-1234-5678, 비상번호 010 9876 5432, 01011112222, 사무실 02-123-4567, 경기 031-987-6543, 인터넷전화 070-5555-6666입니다.";
  const result = maskPiiText(input);

  assert.equal(result.masked_counts.phone, 6);
  assert.match(result.text, /2026-12-11 \[00:15\]/);
  assert.doesNotMatch(result.text, /010-1234-5678|010 9876 5432|01011112222|02-123-4567|031-987-6543|070-5555-6666/);
  assert.equal((result.text.match(/\[PHONE\]/g) ?? []).length, 6);
});

test("maskPiiText masks email, RRN, business reg number, account/card, secrets, and IPv4", () => {
  const secrets = [
    "AIzaSyD1234567890abcdefghijkLMNOPQRST",
    "sk-proj-1234567890abcdef1234567890",
    "ghp_1234567890abcdef1234567890abcdef1234",
    "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.signature1234567890",
  ];
  const input = [
    "이메일: alice.kim+ops@company.co.kr",
    "주민번호: 900101-1234567 / 사업자: 123-45-67890",
    "계좌: 110-123-456789 / 카카오: 3333-01-1234567 / 카드: 1234-5678-9012-3456",
    `키1: ${secrets[0]}, 키2: ${secrets[1]}, 키3: ${secrets[2]}, 토큰: ${secrets[3]}`,
    "서버 IP: 192.168.0.10, 10.0.1.25, 버전 1.0.0",
  ].join("\n");

  const result = maskPiiText(input);

  assert.equal(result.masked_counts.email, 1);
  assert.equal(result.masked_counts.id_num, 2);
  assert.equal(result.masked_counts.account, 3);
  assert.equal(result.masked_counts.secret, 4);
  assert.equal(result.masked_counts.ip, 2);

  assert.match(result.text, /\[EMAIL\]/);
  assert.match(result.text, /\[ID_NUM\]/);
  assert.match(result.text, /\[ACCOUNT\]/);
  assert.match(result.text, /\[SECRET\]/);
  assert.match(result.text, /\[IP\]/);
  // Semver 1.0.0 must remain untouched
  assert.match(result.text, /버전 1\.0\.0/);

  for (const raw of [
    "alice.kim+ops@company.co.kr",
    "900101-1234567",
    "123-45-67890",
    "110-123-456789",
    "3333-01-1234567",
    "1234-5678-9012-3456",
    "192.168.0.10",
    "10.0.1.25",
    ...secrets,
  ]) {
    assert.equal(result.text.includes(raw), false, `Sensitive string leaked: ${raw}`);
  }
});

test("parseMaskingRules handles missing, empty, valid, longest-first sorting, and corrupted inputs", () => {
  const missing = parseMaskingRules(null);
  assert.equal(missing.valid, true);
  assert.equal(missing.warning, null);
  assert.deepEqual(missing.rules, []);

  const emptyStr = parseMaskingRules("   ");
  assert.equal(emptyStr.valid, true);
  assert.equal(emptyStr.warning, null);
  assert.deepEqual(emptyStr.rules, []);

  const emptyList = parseMaskingRules(JSON.stringify({ replacements: [] }));
  assert.equal(emptyList.valid, true);
  assert.equal(emptyList.warning, null);
  assert.deepEqual(emptyList.rules, []);

  const valid = parseMaskingRules(
    JSON.stringify({
      replacements: [
        { from: "알파고객사", to: "[고객사_1]" },
        { from: "알파고객사 본사", to: "[고객사_1_본사]" },
        { from: "홍길동", to: "[구성원_A]" },
      ],
    }),
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.warning, null);
  assert.deepEqual(
    valid.rules.map((r) => r.from),
    ["알파고객사 본사", "알파고객사", "홍길동"],
  );

  const badJson = parseMaskingRules("{ broken json");
  assert.equal(badJson.valid, false);
  assert.equal(badJson.warning, "INVALID_JSON");
  assert.deepEqual(badJson.rules, []);

  const badSchema = parseMaskingRules(JSON.stringify({ items: [] }));
  assert.equal(badSchema.valid, false);
  assert.equal(badSchema.warning, "INVALID_SCHEMA");
  assert.deepEqual(badSchema.rules, []);

  const partialBad = parseMaskingRules(
    JSON.stringify({
      replacements: [
        { from: "유효단어", to: "[대체]" },
        { from: "", to: "[빈값]" },
        { from: 123, to: "[숫자]" },
      ],
    }),
  );
  assert.equal(partialBad.valid, false);
  assert.equal(partialBad.warning, "PARTIAL_INVALID_RULES");
  assert.equal(partialBad.rules.length, 1);
  assert.equal(partialBad.rules[0].from, "유효단어");
});

test("maskTranscript remaps real-name/title speakers in appearance order and applies regex + longest-first custom rules", () => {
  const rulesJson = JSON.stringify({
    replacements: [
      { from: "알파고객사", to: "[고객사_1]" },
      { from: "알파고객사 본사", to: "[고객사_1_본사]" },
      { from: "홍길동", to: "[구성원_A]" },
    ],
  });

  const result = maskTranscript({
    segments: [
      {
        start: "00:00",
        startSeconds: 0,
        speaker: "홍길동 팀장",
        text: "알파고객사 본사 담당자 연락처는 010-2222-3333입니다.",
      },
      {
        start: "00:12",
        startSeconds: 12,
        speaker: "김철수 대리",
        text: "알파고객사 쪽에 홍길동 메일 hong@alpha.co.kr로 전달할게요.",
      },
      {
        start: "00:25",
        startSeconds: 25,
        speaker: "홍길동 팀장",
        text: "네, 192.168.10.5 서버 확인 부탁합니다.",
      },
    ],
    maskingRules: rulesJson,
  });

  assert.equal(result.masking_applied, true);
  assert.equal(result.speaker_count, 2);
  assert.equal(result.speakers_remapped, 2);
  assert.equal(result.custom_rules_loaded, 3);
  assert.equal(result.custom_rules_warning, null);

  assert.equal(result.segments[0].speaker, "화자 A");
  assert.equal(result.segments[1].speaker, "화자 B");
  assert.equal(result.segments[2].speaker, "화자 A");

  assert.equal(
    result.segments[0].text,
    "[고객사_1_본사] 담당자 연락처는 [PHONE]입니다.",
  );
  assert.equal(
    result.segments[1].text,
    "[고객사_1] 쪽에 [구성원_A] 메일 [EMAIL]로 전달할게요.",
  );
  assert.equal(
    result.segments[2].text,
    "네, [IP] 서버 확인 부탁합니다.",
  );

  assert.deepEqual(result.masked_counts, {
    phone: 1,
    email: 1,
    id_num: 0,
    account: 0,
    secret: 0,
    ip: 1,
    custom: 3,
  });
  assert.equal(result.total_masked_count, 6);

  // Zero-leakage invariant across the entire serialized output and metadata
  const serialized = JSON.stringify(result);
  for (const sensitive of [
    "홍길동",
    "김철수",
    "알파고객사",
    "010-2222-3333",
    "hong@alpha.co.kr",
    "192.168.10.5",
  ]) {
    assert.equal(
      serialized.includes(sensitive),
      false,
      `Sensitive value leaked in output/metadata: ${sensitive}`,
    );
  }
});

test("maskTranscript preserves canonical 화자 A/B labels without collision when mixed with real names", () => {
  const result = maskTranscript({
    segments: [
      { start: "00:00", startSeconds: 0, speaker: "화자 A", text: "시작합니다." },
      { start: "00:05", startSeconds: 5, speaker: "이영희 과장", text: "네, 알겠습니다." },
      { start: "00:10", startSeconds: 10, speaker: "화자 B", text: "다음 안건입니다." },
      { start: "00:15", startSeconds: 15, speaker: "이영희 과장", text: "확인했습니다." },
    ],
  });

  assert.deepEqual(
    result.segments.map((s) => s.speaker),
    ["화자 A", "화자 C", "화자 B", "화자 C"],
  );
  assert.equal(result.speaker_count, 3);
  assert.equal(result.speakers_remapped, 1);
  assert.equal(JSON.stringify(result).includes("이영희"), false);
});

test("maskTranscript falls back safely to regex PII masking when masking-rules.json is corrupted", () => {
  const result = maskTranscript({
    segments: [
      {
        start: "00:00",
        startSeconds: 0,
        speaker: "화자 A",
        text: "문의는 010-9999-8888 또는 ops@example.com 으로 주세요.",
      },
    ],
    maskingRules: "{ not valid json !!!",
  });

  assert.equal(result.masking_applied, true);
  assert.equal(result.custom_rules_loaded, 0);
  assert.equal(result.custom_rules_warning, "INVALID_JSON");
  assert.equal(result.segments[0].text, "문의는 [PHONE] 또는 [EMAIL] 으로 주세요.");
  assert.equal(result.masked_counts.phone, 1);
  assert.equal(result.masked_counts.email, 1);
  assert.equal(result.masked_counts.custom, 0);
  assert.equal(JSON.stringify(result).includes("not valid json"), false);
});

test("maskTranscript handles raw text fallback when segments are empty", () => {
  const result = maskTranscript({
    segments: [],
    text: "비상 연락처 010-3333-4444, 키 AIzaSyTestKey1234567890abcdefg",
    maskingRules: null,
  });

  assert.equal(result.segments.length, 0);
  assert.equal(result.text, "비상 연락처 [PHONE], 키 [SECRET]");
  assert.equal(result.masked_counts.phone, 1);
  assert.equal(result.masked_counts.secret, 1);
  assert.equal(result.total_masked_count, 2);
});
