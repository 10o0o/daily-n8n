/**
 * Oraeweb Unified Outsourcing & Direct Inquiry Lead Radar Engine.
 *
 * Pure JS factory (`createLeadRadarRuntime`) runs identically:
 *   1. In Node.js 22+ unit/integration tests (`npm test`), and
 *   2. Inside n8n v3.4.5 external task-runner Code nodes (`n8nio/runners:3.4.5`)
 *      with zero `require()` calls and zero external npm packages.
 */

export function createLeadRadarRuntime(customOptions = {}) {
  const HTTPS_PREFIX = ["https", "://"].join("");
  const DEFAULT_ORIGIN = String(customOptions.siteOrigin || `${HTTPS_PREFIX}oraeweb.com`).replace(
    /\/+$/,
    "",
  );

  const ORAEWEB_CATALOG = {
    studioName: "오래웹 (O’re Web)",
    siteUrl: DEFAULT_ORIGIN,
    portfolioListUrl: `${DEFAULT_ORIGIN}/portfolio/`,
    estimateUrl: `${DEFAULT_ORIGIN}/estimate/`,
    corePromises: [
      "대표 개발자 1:1 직접 설계·개발 (하도급·중간 PM 없음)",
      "100% 원본 소스코드·서버·도메인·운영 계정 귀사 명의 인계",
      "의무 월 관리비 0원 + 오픈 후 30일 무상 하자 보수",
      "NDA(비밀유지계약) 기본 포함",
    ],
    tracks: {
      erp_admin: {
        id: "erp_admin",
        label: "이카운트 ERP·볼타 연동 / 사내 결재·관리 시스템",
        tierLabel: "Standard (320만–420만 원, 2–3주) ~ Pro (480만–700만 원+, 4–5주)",
        caseTitle: "온결 구매·정산 데스크 (부서 예산 결재·이카운트 ERP 연동)",
        caseUrl: `${DEFAULT_ORIGIN}/work/note-desk/`,
        demoUrl: `${DEFAULT_ORIGIN}/portfolio/note-desk/`,
        strengthPitch:
          "부서별 권한 분리 관리자 웹부터 이카운트 ERP 전표·품목 API, 볼타 전자세금계산서 발행, 동시 수정 충돌 차단까지 실제 운영 구조로 구축한 사례를 보유하고 있습니다.",
        defaultQuestions: [
          "연동 대상 시스템(이카운트 ERP, 볼타, 사내 DB 등)과 자동화할 전표·승인 단계가 어디까지인지 궁금합니다.",
          "관리자 화면을 사용할 역할(담당자·승인자·회계 등) 권한 분리가 필요한지 알려주시면 공수를 정확히 산정해 드리겠습니다.",
        ],
      },
      ai_rag_chatbot: {
        id: "ai_rag_chatbot",
        label: "사내 문서 원문 인용 AI 검색(RAG) / 고객 상담 AI 챗봇",
        tierLabel:
          "Lite 상담 챗봇 (220만–280만 원, 약 2주) ~ Pro 사내 문서 RAG (480만–700만 원+, 4–5주)",
        caseTitle: "온결 리테일 (조항·표 원문 인용 및 추측 차단 사내 규정 AI 검색)",
        caseUrl: `${DEFAULT_ORIGIN}/work/ai-desk/`,
        demoUrl: `${DEFAULT_ORIGIN}/portfolio/ai-desk/`,
        strengthPitch:
          "단순 챗봇 연결이 아니라 복합 PDF·표 구조를 보존해 근거 조항을 원문 그대로 인용하고, 문서에 없는 질문은 추측 답변을 차단하는 실무형 AI 파이프라인을 직접 설계합니다.",
        defaultQuestions: [
          "참조할 문서 분량(PDF·매뉴얼·FAQ 개수 및 대략적인 쪽수)과 주기적인 문서 갱신 방식이 궁금합니다.",
          "사내 임직원 전용(권한 분리 로그인)인지, 외부 고객 상담 웹 위젯용인지 알려주시면 맞춤 구조를 제안드리겠습니다.",
        ],
      },
      n8n_automation: {
        id: "n8n_automation",
        label: "단독 서버 n8n 업무 자동화·알림톡·외부 API 연동",
        tierLabel: "Standard (320만–420만 원, 2–3주 · 핵심 시나리오 3개·오류 알림·원본 인계)",
        caseTitle: "온결 구매·정산 데스크 (업무 자동화·ERP 연동)",
        caseUrl: `${DEFAULT_ORIGIN}/work/note-desk/`,
        demoUrl: `${DEFAULT_ORIGIN}/portfolio/note-desk/`,
        strengthPitch:
          "건당 과금이 불어나는 SaaS 자동화 대신 귀사 단독 서버에 n8n 파이프라인과 실패 재시도·장애 알림을 구축하고, 워크플로우 원본을 100% 귀사 계정으로 인계합니다.",
        defaultQuestions: [
          "자동화로 묶으려는 출발 채널(문의 폼·메일·시트·쇼핑몰 등)과 도착 시스템(알림톡·슬랙·ERP·DB 등) 핵심 시나리오 개수가 궁금합니다.",
          "연동 대상 외부 서비스의 API 키 또는 관리자 계정 권한 발급이 가능한 상태인지 확인 부탁드립니다.",
        ],
      },
      booking_payment: {
        id: "booking_payment",
        label: "정원·일정 예약 및 PG 결제 웹서비스",
        tierLabel: "Standard (320만–420만 원, 2–3주 · PG 결제 연동 시 +100만–150만 원/+1주)",
        caseTitle: "소일 도예 공방 (정원 제한 예약·결제 웹서비스)",
        caseUrl: `${DEFAULT_ORIGIN}/work/soil-club/`,
        demoUrl: `${DEFAULT_ORIGIN}/portfolio/soil-club/`,
        strengthPitch:
          "회차별 잔여 정원 실시간 차감, 중복 예약 차단, 알림톡 안내, 관리자 예약 현황판과 PG 결제·취소 정산 흐름까지 한 번에 맞물리는 예약 웹을 구축합니다.",
        defaultQuestions: [
          "예약 운영 단위(시간대·회차·담당자별 정원 규칙)와 취소·환불 기준이 어떻게 운영되는지 궁금합니다.",
          "국내 PG(토스페이먼츠·포트원 등) 즉시 결제가 필요한지, 무통장·예약 확정 우선인지 알려주시면 일정을 정확히 잡아드리겠습니다.",
        ],
      },
      quote_commerce_ext: {
        id: "quote_commerce_ext",
        label: "B2B 다품목 옵션 견적 웹 / 아임웹·카페24 커스텀 기능 확장",
        tierLabel: "Lite (220만–280만 원, 약 2주) ~ Standard (320만–420만 원, 2–3주)",
        caseTitle: "여백 (B2B 다품목 옵션 실시간 견적·발주 웹)",
        caseUrl: `${DEFAULT_ORIGIN}/work/yeobaek/`,
        demoUrl: `${DEFAULT_ORIGIN}/portfolio/yeobaek/`,
        strengthPitch:
          "복잡한 규격·수량·옵션 조건별 실시간 단가 산출과 접수 시점 주문 금액 고정부터, 기존 아임웹·카페24 사이트의 한계를 넘는 맞춤 기능 확장까지 깔끔하게 구현합니다.",
        defaultQuestions: [
          "단가 계산에 들어가는 옵션·수량 구간 공식이 엑셀 표 등으로 정리되어 있는지 궁금합니다.",
          "독립 웹서비스로 신규 구축하실지, 현재 운영 중인 아임웹·카페24·자사몰에 기능을 붙이실지 알려주시면 최적 방식을 제안드리겠습니다.",
        ],
      },
      brand_web: {
        id: "brand_web",
        label: "맞춤 브랜드 홈페이지·리뉴얼·기술 SEO/301 이전",
        tierLabel: "Starter (150만–180만 원, 약 1주) ~ Lite (220만–280만 원, 약 2주)",
        caseTitle: "여백 (브랜드·견적 통합 웹)",
        caseUrl: `${DEFAULT_ORIGIN}/work/yeobaek/`,
        demoUrl: `${DEFAULT_ORIGIN}/portfolio/yeobaek/`,
        strengthPitch:
          "템플릿 짜깁기가 아닌 빠른 응답 속도, 검색 노출(기술 SEO·구조화 데이터·기존 주소 301 이전), 전환 중심 문의 동선까지 갖춘 브랜드 웹을 대표 개발자가 직접 구축합니다.",
        defaultQuestions: [
          "예상하시는 전체 메뉴(화면) 구성과 원고·참고 사이트 준비 상태를 알려주시면 1페이지 화면 설계도부터 정리해 드리겠습니다.",
          "기존에 운영 중인 도메인이나 검색 노출 순위를 유지해야 하는 구 사이트가 있는지 확인 부탁드립니다.",
        ],
      },
      patch_audit: {
        id: "patch_audit",
        label: "타사 제작 사이트 단건 기능 보강 / 기존 코드 심층 점검",
        tierLabel:
          "타사 단건 보강 (30만–150만 원, 2–7일) / 기존 코드 심층 점검 (20만–30만 원, 14일 내 본 계약 시 100% 차감)",
        caseTitle: "오래웹 구축 사례 모음",
        caseUrl: `${DEFAULT_ORIGIN}/portfolio/`,
        demoUrl: `${DEFAULT_ORIGIN}/estimate/`,
        strengthPitch:
          "타사에서 구축한 기존 코드베이스도 원인 진단부터 보안·성능 점검, 꼭 필요한 기능만 안전하게 붙이는 단건 보강까지 직접 처리합니다.",
        defaultQuestions: [
          "현재 사이트의 기술 스택(Next.js, React, 아임웹, 카페24, PHP 등)과 소스코드·서버 접근 권한 보유 여부를 알려주세요.",
          "가장 시급하게 해결해야 할 증상이나 추가할 기능 1~2가지를 말씀해 주시면 작업 일정과 확정 비용을 바로 안내드리겠습니다.",
        ],
      },
      excluded: {
        id: "excluded",
        label: "주력 범위 외 공고",
        tierLabel: "지원 제외 권장",
        caseTitle: "오래웹 구축 사례",
        caseUrl: `${DEFAULT_ORIGIN}/portfolio/`,
        demoUrl: `${DEFAULT_ORIGIN}/portfolio/`,
        strengthPitch: "",
        defaultQuestions: [],
      },
    },
  };

  const PLATFORMS = {
    oraeweb: {
      id: "oraeweb",
      label: "오래웹 직접 문의",
      badge: "🏠 오래웹 공식 문의",
      allowExternalLinks: true,
      strictNoExternalContact: false,
      paidQuoteCaution: false,
      directInquiry: true,
      cautionNote:
        "공식 홈페이지 인바운드 문의입니다. 영업일 24시간 내 1페이지 화면 설계도·범위 회신 원칙에 맞춰 답장하세요.",
    },
    wishket: {
      id: "wishket",
      label: "위시켓",
      badge: "🟦 위시켓",
      allowExternalLinks: true,
      strictNoExternalContact: false,
      paidQuoteCaution: false,
      directInquiry: false,
      cautionNote:
        "위시켓 지원서 본문에는 개인 연락처(전화/이메일)를 적지 말고 유사 구축 포트폴리오 URL과 구현 방법 중심으로 작성하세요.",
    },
    freemoa: {
      id: "freemoa",
      label: "프리모아",
      badge: "🟧 프리모아",
      allowExternalLinks: true,
      strictNoExternalContact: false,
      paidQuoteCaution: false,
      directInquiry: false,
      cautionNote:
        "프리모아 지원 시 유사 레퍼런스 링크와 착수 가능 일정을 함께 제시하면 미팅 전환율이 높습니다.",
    },
    kmong: {
      id: "kmong",
      label: "크몽",
      badge: "🟨 크몽",
      allowExternalLinks: false,
      strictNoExternalContact: true,
      paidQuoteCaution: false,
      directInquiry: false,
      cautionNote:
        "크몽 정책상 외부 URL·전화번호·이메일·카카오톡 언급 시 페널티 대상입니다. 초안에서 외부 링크·연락처를 자동 제거했습니다.",
    },
    soomgo: {
      id: "soomgo",
      label: "숨고",
      badge: "🟩 숨고",
      allowExternalLinks: false,
      strictNoExternalContact: true,
      paidQuoteCaution: true,
      directInquiry: false,
      cautionNote:
        "숨고는 견적 발송 시 유료 캐시가 차감됩니다. 예산·요구사항 구체성을 확인한 뒤 고적합 요청에만 선별 발송하세요.",
    },
    wantedgigs: {
      id: "wantedgigs",
      label: "원티드긱스",
      badge: "🟪 원티드긱스",
      allowExternalLinks: true,
      strictNoExternalContact: false,
      paidQuoteCaution: false,
      directInquiry: false,
      cautionNote: "원티드긱스 공고는 상주/비상주(도급) 계약 형태를 최종 확인한 뒤 지원하세요.",
    },
    castingn: {
      id: "castingn",
      label: "캐스팅엔",
      badge: "🟫 캐스팅엔",
      allowExternalLinks: true,
      strictNoExternalContact: false,
      paidQuoteCaution: false,
      directInquiry: false,
      cautionNote: "캐스팅엔 매칭 요청의 예산과 희망 오픈 일정을 확인 후 제안서를 제출하세요.",
    },
    elancer: {
      id: "elancer",
      label: "이랜서",
      badge: "⬜ 이랜서",
      allowExternalLinks: true,
      strictNoExternalContact: false,
      paidQuoteCaution: false,
      directInquiry: false,
      cautionNote: "이랜서 공고는 원격 도급 진행 가능 여부를 먼저 확인하세요.",
    },
    generic: {
      id: "generic",
      label: "외주/제안 알림",
      badge: "📩 외주 알림",
      allowExternalLinks: true,
      strictNoExternalContact: false,
      paidQuoteCaution: false,
      directInquiry: false,
      cautionNote: "",
    },
  };

  const HTTP_PREFIX = ["http", "://"].join("");

  function isHttpUrl(str) {
    const val = String(str || "").trim().toLowerCase();
    return val.startsWith(HTTPS_PREFIX) || val.startsWith(HTTP_PREFIX);
  }

  function hashKey(input) {
    const str = String(input || "");
    let h1 = 0xdeadbeef ^ str.length;
    let h2 = 0x41c6ce57 ^ str.length;
    for (let i = 0; i < str.length; i += 1) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const hi = (h2 >>> 0).toString(16).padStart(8, "0");
    const lo = (h1 >>> 0).toString(16).padStart(8, "0");
    return `${hi}${lo}`;
  }

  function decodeHtmlEntities(str) {
    if (!str) return "";
    return String(str)
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const code = Number.parseInt(hex, 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : "";
      })
      .replace(/&#(\d+);/g, (_, dec) => {
        const code = Number.parseInt(dec, 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : "";
      });
  }

  function stripHtmlToText(html) {
    if (!html || typeof html !== "string") return "";
    const withoutHidden = html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|head|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\s*br\s*\/?>/gi, "\n")
      .replace(/<\/\s*(p|div|li|tr|h[1-6]|section|article|blockquote|td|th)\s*>/gi, "\n")
      .replace(/<\s*li\b[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, " ");

    return decodeHtmlEntities(withoutHidden)
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t\f\v]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function extractUrls(...inputs) {
    const found = [];
    const seen = new Set();
    const hrefRegex = /href\s*=\s*["']([^"']+)["']/gi;
    const tokenRegex = new RegExp(`(?:${HTTPS_PREFIX}|${HTTP_PREFIX})[^\\s<>"')\\]}]+`, "gi");

    const pushCandidate = (raw) => {
      if (!raw) return;
      const cleaned = decodeHtmlEntities(String(raw))
        .trim()
        .replace(/[.,;:!?]+$/, "");
      if (!isHttpUrl(cleaned)) return;
      if (/\.(?:png|jpe?g|gif|webp|svg|ico|css|woff2?)(?:\?|$)/i.test(cleaned)) return;
      const lower = cleaned.toLowerCase();
      if (
        lower.includes("unsubscribe") ||
        lower.includes("email-alert-setting") ||
        lower.includes("/privacy") ||
        lower.includes("/terms") ||
        lower.includes("facebook.") ||
        lower.includes("instagram.") ||
        lower.includes("youtube.")
      ) {
        return;
      }
      if (!seen.has(cleaned)) {
        seen.add(cleaned);
        found.push(cleaned);
      }
    };

    for (const chunk of inputs) {
      if (!chunk || typeof chunk !== "string") continue;
      let match;
      while ((match = hrefRegex.exec(chunk)) !== null) {
        pushCandidate(match[1]);
      }
      const rawMatches = chunk.match(tokenRegex) || [];
      for (const item of rawMatches) {
        pushCandidate(item);
      }
    }

    return found;
  }

  function pickBestActionUrl(urls, platform) {
    if (!Array.isArray(urls) || urls.length === 0) return "";
    const matchers = {
      wishket: [
        (u) => u.includes("wishket") && /\/project\/\d+/i.test(u),
        (u) => u.includes("wishket"),
      ],
      freemoa: [
        (u) => u.includes("freemoa") && /(?:pno=|project|m4)/i.test(u),
        (u) => u.includes("freemoa"),
      ],
      kmong: [
        (u) => u.includes("kmong") && /\/(?:inbox|message|custom-project|gig|order)/i.test(u),
        (u) => u.includes("kmong"),
      ],
      soomgo: [
        (u) => u.includes("soomgo") && /\/(?:requests|chat|quote)/i.test(u),
        (u) => u.includes("soomgo"),
      ],
      wantedgigs: [
        (u) => u.includes("wanted") && u.includes("/gigs"),
        (u) => u.includes("wanted"),
      ],
      castingn: [(u) => u.includes("castingn")],
      elancer: [(u) => u.includes("elancer")],
      oraeweb: [(u) => u.includes("oraeweb")],
    };
    const list = matchers[platform] || [];
    for (const fn of list) {
      const hit = urls.find((u) => fn(u.toLowerCase()));
      if (hit) return hit;
    }
    return urls[0] || "";
  }

  function extractPlatformProjectId(platform, url, subject, text) {
    const combined = `${url || ""}\n${subject || ""}\n${text || ""}`;
    if (platform === "oraeweb") {
      const orMatch = combined.match(/\b(OR-[A-Z0-9]{6,24})\b/i);
      if (orMatch) return orMatch[1].toUpperCase();
    }
    if (platform === "wishket") {
      const wkMatch = String(url || combined).match(/\/project\/(\d+)/i);
      if (wkMatch && String(url || combined).toLowerCase().includes("wishket")) {
        return `wk-${wkMatch[1]}`;
      }
    }
    if (platform === "freemoa") {
      const fmMatch =
        String(url || combined).match(/[?&]pno=(\d+)/i) ||
        combined.match(/프로젝트\s*번호\s*[:：]?\s*#?(\d{4,10})/i);
      if (fmMatch) return `fm-${fmMatch[1]}`;
    }
    if (platform === "kmong" && String(url).toLowerCase().includes("kmong")) {
      const kmMatch = String(url).match(
        /\/(?:inbox|message|custom-project|order)s?\/([A-Za-z0-9_-]+)/i,
      );
      if (kmMatch) return `km-${kmMatch[1]}`;
    }
    if (platform === "soomgo" && String(url).toLowerCase().includes("soomgo")) {
      const sgMatch = String(url).match(/\/(?:requests|chat|quotes)\/([A-Za-z0-9_-]+)/i);
      if (sgMatch) return `sg-${sgMatch[1]}`;
    }
    return "";
  }

  function detectLeadPlatform({ from = "", subject = "", text = "", url = "", sourceHint = "" }) {
    const hint = String(sourceHint || "").trim().toLowerCase();
    if (hint && PLATFORMS[hint]) return hint;

    const hay = `${from}\n${subject}\n${url}\n${String(text || "").slice(0, 1200)}`.toLowerCase();
    if (
      /\[오래웹\s*문의\s+or-[a-z0-9-]+\]/i.test(subject) ||
      /오래웹\s*홈페이지에서\s*새\s*프로젝트\s*문의를\s*받았습니다/.test(text) ||
      (from.toLowerCase().includes("oraeweb") && /접수번호\s*[:：]\s*or-/i.test(text))
    ) {
      return "oraeweb";
    }
    if (/@(?:[\w-]+\.)*wishket\.|\[위시켓\]|위시켓\s*프로젝트|위시켓에서/.test(hay) || hay.includes("wishket.")) {
      return "wishket";
    }
    if (/@(?:[\w-]+\.)*freemoa\.|\[프리모아\]|프리모아\s*프로젝트|프리모아에서/.test(hay) || hay.includes("freemoa.")) {
      return "freemoa";
    }
    if (/@(?:[\w-]+\.)*kmong\.|\[크몽\]|크몽\s*메시지|크몽\s*맞춤견적|크몽에서/.test(hay) || hay.includes("kmong.")) {
      return "kmong";
    }
    if (/@(?:[\w-]+\.)*soomgo\.|\[숨고\]|숨고\s*요청서|숨고에서/.test(hay) || hay.includes("soomgo.")) {
      return "soomgo";
    }
    if (
      hay.includes("wantedgigs") ||
      (hay.includes("wanted.") && hay.includes("/gigs")) ||
      /\[원티드\s*긱스\]|원티드긱스|원티드\s*긱스/.test(hay)
    ) {
      return "wantedgigs";
    }
    if (/\[캐스팅엔\]|캐스팅엔/.test(hay) || hay.includes("castingn.")) return "castingn";
    if (/\[이랜서\]|이랜서/.test(hay) || hay.includes("elancer.")) return "elancer";
    return "generic";
  }

  function isSystemNoiseEmail({ platform, subject = "", text = "" }) {
    if (platform === "oraeweb") return false;
    const title = String(subject || "").trim();
    const snippet = `${title}\n${String(text || "").slice(0, 800)}`;

    if (
      /(?:인증\s*번호|비밀번호\s*(?:재설정|변경|찾기)|임시\s*비밀번호|새로운\s*(?:기기|환경)에서\s*로그인|로그인\s*알림|2단계\s*인증|회원가입을?\s*축하|휴면\s*계정\s*전환|개인정보\s*이용\s*내역|이용약관\s*개정|세금계산서\s*발급|정산\s*완료\s*안내|결제\s*영수증|캐시\s*충전\s*완료)/i.test(
        title,
      )
    ) {
      return true;
    }

    const isPureNewsletter =
      /(?:뉴스레터|웨비나|세미나\s*초대|설문조사|이벤트\s*당첨|출석체크)/i.test(title) &&
      !/(?:프로젝트|맞춤\s*견적|요청서|신규\s*문의|매칭\s*요청|지원\s*요청|의뢰)/i.test(snippet);

    return isPureNewsletter;
  }

  function parseOraewebInquiryEmail({ subject = "", text = "", replyTo = "" }) {
    const receiptFromSubj = String(subject).match(/\[오래웹\s*문의\s+(OR-[A-Z0-9-]+)\]\s*(.*)/i);
    const receiptFromBody = String(text).match(/접수번호\s*[:：]\s*(OR-[A-Z0-9-]+)/i);
    const receipt = (
      (receiptFromSubj && receiptFromSubj[1]) ||
      (receiptFromBody && receiptFromBody[1]) ||
      ""
    ).toUpperCase();
    const topicFromSubj = receiptFromSubj && receiptFromSubj[2] ? receiptFromSubj[2].trim() : "";

    const lines = String(text || "")
      .replace(/\r\n?/g, "\n")
      .split("\n");

    const fieldMap = {};
    let msgStartIdx = -1;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (line === "문의 내용") {
        msgStartIdx = i + 1;
        break;
      }
      const kv = line.match(
        /^(접수번호|답장 받을 이메일|성함 또는 회사명|연락처 \(전화\/카톡\)|문의 분야|참고한 포트폴리오|예상 예산|희망 일정|참고 주소|첨부파일)\s*[:：]\s*(.+)$/,
      );
      if (kv) {
        fieldMap[kv[1]] = kv[2].trim();
      }
    }

    let messageBody = "";
    if (msgStartIdx >= 0) {
      const bodyLines = [];
      for (let i = msgStartIdx; i < lines.length; i += 1) {
        if (/^첨부파일\s*[:：]/.test(lines[i].trim())) {
          const attMatch = lines[i].trim().match(/^첨부파일\s*[:：]\s*(.+)$/);
          if (attMatch) fieldMap["첨부파일"] = attMatch[1].trim();
          break;
        }
        bodyLines.push(lines[i]);
      }
      messageBody = bodyLines.join("\n").trim();
    }

    const topic = fieldMap["문의 분야"] || topicFromSubj || "프로젝트 문의";
    const clientName = fieldMap["성함 또는 회사명"] || "";
    const titlePrefix = clientName ? `${clientName} — ${topic}` : topic;

    return {
      receipt,
      title: receipt ? `[${receipt}] ${titlePrefix}` : titlePrefix,
      replyEmail: fieldMap["답장 받을 이메일"] || replyTo || "",
      clientName,
      contact: fieldMap["연락처 (전화/카톡)"] || "",
      topic,
      referencedWork: fieldMap["참고한 포트폴리오"] || "",
      budgetText: fieldMap["예상 예산"] || "",
      scheduleText: fieldMap["희망 일정"] || "",
      referenceUrl: fieldMap["참고 주소"] || "",
      attachmentsText: fieldMap["첨부파일"] || "",
      description: messageBody || String(text || "").trim(),
    };
  }

  function parseKoreanMoneyTokenToManwon(rawToken) {
    const token = String(rawToken || "")
      .replace(/,/g, "")
      .replace(/\s+/g, "");
    if (!token) return null;

    const cheonBaek = token.match(
      /^(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)천)?(?:(\d+(?:\.\d+)?)백)?(?:(\d+(?:\.\d+)?)십)?만원?$/,
    );
    if (cheonBaek && (cheonBaek[1] || cheonBaek[2] || cheonBaek[3] || cheonBaek[4])) {
      const eok = cheonBaek[1] ? Number.parseFloat(cheonBaek[1]) * 10000 : 0;
      const cheon = cheonBaek[2] ? Number.parseFloat(cheonBaek[2]) * 1000 : 0;
      const baek = cheonBaek[3] ? Number.parseFloat(cheonBaek[3]) * 100 : 0;
      const sip = cheonBaek[4] ? Number.parseFloat(cheonBaek[4]) * 10 : 0;
      return Math.round(eok + cheon + baek + sip);
    }

    const eokMan = token.match(/^(\d+(?:\.\d+)?)억(?:(\d+(?:\.\d+)?)만)?원?$/);
    if (eokMan) {
      return Math.round(
        Number.parseFloat(eokMan[1]) * 10000 + (eokMan[2] ? Number.parseFloat(eokMan[2]) : 0),
      );
    }

    const cheonMan = token.match(/^(\d+(?:\.\d+)?)천만원?$/);
    if (cheonMan) {
      return Math.round(Number.parseFloat(cheonMan[1]) * 1000);
    }

    const man = token.match(/^(\d+(?:\.\d+)?)만원?$/);
    if (man) {
      return Math.round(Number.parseFloat(man[1]));
    }

    const rawWon = token.match(/^(\d{5,10})원$/);
    if (rawWon) {
      return Math.round(Number.parseInt(rawWon[1], 10) / 10000);
    }

    return null;
  }

  function parseBudgetManwon(text, explicitBudgetText = "") {
    const candidates = [];
    if (explicitBudgetText && String(explicitBudgetText).trim()) {
      candidates.push(String(explicitBudgetText).trim());
    }

    const lines = String(text || "")
      .replace(/\r\n?/g, "\n")
      .split("\n");
    for (const line of lines) {
      const m = line.match(
        /(?:예상\s*금액|예상\s*예산|희망\s*예산|프로젝트\s*예산|지출\s*가능\s*예산|개발\s*예산|계약\s*금액|예산|금액)\s*[:：]\s*(.+)/i,
      );
      if (m && m[1]) {
        candidates.push(m[1].trim());
      }
    }

    for (const candidate of candidates) {
      if (/(?:협의|미정|상담\s*후|추후\s*논의|제안\s*요망)/i.test(candidate) && !/\d/.test(candidate)) {
        return { minManwon: null, maxManwon: null, rawLabel: candidate.slice(0, 60) };
      }

      const underMatch = candidate.match(
        /(\d[\d,.\s천백십억만]*?(?:만원?|원))\s*(?:미만|이하)/i,
      );
      if (underMatch) {
        const val = parseKoreanMoneyTokenToManwon(underMatch[1]);
        if (val !== null) {
          const adjusted = /미만/.test(candidate) ? Math.max(0, val - 1) : val;
          return { minManwon: 0, maxManwon: adjusted, rawLabel: candidate.slice(0, 60) };
        }
      }

      const rangeMatch = candidate.match(
        /(\d[\d,.\s천백십억]*)(?:만원?|만)?\s*[~∼\-–—]\s*(\d[\d,.\s천백십억]*?(?:만원?|원))/i,
      );
      if (rangeMatch) {
        const right = parseKoreanMoneyTokenToManwon(rangeMatch[2]);
        let leftRaw = rangeMatch[1].trim();
        if (!/(?:만|원|천|억)$/.test(leftRaw) && /만/.test(rangeMatch[2])) {
          leftRaw = `${leftRaw}만원`;
        }
        const left = parseKoreanMoneyTokenToManwon(leftRaw);
        if (left !== null && right !== null) {
          return {
            minManwon: Math.min(left, right),
            maxManwon: Math.max(left, right),
            rawLabel: candidate.slice(0, 60),
          };
        }
      }

      const tokens =
        candidate.match(
          /\d[\d,]*(?:\.\d+)?\s*(?:억\s*\d*\s*만|천\s*\d*\s*백?\s*만|백\s*\d*\s*십?\s*만|만\s*원?|원)/g,
        ) || [];
      const nums = tokens
        .map((t) => parseKoreanMoneyTokenToManwon(t))
        .filter((v) => v !== null && v > 0);
      if (nums.length > 0) {
        return {
          minManwon: Math.min(...nums),
          maxManwon: Math.max(...nums),
          rawLabel: candidate.slice(0, 60),
        };
      }
    }

    return { minManwon: null, maxManwon: null, rawLabel: explicitBudgetText || "미기재" };
  }

  function extractDurationText(text, explicitDuration = "") {
    if (explicitDuration && String(explicitDuration).trim()) {
      return String(explicitDuration).trim().slice(0, 60);
    }
    const m = String(text || "").match(
      /(?:예상\s*기간|희망\s*일정|개발\s*기간|작업\s*기간|수행\s*기간|소요\s*기간)\s*[:：]\s*([^\n]{2,50})/i,
    );
    return m ? m[1].trim() : "미기재";
  }

  function extractAddressString(field) {
    if (!field) return "";
    if (typeof field === "string") return field.trim();
    if (typeof field === "object") {
      if (typeof field.text === "string") return field.text.trim();
      if (Array.isArray(field.value) && field.value[0]) {
        const first = field.value[0];
        return [first.name, first.address ? `<${first.address}>` : ""].filter(Boolean).join(" ");
      }
    }
    return String(field);
  }

  function normalizeIntakeItem(rawInput) {
    const raw = rawInput && typeof rawInput === "object" ? rawInput : {};
    const payload =
      raw.body && typeof raw.body === "object" && !Array.isArray(raw.body) && !raw.subject && !raw.text
        ? raw.body
        : raw;

    const headers = raw.headers && typeof raw.headers === "object" ? raw.headers : {};
    const from = extractAddressString(
      payload.from || payload.From || headers.from || headers.From || "",
    );
    const replyTo = extractAddressString(
      payload.replyTo || payload.reply_to || headers["reply-to"] || headers["Reply-To"] || "",
    );
    const subject = String(
      payload.subject ||
        payload.Subject ||
        payload.title ||
        headers.subject ||
        (payload.receipt ? `[오래웹 문의 ${payload.receipt}] ${payload.topic || "프로젝트 문의"}` : ""),
    ).trim();

    const htmlRaw = String(payload.html || payload.textHtml || payload.htmlBody || "");
    const plainRaw = String(
      payload.text ||
        payload.textPlain ||
        payload.message ||
        payload.description ||
        payload.snippet ||
        "",
    );
    const cleanFromHtml = htmlRaw ? stripHtmlToText(htmlRaw) : "";
    const rawText = plainRaw.trim() || cleanFromHtml;
    const urls = extractUrls(payload.url || payload.website || "", plainRaw, htmlRaw);

    const sourceHint = payload.source || payload.platform || "";
    const platform = detectLeadPlatform({
      from,
      subject,
      text: rawText,
      url: urls[0] || "",
      sourceHint,
    });
    const platformMeta = PLATFORMS[platform] || PLATFORMS.generic;

    if (
      platform === "oraeweb" &&
      (payload.receipt || payload.source === "oraeweb") &&
      !rawText.includes("오래웹 홈페이지에서 새 프로젝트 문의를 받았습니다.")
    ) {
      const receipt = String(payload.receipt || "").toUpperCase();
      const topic = String(payload.topic || "프로젝트 문의").trim();
      const clientName = String(payload.name || payload.clientName || "").trim();
      const budgetText = String(payload.budget || payload.budgetText || "").trim();
      const scheduleText = String(payload.schedule || payload.duration || "").trim();
      const referenceUrl = String(payload.website || payload.url || "").trim();
      const referencedWork = String(payload.work || payload.referencedWork || "").trim();
      const contact = String(payload.contact || "").trim();
      const replyEmail = String(payload.email || payload.replyEmail || "").trim();
      const description = String(payload.message || payload.description || "").trim();
      const summaryLines = [
        receipt ? `접수번호: ${receipt}` : "",
        clientName ? `성함/회사명: ${clientName}` : "",
        replyEmail ? `이메일: ${replyEmail}` : "",
        contact ? `연락처: ${contact}` : "",
        `문의 분야: ${topic}`,
        referencedWork ? `참고 포트폴리오: ${referencedWork}` : "",
        budgetText ? `예상 예산: ${budgetText}` : "",
        scheduleText ? `희망 일정: ${scheduleText}` : "",
        referenceUrl ? `참고 주소: ${referenceUrl}` : "",
        "",
        description,
      ]
        .filter((line, idx, arr) => line !== "" || (idx > 0 && arr[idx - 1] !== ""))
        .join("\n")
        .trim();

      const budget = parseBudgetManwon(summaryLines, budgetText);
      const leadKey = receipt
        ? `oraeweb:${receipt}`
        : `oraeweb:${hashKey(`${replyEmail}|${topic}|${description.slice(0, 240)}`)}`;

      return {
        isNormalizedLead: true,
        isSample: Boolean(payload.isSample || raw.isSample),
        leadKey,
        platform: "oraeweb",
        platformLabel: platformMeta.label,
        platformBadge: platformMeta.badge,
        title: receipt
          ? `[${receipt}] ${clientName ? `${clientName} — ${topic}` : topic}`
          : clientName
            ? `${clientName} — ${topic}`
            : topic,
        subject: subject || topic,
        from: from || replyEmail || "oraeweb-webhook",
        replyEmail,
        clientName,
        contact,
        topic,
        referencedWork,
        referenceUrl,
        url: referenceUrl || ORAEWEB_CATALOG.siteUrl,
        budget,
        durationText: scheduleText || "미기재",
        cleanBody: summaryLines.slice(0, 3500),
        isSystemNoise: false,
        receivedAt: String(payload.date || payload.receivedAt || new Date().toISOString()),
      };
    }

    if (platform === "oraeweb") {
      const parsed = parseOraewebInquiryEmail({ subject, text: rawText, replyTo });
      const budget = parseBudgetManwon(rawText, parsed.budgetText);
      const leadKey = parsed.receipt
        ? `oraeweb:${parsed.receipt}`
        : `oraeweb:${hashKey(`${parsed.replyEmail}|${parsed.title}|${parsed.description.slice(0, 240)}`)}`;

      return {
        isNormalizedLead: true,
        isSample: Boolean(payload.isSample || raw.isSample),
        leadKey,
        platform: "oraeweb",
        platformLabel: platformMeta.label,
        platformBadge: platformMeta.badge,
        title: parsed.title,
        subject,
        from,
        replyEmail: parsed.replyEmail,
        clientName: parsed.clientName,
        contact: parsed.contact,
        topic: parsed.topic,
        referencedWork: parsed.referencedWork,
        referenceUrl: parsed.referenceUrl,
        attachmentsText: parsed.attachmentsText,
        url: parsed.referenceUrl || ORAEWEB_CATALOG.siteUrl,
        budget,
        durationText: parsed.scheduleText || "미기재",
        cleanBody: rawText.slice(0, 3500),
        isSystemNoise: false,
        receivedAt: String(payload.date || new Date().toISOString()),
      };
    }

    const bestUrl = String(payload.url || pickBestActionUrl(urls, platform) || "").trim();
    const externalId =
      String(payload.externalId || "").trim() ||
      extractPlatformProjectId(platform, bestUrl, subject, rawText);
    const combinedBody =
      cleanFromHtml.length > rawText.length ? `${rawText}\n${cleanFromHtml}`.trim() : rawText;
    const budget = parseBudgetManwon(combinedBody, String(payload.budget || ""));
    const durationText = extractDurationText(combinedBody, String(payload.duration || ""));
    const cleanTitle = (subject || "제목 없는 외주 알림")
      .replace(/^\s*(?:RE|FW|FWD)\s*:\s*/i, "")
      .trim();

    const canonicalSeed = externalId || `${cleanTitle.toLowerCase()}|${combinedBody.slice(0, 280)}`;
    const leadKey = externalId
      ? `${platform}:${externalId}`
      : `${platform}:${hashKey(canonicalSeed)}`;

    return {
      isNormalizedLead: true,
      isSample: Boolean(payload.isSample || raw.isSample),
      leadKey,
      platform,
      platformLabel: platformMeta.label,
      platformBadge: platformMeta.badge,
      title: cleanTitle,
      subject: cleanTitle,
      from,
      replyEmail: replyTo,
      clientName: String(payload.clientName || payload.name || "").trim(),
      contact: String(payload.contact || "").trim(),
      topic: "",
      referencedWork: "",
      referenceUrl: bestUrl,
      url: bestUrl,
      budget,
      durationText,
      cleanBody: combinedBody.slice(0, 3500),
      isSystemNoise: isSystemNoiseEmail({ platform, subject: cleanTitle, text: combinedBody }),
      receivedAt: String(payload.date || new Date().toISOString()),
    };
  }

  function detectHardExclusion(lead) {
    if (lead.platform === "oraeweb") return null;
    if (lead.isSystemNoise) {
      return "플랫폼 시스템·인증·정산·뉴스레터 안내 메일";
    }

    const fullText = `${lead.title || ""}\n${lead.cleanBody || ""}`;
    const scrubbedOnsite = fullText
      .replace(/비상주/g, "원격도급")
      .replace(/상주\s*없이/g, "원격도급")
      .replace(/상주\s*불필요/g, "원격도급")
      .replace(/상주\s*안\s*해도/g, "원격도급");

    const allowsRemoteOverride =
      /(?:원격도급\s*가능|재택\s*가능|원격\s*근무\s*가능|비대면\s*도급\s*가능)/i.test(
        scrubbedOnsite,
      );

    const requiresOnsite =
      /(?:(?:근무|진행|계약|업무|수행)\s*(?:형태|방식)\s*[:：]\s*(?:상주|반상주|파견)|(?:전일|풀타임|본사|고객사|판교|강남|가산|구로|여의도|상암|성수)\s*상주|상주\s*(?:개발자|인력|프리랜서|엔지니어|근무|필수)|인력\s*파견|파견\s*(?:근무|개발)|출퇴근\s*필수)/i.test(
        scrubbedOnsite,
      );

    if (requiresOnsite && !allowsRemoteOverride) {
      return "상주·파견 인력 모집 공고 (오래웹은 비대면 도급 구축 전담)";
    }

    const hasDevIntent =
      /(?:홈페이지|웹사이트|웹\s*서비스|웹앱|랜딩\s*페이지|리뉴얼|아임웹|카페24|식스샵|관리자\s*(?:페이지|화면|웹)|예약|결제|견적\s*계산|자동화|n8n|이카운트|ERP|세금계산서|볼타|챗봇|RAG|AI\s*검색|API\s*연동|크롤링|DB|서버|프론트엔드|백엔드|Next\.?js|React)/i.test(
        fullText,
      );

    const isPureMarketingOrDesign =
      /(?:블로그\s*상위\s*노출|바이럴\s*마케팅|체험단\s*모집|인스타그램\s*(?:운영|육성|관리)|SNS\s*(?:운영|마케팅)\s*대행|퍼포먼스\s*마케팅\s*대행|플레이스\s*상위|스마트스토어\s*상세페이지\s*디자인|로고\s*제작|명함\s*디자인|영상\s*편집)/i.test(
        fullText,
      );

    if (isPureMarketingOrDesign && !hasDevIntent) {
      return "순수 마케팅·SNS 대행 또는 단순 그래픽/영상 단건 의뢰";
    }

    const isNativeAppOrGame =
      /(?:(?:iOS|안드로이드|Android)\s*네이티브\s*앱|Swift\s*(?:개발|앱)|Kotlin\s*(?:개발|앱)|앱스토어\s*출시용\s*네이티브|플레이스토어\s*네이티브|유니티\s*게임|언리얼\s*엔진|3D\s*모바일\s*게임)/i.test(
        fullText,
      );
    const hasWebOrBackend =
      /(?:반응형\s*웹|홈페이지|관리자\s*웹|웹\s*서비스|n8n|ERP|사내\s*문서\s*AI)/i.test(fullText);

    if (isNativeAppOrGame && !hasWebOrBackend) {
      return "네이티브 모바일 앱/게임 단독 개발 공고";
    }

    return null;
  }

  function classifyTrack(lead) {
    const text = `${lead.title || ""}\n${lead.topic || ""}\n${lead.referencedWork || ""}\n${lead.cleanBody || ""}`;

    const trackRules = [
      {
        id: "erp_admin",
        weight: 0,
        patterns: [
          [/이카운트|ecount/i, 42],
          [/볼타|bolta|전자\s*세금계산서/i, 36],
          [/ERP\s*(?:연동|구축|개발|전표)|전표\s*자동|발주\s*관리\s*시스템|사내\s*결재|예산\s*결재/i, 34],
          [/관리자\s*(?:시스템|포털|대시보드)|권한\s*분리|인트라넷|백오피스/i, 18],
        ],
      },
      {
        id: "ai_rag_chatbot",
        weight: 0,
        patterns: [
          [/RAG|사내\s*(?:문서|규정|매뉴얼)\s*(?:AI|검색|챗봇)|원문\s*인용/i, 45],
          [/AI\s*(?:챗봇|상담|검색\s*포털)|고객\s*상담\s*챗봇|문서\s*기반\s*AI|LLM\s*연동/i, 34],
          [/PDF\s*(?:검색|색인|학습)|지식\s*베이스/i, 22],
        ],
      },
      {
        id: "n8n_automation",
        weight: 0,
        patterns: [
          [/\bn8n\b|단독\s*서버\s*자동화|워크플로우\s*자동화/i, 48],
          [/업무\s*자동화|알림톡\s*(?:자동|연동)|슬랙\s*자동\s*알림|웹훅\s*연동|Make|Zapier/i, 32],
          [/API\s*파이프라인|데이터\s*동기화|자동\s*수집\s*알림/i, 20],
        ],
      },
      {
        id: "booking_payment",
        weight: 0,
        patterns: [
          [/예약\s*(?:시스템|웹|사이트|플랫폼|결제)|정원\s*(?:제한|관리)|회차별\s*예약|클래스\s*예약/i, 38],
          [/PG\s*결제|토스페이먼츠|포트원|아임포트|정기\s*결제|결제\s*연동/i, 30],
          [/스케줄\s*예약|공간\s*대여\s*예약|상담\s*예약\s*결제/i, 24],
        ],
      },
      {
        id: "quote_commerce_ext",
        weight: 0,
        patterns: [
          [/견적\s*(?:계산기|산출|시스템|웹)|다품목\s*옵션|실시간\s*단가|B2B\s*(?:주문|견적|발주)/i, 38],
          [/아임웹|카페24|식스샵|고도몰/i, 30],
          [/커스텀\s*기능\s*(?:추가|확장)|옵션별\s*가격/i, 22],
        ],
      },
      {
        id: "patch_audit",
        weight: 0,
        patterns: [
          [/단건\s*(?:보강|수정|추가)|오류\s*수정|버그\s*수정|기능\s*보강|긴급\s*점검|코드\s*점검/i, 36],
          [/기존\s*(?:사이트|홈페이지|코드)\s*(?:수정|보완|개선|유지보수)|폼\s*연동\s*수정/i, 28],
        ],
      },
      {
        id: "brand_web",
        weight: 0,
        patterns: [
          [/브랜드\s*(?:홈페이지|웹|사이트)|기업\s*홈페이지|회사\s*소개\s*(?:홈페이지|사이트)/i, 32],
          [/홈페이지\s*(?:제작|구축|리뉴얼)|반응형\s*(?:웹|홈페이지)|랜딩\s*페이지\s*(?:제작|개발)/i, 28],
          [/기술\s*SEO|301\s*이전|검색\s*최적화|도메인\s*이전/i, 18],
        ],
      },
    ];

    for (const rule of trackRules) {
      for (const [re, pts] of rule.patterns) {
        if (re.test(text)) {
          rule.weight += pts;
        }
      }
    }

    trackRules.sort((a, b) => b.weight - a.weight);
    const best = trackRules[0];
    if (!best || best.weight === 0) {
      return { trackId: "brand_web", matchStrength: 18 };
    }
    return { trackId: best.id, matchStrength: best.weight };
  }

  function sanitizeKmongDraft(rawText) {
    if (!rawText) return "";
    const urlTokenRe = new RegExp(`(?:${HTTPS_PREFIX}|${HTTP_PREFIX})[^\\s<>"')\\]}]+`, "gi");
    const domainTokenRe = new RegExp(
      "\\b(?:www\\.)?[a-z0-9-]+\\.(?:com|co\\.kr|net|kr|io|dev|ai)(?:\\x2f[^\\s,.]*)?",
      "gi",
    );
    return String(rawText)
      .replace(urlTokenRe, "포트폴리오 탭에 등록된 유사 구축 사례")
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[크몽 메시지창]")
      .replace(domainTokenRe, "등록된 구축 사례")
      .replace(/\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, "[크몽 메시지]")
      .replace(/\b0(?:2|70|[3-6][1-5])[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, "[크몽 메시지]")
      .replace(/(?:카카오톡|카톡|오픈채팅|개인\s*연락처|외부\s*메일|직통\s*번호)/gi, "크몽 메시지창")
      .replace(/[ \t]{2,}/g, " ")
      .trim();
  }

  function buildFallbackProposalDraft(lead, { trackId, fitReasons }) {
    const track = ORAEWEB_CATALOG.tracks[trackId] || ORAEWEB_CATALOG.tracks.brand_web;
    const platformMeta = PLATFORMS[lead.platform] || PLATFORMS.generic;
    const budgetHint =
      lead.budget && lead.budget.rawLabel && lead.budget.rawLabel !== "미기재"
        ? `기재해 주신 예산(${lead.budget.rawLabel})과 일정(${lead.durationText || "협의"}) 기준에 맞춰`
        : `말씀해 주신 구축 범위 기준으로`;

    if (lead.platform === "oraeweb") {
      const greetingName = lead.clientName ? `${lead.clientName}님, ` : "";
      return [
        `안녕하세요 ${greetingName}오래웹 대표 개발자입니다. 남겨주신 [${lead.topic || "프로젝트 문의"}] 내용을 꼼꼼히 확인했습니다.`,
        "",
        `${budgetHint} 가장 적합한 구성은 ${track.tierLabel} 범위입니다. ${track.strengthPitch}`,
        "",
        `참고하실 수 있는 유사 구축 사례와 실제 동작 화면입니다.`,
        `• 구축 사례 상세: ${track.caseUrl}`,
        `• 실제 작동 데모: ${track.demoUrl}`,
        "",
        `아래 두 가지만 가볍게 회신해 주시면 영업일 24시간 안에 1페이지 화면 설계도와 확정 견적·일정표를 정리해 보내드리겠습니다.`,
        `1. ${track.defaultQuestions[0]}`,
        `2. ${track.defaultQuestions[1]}`,
        "",
        `완료 시 원본 소스코드·서버·도메인·운영 계정을 100% 귀사 명의로 인계해 드리며, 의무 월 관리비 없이 오픈 후 30일 무상 보수를 지원합니다. 감사합니다.`,
      ].join("\n");
    }

    if (lead.platform === "kmong") {
      const draft = [
        `안녕하세요. 하도급이나 중간 PM 없이 대표 개발자가 1:1로 직접 설계·구축하는 웹·자동화 개발 스튜디오입니다.`,
        "",
        `문의하신 [${lead.title}] 내용을 확인했습니다. ${track.strengthPitch}`,
        "",
        `${budgetHint} ${track.tierLabel} 수준으로 안정적인 구축이 가능하며, 완료 후 원본 소스코드와 운영 계정을 100% 의뢰인 명의로 인계하고 의무 월 관리비 없이 오픈 후 30일 무상 보수를 지원합니다.`,
        "",
        `크몽 메시지창으로 아래 두 가지만 알려주시면 기능 범위와 상세 일정을 바로 정리해 드리겠습니다.`,
        `1. ${track.defaultQuestions[0]}`,
        `2. ${track.defaultQuestions[1]}`,
        "",
        `크몽 프로필 포트폴리오 탭에서도 유사 구축 화면을 확인하실 수 있습니다. 메시지 남겨주시면 빠르게 답변드리겠습니다.`,
      ].join("\n");
      return sanitizeKmongDraft(draft);
    }

    if (lead.platform === "soomgo") {
      const draft = [
        `안녕하세요. 중간 PM·하도급 없이 대표 개발자가 1:1로 직접 설계부터 배포·원본 코드 인계까지 책임지는 웹·자동화 스튜디오입니다.`,
        "",
        `요청하신 [${track.label}] 분야의 실운영 구축 경험을 보유하고 있습니다. ${track.strengthPitch}`,
        "",
        `• 예상 범위/기간: ${track.tierLabel}`,
        `• 인계 및 보증: 원본 코드·운영 계정 100% 인계, 의무 월 관리비 0원, 오픈 후 30일 무상 보수`,
        "",
        `숨고 채팅으로 ${track.defaultQuestions[0]} 부분만 먼저 공유해 주시면 거품 없는 확정 견적과 1페이지 화면 구성을 바로 안내드리겠습니다.`,
      ].join("\n");
      return sanitizeKmongDraft(draft);
    }

    const reasonLine =
      Array.isArray(fitReasons) && fitReasons.length > 0 ? fitReasons[0] : track.label;

    return [
      `안녕하세요. 대표 개발자가 기획·설계부터 개발·배포·원본 인계까지 1:1로 직접 수행하는 웹·업무자동화 스튜디오 오래웹입니다.`,
      "",
      `공고하신 [${lead.title}] 요구사항(${reasonLine})을 검토하고 지원드립니다. ${track.strengthPitch}`,
      "",
      `[유사 구축 레퍼런스 및 라이브 데모]`,
      `• 사례 요약 (${track.caseTitle}): ${track.caseUrl}`,
      `• 직접 조작 가능한 라이브 데모: ${track.demoUrl}`,
      "",
      `[제안 범위 및 진행 원칙]`,
      `• 예상 구축 구간: ${track.tierLabel} (${budgetHint} 필수 기능 우선순위로 조정 가능)`,
      `• 100% 자산 인계: 원본 소스코드·서버·DB·운영 계정 전체 귀사 명의 인계, 의무 월 관리비 0원`,
      `• 안정화 보증: NDA 기본 포함 및 오픈 후 30일 무상 하자 보수`,
      "",
      `[사전 확인 드리고 싶은 사항]`,
      `1. ${track.defaultQuestions[0]}`,
      `2. ${track.defaultQuestions[1]}`,
      "",
      `${platformMeta.label} 미팅을 통해 1페이지 화면·데이터 흐름 초안을 먼저 보여드리고 명확한 일정으로 진행하겠습니다. 감사합니다.`,
    ].join("\n");
  }

  function evaluateLeadByRules(lead, options = {}) {
    const minScore = Number.isFinite(Number(options.minScore)) ? Number(options.minScore) : 55;

    if (lead.platform === "oraeweb") {
      const { trackId } = classifyTrack(lead);
      const track = ORAEWEB_CATALOG.tracks[trackId] || ORAEWEB_CATALOG.tracks.brand_web;
      const fitReasons = [
        `오래웹 공식 홈페이지 직접 문의 (${lead.topic || track.label})`,
        `매칭 트랙: ${track.label}`,
        lead.budget?.rawLabel && lead.budget.rawLabel !== "미기재"
          ? `고객 기재 예산: ${lead.budget.rawLabel}`
          : "예산 상담 필요 — 24시간 내 1페이지 화면 설계도 회신 대상",
      ];
      const proposalSubject = `[오래웹 회신] ${lead.clientName ? `${lead.clientName}님, ` : ""}문의하신 ${lead.topic || "프로젝트"} 화면 구성 및 예상 일정 안내`;
      const proposalDraft = buildFallbackProposalDraft(lead, { trackId, fitReasons });

      return {
        fitScore: 98,
        grade: "S",
        shouldNotify: true,
        hardExcluded: false,
        excludeReason: "",
        trackId,
        trackLabel: track.label,
        recommendedTier: track.tierLabel,
        caseTitle: track.caseTitle,
        caseUrl: track.caseUrl,
        demoUrl: track.demoUrl,
        fitReasons,
        clarifyingQuestions: track.defaultQuestions,
        proposalSubject,
        proposalDraft,
      };
    }

    const hardExclusion = detectHardExclusion(lead);
    if (hardExclusion) {
      return {
        fitScore: 0,
        grade: "SKIP",
        shouldNotify: false,
        hardExcluded: true,
        excludeReason: hardExclusion,
        trackId: "excluded",
        trackLabel: ORAEWEB_CATALOG.tracks.excluded.label,
        recommendedTier: ORAEWEB_CATALOG.tracks.excluded.tierLabel,
        caseTitle: "",
        caseUrl: "",
        demoUrl: "",
        fitReasons: [hardExclusion],
        clarifyingQuestions: [],
        proposalSubject: "",
        proposalDraft: "",
      };
    }

    const { trackId, matchStrength } = classifyTrack(lead);
    const track = ORAEWEB_CATALOG.tracks[trackId] || ORAEWEB_CATALOG.tracks.brand_web;
    const maxBudget = lead.budget ? lead.budget.maxManwon : null;

    if (maxBudget !== null && maxBudget > 0 && maxBudget < 100 && trackId !== "patch_audit") {
      const reason = `예산 100만 원 미만(${lead.budget.rawLabel})의 통구축 공고 — 단건 보강 범위 초과`;
      return {
        fitScore: 25,
        grade: "SKIP",
        shouldNotify: false,
        hardExcluded: true,
        excludeReason: reason,
        trackId: "excluded",
        trackLabel: ORAEWEB_CATALOG.tracks.excluded.label,
        recommendedTier: ORAEWEB_CATALOG.tracks.excluded.tierLabel,
        caseTitle: "",
        caseUrl: "",
        demoUrl: "",
        fitReasons: [reason],
        clarifyingQuestions: [],
        proposalSubject: "",
        proposalDraft: "",
      };
    }

    let score = 46 + Math.min(36, Math.round(matchStrength * 0.72));
    const reasons = [`주력 분야 매칭: ${track.label}`];

    if (maxBudget !== null) {
      if (maxBudget >= 300) {
        score += 12;
        reasons.push(`예산 적합도 우수 (${lead.budget.rawLabel})`);
      } else if (maxBudget >= 150) {
        score += 7;
        reasons.push(`표준 구축 예산 범위 부합 (${lead.budget.rawLabel})`);
      } else if (trackId === "patch_audit" && maxBudget >= 30) {
        score += 6;
        reasons.push(`타사 단건 보강 예산 범위 부합 (${lead.budget.rawLabel})`);
      }
    } else {
      reasons.push("예산 미기재/협의 — 미팅 시 범위 역제안 가능");
    }

    if ((lead.cleanBody || "").length >= 120) {
      score += 4;
    } else if (lead.platform === "soomgo") {
      score -= 8;
      reasons.push("요청서 본문이 짧아 숨고 캐시 소진 전 세부 확인 필요");
    }

    score = Math.max(0, Math.min(96, score));
    const effectiveMin = lead.platform === "soomgo" ? Math.max(minScore, 60) : minScore;

    let grade = "C";
    if (score >= 85) grade = "S";
    else if (score >= 70) grade = "A";
    else if (score >= 55) grade = "B";

    const shouldNotify = score >= effectiveMin && (grade === "S" || grade === "A" || grade === "B");
    const proposalSubject = `[${track.label}] 대표 개발자 1:1 직접 구축 및 100% 원본 인계 제안`;
    const proposalDraft = shouldNotify
      ? buildFallbackProposalDraft(lead, { trackId, fitReasons: reasons })
      : "";

    return {
      fitScore: score,
      grade,
      shouldNotify,
      hardExcluded: false,
      excludeReason: "",
      trackId,
      trackLabel: track.label,
      recommendedTier: track.tierLabel,
      caseTitle: track.caseTitle,
      caseUrl: track.caseUrl,
      demoUrl: track.demoUrl,
      fitReasons: reasons,
      clarifyingQuestions: track.defaultQuestions,
      proposalSubject,
      proposalDraft,
    };
  }

  function buildGeminiLeadPrompt(lead) {
    const platformMeta = PLATFORMS[lead.platform] || PLATFORMS.generic;
    const trackSummaries = Object.values(ORAEWEB_CATALOG.tracks)
      .filter((t) => t.id !== "excluded")
      .map(
        (t) =>
          `- ${t.id}: ${t.label} | 표준 구간: ${t.tierLabel} | 사례: ${t.caseTitle} (${t.caseUrl}) | 데모: ${t.demoUrl}`,
      )
      .join("\n");

    const platformRule = platformMeta.strictNoExternalContact
      ? `중요 플랫폼 제약(${platformMeta.label}): 외부 URL, 도메인 이름, 이메일, 전화번호, 카카오톡 언급이 엄격히 금지됩니다. proposalDraft 안에 절대 링크나 외부 연락처를 넣지 마세요.`
      : lead.platform === "oraeweb"
        ? `오래웹 공식 홈페이지 직접 문의입니다. 반드시 grade는 "S", shouldNotify는 true로 설정하고, 영업일 24시간 내 1페이지 화면 설계도 회신 약속과 가장 잘 맞는 사례/데모 URL을 포함하세요.`
        : `플랫폼(${platformMeta.label}): proposalDraft 안에 가장 잘 맞는 오래웹 구축 사례 URL과 라이브 데모 URL을 자연스럽게 포함하고, 대표 개발자 1:1 직접 구축·원본 코드/계정 100% 인계·의무 월 관리비 0원·30일 무상 보수 강점을 담으세요. 단, 개인 전화번호/이메일은 적지 마세요.`;

    return [
      `당신은 서울 기반 1인 대표 개발자 스튜디오 '오래웹(O're Web)'의 수석 리드 선별 및 제안서 작성 AI입니다.`,
      `아래 유입된 외주 공고 또는 직접 문의를 분석해 JSON 스키마로만 응답하세요.`,
      "",
      `[오래웹 주력 트랙 및 표준 비용 구간]`,
      trackSummaries,
      "",
      `[절대 제외 대상 (grade="SKIP", shouldNotify=false)]`,
      `- 상주/반상주/인력 파견 출근 요구 (단, '비상주' 또는 '원격 도급'은 적극 지원 대상!)`,
      `- 순수 마케팅/블로그 상위노출/SNS 운영 대행/단순 그래픽 디자인 단건`,
      `- 네이티브 모바일 앱(iOS/Android) 또는 게임 단독 개발`,
      `- 예산 100만 원 미만의 대규모 신규 통구축 (단, 30만~150만 원 단건 기능 보강/코드 점검은 patch_audit 트랙으로 적합)`,
      "",
      `[플랫폼 작성 규칙]`,
      platformRule,
      "",
      `[유입 리드 정보]`,
      `- 유입 채널: ${platformMeta.label} (${lead.platform})`,
      `- 제목: ${lead.title}`,
      `- 기재 예산: ${lead.budget?.rawLabel || "미기재"}`,
      `- 기재 일정: ${lead.durationText || "미기재"}`,
      `- 고객/발신: ${lead.clientName || lead.from || "미상"}`,
      `- 원문 링크: ${lead.url || "없음"}`,
      `- 본문 내용:`,
      String(lead.cleanBody || "").slice(0, 2600),
      "",
      `[출력 JSON 필드 규격]`,
      `{`,
      `  "fitScore": 0~100 사이 정수,`,
      `  "grade": "S" | "A" | "B" | "C" | "SKIP",`,
      `  "shouldNotify": true | false,`,
      `  "trackId": "erp_admin" | "ai_rag_chatbot" | "n8n_automation" | "booking_payment" | "quote_commerce_ext" | "brand_web" | "patch_audit" | "excluded",`,
      `  "recommendedTier": "추천 티어 및 예상 기간 한 줄",`,
      `  "fitReasons": ["적합/비적합 핵심 근거 1", "핵심 근거 2"],`,
      `  "clarifyingQuestions": ["고객에게 먼저 확인할 실무 질문 1", "실무 질문 2"],`,
      `  "proposalSubject": "제안서 또는 답장 제목 한 줄",`,
      `  "proposalDraft": "바로 복사해 붙여넣을 수 있는 한국어 지원서/답장 초안 (450~850자, 과장·상투어 없이 구체적이고 신뢰감 있는 톤)"`,
      `}`,
    ].join("\n");
  }

  function buildGeminiRequestBody(lead) {
    return {
      contents: [
        {
          role: "user",
          parts: [{ text: buildGeminiLeadPrompt(lead) }],
        },
      ],
      generationConfig: {
        temperature: 0.25,
        responseMimeType: "application/json",
      },
    };
  }

  function parseGeminiLeadResponse(geminiHttpJson) {
    if (!geminiHttpJson || typeof geminiHttpJson !== "object") return null;
    if (geminiHttpJson.error) return null;

    const candidates = geminiHttpJson.candidates;
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    const parts = candidates[0]?.content?.parts;
    if (!Array.isArray(parts) || !parts[0]?.text) return null;

    const rawText = String(parts[0].text)
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
      const fitScore = Number(parsed.fitScore);
      const validGrades = new Set(["S", "A", "B", "C", "SKIP"]);
      if (!Number.isFinite(fitScore) || !validGrades.has(parsed.grade)) return null;

      return {
        fitScore: Math.max(0, Math.min(100, Math.round(fitScore))),
        grade: parsed.grade,
        shouldNotify: Boolean(parsed.shouldNotify),
        trackId:
          typeof parsed.trackId === "string" && ORAEWEB_CATALOG.tracks[parsed.trackId]
            ? parsed.trackId
            : "brand_web",
        recommendedTier:
          typeof parsed.recommendedTier === "string" ? parsed.recommendedTier.trim() : "",
        fitReasons: Array.isArray(parsed.fitReasons)
          ? parsed.fitReasons.map((x) => String(x).trim()).filter(Boolean).slice(0, 4)
          : [],
        clarifyingQuestions: Array.isArray(parsed.clarifyingQuestions)
          ? parsed.clarifyingQuestions.map((x) => String(x).trim()).filter(Boolean).slice(0, 3)
          : [],
        proposalSubject:
          typeof parsed.proposalSubject === "string" ? parsed.proposalSubject.trim() : "",
        proposalDraft:
          typeof parsed.proposalDraft === "string" ? parsed.proposalDraft.trim() : "",
      };
    } catch {
      return null;
    }
  }

  function escapeTelegramHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function escapeTelegramAttr(str) {
    return escapeTelegramHtml(str).replace(/"/g, "&quot;");
  }

  function formatTelegramHtml(decision) {
    const gradeEmoji =
      decision.grade === "S"
        ? "🔥"
        : decision.grade === "A"
          ? "✅"
          : decision.grade === "B"
            ? "🧐"
            : "⚪";

    const headerLines = [
      `${gradeEmoji} <b>[${escapeTelegramHtml(decision.grade)}등급 · ${decision.fitScore}점] ${escapeTelegramHtml(decision.platformBadge)}</b>`,
      `<b>${escapeTelegramHtml(decision.title)}</b>`,
      "",
      `• <b>매칭 트랙:</b> ${escapeTelegramHtml(decision.trackLabel)}`,
      `• <b>추천 구간:</b> ${escapeTelegramHtml(decision.recommendedTier || "상담 후 확정")}`,
      `• <b>기재 예산/일정:</b> ${escapeTelegramHtml(decision.budgetLabel)} / ${escapeTelegramHtml(decision.durationText)}`,
    ];

    if (decision.clientName || decision.replyEmail || decision.contact) {
      const who = [decision.clientName, decision.replyEmail, decision.contact]
        .filter(Boolean)
        .join(" · ");
      headerLines.push(`• <b>문의자 정보:</b> ${escapeTelegramHtml(who)}`);
    }

    if (isHttpUrl(decision.url)) {
      headerLines.push(
        `• <b>원문 바로가기:</b> <a href="${escapeTelegramAttr(decision.url)}">${escapeTelegramHtml(decision.platformLabel)} 열기</a>`,
      );
    }

    if (Array.isArray(decision.fitReasons) && decision.fitReasons.length > 0) {
      headerLines.push("", "<b>[선별 근거]</b>");
      for (const r of decision.fitReasons.slice(0, 3)) {
        headerLines.push(`- ${escapeTelegramHtml(r)}`);
      }
    }

    if (decision.cautionNote) {
      headerLines.push("", `⚠️ <i>${escapeTelegramHtml(decision.cautionNote)}</i>`);
    }

    const prefix = headerLines.join("\n");
    const draftTitle = `\n\n<b>[복사용 지원서/답장 초안]</b> (${escapeTelegramHtml(decision.aiMode === "gemini" ? "Gemini AI" : "규칙 엔진")})\n`;
    const maxDraftChars = Math.max(400, 3850 - prefix.length - draftTitle.length - 20);
    const trimmedDraft =
      (decision.proposalDraft || "").length > maxDraftChars
        ? `${decision.proposalDraft.slice(0, maxDraftChars - 3)}...`
        : decision.proposalDraft || "(초안 없음)";

    return `${prefix}${draftTitle}<pre>${escapeTelegramHtml(trimmedDraft)}</pre>`;
  }

  function formatSlackPayload(decision) {
    const gradeEmoji =
      decision.grade === "S"
        ? "🔥"
        : decision.grade === "A"
          ? "✅"
          : decision.grade === "B"
            ? "🧐"
            : "⚪";

    const fallbackText = `${gradeEmoji} [${decision.grade}등급 ${decision.fitScore}점 | ${decision.platformLabel}] ${decision.title}`;
    const reasonsText = (decision.fitReasons || []).map((r) => `• ${r}`).join("\n");
    const whoLine = [decision.clientName, decision.replyEmail, decision.contact]
      .filter(Boolean)
      .join(" / ");

    const draftClip =
      (decision.proposalDraft || "").length > 2400
        ? `${decision.proposalDraft.slice(0, 2397)}...`
        : decision.proposalDraft || "(초안 없음)";

    const blocks = [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: `${gradeEmoji} [${decision.grade}등급 · ${decision.fitScore}점] ${decision.title}`.slice(
            0,
            145,
          ),
          emoji: true,
        },
      },
      {
        type: "section",
        fields: [
          {
            type: "mrkdwn",
            text: `*유입 플랫폼*\n${decision.platformBadge}`,
          },
          {
            type: "mrkdwn",
            text: `*기재 예산 / 일정*\n${decision.budgetLabel} / ${decision.durationText}`,
          },
          {
            type: "mrkdwn",
            text: `*매칭 트랙*\n${decision.trackLabel}`,
          },
          {
            type: "mrkdwn",
            text: `*추천 구간*\n${decision.recommendedTier || "상담 후 확정"}`,
          },
        ],
      },
    ];

    const detailParts = [];
    if (whoLine) detailParts.push(`*문의자:* ${whoLine}`);
    if (reasonsText) detailParts.push(`*선별 근거*\n${reasonsText}`);
    if (detailParts.length > 0) {
      blocks.push({
        type: "section",
        text: {
          type: "mrkdwn",
          text: detailParts.join("\n\n").slice(0, 2900),
        },
      });
    }

    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*복사용 지원서/답장 초안* _(${decision.aiMode === "gemini" ? "Gemini AI" : "규칙 엔진"})_\n\`\`\`${draftClip.replace(/```/g, "'''")}\`\`\``.slice(
          0,
          2950,
        ),
      },
    });

    if (decision.cautionNote) {
      blocks.push({
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: `⚠️ ${decision.cautionNote}`,
          },
        ],
      });
    }

    if (isHttpUrl(decision.url)) {
      blocks.push({
        type: "actions",
        elements: [
          {
            type: "button",
            text: {
              type: "plain_text",
              text: `${decision.platformLabel} 원문 열기`,
              emoji: true,
            },
            url: decision.url,
          },
        ],
      });
    }

    return {
      text: fallbackText,
      blocks,
    };
  }

  function formatDiscordText(decision) {
    const lines = [
      `**[${decision.grade}등급 · ${decision.fitScore}점] ${decision.platformBadge} — ${decision.title}**`,
      `- **트랙:** ${decision.trackLabel} (${decision.recommendedTier})`,
      `- **예산/일정:** ${decision.budgetLabel} / ${decision.durationText}`,
      isHttpUrl(decision.url) ? `- **링크:** <${decision.url}>` : "",
      decision.cautionNote ? `- **주의:** ${decision.cautionNote}` : "",
      "",
      "**[지원서/답장 초안]**",
      "```",
      String(decision.proposalDraft || "").slice(0, 1250),
      "```",
    ].filter((line, idx, arr) => line !== "" || (idx > 0 && arr[idx - 1] !== ""));

    return lines.join("\n").slice(0, 1950);
  }

  function finalizeLeadDecision(lead, geminiHttpJson = null, options = {}) {
    const minScore = Number.isFinite(Number(options.minScore)) ? Number(options.minScore) : 55;
    const ruleEval = lead.ruleEvaluation || evaluateLeadByRules(lead, { minScore });
    const aiParsed = parseGeminiLeadResponse(geminiHttpJson);
    const platformMeta = PLATFORMS[lead.platform] || PLATFORMS.generic;

    const merged = aiParsed
      ? {
          fitScore: aiParsed.fitScore,
          grade: aiParsed.grade,
          shouldNotify: aiParsed.shouldNotify,
          trackId: aiParsed.trackId,
          trackLabel:
            ORAEWEB_CATALOG.tracks[aiParsed.trackId]?.label || ruleEval.trackLabel,
          recommendedTier: aiParsed.recommendedTier || ruleEval.recommendedTier,
          caseTitle:
            ORAEWEB_CATALOG.tracks[aiParsed.trackId]?.caseTitle || ruleEval.caseTitle,
          caseUrl: ORAEWEB_CATALOG.tracks[aiParsed.trackId]?.caseUrl || ruleEval.caseUrl,
          demoUrl: ORAEWEB_CATALOG.tracks[aiParsed.trackId]?.demoUrl || ruleEval.demoUrl,
          fitReasons:
            aiParsed.fitReasons.length > 0 ? aiParsed.fitReasons : ruleEval.fitReasons,
          clarifyingQuestions:
            aiParsed.clarifyingQuestions.length > 0
              ? aiParsed.clarifyingQuestions
              : ruleEval.clarifyingQuestions,
          proposalSubject: aiParsed.proposalSubject || ruleEval.proposalSubject,
          proposalDraft: aiParsed.proposalDraft || ruleEval.proposalDraft,
          aiMode: "gemini",
        }
      : {
          ...ruleEval,
          aiMode: "rule-fallback",
        };

    if (lead.platform === "oraeweb") {
      merged.fitScore = Math.max(merged.fitScore, 95);
      merged.grade = "S";
      merged.shouldNotify = true;
    } else if (ruleEval.hardExcluded) {
      merged.fitScore = 0;
      merged.grade = "SKIP";
      merged.shouldNotify = false;
      merged.trackId = "excluded";
    } else {
      const effectiveMin = lead.platform === "soomgo" ? Math.max(minScore, 60) : minScore;
      merged.shouldNotify =
        merged.fitScore >= effectiveMin &&
        (merged.grade === "S" || merged.grade === "A" || merged.grade === "B");
    }

    if (!merged.proposalDraft && merged.shouldNotify) {
      merged.proposalDraft = buildFallbackProposalDraft(lead, {
        trackId: merged.trackId,
        fitReasons: merged.fitReasons,
      });
    }

    if (platformMeta.strictNoExternalContact) {
      merged.proposalSubject = sanitizeKmongDraft(merged.proposalSubject);
      merged.proposalDraft = sanitizeKmongDraft(merged.proposalDraft);
    }

    const decision = {
      leadKey: lead.leadKey,
      platform: lead.platform,
      platformLabel: platformMeta.label,
      platformBadge: platformMeta.badge,
      title: lead.title,
      url: lead.url || "",
      clientName: lead.clientName || "",
      replyEmail: lead.replyEmail || "",
      contact: lead.contact || "",
      budgetLabel: lead.budget?.rawLabel || "미기재",
      durationText: lead.durationText || "미기재",
      cautionNote: platformMeta.cautionNote || "",
      ...merged,
    };

    decision.telegramHtml = formatTelegramHtml(decision);
    decision.slackPayload = formatSlackPayload(decision);
    decision.discordText = formatDiscordText(decision);
    return decision;
  }

  function getSampleLeads() {
    return [
      {
        isSample: true,
        from: "오래웹 홈페이지 <contact@oraeweb.com>",
        replyTo: "kim@yeobaek-mfg.kr",
        subject: "[오래웹 문의 OR-20261221SAMPLE] ERP · 세금계산서 연동",
        text: [
          "오래웹 홈페이지에서 새 프로젝트 문의를 받았습니다.",
          "",
          "접수번호: OR-20261221SAMPLE",
          "답장 받을 이메일: kim@yeobaek-mfg.kr",
          "성함 또는 회사명: (주)여백제조 김민준 팀장",
          "연락처 (전화/카톡): 010-9876-5432",
          "문의 분야: ERP · 세금계산서 연동",
          "참고한 포트폴리오: 온결 구매·정산 데스크",
          "예상 예산: 500만~650만 원",
          "희망 일정: 4주 이내",
          "문의 내용",
          "B2B 발주 내역을 관리자 웹에서 승인하면 이카운트 ERP 판매전표와 볼타 전자세금계산서가 자동 발행되도록 구축하고 싶습니다.",
        ].join("\n"),
      },
      {
        isSample: true,
        from: "위시켓 <help@wishket.com>",
        subject: "[위시켓] 맞춤형 프로젝트 알림 - 정원 제한 클래스 예약 및 PG 결제 웹서비스 구축",
        text: [
          "회원님에게 딱 맞는 신규 프로젝트가 등록되었습니다.",
          "프로젝트명: 정원 제한 클래스 예약 및 PG 결제 웹서비스 구축",
          "진행 방식: 외주 (비상주 도급)",
          "예상 금액: 420만원",
          "예상 기간: 30일",
          "상세 내용: 회차별 잔여 정원 실시간 마감, 토스페이먼츠 카드 결제 및 취소 환불, 카카오 알림톡 발송과 관리자 예약 현황판이 필요합니다.",
        ].join("\n"),
      },
      {
        isSample: true,
        from: "크몽 <noreply@kmong.com>",
        subject: "[크몽] 신규 맞춤견적/메시지 문의 - 아임웹 쇼핑몰 다품목 견적 계산기 커스텀 확장",
        text: [
          "크몽 의뢰인으로부터 새로운 문의가 도착했습니다.",
          "예상 예산: 250만원",
          "희망 일정: 2주",
          "문의 내용: 현재 운영 중인 아임웹 사이트에 가로/세로 규격과 수량 구간별로 실시간 단가가 계산되는 맞춤 견적 폼을 붙이고 싶습니다.",
        ].join("\n"),
      },
      {
        isSample: true,
        from: "원티드긱스 <gigs@wanted.co.kr>",
        subject: "[원티드긱스] 판교 상주 프론트엔드 파견 개발자 모집 (6개월)",
        text: [
          "근무 형태: 상주 (판교 본사 출퇴근 필수)",
          "예상 금액: 월 600만원",
          "상세 내용: 6개월간 판교 오피스에 상주하며 사내 백오피스 화면을 개발할 파견 인력을 구합니다.",
        ].join("\n"),
      },
    ];
  }

  return {
    ORAEWEB_CATALOG,
    PLATFORMS,
    hashKey,
    stripHtmlToText,
    extractUrls,
    detectLeadPlatform,
    isSystemNoiseEmail,
    parseOraewebInquiryEmail,
    parseBudgetManwon,
    normalizeIntakeItem,
    detectHardExclusion,
    classifyTrack,
    sanitizeKmongDraft,
    buildFallbackProposalDraft,
    evaluateLeadByRules,
    buildGeminiLeadPrompt,
    buildGeminiRequestBody,
    parseGeminiLeadResponse,
    formatTelegramHtml,
    formatSlackPayload,
    formatDiscordText,
    finalizeLeadDecision,
    getSampleLeads,
  };
}

