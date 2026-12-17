// static/dashboard.js

let activeModelName = "AI"; // Default fallback
let selectedGenerationModel = null; // user-chosen generation model id (from /api/models)
let rerankerEnabled = null; // literature reranker switch; null until /api/models says the server default
let availableModels = null; // /api/models payload
let activeSessionId = null;
let activeSummaryIndividualId = null;
let currentIndividualId = null;
let lastSelectedIndividualId = null;
let currentReferences = [];
let currentLanguage = "en";
let currentTheme = "light";
let allIndividuals = [];
let activeLoadingBubble = null;
let activeLoadingLogEl = null;
let activeLoadingAnimatedLineEl = null;
let activeLoadingAnimationTimer = null;
let activeLoadingAnimatedBaseText = "";
let currentManhattanData = null;
let currentDensityData = null;
let visualizationLoadPromise = null;
let visualizationRequestKey = "";
let visualizationLoadedKey = "";
let visualizationRequestId = 0;
let phenotypeLabelsKo = {};
let currentDiseaseSlug = "breast_cancer";
let currentCohortSlug = "1000_genomes";
let diseaseRegistry = {};
let individualSearchIndex = [];
let individualSearchTimer = null;
let renderedIndividualKey = "";
let rareDetailSequence = 0;
let pdfDownloadInProgress = false;
const rareDetailItems = new Map();
const stashedConversations = new Map(); // conversationKey -> chat nodes and session state
let conversationBusy = false;
let summarisedDiseases = new Set(); // diseases with a summary in the current conversation
// One conversation per (cohort, individual); the key changed with that move.
const CONVERSATION_STORE_KEY = "xprs.workspace.conversations";
const STORED_CONVERSATION_LIMIT = 50;

const LANGUAGE_PREFERENCE_KEY = "xprs.language";
const THEME_PREFERENCE_KEY = "xprs.theme";
const INDIVIDUAL_PREFERENCE_KEY = "xprs.individual_id";
const INDIVIDUAL_SEARCH_LIMIT = 200;
const INDIVIDUAL_SEARCH_DEBOUNCE_MS = 120;
const SUMMARY_GENES_PER_SECTION = 5;

const UI_TEXT = {
  en: {
    aboutXprs: "About XPRS",
    changeCohort: "Change cohort",
    publicCohortLabel: "1000 Genomes (Public)",
    privateCohortLabel: "K-PREDICT (Private)",
    zdrDisclosure: "Summaries use an external zero-data-retention route; IDs and variant-level data are excluded.",
    changeIndividual: "Change Individual",
    manhattanTitle: "Individual Manhattan Plot",
    densityTitle: "PRS Density",
    rareVariantTitle: "Rare Variant Analysis",
    rareVariantUnavailable: "Available when rare-variant data are added to a cohort",
    disclaimerTitle: "⚠️ Clinical Disclaimer",
    disclaimerBody: "This tool provides information based on statistical associations and scientific literature, and is <strong>not</strong> a diagnostic tool. Genetic risk scores are probabilistic and do not guarantee specific health outcomes. Please consult a certified genetic counselor or medical professional for clinical advice.",
    chatbotTitle: "Genetic Chatbot",
    generationModelLabel: "Answer model",
    settingsTitle: "Settings",
    settingsChatbot: "Chatbot",
    settingsLanguage: "Language",
    diseaseStripLabel: "This individual's diseases",
    diseaseStripGoToSummary: (disease) => `Go to the ${disease} summary`,
    diseaseStripSelect: (disease) => `Select ${disease}`,
    rerankerLabel: "Reranker",
    rerankerTitleOn: "Reranker on: each gene's papers are re-scored with MedCPT. Click to turn off (about 12 s faster per summary).",
    rerankerTitleOff: "Reranker off: papers keep their search order. Click to turn on. Applies to the next summary or answer.",
    followupPlaceholder: "Ask a question about XPRS genomics...",
    askAboutDisease: (disease) => `Ask about ${disease}…`,
    summariseDisease: (disease) => `Summarise ${disease}`,
    showDiseaseEvidence: "Show this disease's evidence",
    sharedReferences: "Cited for several diseases",
    otherReferences: "Other",
    newConversation: "Start a new conversation",
    newConversationConfirm: "Start a new conversation for this individual? The current one will no longer be shown.",
    pdfNeedsSummary: (disease) => `Summarise ${disease} to download its PDF report.`,
    mentionOther: (mentioned, active) => `Your question mentions ${mentioned}. Answers use ${active}'s context only.`,
    mentionCombined: (names) => `You can ask about ${names} together, or about one of them.`,
    askTogether: (names) => `Ask about ${names} together`,
    summariseThenAsk: (missing) => `Summarise ${missing}, then ask together`,
    mentionUnavailable: (names) => `Not available for this individual: ${names}.`,
    askWithDisease: (disease) => `Ask about ${disease}`,
    dismissHint: "Dismiss",
    referencesList: "References List",
    noReferencesYet: "No references yet.",
    referenceViewer: "Reference Abstract Viewer",
    noPaperYet: "No paper selected yet.",
    landingTitle: "Change Individual",
    individualId: "Individual ID",
    individualSearchPlaceholder: "Search Individual ID",
    citedCount: (n) => `Cited ${n}`,
    viewOnPubMedPmc: "View on PubMed/PMC",
    viewOnSemanticScholar: "View on Semantic Scholar",
    switchToKorean: "Switch to Korean",
    switchToEnglish: "Switch to English",
    darkMode: "Dark Mode",
    lightMode: "Light Mode",
    generateSummaryAlert: "Select an individual to continue.",
    conversationRestored: "Showing the earlier conversation with this individual.",
    conversationExpired: "The earlier conversation with this individual is no longer available. Generate a new summary.",
    visualizationUnavailable: "Visualizations are unavailable. Try again.",
    loadingIndividuals: "Loading individuals...",
    loadedIndividuals: (count, shown = count) => shown < count
      ? `${count} individuals found · showing first ${shown}`
      : `${count} individual${count === 1 ? "" : "s"} found`,
    exportLabel: "Download",
    downloadPdfReport: "Download Full PDF Report",
    downloadChatMd: "Download Chat (.md)",
    downloadChatJson: "Download Chat (.json)",
    exportUnavailable: "Generate a summary first to enable downloads.",
    exportPdfLoading: "Preparing PDF report...",
    exportPdfRetrying: "Connection interrupted. Retrying the PDF download...",
    exportChatLoading: "Preparing chat export...",
    expandPlot: "Expand plot",
    closeExpandedPlot: "Close expanded plot",
    rareActiveDiseaseFindings: (disease) => `${disease} panel findings`,
    rareOtherDiseasePanels: "Other disease panels",
    rareUnassignedFindings: "Other findings",
    rareNoActiveDiseaseFindings: (disease) => `No panel-linked findings are recorded for ${disease}.`,
    rareGroupCounts: (alerts, carriers) => `${alerts} alerts · ${carriers} carriers`,
    rareMoreFindings: (count) => `${count} additional findings are not shown in this compact view.`,
    rareNoFindings: "No curated rare-variant findings are recorded for this individual.",
    rareFindingSummary: (total, alerts, carriers) => `${total} findings · ${alerts} alerts · ${carriers} carriers`,
    viewRareDetails: "View rare-variant details",
    rareSeparateFromPrs: "Rare-variant findings are separate from the PRS. They are not combined into one risk score, and neither confirms the other.",
  },
  ko: {
    aboutXprs: "XPRS 소개",
    changeCohort: "코호트 변경",
    publicCohortLabel: "1000 Genomes (공개)",
    privateCohortLabel: "K-PREDICT (비공개)",
    zdrDisclosure: "요약은 외부 무저장(ZDR) 경로를 사용하며 ID와 변이 수준 데이터는 전송하지 않습니다.",
    changeIndividual: "IID 변경",
    manhattanTitle: "개인별 맨해튼 플롯",
    densityTitle: "PRS 분포",
    rareVariantTitle: "희귀 변이 분석",
    rareVariantUnavailable: "이 코호트에는 희귀 변이 데이터가 없습니다.",
    disclaimerTitle: "⚠️ 임상적 고지",
    disclaimerBody: "이 도구는 통계적 연관성과 과학 문헌을 바탕으로 정보를 제공하며, <strong>진단 도구가 아닙니다</strong>. 유전 위험 점수는 확률적 지표이며 특정 건강 결과를 보장하지 않습니다. 임상적 판단은 전문 의료진 또는 유전상담사와 상의해 주세요.",
    chatbotTitle: "유전 정보 챗봇",
    generationModelLabel: "답변 생성 모델",
    settingsTitle: "설정",
    settingsChatbot: "챗봇",
    settingsLanguage: "언어",
    diseaseStripLabel: "이 개인의 질환",
    diseaseStripGoToSummary: (disease) => `${disease} 요약으로 이동`,
    diseaseStripSelect: (disease) => `${disease} 선택`,
    rerankerLabel: "재순위화",
    rerankerTitleOn: "재순위화 켜짐: 유전자별 논문 순위를 MedCPT로 다시 매깁니다. 클릭하면 꺼집니다 (요약당 약 12초 단축).",
    rerankerTitleOff: "재순위화 꺼짐: 검색 순서를 그대로 사용합니다. 클릭하면 켜집니다. 다음 요약이나 답변부터 적용됩니다.",
    followupPlaceholder: "XPRS 유전체에 대해 질문하세요...",
    askAboutDisease: (disease) => `${disease}에 대해 질문하세요…`,
    summariseDisease: (disease) => `${disease} 요약 생성`,
    showDiseaseEvidence: "이 질환의 근거 보기",
    sharedReferences: "여러 질환에 인용됨",
    otherReferences: "기타",
    newConversation: "새 대화 시작",
    newConversationConfirm: "이 개인의 새 대화를 시작할까요? 현재 대화는 더 이상 표시되지 않습니다.",
    pdfNeedsSummary: (disease) => `PDF 보고서를 받으려면 ${disease} 요약을 먼저 생성하세요.`,
    mentionOther: (mentioned, active) => `질문에 ${mentioned}이(가) 언급되어 있습니다. 답변은 ${active} 정보만 사용합니다.`,
    mentionCombined: (names) => `${names}에 대해 함께 질문하거나 한 질환에 대해 질문할 수 있습니다.`,
    askTogether: (names) => `${names} 함께 질문`,
    summariseThenAsk: (missing) => `${missing} 요약 후 함께 질문`,
    mentionUnavailable: (names) => `이 개인에게는 사용할 수 없음: ${names}.`,
    askWithDisease: (disease) => `${disease}에 대해 질문`,
    dismissHint: "닫기",
    referencesList: "참고문헌 목록",
    noReferencesYet: "아직 참고문헌이 없습니다.",
    referenceViewer: "논문초록 조회",
    noPaperYet: "선택된 논문이 없습니다.",
    landingTitle: "개인 변경",
    individualId: "개인 ID",
    individualSearchPlaceholder: "개인 ID 검색",
    citedCount: (n) => `${n}회 인용`,
    viewOnPubMedPmc: "PubMed/PMC에서 보기",
    viewOnSemanticScholar: "Semantic Scholar에서 보기",
    switchToKorean: "한국어로 전환",
    switchToEnglish: "영어로 전환",
    darkMode: "다크 모드",
    lightMode: "라이트 모드",
    generateSummaryAlert: "계속하려면 개인을 선택해 주세요.",
    conversationRestored: "이 개인의 이전 대화를 표시합니다.",
    conversationExpired: "이 개인의 이전 대화를 더 이상 불러올 수 없습니다. 요약을 새로 생성해 주세요.",
    visualizationUnavailable: "시각화를 불러올 수 없습니다. 다시 시도해 주세요.",
    loadingIndividuals: "개인 목록 불러오는 중...",
    loadedIndividuals: (count, shown = count) => shown < count
      ? `총 ${count}명 · 처음 ${shown}명 표시`
      : `총 ${count}명`,
    exportLabel: "내려받기",
    downloadPdfReport: "상세 PDF 보고서 내려받기",
    downloadChatMd: "채팅 내려받기 (.md)",
    downloadChatJson: "채팅 내려받기 (.json)",
    exportUnavailable: "내려받기를 사용하려면 먼저 요약을 생성하세요.",
    exportPdfLoading: "PDF 보고서를 준비하는 중...",
    exportPdfRetrying: "연결이 끊어졌습니다. PDF 내려받기를 다시 시도하는 중...",
    exportChatLoading: "채팅 파일을 준비하는 중...",
    expandPlot: "플롯 확대",
    closeExpandedPlot: "확대 플롯 닫기",
    rareActiveDiseaseFindings: (disease) => `${disease} 패널 연관 변이`,
    rareOtherDiseasePanels: "다른 질환 패널",
    rareUnassignedFindings: "기타 변이",
    rareNoActiveDiseaseFindings: (disease) => `${disease} 패널에 해당하는 변이가 없습니다.`,
    rareGroupCounts: (alerts, carriers) => `주의 ${alerts}건 · 보인자 ${carriers}건`,
    rareMoreFindings: (count) => `추가 ${count}건은 간략 보기에서 생략했습니다.`,
    rareNoFindings: "이 개인에게 등록된 희귀 변이 소견이 없습니다.",
    rareFindingSummary: (total, alerts, carriers) => `총 ${total}건 · 주의 ${alerts}건 · 보인자 ${carriers}건`,
    viewRareDetails: "희귀 변이 상세 보기",
    rareSeparateFromPrs: "희귀 변이 소견은 PRS와 별개의 근거입니다. 하나의 위험 점수로 합산하지 않으며, 어느 한쪽이 다른 쪽을 확증하지 않습니다.",
  }
};

const DISEASE_NAMES_KO = {
  breast_cancer: "유방암",
  type2_diabetes: "제2형 당뇨병",
  gastric_cancer: "위암",
  colorectal_cancer: "대장암",
  uterine_cancer: "자궁암",
  thyroid_cancer: "갑상선암",
  prostate_cancer: "전립선암",
  pancreatic_cancer: "췌장암",
  coronary_artery_disease: "관상동맥질환",
  myocardial_infarction: "심근경색",
};

// ----------------------------
// Helpers
// ----------------------------
const $ = (id) => document.getElementById(id);

function dashboardUrlParams() {
  return new URLSearchParams(window.location.search || "");
}

function getActiveDiseaseMeta() {
  return diseaseRegistry[currentDiseaseSlug] || {
    slug: currentDiseaseSlug,
    display_name: currentDiseaseSlug === "breast_cancer" ? "Breast Cancer" : currentDiseaseSlug,
    short_label: currentDiseaseSlug,
    icon: "monitoring",
    enabled: currentDiseaseSlug === "breast_cancer",
  };
}

function activeDiseaseDisplayName({ upper = false } = {}) {
  const meta = getActiveDiseaseMeta();
  const name = currentLanguage === "ko"
    ? DISEASE_NAMES_KO[meta.slug] || meta.display_name || "유방암"
    : meta.display_name || "Breast Cancer";
  return upper ? name.toUpperCase() : name;
}

function getActiveDiseaseSlug() {
  return currentDiseaseSlug || "breast_cancer";
}

function getActiveCohortSlug() {
  return currentCohortSlug || "1000_genomes";
}

function isPrivatePreview() {
  return getActiveCohortSlug() === "kpredict";
}

function syncPrivacyDisclosure() {
  const disclosure = $("kpredict-zdr-disclosure");
  if (disclosure) disclosure.hidden = !isPrivatePreview();
}

