import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildLeadRadarWorkflow,
  detectLeadPlatform,
  evaluateLeadByRules,
  finalizeLeadDecision,
  normalizeIntakeItem,
  parseBudgetManwon,
  sanitizeKmongDraft,
  stripHtmlToText,
} from "../scripts/lib/lead-radar.mjs";
import { getProjectRoot } from "../scripts/lib/env.mjs";
import { canonicalize, normalizeWorkflowForGit, slugifyWorkflowName } from "../scripts/lib/n8n-sync.mjs";
import { validateWorkflowJson } from "../scripts/lib/repo-check.mjs";

const HTTPS = ["https", "://"].join("");

test("Oraeweb direct inquiry email and webhook normalize to identical leadKey and S-grade priority", () => {
  const emailRaw = {
    from: "오래웹 홈페이지 <contact@oraeweb.com>",
    replyTo: "ceo@client-corp.kr",
    subject: "[오래웹 문의 OR-99887766AABB] 업무 자동화 · ERP 연동",
    text: [
      "오래웹 홈페이지에서 새 프로젝트 문의를 받았습니다.",
      "",
      "접수번호: OR-99887766AABB",
      "답장 받을 이메일: ceo@client-corp.kr",
      "성함 또는 회사명: 한결물류 박성훈 대표",
      "연락처 (전화/카톡): 010-1111-2222",
      "문의 분야: 업무 자동화 · ERP 연동",
      "참고한 포트폴리오: 온결 구매·정산 데스크",
      "예상 예산: 450만~600만 원",
      "희망 일정: 1개월 이내",
      "",
      "문의 내용",
      "주문 엑셀 업로드 대신 단독 서버 n8n으로 이카운트 ERP 발주전표와 볼타 세금계산서를 자동 연결하고 싶습니다.",
    ].join("\n"),
  };

  const webhookRaw = {
    body: {
      source: "oraeweb",
      receipt: "OR-99887766AABB",
      name: "한결물류 박성훈 대표",
      email: "ceo@client-corp.kr",
      contact: "010-1111-2222",
      topic: "업무 자동화 · ERP 연동",
      work: "온결 구매·정산 데스크",
      budget: "450만~600만 원",
      schedule: "1개월 이내",
      message:
        "주문 엑셀 업로드 대신 단독 서버 n8n으로 이카운트 ERP 발주전표와 볼타 세금계산서를 자동 연결하고 싶습니다.",
    },
  };

  const fromEmail = normalizeIntakeItem(emailRaw);
  const fromWebhook = normalizeIntakeItem(webhookRaw);

  assert.equal(fromEmail.platform, "oraeweb");
  assert.equal(fromWebhook.platform, "oraeweb");
  assert.equal(fromEmail.leadKey, "oraeweb:OR-99887766AABB");
  assert.equal(fromWebhook.leadKey, fromEmail.leadKey);
  assert.equal(fromEmail.budget.minManwon, 450);
  assert.equal(fromEmail.budget.maxManwon, 600);

  const decision = finalizeLeadDecision(fromEmail, null);
  assert.equal(decision.grade, "S");
  assert.equal(decision.shouldNotify, true);
  assert.ok(decision.fitScore >= 95);
  assert.ok(decision.proposalDraft.includes("/work/note-desk/"));
  assert.ok(decision.proposalDraft.includes("24시간"));
});

