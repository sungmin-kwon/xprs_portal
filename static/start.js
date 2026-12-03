// Start page: choose a cohort (and unlock K-PREDICT), then open the workspace.
// Individuals are chosen in the workspace's own picker.

const LANGUAGE_PREFERENCE_KEY = "xprs.language";
const THEME_PREFERENCE_KEY = "xprs.theme";

const UI_TEXT = {
  en: {
    documentTitle: "XPRS Information Portal",
    portalTitle: "XPRS Information Portal",
    aboutXprs: "About XPRS",
    chooseCohort: "Choose a cohort",
    startLead: "Pick the cohort to work in. You choose an individual in the next step.",
    loadingCohorts: "Loading cohorts...",
    cohortsFailed: "Could not load the cohorts. Please refresh the page.",
    publicCohort: "Public cohort · open access",
    privateLocked: "Restricted cohort · access code required",
    privateUnlocked: "Restricted cohort · access granted",
    accessCode: "Access code",
    accessCodePlaceholder: "Enter access code",
    accessCodeRequired: "Enter the access code to continue.",
    checkingAccessCode: "Checking access code...",
    accessFailed: "That access code was not accepted.",
    openWorkspace: "Open workspace",
    unlockAndOpen: "Unlock and open workspace",
    switchLanguage: "한국어로 보기",
    darkMode: "Dark mode",
    lightMode: "Light mode",
  },
  ko: {
    documentTitle: "XPRS 정보 포털",
    portalTitle: "XPRS 정보 포털",
    aboutXprs: "XPRS 소개",
    chooseCohort: "코호트 선택",
    startLead: "작업할 코호트를 선택하세요. 개인은 다음 단계에서 선택합니다.",
    loadingCohorts: "코호트를 불러오는 중...",
    cohortsFailed: "코호트를 불러오지 못했습니다. 페이지를 새로 고쳐 주세요.",
    publicCohort: "공개 코호트 · 누구나 이용 가능",
    privateLocked: "제한 코호트 · 접근 코드 필요",
    privateUnlocked: "제한 코호트 · 접근 허용됨",
    accessCode: "접근 코드",
    accessCodePlaceholder: "접근 코드 입력",
    accessCodeRequired: "계속하려면 접근 코드를 입력하세요.",
    checkingAccessCode: "접근 코드 확인 중...",
    accessFailed: "접근 코드가 올바르지 않습니다.",
    openWorkspace: "작업 공간 열기",
    unlockAndOpen: "잠금 해제 후 작업 공간 열기",
    switchLanguage: "Switch to English",
    darkMode: "다크 모드",
    lightMode: "라이트 모드",
  },
};

let currentLanguage = "en";
let cohorts = [];
let selectedCohortSlug = "";

const $ = (id) => document.getElementById(id);

function t(key) {
  return UI_TEXT[currentLanguage]?.[key] ?? UI_TEXT.en[key] ?? key;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[ch]);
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
    // Private browsing can block storage; the page still works without it.
  }
}

function setStatus(message = "", isError = false) {
  const status = $("start-status");
  status.textContent = message;
  status.classList.toggle("is-error", isError);
}

function selectedCohort() {
  return cohorts.find((cohort) => cohort.slug === selectedCohortSlug) || null;
}

// A private cohort whose data the server will not serve yet needs the code.
function needsAccessCode(cohort) {
  return Boolean(cohort && cohort.access === "private" && !cohort.data_available);
}

function applyLanguage(language) {
  currentLanguage = language === "ko" ? "ko" : "en";
  savePreference(LANGUAGE_PREFERENCE_KEY, currentLanguage);
  document.documentElement.lang = currentLanguage;
  document.title = t("documentTitle");
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  $("language-toggle-label").textContent = currentLanguage === "ko" ? "KO" : "EN";
  $("language-toggle").title = t("switchLanguage");
  $("language-toggle").setAttribute("aria-label", t("switchLanguage"));
  syncThemeToggle();
  if (cohorts.length) renderCohorts();
}

function applyTheme(theme) {
  const dark = theme === "dark";
  savePreference(THEME_PREFERENCE_KEY, dark ? "dark" : "light");
  document.body.classList.toggle("dark-theme", dark);
  syncThemeToggle();
}

function syncThemeToggle() {
  const dark = document.body.classList.contains("dark-theme");
  const label = dark ? t("lightMode") : t("darkMode");
  $("theme-toggle-icon").textContent = dark ? "light_mode" : "dark_mode";
  $("theme-toggle").title = label;
  $("theme-toggle").setAttribute("aria-label", label);
}

function cohortDescription(cohort) {
  if (cohort.access !== "private") return t("publicCohort");
  return cohort.data_available ? t("privateUnlocked") : t("privateLocked");
}