const defaultRuntime = createLeadRadarRuntime();

export const {
  ORAEWEB_CATALOG,
  PLATFORMS,
  hashKey,
  stripHtmlToText,
  extractUrls,
  detectLeadPlatform,
  isSystemNoiseEmail,
  parseOraewebInquiryEmail,
  parseBudgetManwon,
  normalizeIntakeItem,
  detectHardExclusion,
  classifyTrack,
  sanitizeKmongDraft,
  buildFallbackProposalDraft,
  evaluateLeadByRules,
  buildGeminiLeadPrompt,
  buildGeminiRequestBody,
  parseGeminiLeadResponse,
  formatTelegramHtml,
  formatSlackPayload,
  formatDiscordText,
  finalizeLeadDecision,
  getSampleLeads,
} = defaultRuntime;

function makeBooleanIfParameters(id, expression) {
  return {
    conditions: {
      options: {
        caseSensitive: true,
        leftValue: "",
        typeValidation: "strict",
        version: 4,
      },
      conditions: [
        {
          id,
          leftValue: expression,
          rightValue: "",
          operator: {
            type: "boolean",
            operation: "true",
            singleValue: true,
          },
        },
      ],
      combinator: "and",
    },
    options: {},
  };
}

export function buildSampleLeadsNodeCode() {
  return [
    `const createLeadRadarRuntime = ${createLeadRadarRuntime.toString()};`,
    `const runtime = createLeadRadarRuntime();`,
    `return runtime.getSampleLeads().map((sample) => ({ json: sample }));`,
  ].join("\n");
}