test("Marketplace detection, HTML stripping, budget parsing, and system-noise filtering work accurately", () => {
  const wishketDomain = ["www", "wishket", "com"].join(".");
  const projectLink = `${HTTPS}${wishketDomain}/project/77123/`;
  const htmlMail = {
    from: `위시켓 <help@${["wishket", "com"].join(".")}>`,
    subject: "[위시켓] 맞춤형 프로젝트 - 사내 규정 PDF 원문 인용 AI 검색 포털 구축",
    html: `
      <html>
        <head><style>.hidden { display:none }</style></head>
        <body>
          <div>진행 방식: 외주 (비상주 도급)</div>
          <p>예상 금액: 1천 2백만원</p>
          <p>예상 기간: 35일</p>
          <p>사내 규정 PDF 120개와 요금표를 기반으로 조항 원문을 인용하고 추측 답변을 차단하는 사내 AI 검색 웹 구축을 의뢰합니다.</p>
          <a href="${projectLink}">프로젝트 자세히 보기</a>
        </body>
      </html>
    `,
  };

  const lead = normalizeIntakeItem(htmlMail);
  assert.equal(lead.platform, "wishket");
  assert.equal(lead.leadKey, "wishket:wk-77123");
  assert.equal(lead.isSystemNoise, false);
  assert.equal(lead.budget.maxManwon, 1200);
  assert.equal(lead.url, projectLink);

  const evalResult = evaluateLeadByRules(lead);
  assert.equal(evalResult.hardExcluded, false);
  assert.equal(evalResult.trackId, "ai_rag_chatbot");
  assert.ok(evalResult.grade === "S" || evalResult.grade === "A");
  assert.equal(evalResult.shouldNotify, true);

  // System / transactional emails from marketplaces must be ignored
  const otpMail = normalizeIntakeItem({
    from: `위시켓 <help@${["wishket", "com"].join(".")}>`,
    subject: "[위시켓] 로그인 2단계 인증번호 안내",
    text: "인증번호는 482910 입니다.",
  });
  assert.equal(otpMail.isSystemNoise, true);
  const otpEval = evaluateLeadByRules(otpMail);
  assert.equal(otpEval.grade, "SKIP");
  assert.equal(otpEval.shouldNotify, false);

  assert.equal(stripHtmlToText("<p>첫 줄<br/>둘째 &amp; 셋째</p>"), "첫 줄\n둘째 & 셋째");
  assert.equal(parseBudgetManwon("계약 금액: 3,500,000원").maxManwon, 350);
  assert.equal(parseBudgetManwon("예산: 80만원 미만").maxManwon, 79);
  assert.equal(
    detectLeadPlatform({ subject: "[프리모아] 신규 프로젝트 매칭 안내" }),
    "freemoa",
  );
  assert.equal(detectLeadPlatform({ subject: "[숨고] 새로운 요청서가 도착했습니다" }), "soomgo");
});

test("Hard exclusions reject onsite staffing, pure marketing, native-only apps, and <100만 full builds while allowing single-feature patches", () => {
  const onsiteLead = normalizeIntakeItem({
    from: "원티드긱스",
    subject: "[원티드긱스] 강남 상주 백엔드 개발자 파견 (6개월)",
    text: "근무 형태: 상주 (출퇴근 필수)\n예산: 월 650만원\n자사 서비스 유지보수 상주 인력을 모집합니다.",
  });
  const onsiteEval = evaluateLeadByRules(onsiteLead);
  assert.equal(onsiteEval.hardExcluded, true);
  assert.equal(onsiteEval.grade, "SKIP");
  assert.equal(onsiteEval.shouldNotify, false);

  const marketingLead = normalizeIntakeItem({
    subject: "[크몽] 네이버 블로그 상위노출 및 인스타그램 운영 대행 문의",
    text: "예산: 150만원\n월 20건 블로그 체험단 모집 및 SNS 계정 육성 대행 견적 요청드립니다.",
  });
  assert.equal(evaluateLeadByRules(marketingLead).hardExcluded, true);

  const nativeAppLead = normalizeIntakeItem({
    subject: "[프리모아] iOS 네이티브 앱 Swift 개발 (블루투스 웨어러블 연동)",
    text: "예산: 800만원\n플레이스토어 및 앱스토어 출시용 네이티브 앱 단독 개발 의뢰입니다.",
  });
  assert.equal(evaluateLeadByRules(nativeAppLead).hardExcluded, true);

  const cheapFullBuild = normalizeIntakeItem({
    subject: "[위시켓] 다국어 반응형 쇼핑몰 + 예약/결제 + 관리자 ERP 통합 신규 구축",
    text: "예상 금액: 70만원\n예상 기간: 30일\n전체 기획부터 디자인, 회원가입, PG 결제, ERP 연동까지 통구축 원합니다.",
  });
  const cheapFullEval = evaluateLeadByRules(cheapFullBuild);
  assert.equal(cheapFullEval.hardExcluded, true);
  assert.equal(cheapFullEval.grade, "SKIP");

  // Single-feature patch under 150만 원 IS part of Oraeweb's 타사 단건 보강 (30만~150만 원) track
  const validPatchLead = normalizeIntakeItem({
    subject: "[위시켓] 기존 홈페이지 문의 폼 오류 수정 및 단건 기능 보강",
    text: "예상 금액: 60만원\n예상 기간: 5일\n타사에서 제작한 Next.js 홈페이지의 문의 폼 연동 오류 수정 단건 보강 요청입니다.",
  });
  const patchEval = evaluateLeadByRules(validPatchLead);
  assert.equal(patchEval.hardExcluded, false);
  assert.equal(patchEval.trackId, "patch_audit");
  assert.equal(patchEval.shouldNotify, true);
});