function renderCohorts() {
  const container = $("cohort-options");
  container.innerHTML = cohorts.map((cohort) => {
    const isPrivate = cohort.access === "private";
    const icon = !isPrivate ? "public" : cohort.data_available ? "lock_open" : "lock";
    return `<label class="cohort-option">
      <input type="radio" name="cohort" value="${escapeHtml(cohort.slug)}" ${cohort.slug === selectedCohortSlug ? "checked" : ""}>
      <span class="cohort-option__icon material-symbols-outlined" aria-hidden="true">${icon}</span>
      <span class="cohort-option__text">
        <strong>${escapeHtml(cohort.name)}</strong>
        <span>${escapeHtml(cohortDescription(cohort))}</span>
      </span>
    </label>`;
  }).join("");
  syncAccessBlock();
}

function syncAccessBlock() {
  const cohort = selectedCohort();
  const locked = needsAccessCode(cohort);
  $("access-block").hidden = !locked;
  $("start-submit-label").textContent = locked ? t("unlockAndOpen") : t("openWorkspace");
  $("start-submit").disabled = !cohort;
}

function workspaceUrl(cohortSlug) {
  const params = new URLSearchParams({ cohort: cohortSlug, language: currentLanguage });
  // Coming back from the workspace keeps the individual for the same cohort.
  const incoming = new URLSearchParams(window.location.search);
  const individualId = incoming.get("individual_id");
  if (individualId && incoming.get("cohort") === cohortSlug) params.set("individual_id", individualId);
  return `/individual?${params.toString()}`;
}

async function requestAccess(token) {
  const response = await fetch("/api/kpredict/access", {
    method: "POST",
    headers: { "X-XPRS-KPREDICT-Token": token },
  });
  return response.ok;
}

async function submitStart(event) {
  event.preventDefault();
  const cohort = selectedCohort();
  if (!cohort) return;
  if (!needsAccessCode(cohort)) {
    window.location.href = workspaceUrl(cohort.slug);
    return;
  }
  const input = $("access-code");
  const token = input.value.trim();
  if (!token) {
    setStatus(t("accessCodeRequired"), true);
    input.focus();
    return;
  }
  const submit = $("start-submit");
  submit.disabled = true;
  input.disabled = true;
  setStatus(t("checkingAccessCode"));
  try {
    if (await requestAccess(token)) {
      window.location.href = workspaceUrl(cohort.slug);
      return;
    }
    setStatus(t("accessFailed"), true);
  } catch (_error) {
    setStatus(t("accessFailed"), true);
  } finally {
    submit.disabled = false;
    input.disabled = false;
  }
  input.focus();
  input.select();
}

// Invitation links carry the code in the URL fragment (never sent to the
// server in the request line); exchange it for the cookie and go straight on.
async function exchangeTokenFromFragment() {
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const token = fragment.get("token");
  if (!token) return false;
  const ok = await requestAccess(token).catch(() => false);
  window.history.replaceState({}, "", `${window.location.pathname}?cohort=kpredict`);
  if (ok) window.location.replace(workspaceUrl("kpredict"));
  return ok;
}

async function loadCohorts() {
  const response = await fetch("/api/cohorts");
  if (!response.ok) throw new Error(String(response.status));
  const data = await response.json();
  cohorts = Array.isArray(data.cohorts) ? data.cohorts : [];
  const requested = new URLSearchParams(window.location.search).get("cohort");
  selectedCohortSlug = [requested, data.default_cohort, cohorts[0]?.slug]
    .find((slug) => slug && cohorts.some((cohort) => cohort.slug === slug)) || "";
  renderCohorts();
}

window.addEventListener("DOMContentLoaded", async () => {
  const requestedLanguage = new URLSearchParams(window.location.search).get("language");
  applyTheme(readPreference(THEME_PREFERENCE_KEY, "light"));
  applyLanguage(requestedLanguage || readPreference(LANGUAGE_PREFERENCE_KEY, "en"));

  $("language-toggle").addEventListener("click", () => applyLanguage(currentLanguage === "ko" ? "en" : "ko"));
  $("theme-toggle").addEventListener("click", () => {
    applyTheme(document.body.classList.contains("dark-theme") ? "light" : "dark");
  });
  $("cohort-options").addEventListener("change", (event) => {
    if (event.target.name !== "cohort") return;
    selectedCohortSlug = event.target.value;
    setStatus();
    syncAccessBlock();
    if (needsAccessCode(selectedCohort())) $("access-code").focus();
  });
  $("start-form").addEventListener("submit", submitStart);

  try {
    if (await exchangeTokenFromFragment()) return;
    await loadCohorts();
    if (needsAccessCode(selectedCohort())) $("access-code").focus();
  } catch (_error) {
    $("cohort-options").innerHTML = "";
    setStatus(t("cohortsFailed"), true);
  }
});