// Citation count to show, or null. Papers indexed from the NCBI bulk files
// carry no count (stored as 0 or missing), so 0 is treated as unknown rather
// than shown as "Cited 0". Number(null) is 0, hence the explicit checks.
function knownCitationCount(value) {
  if (value === null || value === undefined || value === "") return null;
  const count = Number(value);
  return Number.isFinite(count) && count > 0 ? count : null;
}

function t(key) {
  const bundle = UI_TEXT[currentLanguage] || UI_TEXT.en;
  const fallback = UI_TEXT.en[key];
  return bundle[key] ?? fallback ?? key;
}

function readPreference(key, fallback) {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch (_error) {
    return fallback;
  }
}

function savePreference(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch (_error) {
    // The portal remains usable when storage is disabled by the browser.
  }
}

function syncLanguageInUrl() {
  const url = new URL(window.location.href);
  if (url.searchParams.get("language") === currentLanguage) return;
  url.searchParams.set("language", currentLanguage);
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
}

function syncDashboardNavigation() {
  const overviewLink = $("overview-back-link");
  if (overviewLink) {
    const params = new URLSearchParams({
      cohort: getActiveCohortSlug(),
      language: currentLanguage,
    });
    const individualId = currentIndividualId || lastSelectedIndividualId || "";
    if (individualId) params.set("individual_id", individualId);
    overviewLink.href = `/?${params.toString()}`;
  }

  const cohortLabel = $("dashboard-cohort-label-text");
  if (cohortLabel) {
    cohortLabel.textContent = isPrivatePreview()
      ? t("privateCohortLabel")
      : t("publicCohortLabel");
  }
}

function updateUIText() {
  rememberSelectedIndividual();
  document.documentElement.lang = currentLanguage === "ko" ? "ko" : "en";

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n;
    const value = t(key);
    if (typeof value === "string") {
      el.innerHTML = value;
    }
  });

  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.dataset.i18nPlaceholder;
    const value = t(key);
    if (typeof value === "string") {
      el.setAttribute("placeholder", value);
    }
  });

  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const value = t(el.dataset.i18nTitle);
    if (typeof value === "string") {
      el.setAttribute("title", value);
    }
  });

  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const value = t(el.dataset.i18nAria);
    if (typeof value === "string") {
      el.setAttribute("aria-label", value);
    }
  });

  syncLanguageToggle();
  syncRerankerToggle();
  syncThemeButtons();
  syncIndividualSelectorButton();
  syncPlotOverlayUI();
  syncDashboardNavigation();
  syncPrivacyDisclosure();
  syncThreadLabels();
  renderMentionHint();
  restoreSelectedIndividual();
  announceDashboardEvent("ui-text-updated");
}

function setStatus(el, text) {
  if (!el) return;
  el.textContent = text || "";
}

function localizePhenotypeLabel(value) {
  const raw = String(value || "").trim();
  if (!raw || currentLanguage !== "ko") return raw;
  return phenotypeLabelsKo[raw.toLowerCase()] || raw;
}

function getSelectedIndividualId() {
  return $("individual-id")?.value || "";
}

function rememberSelectedIndividual() {
  const pid = getSelectedIndividualId();
  if (pid) lastSelectedIndividualId = pid;
}

function restoreSelectedIndividual() {
  const sel = $("individual-id");
  if (!sel || !lastSelectedIndividualId) return;
  const exists = Array.from(sel.options).some((opt) => opt.value === lastSelectedIndividualId);
  if (exists) {
    sel.value = lastSelectedIndividualId;
    syncIndividualSearchDisplay(sel.value);
  }
}

function setCurrentIndividualLabel(pid) {
  const el = $("current-individual-label");
  if (el) el.textContent = pid || "—";
  syncIndividualSelectorButton();
}

function syncIndividualSelectorButton() {
  const btn = $("individual-selector-btn");
  if (!btn) return;
  const label = currentIndividualId
    ? `${t("changeIndividual")}: ${currentIndividualId}`
    : t("changeIndividual");
  btn.setAttribute("aria-label", label);
  btn.setAttribute("title", label);
}

function commitIndividualSelection(pid) {
  if (!pid) return;
  currentIndividualId = pid;
  lastSelectedIndividualId = pid;
  savePreference(INDIVIDUAL_PREFERENCE_KEY, pid);
  setCurrentIndividualLabel(pid);
  const params = new URLSearchParams({
    individual_id: pid,
    disease: getActiveDiseaseSlug(),
    cohort: getActiveCohortSlug(),
    language: currentLanguage,
  });
  window.history.replaceState({}, "", `${window.location.pathname}?${params.toString()}`);
  syncDashboardNavigation();
  syncChatInputContext();
  announceDashboardEvent("context-changed");
}

// Other page scripts (the individual workspace) listen for these instead of
// patching this file's functions.
function announceDashboardEvent(name) {
  document.dispatchEvent(new CustomEvent(`xprs:${name}`, {
    detail: {
      individualId: currentIndividualId,
      disease: getActiveDiseaseSlug(),
      cohort: getActiveCohortSlug(),
      language: currentLanguage,
      busy: conversationBusy,
    },
  }));
}

function syncIndividualSearchDisplay(pid = getSelectedIndividualId()) {
  const input = $("individual-search");
  if (!input) return;
  input.value = pid || "";
}

function getSummaryGeneCount() {
  return SUMMARY_GENES_PER_SECTION;
}

function openLandingModal() {
  if (currentIndividualId) {
    selectIndividualById(currentIndividualId);
  }
  clearLandingWarning();
  $("landing-overlay")?.classList.add("is-open");
  syncModalActivityState();
  closeIndividualDropdown();
}

function closeLandingModal(force = false) {
  if (!force && !currentIndividualId) {
    showLandingWarning();
    return;
  }
  if (!force && currentIndividualId) {
    selectIndividualById(currentIndividualId);
  }
  closeIndividualDropdown();
  $("landing-overlay")?.classList.remove("is-open");
  syncModalActivityState();
}

function showLandingWarning() {
  const warning = $("landing-warning");
  if (!warning) return;
  warning.textContent = t("generateSummaryAlert");
}

function clearLandingWarning() {
  const warning = $("landing-warning");
  if (!warning) return;
  warning.textContent = "";
}

function openIndividualDropdown() {
  $("landing-picker")?.classList.add("is-open");
  $("individual-dropdown")?.removeAttribute("hidden");
}

function closeIndividualDropdown() {
  $("landing-picker")?.classList.remove("is-open");
  $("individual-dropdown")?.setAttribute("hidden", "");
}

function syncModalActivityState() {
  const hasOpenModal =
    $("landing-overlay")?.classList.contains("is-open") ||
    $("plot-overlay")?.classList.contains("is-open");
  document.body.classList.toggle("modal-active", Boolean(hasOpenModal));
}

function syncPlotOverlayUI() {
  const popoutBtn = $("manhattan-popout-btn");
  if (popoutBtn) {
    popoutBtn.setAttribute("aria-label", t("expandPlot"));
    popoutBtn.setAttribute("title", t("expandPlot"));
  }
  const closeBtn = $("close-plot-overlay-btn");
  if (closeBtn) {
    closeBtn.setAttribute("aria-label", t("closeExpandedPlot"));
    closeBtn.setAttribute("title", t("closeExpandedPlot"));
  }
}

function syncManhattanPopoutButton() {
  const btn = $("manhattan-popout-btn");
  if (!btn) return;
  btn.disabled = !currentManhattanData;
}

function visualizationKey(pid) {
  return `${getActiveCohortSlug()}|${getActiveDiseaseSlug()}|${pid || ""}`;
}

function hasCurrentVisualizations(pid = currentIndividualId) {
  return Boolean(
    pid
    && visualizationLoadedKey === visualizationKey(pid)
    && currentDensityData
    && currentManhattanData
  );
}

function renderExpandedManhattanPlot() {
  if (!currentManhattanData || !$("manhattan-plot-expanded")) return;
  renderManhattanPlotly(currentManhattanData, "manhattan-plot-expanded", { expanded: true });
}

function openPlotOverlay() {
  if (!currentManhattanData) return;
  const overlay = $("plot-overlay");
  if (!overlay) return;
  overlay.classList.add("is-open");
  overlay.setAttribute("aria-hidden", "false");
  syncModalActivityState();
  window.requestAnimationFrame(() => {
    renderExpandedManhattanPlot();
    $("close-plot-overlay-btn")?.focus();
  });
}

function closePlotOverlay() {
  const overlay = $("plot-overlay");
  const expandedPlot = $("manhattan-plot-expanded");
  overlay?.classList.remove("is-open");
  overlay?.setAttribute("aria-hidden", "true");
  if (expandedPlot && window.Plotly) {
    window.Plotly.purge(expandedPlot);
  }
  syncModalActivityState();
}

function rareDetailDiseaseName(slug, fallback = "") {
  if (currentLanguage === "ko") {
    return DISEASE_NAMES_KO[slug] || fallback || slug;
  }
  return fallback || diseaseRegistry[slug]?.display_name || slug;
}

function registerRareDetailItem(item) {
  const key = `rare-detail-${++rareDetailSequence}`;
  rareDetailItems.set(key, item);
  return key;
}

function rareDetailTrigger(item) {
  const key = registerRareDetailItem(item);
  const label = t("viewRareDetails");
  return `<button class="rare-detail-trigger" type="button" data-rare-detail-key="${key}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
    <span class="material-symbols-outlined" aria-hidden="true">info</span>
  </button>`;
}

function openRareDetail(key) {
  const item = rareDetailItems.get(key);
  if (!item) return;
  window.XPRSRareVariantDrawer?.open(item, {
    language: currentLanguage,
    diseaseLabel: rareDetailDiseaseName,
  });
}

function syncLanguageToggle() {
  // Workspace: the language choice in the settings menu.
  document.querySelectorAll(".page-settings__option[data-language]").forEach((option) => {
    option.setAttribute("aria-pressed", option.dataset.language === currentLanguage ? "true" : "false");
  });
  const btn = $("language-toggle-top");
  if (!btn) return;
  const label = btn.querySelector(".language-toggle-label");
  if (label) label.textContent = currentLanguage === "ko" ? "KO" : "EN";
  const key = currentLanguage === "ko" ? "switchToEnglish" : "switchToKorean";
  btn.setAttribute("aria-label", t(key));
  btn.setAttribute("title", t(key));
}

function applyLanguage(language) {
  currentLanguage = language === "ko" ? "ko" : "en";
  savePreference(LANGUAGE_PREFERENCE_KEY, currentLanguage);
  syncLanguageInUrl();
  updateUIText();
  if (!hasConversationHistory()) {
    clearChat();
  }
  renderReferencesList(currentReferences);
  window.XPRSRareVariantDrawer?.refresh({
    language: currentLanguage,
    diseaseLabel: rareDetailDiseaseName,
  });
}

function toggleLanguage() {
  applyLanguage(currentLanguage === "ko" ? "en" : "ko");
}

function syncThemeButtons() {
  const icon = currentTheme === "dark" ? "☀" : "☾";
  const btn = $("theme-toggle-top");
  if (!btn) return;
  const key = currentTheme === "dark" ? "lightMode" : "darkMode";
  const iconEl = btn.querySelector(".theme-icon");
  if (iconEl) iconEl.textContent = icon;
  btn.setAttribute("aria-label", t(key));
  btn.setAttribute("title", t(key));
}

function applyTheme(theme) {
  rememberSelectedIndividual();
  currentTheme = theme === "dark" ? "dark" : "light";
  savePreference(THEME_PREFERENCE_KEY, currentTheme);
  document.body.classList.toggle("dark-theme", currentTheme === "dark");
  syncThemeButtons();
  announceDashboardEvent("theme-changed");
  rerenderPlotsForTheme();
  restoreSelectedIndividual();
}

function toggleTheme() {
  applyTheme(currentTheme === "dark" ? "light" : "dark");
}

function isDarkTheme() {
  return currentTheme === "dark";
}

function rerenderPlotsForTheme() {
  try {
    if (currentManhattanData && $("plot-overlay")?.classList.contains("is-open")) {
      renderExpandedManhattanPlot();
    }
  } catch (e) {
    console.warn("Plot theme rerender failed:", e);
  }
}