test("Kmong anti-penalty guardrail strips all external URLs, domains, emails, phones, and KakaoTalk mentions even when LLM leaks them", () => {
  const kmongLead = normalizeIntakeItem({
    subject: "[크몽] 아임웹 다품목 실시간 견적 계산기 커스텀 문의",
    text: "예산: 260만원\n희망 일정: 2주\n아임웹 사이트에 옵션별 자동 단가 계산 폼을 추가하고 싶습니다.",
  });

  const leakyGeminiJson = {
    candidates: [
      {
        content: {
          parts: [
            {
              text: JSON.stringify({
                fitScore: 88,
                grade: "S",
                shouldNotify: true,
                trackId: "quote_commerce_ext",
                recommendedTier: "Lite (220만–280만 원, 약 2주)",
                fitReasons: ["아임웹 커스텀 견적 계산기 주력 트랙 일치"],
                clarifyingQuestions: ["단가 엑셀 시트가 준비되어 있나요?"],
                proposalSubject: "oraeweb.com 포트폴리오 기반 아임웹 견적 계산기 구축 제안",
                proposalDraft:
                  "안녕하세요! 구축 사례는 https://oraeweb.com/work/yeobaek/ 에서 보실 수 있으며 contact@oraeweb.com 또는 010-2174-6087, 카카오톡 오픈채팅으로 연락 주시면 안내드리겠습니다.",
              }),
            },
          ],
        },
      },
    ],
  };

  const decision = finalizeLeadDecision(kmongLead, leakyGeminiJson);
  assert.equal(decision.aiMode, "gemini");
  assert.equal(decision.platform, "kmong");
  assert.equal(/https?:\/\//i.test(decision.proposalDraft), false);
  assert.equal(/oraeweb\.com/i.test(decision.proposalDraft), false);
  assert.equal(/oraeweb\.com/i.test(decision.proposalSubject), false);
  assert.equal(/@/.test(decision.proposalDraft), false);
  assert.equal(/010[-.\s]?\d{4}[-.\s]?\d{4}/.test(decision.proposalDraft), false);
  assert.equal(/카카오톡|오픈채팅/.test(decision.proposalDraft), false);

  assert.equal(sanitizeKmongDraft("문의: test@my-studio.co.kr / 02-555-1234"), "문의: [크몽 메시지창] / [크몽 메시지]");
});

test("Gemini failure or malformed output seamlessly falls back to rule evaluation and preserves HTML/Slack constraints", () => {
  const lead = normalizeIntakeItem({
    subject: "[프리모아] 단독 서버 n8n 알림톡·슬랙 업무 자동화 파이프라인 구축 (<script> 테스트)",
    text: "예산: 380만원\n예상 기간: 20일\n문의 접수 시 알림톡 & 슬랙 발송 및 DB 적재 n8n 자동화 시나리오 3개 구축 의뢰입니다.",
  });

  const quotaErrorResponse = {
    error: {
      code: 429,
      message: "Resource has been exhausted",
    },
  };

  const decision = finalizeLeadDecision(lead, quotaErrorResponse);
  assert.equal(decision.aiMode, "rule-fallback");
  assert.equal(decision.trackId, "n8n_automation");
  assert.equal(decision.shouldNotify, true);
  assert.ok(decision.telegramHtml.includes("<pre>"));
  assert.equal(decision.telegramHtml.includes("<script>"), false);
  assert.ok(decision.telegramHtml.includes("&lt;script&gt;"));
  assert.ok(decision.telegramHtml.length <= 4096);
  assert.ok(Array.isArray(decision.slackPayload.blocks));
  assert.ok(decision.discordText.length <= 1950);
});

test("workflows/02-oraeweb-lead-radar.json passes GitOps validation and executes end-to-end inside a strict runner sandbox", async () => {
  const root = getProjectRoot();
  const wfPath = path.join(root, "workflows", "02-oraeweb-lead-radar.json");
  assert.equal(fs.existsSync(wfPath), true);

  const diskWorkflow = JSON.parse(fs.readFileSync(wfPath, "utf8"));
  assert.equal(diskWorkflow.name, "02-oraeweb-lead-radar");
  assert.equal(slugifyWorkflowName(diskWorkflow.name), "02-oraeweb-lead-radar.json");
  assert.equal(diskWorkflow.active, false);
  assert.deepEqual(validateWorkflowJson(diskWorkflow, "workflows/02-oraeweb-lead-radar.json"), []);

  const expectedWorkflow = normalizeWorkflowForGit(buildLeadRadarWorkflow());
  assert.deepEqual(canonicalize(diskWorkflow), canonicalize(expectedWorkflow));

  const getNode = (name) => {
    const found = diskWorkflow.nodes.find((n) => n.name === name);
    assert.ok(found, `Expected node "${name}" to exist`);
    return found;
  };

  assert.equal(
    getNode("Lead Inbox (IMAP)").parameters.mailbox,
    "={{ $env.LEAD_IMAP_MAILBOX || 'Leads' }}",
  );

  // Compile actual workflow jsCode in a strict AsyncFunction with require shadowed as undefined
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const runCodeNode = async (nodeName, inputItems, staticState, nodeLookup = {}) => {
    const node = getNode(nodeName);
    const fn = new AsyncFunction(
      "require",
      "$input",
      "$getWorkflowStaticData",
      "$",
      node.parameters.jsCode,
    );
    return fn(
      undefined,
      { all: () => inputItems },
      () => staticState,
      (refName) => ({ all: () => nodeLookup[refName] || [] }),
    );
  };

  const staticState = {};
  const samples = await runCodeNode("Load Sample Leads", [], staticState);
  assert.equal(samples.length, 4);

  // Simulate Inject Runtime Options
  const injectedSamples = samples.map((item) => ({
    json: {
      ...item.json,
      _radarMinScore: 55,
      _radarNotifyAll: false,
    },
  }));

  const prefiltered = await runCodeNode(
    "Normalize & Pre-Filter Leads",
    injectedSamples,
    staticState,
  );
  // 3 valid leads survive (Oraeweb S-grade, Wishket booking_payment, Kmong quote_commerce_ext); WantedGigs onsite is dropped
  assert.equal(prefiltered.length, 3);

  // Simulate fallback branch (no Gemini key -> Finalize receives normalized items directly)
  const finalizedFallback = await runCodeNode(
    "Finalize Lead Decision & Drafts",
    prefiltered,
    staticState,
    { "Normalize & Pre-Filter Leads": prefiltered },
  );
  assert.equal(finalizedFallback.length, 3);
  assert.equal(finalizedFallback[0].json.platform, "oraeweb");
  assert.equal(finalizedFallback[0].json.grade, "S");
  assert.equal(finalizedFallback[1].json.platform, "wishket");
  assert.equal(finalizedFallback[2].json.platform, "kmong");
  assert.equal(/oraeweb\.com/i.test(finalizedFallback[2].json.proposalDraft), false);

  // Verify production deduplication on non-sample items across consecutive runs
  const realBatch = [
    {
      json: {
        from: "프리모아",
        subject: "[프리모아] 이카운트 ERP 연동 발주 웹 구축",
        text: "프로젝트 번호: #55102\n예산: 500만원\n이카운트 ERP와 발주 관리 웹을 연동하고자 합니다.",
        _radarMinScore: 55,
        _radarNotifyAll: false,
      },
    },
  ];
  const firstRun = await runCodeNode("Normalize & Pre-Filter Leads", realBatch, staticState);
  assert.equal(firstRun.length, 1);
  assert.deepEqual(staticState.seenLeadKeys, ["freemoa:fm-55102"]);

  const secondRunSameLead = await runCodeNode(
    "Normalize & Pre-Filter Leads",
    realBatch,
    staticState,
  );
  assert.equal(secondRunSameLead.length, 0);
});