export function buildNormalizeAndPrefilterNodeCode() {
  return [
    `const createLeadRadarRuntime = ${createLeadRadarRuntime.toString()};`,
    `const items = $input.all();`,
    `if (!items.length) return [];`,
    ``,
    `const firstJson = items[0]?.json || {};`,
    `const siteOrigin = firstJson._radarSiteOrigin || undefined;`,
    `const minScore = Number.isFinite(Number(firstJson._radarMinScore)) ? Number(firstJson._radarMinScore) : 55;`,
    `const notifyAll = Boolean(firstJson._radarNotifyAll);`,
    `const runtime = createLeadRadarRuntime({ siteOrigin });`,
    ``,
    `let staticData = null;`,
    `try {`,
    `  staticData = $getWorkflowStaticData("global");`,
    `} catch {`,
    `  staticData = null;`,
    `}`,
    `const seenList = Array.isArray(staticData?.seenLeadKeys) ? [...staticData.seenLeadKeys] : [];`,
    `const seenSet = new Set(seenList);`,
    `const batchSeen = new Set();`,
    `const survivors = [];`,
    ``,
    `for (const entry of items) {`,
    `  const raw = entry?.json || {};`,
    `  const lead = runtime.normalizeIntakeItem(raw);`,
    `  if (!lead.title && !lead.cleanBody) continue;`,
    ``,
    `  if (batchSeen.has(lead.leadKey)) continue;`,
    `  batchSeen.add(lead.leadKey);`,
    ``,
    `  if (!lead.isSample && seenSet.has(lead.leadKey)) {`,
    `    continue;`,
    `  }`,
    ``,
    `  const ruleEvaluation = runtime.evaluateLeadByRules(lead, { minScore });`,
    `  if (!lead.isSample && staticData) {`,
    `    seenSet.add(lead.leadKey);`,
    `    seenList.push(lead.leadKey);`,
    `  }`,
    ``,
    `  if ((lead.isSystemNoise || ruleEvaluation.hardExcluded) && !notifyAll) {`,
    `    continue;`,
    `  }`,
    ``,
    `  survivors.push({`,
    `    json: {`,
    `      ...lead,`,
    `      _radarSiteOrigin: siteOrigin || runtime.ORAEWEB_CATALOG.siteUrl,`,
    `      _radarMinScore: minScore,`,
    `      _radarNotifyAll: notifyAll,`,
    `      ruleEvaluation,`,
    `      geminiRequestBody: runtime.buildGeminiRequestBody(lead),`,
    `    },`,
    `  });`,
    `}`,
    ``,
    `if (staticData) {`,
    `  staticData.seenLeadKeys = seenList.slice(-500);`,
    `}`,
    ``,
    `return survivors;`,
  ].join("\n");
}