function escapeHtml(str) {
  return (str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function clinvarSearchUrl(value) {
  const hgvs = String(value || "").trim();
  return hgvs
    ? `https://www.ncbi.nlm.nih.gov/clinvar/?term=${encodeURIComponent(hgvs)}`
    : "";
}

function clinvarVariantLink(hgvs, label) {
  const url = clinvarSearchUrl(hgvs);
  if (!url) return escapeHtml(label);
  return `<a class="clinvar-variant-link" href="${url}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" aria-label="${escapeHtml(`${label} — ClinVar`)}">
    <span>${escapeHtml(label)}</span>
    <span class="material-symbols-outlined" aria-hidden="true">open_in_new</span>
    <span class="clinvar-variant-link__source">ClinVar</span>
  </a>`;
}

function renderManhattanPlotly(manhattan, containerId, options = {}) {
  const el = document.getElementById(containerId);
  if (!el) throw new Error(`Missing container #${containerId}`);
  const expanded = Boolean(options.expanded);

  const pts = manhattan?.points || [];
  const xs = pts.map(p => p.x);
  const ys = pts.map(p => Number(p.contribution ?? p.variance));

  // hover fields
  const customdata = pts.map(p => [p.gene, p.chr, p.pos, Number(p.contribution ?? p.variance)]);

  const centers = manhattan?.chr_centers || [];
  const tickvals = centers.map(c => c.center);
  const ticktext = centers.map(c => String(c.chr));

  const trace = {
    type: "scattergl",
    mode: "markers",
    x: xs,
    y: ys,
    customdata,
    hovertemplate:
      "Gene: %{customdata[0]}<br>" +
      "Chromosome: %{customdata[1]}<br>" +
      "Position: %{customdata[2]}<br>" +
      "Gene contribution: %{customdata[3]:.3e}" +
      "<extra></extra>",
    marker: {
      size: expanded ? 8 : 6,
      opacity: 0.85,
      color: pts.map(p => p.chr % 2 === 0 ? "#2c3e50" : "#95a5a6")
    }
  };

  const layout = {
    paper_bgcolor: isDarkTheme() ? "#111923" : "#ffffff",
    plot_bgcolor: isDarkTheme() ? "#111923" : "#ffffff",
    font: { color: isDarkTheme() ? "#dce6f2" : "#2c3e50" },
    margin: expanded
      ? { l: 76, r: 32, t: 36, b: 88 }
      : { l: 42, r: 14, t: 18, b: 40 },
    xaxis: {
      title: {
        text: "Chromosome",
        font: { size: expanded ? 14 : 12}
      },
      automargin: true,
      tickmode: "array",
      tickvals,
      ticktext,
      tickfont: { size: expanded ? 12 : 10},
      gridcolor: isDarkTheme() ? "#2b3b4f" : "#e5e7eb",
      showgrid: false,
      zeroline: false
    },
    yaxis: {
      title: {
        text: manhattan?.y_label || "Variance",
        font: { size: expanded ? 14 : 12 }
      },
      automargin: true,
      tickfont: { size: expanded ? 12 : 10 },
      gridcolor: isDarkTheme() ? "#2b3b4f" : "#e5e7eb",
      zeroline: true
    },
    hovermode: "closest"
  };

  const config = {
    displaylogo: false,
    displayModeBar: expanded,
    responsive: true,
    scrollZoom: expanded,
  };

  // Make sure Plotly is present
  if (!window.Plotly) throw new Error("Plotly.js not loaded. Did you add the CDN script tag?");
  return window.Plotly.newPlot(el, [trace], layout, config);
}

async function loadAppInfo() {
  try {
    const res = await fetch("/api/info");
    if (res.ok) {
      const data = await res.json();
      // Store the resolved OpenRouter or local model name globally.
      if (data.model) {
        activeModelName = data.model;
      }
    }
  } catch (e) {
    console.warn("Failed to load model info:", e);
  }
}

async function loadPhenotypeConfig() {
  try {
    const res = await fetch("/api/phenotype_config");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    phenotypeLabelsKo = data?.ko_labels || {};
  } catch (e) {
    console.warn("Failed to load phenotype config:", e);
    phenotypeLabelsKo = {};
  }
}

async function loadDiseaseRegistry() {
  try {
    const res = await fetch("/api/diseases");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const items = Array.isArray(data.diseases) ? data.diseases : [];
    diseaseRegistry = Object.fromEntries(items.map((item) => [item.slug, item]));
  } catch (e) {
    console.warn("Failed to load disease registry:", e);
    diseaseRegistry = {};
  }
  syncChatInputContext();
}

function hasConversationHistory() {
  return Boolean($("chat")?.querySelector(".msg-row"));
}

function resetReferenceViewer() {
  const panel = $("paper-body");
  if (panel) {
    panel.innerHTML = `<div class="placeholder" data-i18n="noPaperYet">${t("noPaperYet")}</div>`;
  }
  setStatus($("paper-status"), "");
}

function resetVisualizations() {
  currentManhattanData = null;
  currentDensityData = null;
  visualizationRequestId += 1;
  visualizationLoadPromise = null;
  visualizationRequestKey = "";
  visualizationLoadedKey = "";
  closePlotOverlay();

  syncManhattanPopoutButton();
  setStatus($("viz-status"), "");
}

function resetConversationState() {
  clearChat();
  syncNewConversationButton();
  currentReferences = [];
  renderReferencesList([]);
  resetReferenceViewer();
  activeSessionId = null;
  activeSummaryIndividualId = null;
  updateExportButtons();
}

function resetEvidenceForDiseaseChange() {
  window.XPRSRareVariantDrawer?.close();
  rareDetailItems.clear();
  rareDetailSequence = 0;
  resetVisualizations();
}

function resetDashboardForIndividualChange() {
  hideMentionHint();
  resetEvidenceForDiseaseChange();
  resetConversationState();
  summarisedDiseases = new Set();
}

// ----------------------------
// Disease mentioned in a question
// ----------------------------
// Answers use the selected disease's context only. When a question names
// another disease, say so before sending and offer to ask with that disease
// selected instead. Matching is by name only; nothing is sent to the server.
// Organ words ("prostate", "thyroid") count as the disease: in this portal each
// organ has one disease. Words left out on purpose: "infarction" (also stroke),
// "자궁" (also cervical cancer, 자궁경부암), "대장" (also 대장균, E. coli),
// "위" (too short to match safely).
const DISEASE_MENTION_TERMS = {
  breast_cancer: ["breast cancer", "breast carcinoma", "breast tumor", "breast tumour", "유방암"],
  type2_diabetes: ["type 2 diabetes", "type-2 diabetes", "type II diabetes", "diabetes", "diabetic", "adult-onset diabetes", "T2D", "T2DM", "당뇨"],
  gastric_cancer: ["gastric cancer", "stomach cancer", "gastric", "stomach", "위암"],
  colorectal_cancer: ["colorectal cancer", "colon cancer", "rectal cancer", "bowel cancer", "colorectal", "colon", "rectum", "bowel", "CRC", "대장암", "결장암", "직장암"],
  uterine_cancer: ["uterine cancer", "endometrial cancer", "uterine", "uterus", "endometrial", "endometrium", "womb", "자궁암", "자궁내막암"],
  thyroid_cancer: ["thyroid cancer", "thyroid", "갑상선"],
  prostate_cancer: ["prostate cancer", "prostate", "전립선"],
  pancreatic_cancer: ["pancreatic cancer", "pancreas cancer", "pancreatic", "pancreas", "췌장"],
  coronary_artery_disease: ["coronary artery disease", "coronary heart disease", "ischemic heart disease", "ischaemic heart disease", "coronary", "angina", "CAD", "CHD", "IHD", "관상동맥", "협심증"],
  myocardial_infarction: ["myocardial infarction", "myocardial infarct", "heart attack", "MI", "AMI", "STEMI", "NSTEMI", "심근경색", "심장마비"],
};

// Words that name more than one disease. Used only where no specific term
// matched them ("heart" in "heart attack" is myocardial infarction). If the
// selected disease is one of the group it is taken as meant ("my heart
// results" with coronary artery disease selected); otherwise all of them.
const DISEASE_MENTION_GROUPS = [
  {
    terms: ["heart", "cardiac", "cardiovascular", "CVD", "심장", "심혈관"],
    diseases: ["coronary_artery_disease", "myocardial_infarction"],
  },
];

let pendingMention = null; // { question, disease } while the hint is shown

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Abbreviations (all capitals) match case-sensitively as whole words, other
// English terms case-insensitively as whole words, Korean terms anywhere
// (Korean attaches particles directly to the noun).
function mentionPattern(term) {
  if (/[^\x00-\x7F]/.test(term)) return new RegExp(escapeRegExp(term), "g");
  const body = escapeRegExp(term).replace(/ /g, "\\s+");
  // Words also match their plural ("breast cancers", "heart attacks").
  return term === term.toUpperCase()
    ? new RegExp(`\\b${body}\\b`, "g")
    : new RegExp(`\\b${body}s?\\b`, "gi");
}

// Diseases a question names. `active` (the selected disease) resolves group
// words such as "heart"; see DISEASE_MENTION_GROUPS.
function diseasesMentioned(text, active = getActiveDiseaseSlug()) {
  const slugs = new Set([...Object.keys(DISEASE_MENTION_TERMS), ...Object.keys(diseaseRegistry)]);
  let rest = String(text || "");
  const found = [...slugs].filter((slug) => {
    const terms = [...(DISEASE_MENTION_TERMS[slug] || []), diseaseRegistry[slug]?.display_name].filter(Boolean);
    let hit = false;
    for (const term of terms) {
      const pattern = mentionPattern(term);
      if (pattern.test(text)) {
        hit = true;
        rest = rest.replace(mentionPattern(term), " ");
      }
    }
    return hit;
  });
  for (const group of DISEASE_MENTION_GROUPS) {
    if (!group.terms.some((term) => mentionPattern(term).test(rest))) continue;
    const meant = group.diseases.includes(active) ? [active] : group.diseases;
    meant.forEach((slug) => { if (!found.includes(slug)) found.push(slug); });
  }
  return found;
}

// Whether a mentioned disease can be selected for this individual. The
// workspace's disease list (workspace.js) knows; elsewhere assume it can.
function mentionedDiseaseSelectable(slug) {
  if (typeof workspaceState === "undefined" || typeof isDiseaseSelectable !== "function") {
    return Boolean(diseaseRegistry[slug]);
  }
  return isDiseaseSelectable(workspaceState.diseases.find((item) => item.slug === slug));
}

function listNames(names) {
  try {
    return new Intl.ListFormat(currentLanguage === "ko" ? "ko" : "en", { type: "conjunction" }).format(names);
  } catch (_) {
    return names.join(", ");
  }
}

function hideMentionHint() {
  pendingMention = null;
  const hint = $("mention-hint");
  if (!hint) return;
  hint.hidden = true;
  hint.innerHTML = "";
}

function renderMentionHint() {
  const hint = $("mention-hint");
  if (!hint) return;
  if (!pendingMention || pendingMention.disease !== getActiveDiseaseSlug()) {
    hideMentionHint();
    return;
  }
  const active = pendingMention.disease;
  const mentioned = diseasesMentioned(pendingMention.question, active);
  const others = mentioned.filter((slug) => slug !== active);
  const selectable = others.filter(mentionedDiseaseSelectable);
  const unavailable = others.filter((slug) => !mentionedDiseaseSelectable(slug));
  const names = listNames(others.map(diseaseLabel));
  // A question naming two or more of the individual's diseases can be asked
  // about them together (phase 2, 16 Dec): the selected disease first, and
  // each one needs a summary, which the button offers to write first.
  const combined = mentionedCombination(pendingMention.question, active);
  const message = combined.length >= 2
    ? t("mentionCombined")(listNames(combined.map(diseaseLabel)))
    : t("mentionOther")(names, diseaseLabel(active));
  // Main button: together when the question relates the diseases or names
  // the selected one too; otherwise the single-disease choice below.
  const togetherFirst = combined.length >= 2
    && (mentioned.includes(active) || others.length >= 2 || COMPARISON_WORDING.test(pendingMention.question));
  // A question about one other disease most likely meant that disease.
  const order = mentioned.includes(active) || selectable.length !== 1 ? [active, ...selectable] : [...selectable, active];
  const busy = conversationBusy ? " disabled" : "";
  let togetherButton = "";
  if (combined.length >= 2) {
    const missing = combined.filter((slug) => !summarisedDiseases.has(slug));
    const label = missing.length
      ? t("summariseThenAsk")(listNames(missing.map(diseaseLabel)))
      : t("askTogether")(listNames(combined.map(diseaseLabel)));
    togetherButton = `
    <button type="button" class="mention-hint__ask mention-hint__together${togetherFirst ? " is-primary" : ""}" data-mention-together="${escapeHtml(combined.join(","))}"${busy}>${escapeHtml(label)}</button>`;
  }
  const singleButtons = order.map((slug, index) => `
    <button type="button" class="mention-hint__ask${index === 0 && !togetherFirst ? " is-primary" : ""}" data-mention-disease="${escapeHtml(slug)}"${busy}>${escapeHtml(t("askWithDisease")(diseaseLabel(slug)))}</button>`).join("");
  const buttons = togetherFirst ? togetherButton + singleButtons : singleButtons + togetherButton;
  hint.innerHTML = `
    <span class="material-symbols-outlined mention-hint__icon" aria-hidden="true">info</span>
    <div class="mention-hint__body">
      <p>${escapeHtml(message)}</p>
      ${unavailable.length ? `<p class="mention-hint__muted">${escapeHtml(t("mentionUnavailable")(listNames(unavailable.map(diseaseLabel))))}</p>` : ""}
      <div class="mention-hint__actions">${buttons}</div>
    </div>
    <button type="button" class="mention-hint__close" aria-label="${escapeHtml(t("dismissHint"))}" title="${escapeHtml(t("dismissHint"))}">
      <span class="material-symbols-outlined" aria-hidden="true">close</span>
    </button>`;
  hint.hidden = false;
}

// True when the question should wait for the hint instead of being sent.
// Sending the same question again (Enter or the send button) asks it with
// the selected disease.
function holdForMentionHint(question, disease) {
  if (pendingMention && pendingMention.question === question && pendingMention.disease === disease) return false;
  if (!diseasesMentioned(question, disease).some((slug) => slug !== disease)) return false;
  pendingMention = { question, disease };
  renderMentionHint();
  return true;
}

// The individual's diseases a question names, selected disease first when it
// is named; at most three (the server's limit).
// The named diseases, selected first when named. A question naming just one
// other disease usually relates it to what is on screen ("How do these
// results compare with pancreatic cancer?"), so the selected disease joins it.
function mentionedCombination(question, active) {
  const named = diseasesMentioned(question, active).filter(mentionedDiseaseSelectable);
  const others = named.filter((slug) => slug !== active);
  if (named.includes(active)) return [active, ...others].slice(0, 3);
  if (others.length >= 2) return others.slice(0, 3);
  if (others.length === 1 && mentionedDiseaseSelectable(active)) return [active, others[0]];
  return [];
}

// Wording that relates diseases; makes "ask together" the main choice.
const COMPARISON_WORDING = /\b(?:compar\w*|relat\w*|link\w*|connect\w*|share[sd]?|sharing|common|overlap\w*|similar\w*|differ\w*|both|together|versus|vs)\b|비교|관련|연관|공통|겹치|차이|함께|둘\s*다/i;

// Summarise any named disease that has none yet (in order), then ask with the
// first disease selected and the others combined.
async function askTogetherFromMentionHint(slugs) {
  const question = pendingMention?.question;
  if (!question || conversationBusy || slugs.length < 2) return;
  for (const slug of slugs) {
    if (summarisedDiseases.has(slug)) continue;
    if (!(await selectDiseaseFromThread(slug))) return;
    await generateSummary();
    if (!summarisedDiseases.has(slug)) return; // the summary failed; its error is in the thread
  }
  if (!(await selectDiseaseFromThread(slugs[0]))) return;
  $("user-input").value = question;
  await sendFollowup({ confirmed: true, alsoDiseases: slugs.slice(1) });
}

async function askFromMentionHint(slug) {
  const question = pendingMention?.question;
  if (!question || conversationBusy) return;
  if (slug !== getActiveDiseaseSlug() && !(await selectDiseaseFromThread(slug))) return;
  $("user-input").value = question;
  await sendFollowup({ confirmed: true });
}

// ----------------------------
// One conversation per individual
// ----------------------------
// Each (cohort, individual) keeps one conversation that continues when the
// selected disease changes. Every message is tagged with its disease, and a
// divider marks where the selected disease changed. Answers still use one
// disease's context: the one selected when the question was asked.
// Changing the individual moves the chat's DOM nodes aside, so coming back is
// instant. Across page loads, only the session id is kept in sessionStorage;
// messages and references are fetched back from the server, so no private
// K-PREDICT results are written to browser storage.

function conversationKey(pid = currentIndividualId) {
  return `${getActiveCohortSlug()}|${pid || ""}`;
}

function readStoredConversations() {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(CONVERSATION_STORE_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_error) {
    return {};
  }
}

function writeStoredConversations(entries) {
  // Keep only the most recently saved entries; insertion order is save order.
  const keys = Object.keys(entries);
  const trimmed = Object.fromEntries(
    keys.slice(-STORED_CONVERSATION_LIMIT).map((key) => [key, entries[key]]),
  );
  try {
    window.sessionStorage.setItem(CONVERSATION_STORE_KEY, JSON.stringify(trimmed));
  } catch (_error) {
    // Restoring after a reload is a convenience; the page works without it.
  }
}

function rememberConversationSession(pid = currentIndividualId) {
  if (!pid || !activeSessionId) return;
  const entries = readStoredConversations();
  const key = conversationKey(pid);
  delete entries[key];
  entries[key] = { sessionId: activeSessionId };
  writeStoredConversations(entries);
}

function forgetConversationSession(key) {
  const entries = readStoredConversations();
  if (!(key in entries)) return;
  delete entries[key];
  writeStoredConversations(entries);
}

function stashCurrentConversation(pid = currentIndividualId) {
  const chat = $("chat");
  if (!pid || !chat || !hasConversationHistory()) return;
  removeTrailingDividers();
  stashedConversations.set(conversationKey(pid), {
    nodes: Array.from(chat.childNodes),
    sessionId: activeSessionId,
    summaryIndividualId: activeSummaryIndividualId,
    references: currentReferences,
    summarised: new Set(summarisedDiseases),
  });
  rememberConversationSession(pid);
}

function applyRestoredConversationState(pid, sessionId, references, summarised) {
  activeSessionId = sessionId || null;
  activeSummaryIndividualId = sessionId ? pid : null;
  currentReferences = Array.isArray(references) ? references : [];
  summarisedDiseases = new Set(summarised || []);
  renderReferencesList(currentReferences);
  updateExportButtons();
}

function diseaseLabel(slug) {
  if (!slug) return "";
  if (currentLanguage === "ko" && DISEASE_NAMES_KO[slug]) return DISEASE_NAMES_KO[slug];
  return diseaseRegistry[slug]?.display_name || slug;
}

function diseaseChipHtml(slug) {
  if (!slug) return "";
  return `<button type="button" class="msg-disease-chip" data-disease="${escapeHtml(slug)}" title="${escapeHtml(t("showDiseaseEvidence"))}">${escapeHtml(diseaseLabel(slug))}</button>`;
}

// Diseases the individual has a model for (from the workspace's disease list).
function selectableDiseaseSlugs() {
  if (typeof workspaceState === "undefined" || typeof isDiseaseSelectable !== "function") return [];
  return workspaceState.diseases.filter(isDiseaseSelectable).map((item) => item.slug);
}

// A divider marks where the selected disease changes in the thread. The one
// at the end of the thread (the current disease) offers a summary when the
// disease has none yet; dividers between restored messages are plain.
function buildDiseaseDivider(slug, { offerSummary = true } = {}) {
  const divider = document.createElement("div");
  divider.className = "chat-divider";
  divider.dataset.disease = slug;
  const label = document.createElement("span");
  label.className = "chat-divider__label";
  label.textContent = diseaseLabel(slug);
  divider.appendChild(label);
  if (offerSummary && !summarisedDiseases.has(slug)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chat-divider__summarise";
    button.dataset.disease = slug;
    button.textContent = t("summariseDisease")(diseaseLabel(slug));
    button.disabled = conversationBusy;
    divider.appendChild(button);
  }
  return divider;
}

function lastThreadDisease() {
  const rows = $("chat")?.querySelectorAll(".msg-row[data-disease]");
  return rows?.length ? rows[rows.length - 1].dataset.disease : null;
}

function removeTrailingDividers() {
  const chat = $("chat");
  while (chat?.lastElementChild?.classList.contains("chat-divider")) {
    chat.lastElementChild.remove();
  }
}

// Called whenever the selected disease or the thread changes. The end of the
// thread shows the current disease when the last message belongs to another
// one, and offers its summary while it has none: this is the only place to
// start a summary, so it also appears in an empty conversation. Keeps the
// input's context hint in step.
function syncThreadDisease() {
  const chat = $("chat");
  syncChatInputContext();
  syncNewConversationButton();
  announceDashboardEvent("summaries-changed");
  // A summary or answer in progress owns the end of the thread; the offer is
  // re-synced when it finishes (setConversationBusy(false)).
  if (!chat || conversationBusy) return;
  removeTrailingDividers();
  // Only the end of the thread offers a summary (e.g. after a failed attempt).
  chat.querySelectorAll(".chat-divider__summarise").forEach((button) => button.remove());
  if (!currentIndividualId) return;
  const slug = getActiveDiseaseSlug();
  const diseaseChanged = hasConversationHistory() && lastThreadDisease() !== slug;
  const offerSummary = !summarisedDiseases.has(slug) && summaryAvailable(slug);
  if (!diseaseChanged && !offerSummary) return;
  chat.appendChild(buildDiseaseDivider(slug));
  chat.scrollTop = chat.scrollHeight;
}

// Before the workspace has loaded the individual's diseases, the selected
// disease is assumed to be summarisable, as the former header button did.
function summaryAvailable(slug) {
  if (typeof workspaceState === "undefined" || !workspaceState.diseases?.length) return true;
  return selectableDiseaseSlugs().includes(slug);
}

// Frozen strip above the thread: one button per disease the individual has a
// model for, a tick once summarised. A ticked disease's button selects it and
// scrolls to its summary; any other only selects the disease, so summarising
// stays a separate click on the thread's "Summarise" button. With a single
// disease there is nothing to switch between, so the strip is hidden.
function renderDiseaseStrip() {
  const strip = $("chat-disease-strip");
  if (!strip) return;
  const slugs = currentIndividualId ? selectableDiseaseSlugs() : [];
  strip.hidden = slugs.length < 2;
  if (strip.hidden) {
    strip.innerHTML = "";
    return;
  }
  strip.setAttribute("aria-label", t("diseaseStripLabel"));
  const active = getActiveDiseaseSlug();
  strip.innerHTML = slugs.map((slug) => {
    const done = summarisedDiseases.has(slug);
    const label = diseaseLabel(slug);
    const title = done ? t("diseaseStripGoToSummary")(label) : t("diseaseStripSelect")(label);
    const classes = ["chat-disease-strip__chip", done ? "is-done" : "", slug === active ? "is-active" : ""].filter(Boolean).join(" ");
    const tick = done ? `<span class="material-symbols-outlined" aria-hidden="true">check</span>` : "";
    return `<button type="button" class="${classes}" data-strip-disease="${escapeHtml(slug)}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}" aria-current="${slug === active ? "true" : "false"}"${conversationBusy ? " disabled" : ""}>${tick}<span>${escapeHtml(label)}</span></button>`;
  }).join("");
}

async function openStripDisease(slug) {
  if (!slug || conversationBusy) return;
  if (!(await selectDiseaseFromThread(slug))) return;
  if (!summarisedDiseases.has(slug)) return;
  const row = $("chat")?.querySelector(`.msg-row[data-kind="summary"][data-disease="${CSS.escape(slug)}"]`);
  row?.scrollIntoView({ block: "start", behavior: "smooth" });
}

function markDiseaseSummarised(slug) {
  summarisedDiseases.add(slug);
  document.querySelectorAll(".chat-divider__summarise").forEach((button) => {
    if (button.dataset.disease === slug) button.remove();
  });
  announceDashboardEvent("summaries-changed");
  updateExportButtons();
}

function syncChatInputContext() {
  const input = $("user-input");
  if (!input) return;
  input.placeholder = currentIndividualId
    ? t("askAboutDisease")(diseaseLabel(getActiveDiseaseSlug()))
    : t("followupPlaceholder");
}

function syncNewConversationButton() {
  const button = $("new-conversation-btn");
  if (!button) return;
  button.hidden = !hasConversationHistory();
  button.disabled = conversationBusy;
  button.title = t("newConversation");
  button.setAttribute("aria-label", t("newConversation"));
}

// Language changes relabel the disease names already in the thread.
function syncThreadLabels() {
  document.querySelectorAll("#chat .msg-disease-chip").forEach((chip) => {
    chip.textContent = diseaseLabel(chip.dataset.disease);
    chip.title = t("showDiseaseEvidence");
  });
  document.querySelectorAll("#chat .chat-divider").forEach((divider) => {
    const label = divider.querySelector(".chat-divider__label");
    if (label) label.textContent = diseaseLabel(divider.dataset.disease);
    const button = divider.querySelector(".chat-divider__summarise");
    if (button) button.textContent = t("summariseDisease")(diseaseLabel(divider.dataset.disease));
  });
  syncChatInputContext();
  syncNewConversationButton();
  announceDashboardEvent("summaries-changed");
  if (currentReferences.length) renderReferencesList(currentReferences);
}

// Select a disease from the thread (answer chip, divider, PDF link) exactly
// as the disease list would, so the evidence column follows.
async function selectDiseaseFromThread(slug) {
  if (!slug || conversationBusy) return false;
  if (slug === getActiveDiseaseSlug()) return true;
  const row = document.querySelector(`button.ws-disease[data-disease="${CSS.escape(slug)}"]`);
  if (row?.disabled) return false;
  await switchDisease(slug);
  if (typeof renderWorkspace === "function") renderWorkspace();
  return getActiveDiseaseSlug() === slug;
}

function startNewConversation() {
  if (conversationBusy || !hasConversationHistory()) return;
  if (!window.confirm(t("newConversationConfirm"))) return;
  forgetConversationSession(conversationKey());
  stashedConversations.delete(conversationKey());
  resetConversationState();
  summarisedDiseases = new Set();
  setStatus($("chat-status"), "");
  syncThreadDisease();
}

async function restoreConversation(pid = currentIndividualId) {
  if (!pid) return false;
  const key = conversationKey(pid);
  const chat = $("chat");

  const stashed = stashedConversations.get(key);
  if (stashed && chat) {
    stashedConversations.delete(key);
    chat.replaceChildren(...stashed.nodes);
    applyRestoredConversationState(pid, stashed.sessionId, stashed.references, stashed.summarised);
    syncThreadDisease();
    chat.scrollTop = chat.scrollHeight;
    return true;
  }

  const stored = readStoredConversations()[key];
  if (!stored?.sessionId) return false;
  const params = new URLSearchParams({
    individual_id: pid,
    cohort: getActiveCohortSlug(),
  });
  let data;
  try {
    const res = await fetch(`/api/session/${encodeURIComponent(stored.sessionId)}/conversation?${params.toString()}`);
    if (res.status === 404) {
      forgetConversationSession(key);
      if (key === conversationKey()) setStatus($("chat-status"), t("conversationExpired"));
      return false;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (error) {
    console.warn("Conversation restore failed:", error);
    return false;
  }
  // The user may have changed individual while this loaded, or started a
  // new summary.
  if (key !== conversationKey() || hasConversationHistory() || conversationBusy) return false;
  const messages = Array.isArray(data.messages) ? data.messages : [];
  if (!messages.length) return false;

  summarisedDiseases = new Set(data.summarised_diseases || []);
  let previousDisease = null;
  for (const message of messages) {
    if (previousDisease && message.disease && message.disease !== previousDisease) {
      chat.appendChild(buildDiseaseDivider(message.disease, { offerSummary: false }));
    }
    previousDisease = message.disease || previousDisease;
    if (message.role === "user") {
      addMessage("user", message.content, { disease: message.disease, diseases: message.diseases });
    } else {
      addMessage("bot", message.content, {
        disease: message.disease,
        diseases: message.diseases,
        kind: message.type === "summary" ? "summary" : undefined,
        modelName: message.model || data.generation_model || activeModelName,
      });
    }
  }
  applyRestoredConversationState(pid, stored.sessionId, data.references, data.summarised_diseases);
  syncThreadDisease();
  setStatus($("chat-status"), t("conversationRestored"));
  return true;
}

function setConversationBusy(isBusy) {
  conversationBusy = isBusy;
  document.querySelectorAll(".chat-divider__summarise, .mention-hint__ask, .chat-disease-strip__chip").forEach((button) => {
    button.disabled = isBusy;
  });
  if (!isBusy) syncThreadDisease();
  syncNewConversationButton();
  announceDashboardEvent("busy-changed");
}

// The thread continues; only the evidence column changes.
async function switchDisease(slug) {
  const pid = currentIndividualId;
  if (!pid || !slug || slug === getActiveDiseaseSlug()) return;
  if (conversationBusy) return;
  const plotsWereShown = Boolean(currentDensityData || currentManhattanData);
  setStatus($("chat-status"), "");
  hideMentionHint();
  resetEvidenceForDiseaseChange();
  currentDiseaseSlug = slug;
  commitIndividualSelection(pid);
  syncThreadDisease();
  updateExportButtons();
  await loadIndividualEvidence(pid);
  if (plotsWereShown && pid === currentIndividualId) ensureVisualizationsForIndividual(pid);
}

function getReferenceIdentity(ref) {
  if (ref?.paperId) return `paper:${ref.paperId}`;
  if (ref?.url) return `url:${ref.url}`;
  return `meta:${ref?.title || ""}|${ref?.gene || ""}|${ref?.source || ""}`;
}

function mergeReferences(existingRefs, incomingRefs) {
  const merged = Array.isArray(existingRefs) ? [...existingRefs] : [];
  const seen = new Set(merged.map(getReferenceIdentity));

  for (const ref of Array.isArray(incomingRefs) ? incomingRefs : []) {
    const key = getReferenceIdentity(ref);
    if (seen.has(key)) continue;
    merged.push(ref);
    seen.add(key);
  }

  return merged.sort((a, b) => Number(a?.n || 0) - Number(b?.n || 0));
}

function highlightReferenceByNumber(refNumber) {
  const refsBody = $("refs-body");
  if (!refsBody || !refNumber) return;

  document.querySelectorAll(".ref-item").forEach((el) => {
    el.classList.remove("active");
  });

  const target = refsBody.querySelector(`.ref-item[data-ref-number="${refNumber}"]`);
  if (!target) return;

  target.classList.add("active");
  target.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function injectCitationLinks(containerEl) {
  if (!containerEl) return;

  const walker = document.createTreeWalker(containerEl, NodeFilter.SHOW_TEXT);
  const textNodes = [];

  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parentTag = node.parentElement?.tagName;
    if (!node.nodeValue || !/\[\d+\]/.test(node.nodeValue)) continue;
    if (parentTag === "A" || parentTag === "BUTTON" || parentTag === "CODE" || parentTag === "PRE") continue;
    textNodes.push(node);
  }

  textNodes.forEach((node) => {
    const text = node.nodeValue || "";
    const parts = text.split(/(\[\d+\])/g);
    if (parts.length <= 1) return;

    const fragment = document.createDocumentFragment();
    for (const part of parts) {
      const match = part.match(/^\[(\d+)\]$/);
      if (!match) {
        fragment.appendChild(document.createTextNode(part));
        continue;
      }

      const citation = document.createElement("a");
      citation.href = "#";
      citation.className = "chat-ref-link";
      citation.dataset.refNumber = match[1];
      citation.textContent = part;
      fragment.appendChild(citation);
    }

    node.parentNode?.replaceChild(fragment, node);
  });
}

function injectPdfDownloadLinks(containerEl, disease = "") {
  if (!containerEl) return;

  const phrases = [
    "downloadable PDF report",
    "다운로드 가능한 PDF 보고서",
    "상세 PDF 보고서",
  ];
  const pattern = new RegExp(`(${phrases.map((phrase) => phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  const walker = document.createTreeWalker(containerEl, NodeFilter.SHOW_TEXT);
  const textNodes = [];

  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parentTag = node.parentElement?.tagName;
    if (!node.nodeValue || !pattern.test(node.nodeValue)) continue;
    pattern.lastIndex = 0;
    if (parentTag === "A" || parentTag === "BUTTON" || parentTag === "CODE" || parentTag === "PRE") continue;
    textNodes.push(node);
  }

  textNodes.forEach((node) => {
    const text = node.nodeValue || "";
    if (!pattern.test(text)) return;
    pattern.lastIndex = 0;

    const fragment = document.createDocumentFragment();
    let lastIndex = 0;

    text.replace(pattern, (match, _group, offset) => {
      if (offset > lastIndex) {
        fragment.appendChild(document.createTextNode(text.slice(lastIndex, offset)));
      }
      const link = document.createElement("a");
      link.href = "#";
      link.className = "chat-pdf-link";
      link.dataset.action = "download-pdf-report";
      if (disease) link.dataset.disease = disease;
      link.textContent = match;
      fragment.appendChild(link);
      lastIndex = offset + match.length;
      return match;
    });

    if (lastIndex < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
    }

    node.parentNode?.replaceChild(fragment, node);
  });
}

function injectOpenTargetsCitations(containerEl) {
  if (!containerEl) return;

  const walker = document.createTreeWalker(containerEl, NodeFilter.SHOW_TEXT);
  const textNodes = [];

  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parentTag = node.parentElement?.tagName;
    if (!node.nodeValue || !/\[OT:\s*[^\]]+\]/.test(node.nodeValue)) continue;
    if (parentTag === "A" || parentTag === "BUTTON" || parentTag === "CODE" || parentTag === "PRE") continue;
    textNodes.push(node);
  }

  textNodes.forEach((node) => {
    const text = node.nodeValue || "";
    const parts = text.split(/(\[OT:\s*[^\]]+\])/g);
    if (parts.length <= 1) return;

    const fragment = document.createDocumentFragment();
    for (const part of parts) {
      const match = part.match(/^\[OT:\s*[^\]]+\]$/);
      if (!match) {
        fragment.appendChild(document.createTextNode(part));
        continue;
      }

      const citation = document.createElement("span");
      citation.className = "ot-ref";
      citation.textContent = part;
      fragment.appendChild(citation);
    }

    node.parentNode?.replaceChild(fragment, node);
  });
}

function renderMath(containerEl) {
  if (!containerEl || typeof window.renderMathInElement !== "function") return;
  try {
    window.renderMathInElement(containerEl, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "\\[", right: "\\]", display: true },
        { left: "$", right: "$", display: false },
        { left: "\\(", right: "\\)", display: false },
      ],
      throwOnError: false,
      strict: "ignore",
      ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
    });
  } catch (_) {
    // Leave the original text visible if KaTeX cannot render it.
  }
}

function normalizeLatexExpression(expression) {
  return String(expression || "")
    // Markdown-style escaping is invalid for subscripts inside LaTeX math.
    .replace(/\\_/g, "_")
    // Some models substitute Markdown emphasis markers for intended named
    // subscripts, e.g. CS*{\mathrm{gene},j}.
    .replace(/\\?\*\{\\mathrm\{([^{}]+)\}([^{}]*)\}/g, "_{\\mathrm{$1}$2}")
    // Canonicalize flattened forms that remain readable to a person but do not
    // carry mathematical structure for KaTeX.
    .replace(/\bCS\s*SNP\s*,\s*i\b/gi, "CS_{\\mathrm{SNP},i}")
    .replace(/\bCS\s*gene\s*,\s*j\b/gi, "CS_{\\mathrm{gene},j}")
    .replace(/\bA\s*gene\s*,\s*j\b/gi, "A_{\\mathrm{gene},j}")
    .replace(/\bG\s*0\s*,\s*i\b/g, "G_{0,i}")
    .replace(/\bG\s*i\b/g, "G_i")
    .replace(/\bp\s*i\b/g, "p_i")
    .replace(/β\s*std\s*,\s*i/g, "\\beta_{\\mathrm{std},i}")
    .replace(/∑\s*i\s*∈\s*j/g, "\\sum_{i \\in j}")
    .replace(/β/g, "\\beta")
    .replace(/∑/g, "\\sum ")
    .replace(/∈/g, "\\in ")
    .replace(/⋅/g, "\\cdot ")
    .replace(/−/g, "-")
    .replace(/mean⁡?\s*population\s*\(/gi, "\\operatorname{mean}_{\\mathrm{population}}(");
}

function normalizeDelimitedMath(text) {
  return String(text || "").replace(
    /\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)|\$([^\n$]+?)\$/g,
    (match, displayDollar, displayBracket, inlineParen, inlineDollar) => {
      if (displayDollar !== undefined) {
        return `$$${normalizeLatexExpression(displayDollar)}$$`;
      }
      if (displayBracket !== undefined) {
        return `\\[${normalizeLatexExpression(displayBracket)}\\]`;
      }
      if (inlineParen !== undefined) {
        return `\\(${normalizeLatexExpression(inlineParen)}\\)`;
      }
      if (inlineDollar !== undefined) {
        return `$${normalizeLatexExpression(inlineDollar)}$`;
      }
      return match;
    },
  );
}

// Chatbot answers are model output, and the model's input includes third-party
// text (e.g. paper abstracts), so the Markdown-rendered HTML is sanitised with
// an allowlist before it reaches the page. The allowlist keeps Markdown output
// and the portal's own summary tables; scripts, event handlers, images, styles
// and non-http(s) links are removed. Images are excluded because an image URL
// would be fetched automatically and could carry data out of the page.
const ANSWER_SANITIZE_CONFIG = {
  ALLOWED_TAGS: [
    "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6",
    "strong", "em", "b", "i", "del", "sup", "sub", "code", "pre", "blockquote",
    "ul", "ol", "li", "table", "thead", "tbody", "tfoot", "tr", "th", "td",
    "span", "div", "a",
  ],
  ALLOWED_ATTR: ["class", "colspan", "rowspan", "align", "start", "href", "title"],
  // Same shape as DOMPurify's default: values without a URL scheme (e.g.
  // colspan="2", relative links) pass; of the schemes, only http(s) and mailto.
  // DOMPurify also checks some non-link attribute values against this pattern.
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
};
let answerSanitizerConfigured = false;

function sanitizeAnswerHtml(html) {
  const purifier = window.DOMPurify;
  if (!answerSanitizerConfigured) {
    // Links in answers open in a new tab without sending the page address
    // (which can contain a pseudonymous individual ID) as a referrer.
    purifier.addHook("afterSanitizeAttributes", (node) => {
      if (node.tagName === "A" && node.hasAttribute("href")) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
    });
    answerSanitizerConfigured = true;
  }
  return purifier.sanitize(html, ANSWER_SANITIZE_CONFIG);
}

function renderMarkdownWithProtectedMath(text) {
  const mathExpressions = [];
  const protectedText = String(text || "").replace(
    /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^\n$]+?\$/g,
    (expression) => {
      const token = `XPRSMATHTOKEN${mathExpressions.length}END`;
      mathExpressions.push(expression);
      return token;
    },
  );
  // Without both libraries, fall back to plain escaped text (fail closed).
  const rendered = window.marked && window.DOMPurify
    ? sanitizeAnswerHtml(window.marked.parse(protectedText))
    : escapeHtml(protectedText).replace(/\n/g, "<br>");
  return rendered.replace(/XPRSMATHTOKEN(\d+)END/g, (_match, index) => {
    return escapeHtml(mathExpressions[Number(index)] || "");
  });
}

function normalizeMathMarkup(text) {
  let normalized = String(text || "");

  // Repair common XPRS symbols emitted with Markdown-style escaped underscores.
  // In LaTeX, `\_` means a literal underscore; named subscripts need braces and
  // roman text instead. This also repairs previously saved chat answers.
  normalized = normalized
    .replace(/\bCS\\?_\{gene\\?_j\}/gi, "CS_{\\mathrm{gene},j}")
    .replace(/\bCS\\?_\{gene\}/gi, "CS_{\\mathrm{gene}}")
    .replace(/\bA\\?_\{gene\\?_j\}/gi, "A_{\\mathrm{gene},j}")
    .replace(/\bA\\?_\{gene\}/gi, "A_{\\mathrm{gene}}")
    .replace(/\bCS\\?_\{SNP\\?_i\}/gi, "CS_{\\mathrm{SNP},i}")
    .replace(/\bCS\\?_\{SNP\}/gi, "CS_{\\mathrm{SNP}}");

  // Repair malformed inline-math delimiters that sometimes come back as
  // escaped opening/closing dollars, e.g. "\$M$" or "\$G_{i}\$".
  normalized = normalized.replace(/\\\$(.+?)\\\$/gs, (_match, expr) => {
    const trimmed = String(expr || "").trim();
    return trimmed ? `$${trimmed}$` : _match;
  });
  normalized = normalized.replace(/\\\$(.+?)\$/gs, (_match, expr) => {
    const trimmed = String(expr || "").trim();
    return trimmed ? `$${trimmed}$` : _match;
  });
  normalized = normalized.replace(/\$(.+?)\\\$/gs, (_match, expr) => {
    const trimmed = String(expr || "").trim();
    return trimmed ? `$${trimmed}$` : _match;
  });

  // Convert bracketed pseudo-display math like:
  // [ \text{mean}(...) ]
  // into proper KaTeX display delimiters, while avoiding citations like [1].
  normalized = normalized.replace(/\[\s*([^\[\]]*(?:\\[A-Za-z]+|[_^])[^\[\]]*)\s*\]/gs, (_, expr) => {
    const trimmed = String(expr || "").trim();
    if (!trimmed) return _;
    if (/^\d+(?:\s*,\s*\d+)*$/.test(trimmed)) return _;
    if (/^OT:\s*/.test(trimmed)) return _;
    return `\n\n$$${trimmed}$$\n\n`;
  });

  // If the model emits a standalone LaTeX-looking equation line without delimiters,
  // wrap it so KaTeX can render it.
  normalized = normalized.replace(
    /(^|\n)([ \t]*)([A-Za-z\\][^\n]*?(?:\\[A-Za-z]+|[_^]|\\cdot|=)[^\n]*)(?=\n|$)/g,
    (match, prefix, indent, line) => {
      const trimmed = String(line || "").trim();
      if (!trimmed) return match;
      if (trimmed.startsWith("$")) return match;
      // A prose sentence containing valid inline math must remain prose. Wrapping
      // it creates nested dollar delimiters that no TeX renderer can parse.
      if (trimmed.includes("$") || trimmed.includes("\\(") || trimmed.includes("\\[")) return match;
      if (trimmed.startsWith("- ") || trimmed.startsWith("* ") || /^\d+\.\s/.test(trimmed)) return match;
      if (!(/[=_^\\]/.test(trimmed))) return match;
      if (!(/[A-Za-z]/.test(trimmed))) return match;
      return `${prefix}${indent}$$${trimmed}$$`;
    }
  );

  return normalizeDelimitedMath(normalized);
}

function addMessage(role, text, options = {}) {
  const chat = $("chat");

  // Remove welcome block on first message
  const welcome = chat?.querySelector?.(".welcome");
  if (welcome) welcome.remove();

  const row = document.createElement("div");
  row.className = `msg-row ${role === "user" ? "user-row" : "bot-row"}`;
  if (options.disease) row.dataset.disease = options.disease;
  if (options.kind) row.dataset.kind = options.kind;

  const bubble = document.createElement("div");
  bubble.className = `msg-bubble ${role}`;

  if (role === "bot") {
    const modelName = String(options.modelName || activeModelName || "").trim();
    const shouldShowModel = options.showModel !== false && modelName && modelName.toLowerCase() !== "ai";
    // The conversation belongs to one individual; each answer names the
    // disease whose context it used.
    // An answer to a question that combined diseases names all of them.
    const chipSlugs = options.diseases?.length ? options.diseases : (options.disease ? [options.disease] : []);
    const individualLabel = chipSlugs.length
      ? `<div class="msg-disease-row">${chipSlugs.map(diseaseChipHtml).join("")}</div>`
      : "";
    const modelLabel = !shouldShowModel
      ? ""
      : `<div class="msg-model-label">Generated with ${escapeHtml(modelName)}</div>`;
    const normalizedText = normalizeMathMarkup(text || "");
    const rendered = renderMarkdownWithProtectedMath(normalizedText);
    bubble.innerHTML = `${individualLabel}${rendered}${modelLabel}`;
    renderMath(bubble);
    injectOpenTargetsCitations(bubble);
    injectCitationLinks(bubble);
    injectPdfDownloadLinks(bubble, options.disease);
    injectPaperIds(bubble);
  } else {
    bubble.innerHTML = escapeHtml(text || "");
  }

  row.appendChild(bubble);
  chat.appendChild(row);
  chat.scrollTop = chat.scrollHeight;
  syncNewConversationButton();
}

function appendLoadingBubbleLog(message) {
  if (!activeLoadingLogEl || !message) return;
  stopLoadingEllipsisAnimation();
  const line = document.createElement("div");
  line.className = "backend-log-line";
  line.textContent = message;
  activeLoadingLogEl.appendChild(line);
  activeLoadingLogEl.scrollTop = activeLoadingLogEl.scrollHeight;
  if (shouldAnimateBackendLogLine(message)) {
    activeLoadingAnimatedLineEl = line;
    startLoadingEllipsisAnimation();
  }
}

function shouldAnimateBackendLogLine(message) {
  return !/:\s*\d+(?:\.\d+)?(?:ms|s)\b/.test(message || "");
}

function startLoadingEllipsisAnimation() {
  if (!activeLoadingAnimatedLineEl) return;
  activeLoadingAnimatedBaseText = activeLoadingAnimatedLineEl.textContent || "";
  let dots = 0;
  activeLoadingAnimationTimer = window.setInterval(() => {
    if (!activeLoadingAnimatedLineEl) return;
    dots = (dots + 1) % 4;
    activeLoadingAnimatedLineEl.textContent = `${activeLoadingAnimatedBaseText}${".".repeat(dots)}`;
  }, 1000);
}

function stopLoadingEllipsisAnimation() {
  if (activeLoadingAnimationTimer) {
    clearInterval(activeLoadingAnimationTimer);
    activeLoadingAnimationTimer = null;
  }
  if (activeLoadingAnimatedLineEl) {
    activeLoadingAnimatedLineEl.textContent = activeLoadingAnimatedBaseText;
  }
  activeLoadingAnimatedLineEl = null;
  activeLoadingAnimatedBaseText = "";
}

function captureLoadingBubbleLogHtml() {
  return activeLoadingLogEl ? activeLoadingLogEl.innerHTML : "";
}

function buildBackendLogBoxHtml(logHtml, collapsed = true) {
  if (!logHtml || !logHtml.trim()) return "";
  const expanded = !collapsed;
  const arrow = expanded ? "▼" : "▶";
  return `
    <button type="button" class="backend-log-toggle" aria-expanded="${expanded ? "true" : "false"}">
      <span class="backend-log-toggle__arrow" aria-hidden="true">${arrow}</span>
      <span>Backend Processes</span>
    </button>
    <div class="backend-log-box__body${collapsed ? " is-collapsed" : ""}">${logHtml}</div>
  `;
}

function appendBackendLogBox(logHtml) {
  if (!logHtml || !logHtml.trim()) return;
  const chat = $("chat");
  if (!chat) return;

  const row = document.createElement("div");
  row.className = "msg-row bot-row";

  const bubble = document.createElement("div");
  bubble.className = "msg-bubble bot backend-log-bubble";
  bubble.innerHTML = buildBackendLogBoxHtml(logHtml, true);
  const toggle = bubble.querySelector(".backend-log-toggle");
  const body = bubble.querySelector(".backend-log-box__body");
  toggle?.addEventListener("click", () => {
    const collapsed = body?.classList.toggle("is-collapsed");
    toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
    const arrow = toggle.querySelector(".backend-log-toggle__arrow");
    if (arrow) arrow.textContent = collapsed ? "▶" : "▼";
  });

  row.appendChild(bubble);
  chat.appendChild(row);
  chat.scrollTop = chat.scrollHeight;
}

function showLoadingBubble() {
  const chat = $("chat");
  if (!chat) return;
  const welcome = chat.querySelector(".welcome");
  if (welcome) welcome.remove();
  removeLoadingBubble();

  const row = document.createElement("div");
  row.className = "msg-row bot-row";
  row.id = "summary-loading-row";

  const bubble = document.createElement("div");
  bubble.className = "msg-bubble bot backend-log-bubble backend-log-bubble--live";
  bubble.innerHTML = `
    <div class="backend-log-live__body"></div>
  `;

  row.appendChild(bubble);
  chat.appendChild(row);
  chat.scrollTop = chat.scrollHeight;
  activeLoadingBubble = row;
  activeLoadingLogEl = bubble.querySelector(".backend-log-live__body");
}

function removeLoadingBubble() {
  stopLoadingEllipsisAnimation();
  if (activeLoadingBubble?.parentNode) {
    activeLoadingBubble.parentNode.removeChild(activeLoadingBubble);
  }
  activeLoadingBubble = null;
  activeLoadingLogEl = null;
}

function bustCache(url) {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}t=${Date.now()}`;
}

async function postJSON(url, payload, { headers = {} } = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`${res.status} ${res.statusText}: ${txt}`);
  }
  return res.json();
}

const TASK_START_RETRY_DELAYS_MS = [0, 600, 1600];
const TASK_RECOVERY_TIMEOUT_MS = 5 * 60 * 1000;

function createTaskRequestId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `task-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function startTaskWithRecovery(startUrl, payload, onProgress) {
  const requestId = createTaskRequestId();
  let lastError = null;
  for (let attempt = 0; attempt < TASK_START_RETRY_DELAYS_MS.length; attempt += 1) {
    const delay = TASK_START_RETRY_DELAYS_MS[attempt];
    if (delay) await wait(delay);
    try {
      return await postJSON(startUrl, payload, {
        headers: { "X-XPRS-Request-ID": requestId },
      });
    } catch (error) {
      lastError = error;
      // HTTP errors are deterministic; retry only browser/network failures.
      if (!(error instanceof TypeError)) throw error;
      if (attempt + 1 < TASK_START_RETRY_DELAYS_MS.length && onProgress) {
        onProgress("Connection interrupted while starting the task; retrying automatically");
      }
    }
  }
  throw new Error(
    `Could not reach the server after automatic retries${lastError?.message ? `: ${lastError.message}` : "."}`,
  );
}

function updateExportButtons() {
  const enabled = Boolean(activeSessionId && activeSummaryIndividualId) && !pdfDownloadInProgress;
  const menuBtn = $("export-menu-btn");
  if (menuBtn) {
    menuBtn.disabled = !enabled;
    if (!enabled) {
      closeExportMenu();
    }
  }
  ["download-chat-md-btn", "download-chat-json-btn"].forEach((id) => {
    const btn = $(id);
    if (btn) btn.disabled = !enabled;
  });
  // The PDF report covers the selected disease, which needs its own summary.
  const pdfBtn = $("download-pdf-btn");
  if (pdfBtn) {
    const hasSummary = summarisedDiseases.has(getActiveDiseaseSlug());
    pdfBtn.disabled = !enabled || !hasSummary;
    pdfBtn.title = hasSummary ? "" : t("pdfNeedsSummary")(diseaseLabel(getActiveDiseaseSlug()));
  }
}

function openExportMenu() {
  const menu = $("export-menu");
  const btn = $("export-menu-btn");
  if (!menu || !btn || btn.disabled) return;
  menu.hidden = false;
  btn.setAttribute("aria-expanded", "true");
}

function closeExportMenu() {
  const menu = $("export-menu");
  const btn = $("export-menu-btn");
  if (!menu || !btn) return;
  menu.hidden = true;
  btn.setAttribute("aria-expanded", "false");
}

function setPageSettingsOpen(open) {
  const panel = $("page-settings");
  const btn = $("page-settings-btn");
  if (!panel || !btn) return;
  panel.hidden = !open;
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) $("generation-model-select")?.focus();
}

function toggleExportMenu() {
  const menu = $("export-menu");
  if (!menu || menu.hidden) {
    openExportMenu();
    return;
  }
  closeExportMenu();
}

async function loadModels() {
  try {
    const res = await fetch("/api/models");
    if (!res.ok) return;
    availableModels = await res.json();
    if (!selectedGenerationModel) {
      selectedGenerationModel = availableModels.default_generation || null;
    }
    populateGenerationModelSelect();
    if (rerankerEnabled === null) rerankerEnabled = availableModels.reranker_default !== false;
    syncRerankerToggle();
    // The selected option is the source of truth for requests and response labels.
    if (selectedGenerationModel) setActiveModelDisplay(selectedGenerationModel);
  } catch (e) {
    console.warn("Failed to load models:", e);
  }
}

function syncRerankerToggle() {
  const btn = $("reranker-toggle");
  if (!btn) return;
  const on = rerankerEnabled !== false;
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  btn.classList.toggle("is-off", !on);
  const title = t(on ? "rerankerTitleOn" : "rerankerTitleOff");
  btn.title = title;
  btn.setAttribute("aria-label", title);
  btn.onclick = () => {
    rerankerEnabled = !(rerankerEnabled !== false);
    syncRerankerToggle();
  };
}

function setActiveModelDisplay(modelId) {
  activeModelName = modelId;
}

function populateGenerationModelSelect() {
  const sel = $("generation-model-select");
  if (!sel || !availableModels) return;
  sel.innerHTML = "";
  (availableModels.generation || []).forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.label || m.id;
    if (m.id === selectedGenerationModel) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.onchange = () => {
    selectedGenerationModel = sel.value;
    setActiveModelDisplay(sel.value);
  };
}

function getFilenameFromResponse(response, fallback) {
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="?([^"]+)"?/i);
  return match?.[1] || fallback;
}

function triggerBlobDownload(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

async function fetchDownload(url, options = {}, fallbackFilename = "download.bin") {
  const retryDelaysMs = options.networkRetryDelaysMs || [0];
  const requestOptions = { ...options };
  delete requestOptions.networkRetryDelaysMs;
  delete requestOptions.onNetworkRetry;

  let lastError = null;
  for (let attempt = 0; attempt < retryDelaysMs.length; attempt += 1) {
    const delay = retryDelaysMs[attempt];
    if (delay) await wait(delay);
    try {
      const res = await fetch(url, requestOptions);
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`${res.status} ${res.statusText}: ${txt}`);
      }
      const blob = await res.blob();
      return {
        blob,
        filename: getFilenameFromResponse(res, fallbackFilename),
      };
    } catch (error) {
      lastError = error;
      // HTTP failures are deterministic. A TypeError instead means that the
      // request or response stream was interrupted; downloads are read-only
      // and can be retried safely.
      if (!(error instanceof TypeError) || attempt + 1 >= retryDelaysMs.length) {
        throw error;
      }
      options.onNetworkRetry?.(attempt + 1);
    }
  }
  throw lastError || new Error("Download failed");
}

async function downloadPdfReport() {
  if (!activeSessionId || !activeSummaryIndividualId) {
    setStatus($("chat-status"), t("exportUnavailable"));
    return;
  }
  if (!summarisedDiseases.has(getActiveDiseaseSlug())) {
    setStatus($("chat-status"), t("pdfNeedsSummary")(diseaseLabel(getActiveDiseaseSlug())));
    return;
  }
  if (pdfDownloadInProgress) return;

  pdfDownloadInProgress = true;
  updateExportButtons();
  setStatus($("chat-status"), t("exportPdfLoading"));
  try {
    // The figures are the workspace's density and top/bottom gene charts
    // (workspace.js); the report is still produced if they are unavailable.
    let images = { density: null, geneChart: null };
    try {
      if (typeof workspacePdfImages === "function") {
        images = await workspacePdfImages(activeSummaryIndividualId);
      }
    } catch (error) {
      console.warn("PDF report will continue without unavailable plot images:", error);
    }
    const { blob, filename } = await fetchDownload("/api/report/pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      networkRetryDelaysMs: [0, 750],
      onNetworkRetry: () => setStatus($("chat-status"), t("exportPdfRetrying")),
      body: JSON.stringify({
        session_id: activeSessionId,
        individual_id: activeSummaryIndividualId,
        disease: getActiveDiseaseSlug(),
        language: currentLanguage,
        density_image_data: images.density,
        gene_chart_image_data: images.geneChart,
      }),
    }, `xprs_report_${activeSummaryIndividualId}.pdf`);
    triggerBlobDownload(blob, filename);
  } finally {
    pdfDownloadInProgress = false;
    updateExportButtons();
    closeExportMenu();
    setStatus($("chat-status"), "");
  }
}

async function downloadChatExport(kind) {
  if (!activeSessionId || !activeSummaryIndividualId) {
    setStatus($("chat-status"), t("exportUnavailable"));
    return;
  }

  const suffix = kind === "json" ? "json" : "md";
  setStatus($("chat-status"), t("exportChatLoading"));
  try {
    const { blob, filename } = await fetchDownload(
      `/api/session/${encodeURIComponent(activeSessionId)}/chat.${suffix}`,
      {},
      `xprs_chat_${activeSummaryIndividualId}.${suffix}`
    );
    triggerBlobDownload(blob, filename);
  } finally {
    closeExportMenu();
    setStatus($("chat-status"), "");
  }
}

async function runTaskStream(startUrl, payload, { onProgress } = {}) {
  const { task_id: taskId } = await startTaskWithRecovery(startUrl, payload, onProgress);
  if (!taskId) throw new Error("Task start failed: missing task_id");

  return await new Promise((resolve, reject) => {
    const es = new EventSource(`/api/tasks/${encodeURIComponent(taskId)}/events`);
    let settled = false;
    let recoveryStarted = false;
    let recoveryTimer = null;
    const recoveryDeadline = Date.now() + TASK_RECOVERY_TIMEOUT_MS;

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (recoveryTimer !== null) window.clearTimeout(recoveryTimer);
      es.close();
      fn(value);
    };

    const pollTaskStatus = async () => {
      if (settled) return;
      try {
        const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
          cache: "no-store",
        });
        if (response.ok) {
          const state = await response.json();
          if (state.status === "complete") {
            finish(resolve, state.result || {});
            return;
          }
          if (state.status === "failed") {
            finish(reject, new Error(state.error || "Task failed"));
            return;
          }
        }
      } catch (_) {
        // EventSource and status polling recover independently. Keep trying
        // until one succeeds or the bounded recovery period expires.
      }

      if (Date.now() >= recoveryDeadline) {
        finish(reject, new Error("The connection to the running task could not be restored."));
        return;
      }
      recoveryTimer = window.setTimeout(pollTaskStatus, 2000);
    };

    es.addEventListener("progress", (event) => {
      try {
        const data = JSON.parse(event.data || "{}");
        if (typeof data.message === "string" && onProgress) {
          onProgress(data.message);
        }
      } catch (_) {}
    });

    es.addEventListener("complete", (event) => {
      try {
        finish(resolve, JSON.parse(event.data || "{}"));
      } catch (err) {
        finish(reject, err);
      }
    });

    es.addEventListener("failed", (event) => {
      try {
        const data = JSON.parse(event.data || "{}");
        finish(reject, new Error(data.message || "Task failed"));
      } catch (_) {
        finish(reject, new Error("Task stream failed"));
      }
    });

    es.onerror = () => {
      if (settled || recoveryStarted) return;
      recoveryStarted = true;
      if (onProgress) {
        onProgress("Connection interrupted; recovering the running task automatically");
      }
      // EventSource will reconnect by itself. Polling the durable task state in
      // parallel also recovers a completion event lost during the interruption.
      pollTaskStatus();
    };
  });
}

function setLoading(isLoading) {
  const sendBtn = $("send-btn");
  const input = $("user-input");

  if (sendBtn) sendBtn.disabled = isLoading;
  if (input) input.disabled = isLoading;
}

function clearChat() {
  const chat = $("chat");
  if (!chat) return;
  chat.innerHTML = "";
  syncThreadDisease();
  setStatus($("chat-status"), "");
}

function renderReferencesList(refs) {
  const el = $("refs-body");
  const refsStatus = $("refs-status");
  if (!el) return;

  const renderPhenotypeChips = (rawPhenotype) => {
    const values = String(rawPhenotype || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    return values
      .map((value) => `<span class="ref-phenotype">${escapeHtml(localizePhenotypeLabel(value))}</span>`)
      .join("");
  };

  if (!Array.isArray(refs) || refs.length === 0) {
    el.innerHTML = `<div class="placeholder">${t("noReferencesYet")}</div>`;
    if (refsStatus) refsStatus.textContent = "";
    return;
  }

  if (refsStatus) {
    refsStatus.textContent = `${refs.length} source${refs.length === 1 ? "" : "s"}`;
  }

  const renderItem = (r) => {
    const n = r.n ?? "";
    const title = escapeHtml(r.title || "Untitled");
    const gene = escapeHtml(r.gene || "");
    const journal = escapeHtml(r.journal || "");
    const citationCount = knownCitationCount(r.citationCount);
    const phenotypeChips = renderPhenotypeChips(r.phenotype);
    const publicationLine = (journal || citationCount !== null)
      ? `<span class="ref-publication-line">${
          journal ? `<span class="ref-detail ref-detail--journal">${journal}</span>` : ""
        }${
          citationCount !== null
            ? `<span class="ref-detail ref-detail--citations">${escapeHtml(t("citedCount")(citationCount))}</span>`
            : ""
        }</span>`
      : "";

    if (r.paperId) {
      return `
        <div class="ref-item" data-paper-id="${escapeHtml(r.paperId)}" data-ref-number="${n}">
          <a class="ref-link" href="#" data-paper-id="${escapeHtml(r.paperId)}" data-gene="${gene}" data-ref-number="${n}">
            <span class="ref-number">[${n}]</span> ${title}
          </a>
          <div class="ref-meta">
            ${gene ? `<span class="ref-gene">${gene}</span>` : ""}
            ${phenotypeChips}
            ${publicationLine}
          </div>
        </div>
      `;
    }

    // Non-paper refs remain non-clickable if they ever reappear.
    return `
      <div class="ref-item">
        <div class="ref-link ref-link--disabled">
          <span class="ref-number">[${n}]</span> ${title}
        </div>
        <div class="ref-meta">
          ${gene ? `<span class="ref-gene">${gene}</span>` : ""}
          ${phenotypeChips}
          ${publicationLine}
        </div>
      </div>
    `;
  };

  // Grouped by the disease each paper was cited for, in the order the
  // diseases entered the conversation; papers cited for two or more diseases
  // form their own group first. With one disease the list stays flat.
  const sorted = [...refs].sort((a, b) => Number(a?.n || 0) - Number(b?.n || 0));
  const diseaseOrder = [];
  sorted.forEach((r) => (r.diseases || []).forEach((slug) => {
    if (!diseaseOrder.includes(slug)) diseaseOrder.push(slug);
  }));
  const shared = sorted.filter((r) => (r.diseases || []).length > 1);
  if (diseaseOrder.length < 2 && !shared.length) {
    el.innerHTML = sorted.map(renderItem).join("");
    return;
  }
  const groups = [];
  if (shared.length) groups.push({ key: "shared", title: t("sharedReferences"), items: shared });
  diseaseOrder.forEach((slug) => {
    const items = sorted.filter((r) => (r.diseases || []).length === 1 && r.diseases[0] === slug);
    if (items.length) groups.push({ key: slug, title: diseaseLabel(slug), items });
  });
  const untagged = sorted.filter((r) => !(r.diseases || []).length);
  if (untagged.length) groups.push({ key: "other", title: t("otherReferences"), items: untagged });
  el.innerHTML = groups.map((group) => `
    <div class="ref-group" data-ref-group="${escapeHtml(group.key)}">
      <div class="ref-group__title"><span>${escapeHtml(group.title)}</span><span class="ref-group__count">${group.items.length}</span></div>
      ${group.items.map(renderItem).join("")}
    </div>
  `).join("");
}

function preferredNcbiPaperUrl(record) {
  const pmcid = String(record?.pmcid || "").trim();
  if (pmcid) {
    return `https://pmc.ncbi.nlm.nih.gov/articles/${encodeURIComponent(pmcid)}/`;
  }
  const pmid = String(record?.pmid || "").trim();
  if (pmid) {
    return `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/`;
  }

  const disclaimer = String(record?.openAccessPdf?.disclaimer || "");
  const pmcMatch = disclaimer.match(/https:\/\/pmc\.ncbi\.nlm\.nih\.gov\/articles\/PMC\d+/i);
  return pmcMatch ? `${pmcMatch[0]}/` : "";
}

function renderPaper(paper) {
  const panel = $("paper-body");
  if (!panel) return;
  const abstractText = escapeHtml((paper?.abstract || "No abstract available.").trim());

  // 1. Author Processing
  let authorDisplay = "";
  let fullAuthorList = "";

  if (Array.isArray(paper?.authors)) {
    const names = paper.authors.map((a) => a?.name).filter(Boolean);
    fullAuthorList = names.join(", ");
    if (names.length > 3) {
      authorDisplay = `${names[0]} et al.`;
    } else {
      authorDisplay = fullAuthorList;
    }
  } else {
    authorDisplay = paper?.authors || "";
    fullAuthorList = authorDisplay;
  }

  // 2. Prefer the authoritative NCBI destination. Semantic Scholar remains
  // available as the link of last resort for records without PMID/PMCID data.
  const ncbiUrl = preferredNcbiPaperUrl(paper);
  const destinationUrl = ncbiUrl || paper?.url || "";
  const destinationLabel = ncbiUrl ? t("viewOnPubMedPmc") : t("viewOnSemanticScholar");

  // 3. Render
  const journalBits = [
    paper?.journal ? `<span class="paper-meta__journal">${escapeHtml(paper.journal)}</span>` : "",
    paper?.year ? `<span class="paper-meta__year">${paper.year}</span>` : "",
    knownCitationCount(paper?.citationCount) !== null ? `<span class="paper-meta__citations">${escapeHtml(t("citedCount")(knownCitationCount(paper.citationCount)))}</span>` : "",
  ].filter(Boolean).join('<span class="paper-meta__sep"> • </span>');

  panel.innerHTML = `
    <div class="paper-view">
      <div class="paper-view__header">
        <h3 class="paper-title">
          ${escapeHtml(paper?.title || "Untitled")}
        </h3>
        
        <p title="${escapeHtml(fullAuthorList)}" class="paper-meta">
          ${escapeHtml(authorDisplay)}
        </p>
        ${journalBits ? `<p class="paper-meta paper-meta--secondary">${journalBits}</p>` : ""}
      </div>

      <div class="paper-view__body">
        <hr class="paper-divider">
        <div class="paper-abstract-scroll">
          <div class="paper-abstract">${abstractText}</div>
        </div>
      </div>

      <div class="paper-view__footer">
        <div class="paper-links">
          ${destinationUrl
            ? `<div class="paper-links__item">
                <a href="${escapeHtml(destinationUrl)}" target="_blank" rel="noreferrer" class="paper-link">
                  <span>${escapeHtml(destinationLabel)}</span> ↗
                </a>
              </div>`
            : ""}
        </div>
      </div>
    </div>
  `;
}

function injectPaperIds(containerEl) {
  if (!containerEl) return;

  const links = containerEl.querySelectorAll('a[href*="semanticscholar.org/paper/"]');
  links.forEach((a) => {
    const href = a.getAttribute("href") || "";
    const m = href.match(/semanticscholar\.org\/paper\/([0-9a-f]{40})/i);
    if (!m) return;

    a.dataset.paperId = m[1];
  });
}

// ----------------------------
// Load individual list
// ----------------------------
async function loadIndividuals() {
  setStatus($("individual-status"), t("loadingIndividuals"));
  const params = new URLSearchParams({
    cohort: getActiveCohortSlug(),
    disease: getActiveDiseaseSlug(),
  });
  const res = await fetch(`/api/individuals?${params.toString()}`);
  if (!res.ok) throw new Error(`Failed to load individuals: HTTP ${res.status}`);
  const data = await res.json();
  if (data.enabled === false && getActiveCohortSlug() === "kpredict") {
    // No K-PREDICT access cookie yet: the start page asks for the code.
    const back = new URLSearchParams({ cohort: "kpredict", language: currentLanguage });
    window.location.replace(`/?${back.toString()}`);
    return;
  }
  allIndividuals = Array.isArray(data.individuals) ? data.individuals : [];
  individualSearchIndex = allIndividuals.map((pid) => ({
    pid,
    searchValue: pid.toLowerCase(),
  }));
  renderedIndividualKey = "";
  renderIndividualOptions(allIndividuals, {
    selectFallback: true,
    syncSearch: true,
  });
}

function rareFindingCard(item) {
  const significance = [item.clnsig, item.tier, item.moi_call].filter(Boolean).join(" · ");
  const primaryVariant = item.hgvs || item.variant || item.rsid || "—";
  const primaryVariantMarkup = clinvarVariantLink(item.hgvs, primaryVariant);
  const detail = [item.hgvs && item.variant ? item.variant : null, item.genotype, item.consequence]
    .filter(Boolean)
    .join(" · ");
  return `<article class="rare-finding-item">
    <div class="rare-finding-item__heading">
      <strong>${escapeHtml(String(item.gene || "Unknown gene"))}</strong>
      <div class="rare-finding-item__actions">
        <span>${escapeHtml(significance)}</span>
        ${rareDetailTrigger(item)}
      </div>
    </div>
    <div class="rare-finding-item__variant">${primaryVariantMarkup}</div>
    ${detail ? `<div>${escapeHtml(detail)}</div>` : ""}
    ${item.clinvar_conditions ? `<div class="rare-finding-item__condition">${escapeHtml(String(item.clinvar_conditions))}</div>` : ""}
  </article>`;
}

function rareFindingCards(items) {
  const visible = items.slice(0, 20);
  const remaining = items.length - visible.length;
  return `${visible.map(rareFindingCard).join("")}
    ${remaining > 0 ? `<p class="rare-finding-more">${escapeHtml(t("rareMoreFindings")(remaining))}</p>` : ""}`;
}

function rareDiseaseGroupLabel(group) {
  if (currentLanguage === "ko") {
    return DISEASE_NAMES_KO[group.disease] || group.disease_label || group.disease;
  }
  return group.disease_label || diseaseRegistry[group.disease]?.display_name || group.disease;
}

function rareGroupCountText(group) {
  return t("rareGroupCounts")(Number(group.alert_count || 0), Number(group.carrier_count || 0));
}

async function loadRareFindings(pid) {
  const container = $("rare-variant-content");
  if (!container) return;
  if (!isPrivatePreview()) {
    container.innerHTML = `<div class="viz-empty-state"><span class="material-symbols-outlined" aria-hidden="true">genetics</span><p>${t("rareVariantUnavailable")}</p></div>`;
    return;
  }
  container.innerHTML = `<div class="viz-empty-state"><span class="loading-spinner"></span></div>`;
  const params = new URLSearchParams({ individual_id: pid, disease: getActiveDiseaseSlug() });
  const response = await fetch(`/api/kpredict/rare-findings?${params.toString()}`);
  if (!response.ok) throw new Error(`Rare-variant data unavailable: HTTP ${response.status}`);
  const data = await response.json();
  const fallbackActiveItems = Array.isArray(data.disease_findings) ? data.disease_findings : [];
  const fallbackOtherItems = Array.isArray(data.other_findings) ? data.other_findings : [];
  const activeGroup = data.active_disease_group || {
    disease: getActiveDiseaseSlug(),
    disease_label: activeDiseaseDisplayName(),
    finding_count: fallbackActiveItems.length,
    alert_count: fallbackActiveItems.filter((item) => item.moi_call === "alert").length,
    carrier_count: fallbackActiveItems.filter((item) => item.moi_call === "carrier").length,
    findings: fallbackActiveItems,
  };
  const otherDiseaseGroups = Array.isArray(data.other_disease_groups) ? data.other_disease_groups : [];
  const unassignedGroup = data.unassigned_group || {
    finding_count: fallbackOtherItems.length,
    alert_count: fallbackOtherItems.filter((item) => item.moi_call === "alert").length,
    carrier_count: fallbackOtherItems.filter((item) => item.moi_call === "carrier").length,
    findings: fallbackOtherItems,
  };
  const activeItems = Array.isArray(activeGroup.findings) ? activeGroup.findings : [];
  const unassignedItems = Array.isArray(unassignedGroup.findings) ? unassignedGroup.findings : [];
  if (!data.finding_count && !activeItems.length && !otherDiseaseGroups.length && !unassignedItems.length) {
    container.innerHTML = `<div class="viz-empty-state"><span class="material-symbols-outlined" aria-hidden="true">genetics</span><p>${t("rareNoFindings")}</p></div>`;
    return;
  }
  const activeLabel = rareDiseaseGroupLabel(activeGroup);
  const activeSection = `<section class="rare-finding-group rare-finding-group--active">
    <h4>${escapeHtml(t("rareActiveDiseaseFindings")(activeLabel))} <span>(${activeItems.length})</span></h4>
    ${activeItems.length
      ? rareFindingCards(activeItems)
      : `<p class="rare-finding-empty">${escapeHtml(t("rareNoActiveDiseaseFindings")(activeLabel))}</p>`}
  </section>`;
  const otherPanelCount = otherDiseaseGroups.reduce(
    (total, group) => total + Number(group.finding_count || 0),
    0,
  );
  const otherPanelSections = otherDiseaseGroups.length
    ? `<div class="rare-finding-subheading">${escapeHtml(t("rareOtherDiseasePanels"))} <span>(${otherPanelCount})</span></div>
      ${otherDiseaseGroups.map((group) => {
        const items = Array.isArray(group.findings) ? group.findings : [];
        return `<details class="rare-finding-collapsible">
          <summary><span>${escapeHtml(rareDiseaseGroupLabel(group))} (${items.length})</span><small>${escapeHtml(rareGroupCountText(group))}</small></summary>
          <div class="rare-finding-collapsible__body">${rareFindingCards(items)}</div>
        </details>`;
      }).join("")}`
    : "";
  const unassignedSection = unassignedItems.length
    ? `<details class="rare-finding-collapsible rare-finding-collapsible--unassigned">
        <summary><span>${escapeHtml(t("rareUnassignedFindings"))} (${unassignedItems.length})</span><small>${escapeHtml(rareGroupCountText(unassignedGroup))}</small></summary>
        <div class="rare-finding-collapsible__body">${rareFindingCards(unassignedItems)}</div>
      </details>`
    : "";
  container.innerHTML = `<div class="rare-finding-summary">${escapeHtml(t("rareFindingSummary")(data.finding_count, data.alert_count, data.carrier_count))}</div>
    ${activeSection}
    ${otherPanelSections}
    ${unassignedSection}
    <p class="rare-finding-note">${escapeHtml(t("rareSeparateFromPrs"))}</p>`;
}

function renderIndividualOptions(
  individuals,
  { selectFallback = false, syncSearch = false } = {},
) {
  const sel = $("individual-id");
  if (!sel) return;
  const preferredSelection = lastSelectedIndividualId || getSelectedIndividualId() || "";
  let visible = individuals.slice(0, INDIVIDUAL_SEARCH_LIMIT);
  if (
    preferredSelection
    && individuals.includes(preferredSelection)
    && !visible.includes(preferredSelection)
  ) {
    visible = [preferredSelection, ...visible.slice(0, INDIVIDUAL_SEARCH_LIMIT - 1)];
  }
  const nextSelection = visible.includes(preferredSelection)
    ? preferredSelection
    : (selectFallback ? visible[0] || "" : "");
  const renderKey = `${nextSelection}\n${visible.join("\n")}`;
  if (renderKey !== renderedIndividualKey) {
    const fragment = document.createDocumentFragment();
    visible.forEach((pid) => {
      const option = document.createElement("option");
      option.value = pid;
      // The workspace's picker filter adds each match's percentile.
      option.textContent = typeof window.individualOptionLabel === "function"
        ? window.individualOptionLabel(pid)
        : pid;
      fragment.appendChild(option);
    });
    sel.replaceChildren(fragment);
    if (nextSelection) {
      sel.value = nextSelection;
    } else {
      sel.selectedIndex = -1;
    }
    renderedIndividualKey = renderKey;
  }
  if (nextSelection) {
    lastSelectedIndividualId = nextSelection;
    if (syncSearch) syncIndividualSearchDisplay(nextSelection);
  } else if (selectFallback) {
    lastSelectedIndividualId = null;
    if (syncSearch) syncIndividualSearchDisplay("");
  }
  sel.disabled = visible.length === 0;
  setStatus($("individual-status"), t("loadedIndividuals")(individuals.length, visible.length));
}

function selectIndividualById(pid) {
  const sel = $("individual-id");
  if (!sel || !pid) return false;
  const exists = Array.from(sel.options).some((opt) => opt.value === pid);
  if (!exists) return false;
  sel.value = pid;
  lastSelectedIndividualId = pid;
  syncIndividualSearchDisplay(pid);
  return true;
}

function filterIndividuals() {
  const term = ($("individual-search")?.value || "").trim().toLowerCase();
  const filtered = !term
    ? allIndividuals
    : individualSearchIndex
        .filter((entry) => entry.searchValue.includes(term))
        .map((entry) => entry.pid);
  renderIndividualOptions(filtered);
}

function scheduleIndividualFilter() {
  window.clearTimeout(individualSearchTimer);
  individualSearchTimer = window.setTimeout(filterIndividuals, INDIVIDUAL_SEARCH_DEBOUNCE_MS);
}

// ----------------------------
// Plot loading
// ----------------------------
async function loadIndividualEvidence(pid) {
  try {
    await loadRareFindings(pid);
  } catch (error) {
    console.warn(error);
    const container = $("rare-variant-content");
    if (container) container.innerHTML = `<div class="viz-empty-state"><p>${escapeHtml(error?.message || String(error))}</p></div>`;
  }
}

async function loadPlotsForIndividual(pid, { force = false } = {}) {
  if (!pid) return null;
  const key = visualizationKey(pid);
  if (!force && hasCurrentVisualizations(pid)) {
    return { density: currentDensityData, manhattan: currentManhattanData };
  }
  if (visualizationLoadPromise && visualizationRequestKey === key) {
    return visualizationLoadPromise;
  }

  const requestId = ++visualizationRequestId;
  visualizationRequestKey = key;
  // The action button already communicates the loading state. Keep the
  // adjacent status region available for failures instead of repeating it.
  setStatus($("viz-status"), "");

  const loadPromise = (async () => {
    try {
      const payload = await postJSON("/api/plotdata", {
        individual_id: pid,
        disease: getActiveDiseaseSlug(),
        cohort: getActiveCohortSlug(),
      });
      if (requestId !== visualizationRequestId || key !== visualizationKey(currentIndividualId)) {
        return payload;
      }

      // workspace.js draws the density and gene charts from this data; Plotly
      // is only used for the expanded Manhattan plot in the overlay.
      currentDensityData = payload.density || null;
      currentManhattanData = payload.manhattan || null;
      syncManhattanPopoutButton();
      if (currentManhattanData && $("plot-overlay")?.classList.contains("is-open")) {
        renderExpandedManhattanPlot();
      }

      visualizationLoadedKey = currentDensityData && currentManhattanData ? key : "";
      setStatus($("viz-status"), "");
      return payload;
    } catch (error) {
      if (requestId === visualizationRequestId) {
        setStatus($("viz-status"), t("visualizationUnavailable"));
      }
      throw error;
    } finally {
      if (requestId === visualizationRequestId) {
        visualizationLoadPromise = null;
        visualizationRequestKey = "";
      }
    }
  })();

  visualizationLoadPromise = loadPromise;
  return loadPromise;
}

function ensureVisualizationsForIndividual(pid) {
  if (!pid || hasCurrentVisualizations(pid)) return;
  void loadPlotsForIndividual(pid).catch((error) => {
    console.warn("Visualization generation failed:", error);
  });
}

// ----------------------------
// Individual selection
// ----------------------------
// `disease` (optional) opens the individual on that disease, e.g. the one the
// picker filter searched; click handlers pass an event, which is ignored.
async function changeIndividual(options = {}) {
  const pid = getSelectedIndividualId();
  if (!pid) {
    showLandingWarning();
    return;
  }

  const targetDisease = typeof options?.disease === "string" ? options.disease : "";
  const changed = pid !== currentIndividualId;
  if (changed && conversationBusy) return;
  // Stash under the disease the conversation belongs to, before switching.
  if (changed) stashCurrentConversation(currentIndividualId);
  if (changed && targetDisease && targetDisease !== getActiveDiseaseSlug()) {
    currentDiseaseSlug = targetDisease;
  }
  commitIndividualSelection(pid);
  clearLandingWarning();
  closeLandingModal(true);
  if (!changed) {
    if (targetDisease) await switchDisease(targetDisease);
    return;
  }

  setStatus($("chat-status"), "");
  resetDashboardForIndividualChange();
  await Promise.all([
    loadIndividualEvidence(pid),
    restoreConversation(pid),
  ]);
}

// ----------------------------
// Summary generation
// ----------------------------
async function generateSummary() {
  const pid = currentIndividualId || getSelectedIndividualId();
  const geneCount = getSummaryGeneCount();
  const language = currentLanguage;
  const disease = getActiveDiseaseSlug();
  if (!pid) return;

  commitIndividualSelection(pid);
  setConversationBusy(true);
  // The summary joins this individual's conversation; it no longer clears it.
  currentLanguage = language;
  updateUIText();
  syncLanguageToggle();
  clearLandingWarning();
  closeLandingModal(true);
  ensureVisualizationsForIndividual(pid);
  showLoadingBubble();

  setLoading(true);
  setStatus($("chat-status"), "");

  try {
    const summary = await runTaskStream("/api/summary/start", {
      individual_id: pid,
      disease,
      cohort: getActiveCohortSlug(),
      gene_count: geneCount,
      language,
      model: selectedGenerationModel,
      rerank: rerankerEnabled,
      session_id: activeSessionId,
    }, {
      onProgress: (message) => {
        appendLoadingBubbleLog(message);
      },
    });
    
    activeSessionId = summary.session_id || null;
    activeSummaryIndividualId = pid;
    // The full conversation list, renumbered on the server.
    currentReferences = Array.isArray(summary.references) ? summary.references : [];
    markDiseaseSummarised(disease);
    lastSelectedIndividualId = pid;
    setCurrentIndividualLabel(pid);
    updateExportButtons();
    const backendLogHtml = captureLoadingBubbleLogHtml();
    removeLoadingBubble();
    appendBackendLogBox(backendLogHtml);
    
    addMessage("bot", summary.simple_summary || summary.summary || "(No summary returned)", {
      disease,
      kind: "summary",
      modelName: selectedGenerationModel || activeModelName,
    });
    renderReferencesList(currentReferences);
    rememberConversationSession(pid);
    setStatus($("chat-status"), "");
  } catch (e) {
    const backendLogHtml = captureLoadingBubbleLogHtml();
    removeLoadingBubble();
    appendBackendLogBox(backendLogHtml);
    addMessage("bot", e.message || "Summary generation failed.", {
      disease,
      showModel: false,
    });
    setStatus($("chat-status"), "");
  } finally {
    setLoading(false);
    setConversationBusy(false);
  }
}
  

// ----------------------------
// Follow-up chat
// ----------------------------
async function sendFollowup({ confirmed = false, alsoDiseases = [] } = {}) {
  const pid = currentIndividualId || getSelectedIndividualId();
  const q = ($("user-input").value || "").trim();
  const disease = getActiveDiseaseSlug();
  if (!q) return;
  if (conversationBusy) return;
  if (!confirmed && holdForMentionHint(q, disease)) return;
  hideMentionHint();

  removeTrailingDividers();
  if (hasConversationHistory() && lastThreadDisease() !== disease) {
    $("chat").appendChild(buildDiseaseDivider(disease, { offerSummary: false }));
  }
  const diseases = alsoDiseases.length ? [disease, ...alsoDiseases] : null;
  addMessage("user", q, { disease, diseases });
  $("user-input").value = "";

  $("send-btn").disabled = true;
  setConversationBusy(true);
  
  setStatus($("chat-status"), "");
  showLoadingBubble();

  try {
    const res = await runTaskStream("/api/chat/start", {
      individual_id: pid,
      disease,
      cohort: getActiveCohortSlug(),
      query: q,
      session_id: activeSessionId,
      language: currentLanguage,
      model: selectedGenerationModel,
      rerank: rerankerEnabled,
      also_diseases: alsoDiseases,
    }, {
      onProgress: (message) => {
        appendLoadingBubbleLog(message);
      },
    });
    
    if (res.session_id) {
      activeSessionId = res.session_id;
    }
    if (!activeSummaryIndividualId) {
      activeSummaryIndividualId = pid;
    }
    updateExportButtons();
    if (Array.isArray(res.references)) {
      // The server returns the whole conversation's list, with the diseases
      // each paper was cited for.
      currentReferences = mergeReferences([], res.references);
      renderReferencesList(currentReferences);
    }
    const backendLogHtml = captureLoadingBubbleLogHtml();
    removeLoadingBubble();
    appendBackendLogBox(backendLogHtml);
    addMessage("bot", res.answer || "(No answer returned)", {
      disease,
      diseases,
      modelName: selectedGenerationModel || activeModelName,
    });
    rememberConversationSession(pid);
  } catch (e) {
    console.error(e);
    const backendLogHtml = captureLoadingBubbleLogHtml();
    removeLoadingBubble();
    appendBackendLogBox(backendLogHtml);
    addMessage("bot", `⚠️ Error: ${e.message}`, { disease, diseases, showModel: false });
  } finally {
    $("send-btn").disabled = false;
    setConversationBusy(false);
    setStatus($("chat-status"), "");
  }
}


// ----------------------------
// Paper
// ----------------------------
async function loadPaperFromCache({ paperId, gene }) {
  const qs = new URLSearchParams({ paper_id: paperId });
  if (gene) qs.set("gene", gene);

  const res = await fetch(`/api/paper?${qs.toString()}`);
  if (!res.ok) throw new Error(`Paper lookup failed: HTTP ${res.status}`);
  return res.json();
}

function wireReferenceClicks() {
  const clickHandler = async (e) => {
    const citationLink = e.target?.closest?.("a.chat-ref-link[data-ref-number]");
    if (citationLink) {
      e.preventDefault();
      const refNumber = citationLink.getAttribute("data-ref-number");
      highlightReferenceByNumber(refNumber);
      return;
    }

    const diseaseChip = e.target?.closest?.(".msg-disease-chip[data-disease]");
    if (diseaseChip) {
      e.preventDefault();
      await selectDiseaseFromThread(diseaseChip.dataset.disease);
      return;
    }
    const summariseButton = e.target?.closest?.(".chat-divider__summarise[data-disease]");
    if (summariseButton) {
      e.preventDefault();
      if (await selectDiseaseFromThread(summariseButton.dataset.disease)) await generateSummary();
      return;
    }
    const pdfLink = e.target?.closest?.("a.chat-pdf-link[data-action='download-pdf-report']");
    if (pdfLink) {
      e.preventDefault();
      try {
        // A summary's PDF link is for that summary's disease.
        if (pdfLink.dataset.disease && !(await selectDiseaseFromThread(pdfLink.dataset.disease))) return;
        await downloadPdfReport();
      } catch (err) {
        console.error(err);
        setStatus($("chat-status"), `Error: ${err.message}`);
      }
      return;
    }

    const a = e.target?.closest?.("a[data-paper-id]");
    if (!a) return;

    e.preventDefault();

    const paperId = a.getAttribute("data-paper-id");
    const gene = a.getAttribute("data-gene") || "";
    const refNumber = a.getAttribute("data-ref-number") || "";
    if (!paperId) return;

    setStatus($("paper-status"), "Loading paper details...");

    try {
      const paper = await loadPaperFromCache({ paperId, gene });
      renderPaper(paper);
      if (refNumber) {
        highlightReferenceByNumber(refNumber);
      } else {
        document.querySelectorAll(".ref-item").forEach(el => {
          el.classList.remove("active");
        });
        
        const active = document.querySelector(`.ref-item[data-paper-id="${paperId}"]`);
        if (active) active.classList.add("active");
      }
      setStatus($("paper-status"), "");
    } catch (err) {
      console.error(err);
      setStatus($("paper-status"), `Failed to load paper: ${err.message}`);
    }
  };

  const chat = $("chat");
  if (chat) chat.addEventListener("click", clickHandler);

  const refsBody = $("refs-body");
  if (refsBody) refsBody.addEventListener("click", clickHandler);
}

// ----------------------------
// Events
// ----------------------------
window.addEventListener("DOMContentLoaded", async () => {
  const params = dashboardUrlParams();
  const initialIndividualId = params.get("individual_id")
    || readPreference(INDIVIDUAL_PREFERENCE_KEY, "");
  lastSelectedIndividualId = initialIndividualId || null;
  const requestedLanguage = params.get("language");
  currentLanguage = requestedLanguage === "ko" || requestedLanguage === "en"
    ? requestedLanguage
    : readPreference(LANGUAGE_PREFERENCE_KEY, "en");
  savePreference(LANGUAGE_PREFERENCE_KEY, currentLanguage);
  syncLanguageInUrl();
  currentDiseaseSlug = params.get("disease") || params.get("phenotype") || "breast_cancer";
  currentCohortSlug = params.get("cohort") || "1000_genomes";
  if (!initialIndividualId) {
    openLandingModal();
  }
  applyTheme(readPreference(THEME_PREFERENCE_KEY, "light"));
  updateUIText();
  updateExportButtons();
  clearLandingWarning();
  await loadDiseaseRegistry();
  await loadPhenotypeConfig();
  await loadAppInfo();
  await loadModels();
  await loadIndividuals();
  if (initialIndividualId && selectIndividualById(initialIndividualId)) {
    commitIndividualSelection(initialIndividualId);
    closeLandingModal(true);
    resetDashboardForIndividualChange();
    setStatus($("chat-status"), "");
    await Promise.all([
      loadIndividualEvidence(initialIndividualId),
      restoreConversation(initialIndividualId),
    ]);
  } else {
    if (initialIndividualId) {
      openLandingModal();
    }
    setCurrentIndividualLabel(currentIndividualId);
  }
  wireReferenceClicks();
  $("new-conversation-btn")?.addEventListener("click", startNewConversation);
  $("send-btn").addEventListener("click", () => sendFollowup());
  $("user-input").addEventListener("input", () => {
    if (pendingMention && ($("user-input").value || "").trim() !== pendingMention.question) hideMentionHint();
  });
  $("mention-hint")?.addEventListener("click", (event) => {
    const together = event.target.closest?.(".mention-hint__together[data-mention-together]");
    if (together) {
      void askTogetherFromMentionHint(together.dataset.mentionTogether.split(","));
      return;
    }
    const ask = event.target.closest?.(".mention-hint__ask[data-mention-disease]");
    if (ask) {
      void askFromMentionHint(ask.dataset.mentionDisease);
      return;
    }
    if (event.target.closest?.(".mention-hint__close")) hideMentionHint();
  });
  $("export-menu-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleExportMenu();
  });
  $("download-pdf-btn")?.addEventListener("click", async () => {
    try {
      await downloadPdfReport();
    } catch (err) {
      console.error(err);
      setStatus($("chat-status"), `Error: ${err.message}`);
    }
  });
  $("download-chat-md-btn")?.addEventListener("click", async () => {
    try {
      await downloadChatExport("md");
    } catch (err) {
      console.error(err);
      setStatus($("chat-status"), `Error: ${err.message}`);
    }
  });
  $("download-chat-json-btn")?.addEventListener("click", async () => {
    try {
      await downloadChatExport("json");
    } catch (err) {
      console.error(err);
      setStatus($("chat-status"), `Error: ${err.message}`);
    }
  });

  const individualSelect = $("individual-id");
  if (individualSelect) {
    lastSelectedIndividualId = individualSelect.value || null;
    individualSelect.addEventListener("change", () => {
      lastSelectedIndividualId = individualSelect.value || lastSelectedIndividualId;
      syncIndividualSearchDisplay(lastSelectedIndividualId);
      closeIndividualDropdown();
    });
  }

  const individualSearch = $("individual-search");
  if (individualSearch) {
    individualSearch.addEventListener("focus", () => {
      individualSearch.select();
      openIndividualDropdown();
    });
    individualSearch.addEventListener("click", () => {
      individualSearch.select();
      openIndividualDropdown();
    });
    individualSearch.addEventListener("input", scheduleIndividualFilter);
  }


  $("language-toggle-top")?.addEventListener("click", toggleLanguage);
  document.querySelectorAll(".page-settings__option[data-language]").forEach((option) => {
    option.addEventListener("click", () => {
      if (option.dataset.language !== currentLanguage) applyLanguage(option.dataset.language);
    });
  });
  $("theme-toggle-top")?.addEventListener("click", toggleTheme);
  window.addEventListener("storage", (event) => {
    if (event.key === LANGUAGE_PREFERENCE_KEY && event.newValue) {
      applyLanguage(event.newValue);
    }
    if (event.key === THEME_PREFERENCE_KEY && event.newValue) {
      applyTheme(event.newValue);
    }
  });

  const individualSelectorBtn = $("individual-selector-btn");
  if (individualSelectorBtn) {
    individualSelectorBtn.addEventListener("click", () => {
      openLandingModal();
    });
  }

  const landingBackdrop = $("landing-backdrop");
  if (landingBackdrop) {
    landingBackdrop.addEventListener("click", () => {
      closeLandingModal();
    });
  }

  $("manhattan-popout-btn")?.addEventListener("click", () => {
    openPlotOverlay();
  });

  $("close-plot-overlay-btn")?.addEventListener("click", () => {
    closePlotOverlay();
  });

  $("plot-overlay-backdrop")?.addEventListener("click", () => {
    closePlotOverlay();
  });

  const rareDetailClickHandler = (event) => {
    const trigger = event.target?.closest?.("[data-rare-detail-key]");
    if (trigger) openRareDetail(trigger.dataset.rareDetailKey);
  };
  $("rare-variant-content")?.addEventListener("click", rareDetailClickHandler);

  document.addEventListener("click", (e) => {
    const wrap = document.querySelector(".export-menu-wrap");
    if (!wrap) return;
    if (wrap.contains(e.target)) return;
    closeExportMenu();
  });

  // The strip follows summaries, the selected disease and the language.
  document.addEventListener("xprs:summaries-changed", renderDiseaseStrip);
  $("chat-disease-strip")?.addEventListener("click", (e) => {
    const chip = e.target?.closest?.(".chat-disease-strip__chip[data-strip-disease]");
    if (chip) openStripDisease(chip.dataset.stripDisease);
  });

  $("page-settings-btn")?.addEventListener("click", () => {
    setPageSettingsOpen($("page-settings")?.hidden !== false);
  });
  document.addEventListener("click", (e) => {
    const wrap = document.querySelector(".page-settings-wrap");
    if (wrap && !wrap.contains(e.target)) setPageSettingsOpen(false);
  });

  document.addEventListener("click", (e) => {
    const picker = $("landing-picker");
    const overlay = $("landing-overlay");
    if (!picker || !overlay?.classList.contains("is-open")) return;
    if (picker.contains(e.target)) return;
    closeIndividualDropdown();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if ($("page-settings") && !$("page-settings").hidden) {
      setPageSettingsOpen(false);
      $("page-settings-btn")?.focus();
      return;
    }
    const rareDetailOverlay = $("rare-detail-overlay");
    if (rareDetailOverlay && !rareDetailOverlay.hidden) {
      window.XPRSRareVariantDrawer?.close();
      return;
    }
    if ($("plot-overlay")?.classList.contains("is-open")) {
      closePlotOverlay();
      return;
    }
    if ($("landing-overlay")?.classList.contains("is-open")) {
      closeLandingModal();
    }
  });

  window.addEventListener("resize", () => {
    if ($("plot-overlay")?.classList.contains("is-open") && $("manhattan-plot-expanded") && window.Plotly) {
      window.Plotly.Plots.resize($("manhattan-plot-expanded"));
    }
  });

  $("user-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendFollowup();
    }
  });

  syncManhattanPopoutButton();
  syncPlotOverlayUI();
});