export function buildFinalizeDecisionNodeCode() {
  return [
    `const createLeadRadarRuntime = ${createLeadRadarRuntime.toString()};`,
    `const inputs = $input.all();`,
    `if (!inputs.length) return [];`,
    ``,
    `let normalizedItems = [];`,
    `try {`,
    `  normalizedItems = $("Normalize & Pre-Filter Leads").all();`,
    `} catch {`,
    `  normalizedItems = [];`,
    `}`,
    ``,
    `const results = [];`,
    `for (let idx = 0; idx < inputs.length; idx += 1) {`,
    `  const current = inputs[idx]?.json || {};`,
    `  const isDirectLead = current.isNormalizedLead === true;`,
    `  const lead = isDirectLead ? current : (normalizedItems[idx]?.json || current);`,
    `  const geminiResponse = isDirectLead ? null : current;`,
    `  const siteOrigin = lead._radarSiteOrigin || undefined;`,
    `  const minScore = Number.isFinite(Number(lead._radarMinScore)) ? Number(lead._radarMinScore) : 55;`,
    `  const runtime = createLeadRadarRuntime({ siteOrigin });`,
    `  const decision = runtime.finalizeLeadDecision(lead, geminiResponse, { minScore });`,
    `  results.push({ json: decision });`,
    `}`,
    ``,
    `return results;`,
  ].join("\n");
}

export function buildLeadRadarWorkflow() {
  const HTTPS = ["https", "://"].join("");
  const defaultSiteOrigin = `${HTTPS}oraeweb.com`;
  const geminiUrlExpr = `=${HTTPS}generativelanguage.googleapis.com/v1beta/models/{{ $env.LEAD_GEMINI_MODEL || 'gemini-2.5-flash' }}:generateContent`;
  const telegramUrlExpr = `=${HTTPS}api.telegram.org/bot{{ $env.TELEGRAM_BOT_TOKEN }}/sendMessage`;

  return {
    name: "02-oraeweb-lead-radar",
    active: false,
    nodes: [
      {
        parameters: {
          content: [
            "## 오래웹 외주 플랫폼 & 공식 문의 통합 AI 레이더 (`02-oraeweb-lead-radar`)",
            "- **수집 채널**: (1) `Lead Inbox IMAP` (`LEAD_IMAP_MAILBOX`, 기본값 `Leads` 라벨/메일함 — 위시켓·프리모아·크몽·숨고·원티드긱스·캐스팅엔·이랜서 + `[오래웹 문의 OR-...]` 수신 메일) / (2) `POST /webhook/oraeweb-lead-intake` 실시간 웹훅 / (3) 수동 샘플 테스트",
            "- **선별 & 초안**: 상주·마케팅·네이티브앱·초저단가 통구축 자동 차단 → Gemini JSON 분석(실패·미설정 시 규칙 엔진 자동 Fallback) → 플랫폼 정책 맞춤 지원서/회신 초안 생성(크몽·숨고 외부 링크/연락처 자동 제거)",
            "- **알림 채널**: `.env`에 설정된 텔레그램(`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`) 및 슬랙(`SLACK_WEBHOOK_URL`) 병렬 발송",
          ].join("\n"),
          height: 208,
          width: 780,
        },
        type: "n8n-nodes-base.stickyNote",
        typeVersion: 1,
        position: [0, -256],
        id: "a1000000-0000-4000-8000-000000000001",
        name: "Workflow Overview",
      },
      {
        parameters: {},
        type: "n8n-nodes-base.manualTrigger",
        typeVersion: 1,
        position: [0, 0],
        id: "a1000000-0000-4000-8000-000000000002",
        name: "When clicking ‘Execute workflow’",
      },
      {
        parameters: {
          jsCode: buildSampleLeadsNodeCode(),
        },
        type: "n8n-nodes-base.code",
        typeVersion: 2,
        position: [224, 0],
        id: "a1000000-0000-4000-8000-000000000003",
        name: "Load Sample Leads",
      },
      {
        parameters: {
          mailbox: "={{ $env.LEAD_IMAP_MAILBOX || 'Leads' }}",
          postProcessAction: "read",
          format: "simple",
          options: {},
        },
        type: "n8n-nodes-base.emailReadImap",
        typeVersion: 2,
        position: [224, 176],
        id: "a1000000-0000-4000-8000-000000000004",
        name: "Lead Inbox (IMAP)",
        credentials: {
          imap: {
            name: "Lead Inbox IMAP",
          },
        },
      },
      {
        parameters: {
          httpMethod: "POST",
          path: "oraeweb-lead-intake",
          responseMode: "onReceived",
          options: {},
        },
        type: "n8n-nodes-base.webhook",
        typeVersion: 2,
        position: [0, 352],
        id: "a1000000-0000-4000-8000-000000000005",
        name: "Oraeweb & Custom Lead Webhook",
        webhookId: "8f3b2c61-9d4e-4c18-a7b2-5e91f0c34d82",
      },
      {
        parameters: makeBooleanIfParameters(
          "b1000000-0000-4000-8000-000000000001",
          "={{ !$env.LEAD_WEBHOOK_SECRET || ($json.headers && ($json.headers['x-lead-secret'] === $env.LEAD_WEBHOOK_SECRET || $json.headers['X-Lead-Secret'] === $env.LEAD_WEBHOOK_SECRET)) }}",
        ),
        type: "n8n-nodes-base.if",
        typeVersion: 2.4,
        position: [224, 352],
        id: "a1000000-0000-4000-8000-000000000006",
        name: "Verify Webhook Secret",
      },
      {
        parameters: {
          assignments: {
            assignments: [
              {
                id: "c1000000-0000-4000-8000-000000000001",
                name: "_radarSiteOrigin",
                value: `={{ $env.ORAEWEB_SITE_ORIGIN || '${defaultSiteOrigin}' }}`,
                type: "string",
              },
              {
                id: "c1000000-0000-4000-8000-000000000002",
                name: "_radarMinScore",
                value: "={{ Number($env.LEAD_MIN_SCORE || 55) }}",
                type: "number",
              },
              {
                id: "c1000000-0000-4000-8000-000000000003",
                name: "_radarNotifyAll",
                value: "={{ $env.LEAD_NOTIFY_ALL === 'true' }}",
                type: "boolean",
              },
            ],
          },
          includeOtherFields: true,
          options: {},
        },
        type: "n8n-nodes-base.set",
        typeVersion: 3.5,
        position: [480, 176],
        id: "a1000000-0000-4000-8000-000000000007",
        name: "Inject Runtime Options",
      },
      {
        parameters: {
          jsCode: buildNormalizeAndPrefilterNodeCode(),
        },
        type: "n8n-nodes-base.code",
        typeVersion: 2,
        position: [704, 176],
        id: "a1000000-0000-4000-8000-000000000008",
        name: "Normalize & Pre-Filter Leads",
      },
      {
        parameters: makeBooleanIfParameters(
          "b1000000-0000-4000-8000-000000000002",
          "={{ Boolean($env.GEMINI_API_KEY) }}",
        ),
        type: "n8n-nodes-base.if",
        typeVersion: 2.4,
        position: [928, 176],
        id: "a1000000-0000-4000-8000-000000000009",
        name: "Gemini API Key Configured?",
      },
      {
        parameters: {
          method: "POST",
          url: geminiUrlExpr,
          sendHeaders: true,
          headerParameters: {
            parameters: [
              {
                name: "x-goog-api-key",
                value: "={{ $env.GEMINI_API_KEY }}",
              },
              {
                name: "Content-Type",
                value: "application/json",
              },
            ],
          },
          sendBody: true,
          specifyBody: "json",
          jsonBody: "={{ JSON.stringify($json.geminiRequestBody) }}",
          options: {
            timeout: 25000,
          },
        },
        type: "n8n-nodes-base.httpRequest",
        typeVersion: 4.5,
        position: [1168, 80],
        id: "a1000000-0000-4000-8000-000000000010",
        name: "Gemini Fit & Proposal API",
        onError: "continueRegularOutput",
      },
      {
        parameters: {
          jsCode: buildFinalizeDecisionNodeCode(),
        },
        type: "n8n-nodes-base.code",
        typeVersion: 2,
        position: [1408, 176],
        id: "a1000000-0000-4000-8000-000000000011",
        name: "Finalize Lead Decision & Drafts",
      },
      {
        parameters: makeBooleanIfParameters(
          "b1000000-0000-4000-8000-000000000011",
          "={{ $json.shouldNotify === true || $env.LEAD_NOTIFY_ALL === 'true' }}",
        ),
        type: "n8n-nodes-base.if",
        typeVersion: 2.4,
        position: [1632, 176],
        id: "a1000000-0000-4000-8000-000000000012",
        name: "Pass Fit Threshold?",
      },
      {
        parameters: makeBooleanIfParameters(
          "b1000000-0000-4000-8000-000000000003",
          "={{ Boolean($env.TELEGRAM_BOT_TOKEN && $env.TELEGRAM_CHAT_ID) }}",
        ),
        type: "n8n-nodes-base.if",
        typeVersion: 2.4,
        position: [1888, 0],
        id: "a1000000-0000-4000-8000-000000000013",
        name: "Telegram Configured?",
      },
      {
        parameters: {
          method: "POST",
          url: telegramUrlExpr,
          sendBody: true,
          specifyBody: "json",
          jsonBody:
            "={{ JSON.stringify({ chat_id: $env.TELEGRAM_CHAT_ID, ...($env.TELEGRAM_MESSAGE_THREAD_ID ? { message_thread_id: Number($env.TELEGRAM_MESSAGE_THREAD_ID) } : {}), text: $json.telegramHtml, parse_mode: 'HTML', disable_web_page_preview: true }) }}",
          options: {
            timeout: 15000,
          },
        },
        type: "n8n-nodes-base.httpRequest",
        typeVersion: 4.5,
        position: [2128, 0],
        id: "a1000000-0000-4000-8000-000000000014",
        name: "Send Telegram Lead Card",
        onError: "continueRegularOutput",
      },
      {
        parameters: makeBooleanIfParameters(
          "b1000000-0000-4000-8000-000000000004",
          "={{ Boolean($env.SLACK_WEBHOOK_URL) }}",
        ),
        type: "n8n-nodes-base.if",
        typeVersion: 2.4,
        position: [1888, 176],
        id: "a1000000-0000-4000-8000-000000000015",
        name: "Slack Configured?",
      },
      {
        parameters: {
          method: "POST",
          url: "={{ $env.SLACK_WEBHOOK_URL }}",
          sendBody: true,
          specifyBody: "json",
          jsonBody: "={{ JSON.stringify($json.slackPayload) }}",
          options: {
            timeout: 15000,
          },
        },
        type: "n8n-nodes-base.httpRequest",
        typeVersion: 4.5,
        position: [2128, 176],
        id: "a1000000-0000-4000-8000-000000000016",
        name: "Send Slack Lead Card",
        onError: "continueRegularOutput",
      },
      {
        parameters: makeBooleanIfParameters(
          "b1000000-0000-4000-8000-000000000005",
          "={{ $env.LEAD_ENABLE_DISCORD === 'true' && Boolean($env.DISCORD_WEBHOOK_N8N_URL) }}",
        ),
        type: "n8n-nodes-base.if",
        typeVersion: 2.4,
        position: [1888, 352],
        id: "a1000000-0000-4000-8000-000000000017",
        name: "Discord Configured?",
      },
      {
        parameters: {
          method: "POST",
          url: "={{ $env.DISCORD_WEBHOOK_N8N_URL }}",
          sendBody: true,
          specifyBody: "json",
          jsonBody: "={{ JSON.stringify({ content: $json.discordText }) }}",
          options: {
            timeout: 15000,
          },
        },
        type: "n8n-nodes-base.httpRequest",
        typeVersion: 4.5,
        position: [2128, 352],
        id: "a1000000-0000-4000-8000-000000000018",
        name: "Send Discord Lead Card",
        onError: "continueRegularOutput",
      },
    ],
    connections: {
      "When clicking ‘Execute workflow’": {
        main: [[{ node: "Load Sample Leads", type: "main", index: 0 }]],
      },
      "Load Sample Leads": {
        main: [[{ node: "Inject Runtime Options", type: "main", index: 0 }]],
      },
      "Lead Inbox (IMAP)": {
        main: [[{ node: "Inject Runtime Options", type: "main", index: 0 }]],
      },
      "Oraeweb & Custom Lead Webhook": {
        main: [[{ node: "Verify Webhook Secret", type: "main", index: 0 }]],
      },
      "Verify Webhook Secret": {
        main: [[{ node: "Inject Runtime Options", type: "main", index: 0 }], []],
      },
      "Inject Runtime Options": {
        main: [[{ node: "Normalize & Pre-Filter Leads", type: "main", index: 0 }]],
      },
      "Normalize & Pre-Filter Leads": {
        main: [[{ node: "Gemini API Key Configured?", type: "main", index: 0 }]],
      },
      "Gemini API Key Configured?": {
        main: [
          [{ node: "Gemini Fit & Proposal API", type: "main", index: 0 }],
          [{ node: "Finalize Lead Decision & Drafts", type: "main", index: 0 }],
        ],
      },
      "Gemini Fit & Proposal API": {
        main: [[{ node: "Finalize Lead Decision & Drafts", type: "main", index: 0 }]],
      },
      "Finalize Lead Decision & Drafts": {
        main: [[{ node: "Pass Fit Threshold?", type: "main", index: 0 }]],
      },
      "Pass Fit Threshold?": {
        main: [
          [
            { node: "Telegram Configured?", type: "main", index: 0 },
            { node: "Slack Configured?", type: "main", index: 0 },
            { node: "Discord Configured?", type: "main", index: 0 },
          ],
          [],
        ],
      },
      "Telegram Configured?": {
        main: [[{ node: "Send Telegram Lead Card", type: "main", index: 0 }], []],
      },
      "Slack Configured?": {
        main: [[{ node: "Send Slack Lead Card", type: "main", index: 0 }], []],
      },
      "Discord Configured?": {
        main: [[{ node: "Send Discord Lead Card", type: "main", index: 0 }], []],
      },
    },
    settings: {
      executionOrder: "v1",
      binaryMode: "separate",
    },
  };
}
