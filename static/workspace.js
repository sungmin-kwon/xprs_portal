// Individual workspace (/individual): one page per individual across diseases.
//
// dashboard.js still runs the chat, plots, rare-variant panel and references,
// and keeps one conversation per disease. This script adds what is specific to
// the workspace: the individual strip, the disease list, the trait groups, the
// evidence-column heading, and automatic plot loading. It reacts to the
// `xprs:*` events that dashboard.js dispatches instead of patching it.

const WORKSPACE_TEXT = {
  en: {
    titleSuffix: "Individual workspace",
    densityPercentile: "Percentile",
    densityZ: "PRS (z)",
    densityCohort: "Cohort",
    densityFailed: "The PRS distribution is unavailable.",
    densityAria: (pct) => `Cohort PRS distribution; this individual is at the ${pct} percentile`,
    genesTitle: "Top and bottom genes",
    genesHigh: "Highest contributions",
    genesLow: "Lowest contributions",
    genesNote: "Gene-level contribution for this individual; the same genes as the summary tables.",
    genesFailed: "Gene contributions are unavailable.",
    genesExpand: "Open the full Manhattan plot",
    diseases: "Diseases",
    traits: (count) => `Continuous traits (${count})`,
    notApplicable: "Not applicable",
    noData: "No data",
    notApplicableReason: "This disease model does not apply to this individual.",
    alert: "Alert",
    carrier: "Carrier",
    percentileOf: (value) => `${value}`,
    percentileAria: (name, value) => `${name}: PRS percentile ${value}`,
    modelsApply: (applicable, total) => `${applicable} of ${total} disease models apply`,
    traitCount: (count) => `${count} continuous traits`,
    chipTop10: (count) => `${count} ${count === 1 ? "disease" : "diseases"} in the top 10%`,
    chipAlert: (count) => `Rare-variant alert in ${count} disease ${count === 1 ? "panel" : "panels"}`,
    chipCarrier: (count) => `Carrier finding in ${count} disease ${count === 1 ? "panel" : "panels"}`,
    chipTraits: (count, total) => `${count} of ${total} traits in top/bottom 5%`,
    flagged: (count) => `${count} in top/bottom 5%`,
    chatContextTitle: "Disease this conversation is about",
    disclaimerButton: "Not a diagnostic tool",
    loading: "Loading…",
    loadFailed: "Could not load this individual's results.",
    selectIndividual: "Select an individual to begin.",
  },
  ko: {
    titleSuffix: "개인 워크스페이스",
    densityPercentile: "백분위",
    densityZ: "PRS (z)",
    densityCohort: "코호트",
    densityFailed: "PRS 분포를 불러올 수 없습니다.",
    densityAria: (pct) => `코호트 PRS 분포; 이 개인은 ${pct} 백분위입니다`,
    genesTitle: "상위·하위 유전자",
    genesHigh: "기여도 상위",
    genesLow: "기여도 하위",
    genesNote: "이 개인의 유전자 수준 기여도이며, 요약 표와 같은 유전자입니다.",
    genesFailed: "유전자 기여도를 불러올 수 없습니다.",
    genesExpand: "전체 맨해튼 플롯 열기",
    diseases: "질환",
    traits: (count) => `연속형 형질 (${count})`,
    notApplicable: "해당 없음",
    noData: "데이터 없음",
    notApplicableReason: "이 질환 모델은 이 개인에게 적용되지 않습니다.",
    alert: "주의",
    carrier: "보인자",
    percentileOf: (value) => `${value}`,
    percentileAria: (name, value) => `${name}: PRS 백분위 ${value}`,
    modelsApply: (applicable, total) => `질환 모델 ${total}개 중 ${applicable}개 적용`,
    traitCount: (count) => `연속형 형질 ${count}개`,
    chipTop10: (count) => `상위 10% 질환 ${count}개`,
    chipAlert: (count) => `희귀 변이 주의: 질환 패널 ${count}개`,
    chipCarrier: (count) => `보인자 소견: 질환 패널 ${count}개`,
    chipTraits: (count, total) => `형질 ${total}개 중 ${count}개가 상·하위 5%`,
    flagged: (count) => `상·하위 5% ${count}개`,
    chatContextTitle: "이 대화의 대상 질환",
    disclaimerButton: "진단 도구가 아닙니다",
    loading: "불러오는 중…",
    loadFailed: "이 개인의 결과를 불러오지 못했습니다.",
    selectIndividual: "개인을 선택해 주세요.",
  },
};

const TRAIT_GROUP_NAMES = {
  en: {
    lipids: "Lipids", glucose: "Glucose", blood_pressure: "Blood pressure", body_size: "Body size",
    kidney: "Kidney", liver: "Liver", blood_count: "Blood count",
    minerals_inflammation: "Minerals & inflammation", other: "Other",
  },
  ko: {
    lipids: "지질", glucose: "혈당", blood_pressure: "혈압", body_size: "체격",
    kidney: "신장", liver: "간", blood_count: "혈구",
    minerals_inflammation: "무기질·염증", other: "기타",
  },
};

// Same tail rule as the Overview's trait view.
const WORKSPACE_TRAIT_TAIL_PERCENT = 5;
const WORKSPACE_TOP_PERCENTILE = 0.9;

const workspaceState = {
  loadedKey: "",
  requestId: 0,
  diseases: [],
  traits: null,
  openTraitGroup: null,
  loading: false,
  failed: false,
  genes: { key: "", requestId: 0, data: null, failed: false },
  density: { key: "", requestId: 0, data: null, failed: false },
};

function wt(key, ...args) {
  const bundle = WORKSPACE_TEXT[currentLanguage] || WORKSPACE_TEXT.en;
  const value = bundle[key] ?? WORKSPACE_TEXT.en[key];
  return typeof value === "function" ? value(...args) : value;
}

function workspaceDiseaseName(item) {
  if (!item) return "";
  return currentLanguage === "ko"
    ? DISEASE_NAMES_KO[item.slug] || item.display_name || item.slug
    : item.display_name || item.slug;
}

function isDiseaseSelectable(item) {
  return Boolean(item && item.enabled !== false && item.available_for_individual && item.density);
}

function diseasePercentile(item) {
  const value = Number(item?.density?.percentile);
  return Number.isFinite(value) ? value : null;
}

function formatWorkspacePercentile(fraction) {
  return `${(fraction * 100).toFixed(1)}%`;
}

// Blue (low) to grey (middle) to red (high), as on the Overview cards.
function workspacePercentileColor(fraction) {
  const dark = document.body.classList.contains("dark-theme");
  const low = dark ? [91, 169, 224] : [42, 123, 181];
  const middle = dark ? [151, 164, 176] : [111, 127, 141];
  const high = dark ? [244, 125, 115] : [196, 67, 58];
  const value = Math.max(0, Math.min(1, fraction));
  const [from, to, amount] = value <= 0.5 ? [low, middle, value * 2] : [middle, high, (value - 0.5) * 2];
  const rgb = from.map((channel, index) => Math.round(channel + (to[index] - channel) * amount));
  return `rgb(${rgb.join(", ")})`;
}

function panelCounts(item) {
  const findings = item?.panel_findings || {};
  return {
    alerts: Number(findings.alert_count) || 0,
    carriers: Number(findings.carrier_count) || 0,
  };
}

function rareBadgesHtml(item) {
  const { alerts, carriers } = panelCounts(item);
  const badges = [];
  if (alerts) badges.push(`<span class="ws-badge ws-badge--alert">${escapeHtml(wt("alert"))}${alerts > 1 ? ` ${alerts}` : ""}</span>`);
  if (carriers) badges.push(`<span class="ws-badge ws-badge--carrier">${escapeHtml(wt("carrier"))}${carriers > 1 ? ` ${carriers}` : ""}</span>`);
  return badges.join("");
}

// Highest percentile first; diseases without an applicable model last, in
// registry order.
function orderedDiseases() {
  const selectable = workspaceState.diseases.filter(isDiseaseSelectable);
  const others = workspaceState.diseases.filter((item) => !isDiseaseSelectable(item));
  selectable.sort((a, b) => diseasePercentile(b) - diseasePercentile(a));
  return [...selectable, ...others];
}

function renderDiseaseList() {
  const list = $("workspace-disease-list");
  if (!list) return;
  $("workspace-diseases-heading").textContent = wt("diseases");
  if (!currentIndividualId) {
    list.innerHTML = `<p class="ws-muted">${escapeHtml(wt("selectIndividual"))}</p>`;
    return;
  }
  if (workspaceState.loading && !workspaceState.diseases.length) {
    list.innerHTML = `<p class="ws-muted">${escapeHtml(wt("loading"))}</p>`;
    return;
  }
  if (workspaceState.failed) {
    list.innerHTML = `<p class="ws-muted">${escapeHtml(wt("loadFailed"))}</p>`;
    return;
  }
  const active = getActiveDiseaseSlug();
  list.innerHTML = orderedDiseases().map((item) => {
    const name = escapeHtml(workspaceDiseaseName(item));
    const badges = rareBadgesHtml(item);
    if (!isDiseaseSelectable(item)) {
      const status = item.enabled === false ? wt("noData") : wt("notApplicable");
      return `
        <div class="ws-disease is-unavailable" role="listitem" title="${escapeHtml(item.unavailable_reason || wt("notApplicableReason"))}">
          <div class="ws-disease__line">
            <span class="ws-disease__name">${name}</span>
            <span class="ws-disease__status">${escapeHtml(status)}</span>
          </div>
          ${badges ? `<div class="ws-disease__badges">${badges}</div>` : ""}
        </div>`;
    }
    const fraction = diseasePercentile(item);
    const shown = formatWorkspacePercentile(fraction);
    const color = workspacePercentileColor(fraction);
    const isActive = item.slug === active;
    return `
      <button type="button" role="listitem" class="ws-disease${isActive ? " is-active" : ""}"
              data-disease="${escapeHtml(item.slug)}" aria-current="${isActive ? "true" : "false"}"
              aria-label="${escapeHtml(wt("percentileAria", workspaceDiseaseName(item), shown))}"
              ${conversationBusy ? "disabled" : ""}>
        <div class="ws-disease__line">
          <span class="ws-disease__name">${name}</span>
          <span class="ws-disease__pct" style="color:${color}">${escapeHtml(shown)}</span>
        </div>
        <div class="ws-disease__line">
          <span class="ws-track" aria-hidden="true"><span class="ws-track__mark" style="left:${(fraction * 100).toFixed(1)}%; background:${color}"></span></span>
          ${badges ? `<span class="ws-disease__badges">${badges}</span>` : ""}
        </div>
      </button>`;
  }).join("");
}

function traitIsTail(trait) {
  const value = Number(trait?.percentile);
  return Number.isFinite(value)
    && (value >= 100 - WORKSPACE_TRAIT_TAIL_PERCENT || value <= WORKSPACE_TRAIT_TAIL_PERCENT);
}

function renderTraits() {
  const container = $("workspace-traits");
  if (!container) return;
  const groups = workspaceState.traits?.groups || [];
  if (!groups.length) {
    container.hidden = true;
    container.innerHTML = "";
    return;
  }
  container.hidden = false;
  const names = TRAIT_GROUP_NAMES[currentLanguage] || TRAIT_GROUP_NAMES.en;
  const total = groups.reduce((sum, group) => sum + (group.traits || []).length, 0);
  container.innerHTML = `
    <h2 class="workspace-eyebrow">${escapeHtml(wt("traits", total))}</h2>
    ${groups.map((group) => {
      const traits = group.traits || [];
      const flagged = traits.filter(traitIsTail).length;
      const isOpen = workspaceState.openTraitGroup === group.key;
      const rows = isOpen ? traits.map((trait) => {
        const value = Number(trait.percentile);
        const known = Number.isFinite(value);
        const shown = known ? value.toFixed(1) : "—";
        // Full name on hover as well; the name itself wraps instead of being cut.
        return `
          <div class="ws-trait" title="${escapeHtml(`${trait.label}: ${shown}`)}">
            <span class="ws-trait__name">${escapeHtml(trait.label)}</span>
            <span class="ws-trait__pct${traitIsTail(trait) ? " is-tail" : ""}">${shown}</span>
            <span class="ws-track ws-trait__track" aria-hidden="true">${known ? `<span class="ws-track__mark" style="left:${Math.min(100, Math.max(0, value)).toFixed(1)}%; background:${workspacePercentileColor(value / 100)}"></span>` : ""}</span>
          </div>`;
      }).join("") : "";
      return `
        <div class="ws-trait-group${isOpen ? " is-open" : ""}">
          <button type="button" class="ws-trait-group__toggle" data-trait-group="${escapeHtml(group.key)}" aria-expanded="${isOpen}">
            <span class="ws-trait-group__caret" aria-hidden="true">${isOpen ? "▾" : "▸"}</span>
            <span class="ws-trait-group__name">${escapeHtml(names[group.key] || group.key)}</span>
            <span class="ws-muted">(${traits.length})</span>
            ${flagged ? `<span class="ws-trait-group__flag">${escapeHtml(wt("flagged", flagged))}</span>` : ""}
          </button>
          ${isOpen ? `<div class="ws-trait-group__rows">${rows}</div>` : ""}
        </div>`;
    }).join("")}`;
}

function disclaimerButtonHtml() {
  const open = !$("workspace-disclaimer")?.hidden;
  const label = escapeHtml(wt("disclaimerButton"));
  return `<button type="button" class="ws-strip__disclaimer-btn" aria-controls="workspace-disclaimer" aria-expanded="${open}" aria-label="${label}" title="${label}">
      <span class="material-symbols-outlined" aria-hidden="true">warning</span></button>`;
}

function renderStrip() {
  const strip = $("workspace-strip");
  if (!strip) return;
  // dashboard.js sets currentIndividualId a moment after first paint; the URL
  // already names the individual, so use it to avoid hiding the strip briefly.
  const individualId = currentIndividualId || new URLSearchParams(window.location.search).get("individual_id");
  if (!individualId) {
    strip.innerHTML = "";
    strip.hidden = true;
    return;
  }
  strip.hidden = false;
  if (!currentIndividualId || !workspaceState.diseases.length) {
    // Data still loading: show the ID now so the strip keeps its final height
    // and the columns below do not jump when the counts arrive.
    strip.innerHTML = `
    <div class="ws-strip__who">
      <span class="material-symbols-outlined ws-strip__icon" aria-hidden="true">person</span>
      <div>
        <div class="ws-strip__id">${escapeHtml(individualId)}</div>
        <div class="ws-muted">&nbsp;</div>
      </div>
    </div>
    ${disclaimerButtonHtml()}`;
    return;
  }
  const diseases = workspaceState.diseases.filter((item) => item.enabled !== false);
  const selectable = diseases.filter(isDiseaseSelectable);
  const top = selectable.filter((item) => diseasePercentile(item) >= WORKSPACE_TOP_PERCENTILE).length;
  const alertPanels = workspaceState.diseases.filter((item) => panelCounts(item).alerts > 0).length;
  const carrierPanels = workspaceState.diseases.filter((item) => panelCounts(item).carriers > 0).length;
  const traitGroups = workspaceState.traits?.groups || [];
  const traits = traitGroups.flatMap((group) => group.traits || []);
  const traitTails = traits.filter(traitIsTail).length;
  const details = [wt("modelsApply", selectable.length, diseases.length)];
  if (traits.length) details.push(wt("traitCount", traits.length));
  const chips = [];
  if (top) chips.push(`<span class="ws-chip ws-chip--high">${escapeHtml(wt("chipTop10", top))}</span>`);
  if (alertPanels) chips.push(`<span class="ws-chip ws-chip--alert">${escapeHtml(wt("chipAlert", alertPanels))}</span>`);
  if (carrierPanels) chips.push(`<span class="ws-chip">${escapeHtml(wt("chipCarrier", carrierPanels))}</span>`);
  if (traitTails) chips.push(`<span class="ws-chip">${escapeHtml(wt("chipTraits", traitTails, traits.length))}</span>`);
  strip.innerHTML = `
    <div class="ws-strip__who">
      <span class="material-symbols-outlined ws-strip__icon" aria-hidden="true">person</span>
      <div>
        <div class="ws-strip__id">${escapeHtml(currentIndividualId)}</div>
        <div class="ws-muted">${escapeHtml(details.join(", "))}</div>
      </div>
    </div>
    <div class="ws-strip__chips">${chips.join("")}</div>
    ${disclaimerButtonHtml()}`;
}

function renderEvidenceHeading() {
  const title = $("workspace-evidence-title");
  const badges = $("workspace-evidence-badges");
  const item = workspaceState.diseases.find((entry) => entry.slug === getActiveDiseaseSlug());
  const name = item ? workspaceDiseaseName(item) : activeDiseaseDisplayName();
  if (title) title.textContent = name;
  // The percentile is shown in the disease list and under the density plot,
  // so the heading carries only the rare-variant panel badges.
  if (badges) badges.innerHTML = item ? rareBadgesHtml(item) : "";
  const context = $("workspace-chat-context");
  if (context) {
    context.hidden = !currentIndividualId;
    context.textContent = currentIndividualId ? name : "";
    context.title = wt("chatContextTitle");
  }
  const suffix = $("workspace-title-suffix");
  if (suffix) suffix.textContent = wt("titleSuffix");
}

function formatContribution(value) {
  const magnitude = Math.abs(value);
  const text = magnitude >= 100 ? magnitude.toFixed(0)
    : magnitude >= 1 ? magnitude.toFixed(2)
      : magnitude.toPrecision(2);
  return `${value < 0 ? "\u2212" : value > 0 ? "+" : ""}${text}`;
}

function geneRowsHtml(rows, scale) {
  return rows.map((row) => {
    const value = Number(row.contribution);
    const width = scale > 0 ? Math.max(1.5, (Math.abs(value) / scale) * 50) : 0;
    const side = value < 0 ? "neg" : "pos";
    const shown = formatContribution(value);
    return `<div class="ws-gene" title="${escapeHtml(`${row.gene}: ${shown}`)}">
        <span class="ws-gene__name">${escapeHtml(row.gene)}</span>
        <span class="ws-gene__track" aria-hidden="true"><span class="ws-gene__bar ws-gene__bar--${side}" style="width:${width.toFixed(1)}%"></span></span>
        <span class="ws-gene__value">${escapeHtml(shown)}</span>
      </div>`;
  }).join("");
}

// Diverging bars around zero, one scale for both groups so lengths compare.
function renderGenes() {
  const title = $("workspace-genes-title");
  if (title) title.textContent = wt("genesTitle");
  const expand = $("manhattan-popout-btn");
  if (expand) {
    expand.title = wt("genesExpand");
    expand.setAttribute("aria-label", wt("genesExpand"));
  }
  const box = $("workspace-genes");
  if (!box) return;
  const state = workspaceState.genes;
  if (state.failed) {
    box.innerHTML = `<div class="viz-empty-state"><p>${escapeHtml(wt("genesFailed"))}</p></div>`;
    return;
  }
  if (!state.data) {
    box.innerHTML = '<div class="viz-empty-state visualization-prompt"><span class="loading-spinner" aria-hidden="true"></span></div>';
    return;
  }
  const top = state.data.top || [];
  const bottom = state.data.bottom || [];
  const scale = Math.max(0, ...[...top, ...bottom].map((row) => Math.abs(Number(row.contribution)) || 0));
  box.innerHTML = `
    <div class="ws-genes__group">${escapeHtml(wt("genesHigh"))}</div>
    ${geneRowsHtml(top, scale)}
    <div class="ws-genes__group">${escapeHtml(wt("genesLow"))}</div>
    ${geneRowsHtml(bottom, scale)}
    <p class="ws-genes__note">${escapeHtml(wt("genesNote"))}</p>`;
}

async function loadGeneRanking(pid) {
  const disease = getActiveDiseaseSlug();
  const cohort = getActiveCohortSlug();
  const key = `${cohort}|${pid}|${disease}`;
  const state = workspaceState.genes;
  if (state.key === key && (state.data || state.failed)) {
    renderGenes();
    return;
  }
  const requestId = ++state.requestId;
  state.key = key;
  state.data = null;
  state.failed = false;
  renderGenes();
  try {
    const data = await postJSON("/api/gene-ranking", { individual_id: pid, disease, cohort });
    if (requestId !== state.requestId) return;
    state.data = data;
  } catch (error) {
    console.warn("Gene ranking unavailable:", error);
    if (requestId !== state.requestId) return;
    state.failed = true;
  }
  renderGenes();
}

function ordinalPercentile(fraction) {
  // Rounded and kept within 1-99 so the label never claims "0th" or "100th".
  const value = Math.min(99, Math.max(1, Math.round(fraction * 100)));
  if (currentLanguage === "ko") return `${value}번째`;
  const tens = value % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[value % 10] || "th");
  return `${value}${suffix}`;
}

function niceTicks(min, max) {
  const span = max - min;
  if (!(span > 0)) return [];
  const raw = span / 6;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((candidate) => candidate >= raw) || raw;
  const ticks = [];
  for (let tick = Math.ceil(min / step) * step; tick <= max + 1e-9; tick += step) ticks.push(Number(tick.toFixed(6)));
  return ticks;
}

function formatSigned(value, digits) {
  const text = Math.abs(value).toFixed(digits);
  return `${value < 0 ? "\u2212" : value > 0 ? "+" : ""}${text}`;
}

// Static SVG version of the cohort PRS density (design option A): the area
// left of the individual is shaded, so the percentile reads as the share of
// the cohort below them. The shading follows the smoothed curve, so it only
// approximates the percentile; the number shown is the supplied rank.
function densitySvg(density) {
  const xs = (density.density?.x || []).map(Number);
  const ys = (density.density?.y || []).map(Number);
  const value = Number(density.prs_value);
  if (xs.length < 2 || xs.length !== ys.length || !Number.isFinite(value)) return "";
  const width = 300;
  const height = 112;
  const base = height - 4;
  const xMin = xs[0];
  const xMax = xs[xs.length - 1];
  const yMax = Math.max(...ys) || 1;
  const sx = (x) => ((x - xMin) / (xMax - xMin)) * width;
  // Headroom above the peak keeps the percentile label clear of the curve.
  const sy = (y) => base - (y / yMax) * (base - 24);
  const points = xs.map((x, i) => [sx(x), sy(ys[i])]);
  const path = (list) => list.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = (list) => (list.length ? `${path(list)} L${list[list.length - 1][0].toFixed(1)},${base} L${list[0][0].toFixed(1)},${base} Z` : "");
  const markerX = Math.min(width, Math.max(0, sx(value)));
  const below = points.filter(([x]) => x <= markerX);
  const after = xs.findIndex((x) => x >= value);
  let markerDensity = ys[ys.length - 1];
  if (after === 0) markerDensity = ys[0];
  else if (after > 0) {
    const t = (value - xs[after - 1]) / (xs[after] - xs[after - 1]);
    markerDensity = ys[after - 1] + t * (ys[after] - ys[after - 1]);
  }
  if (below.length) below.push([markerX, sy(markerDensity)]);
  const label = ordinalPercentile(Number(density.percentile));
  const ticks = niceTicks(xMin, xMax).map((tick) => `<text class="ws-density__tick" x="${sx(tick).toFixed(1)}" y="${height + 10}" text-anchor="middle">${escapeHtml(formatSigned(tick, Number.isInteger(tick) ? 0 : 1))}</text>`).join("");
  return `<svg class="ws-density__svg" viewBox="0 0 ${width} ${height + 14}" role="img" aria-label="${escapeHtml(wt("densityAria", label))}">
      <line class="ws-density__axis" x1="0" y1="${base}" x2="${width}" y2="${base}"></line>
      <path class="ws-density__area" d="${area(points)}"></path>
      <path class="ws-density__below" d="${area(below)}"></path>
      <path class="ws-density__curve" d="${path(points)}"></path>
      <line class="ws-density__marker" x1="${markerX.toFixed(1)}" y1="6" x2="${markerX.toFixed(1)}" y2="${base}"></line>
      <circle class="ws-density__dot" cx="${markerX.toFixed(1)}" cy="${sy(markerDensity).toFixed(1)}" r="3.5"></circle>
      ${ticks}
    </svg>`;
}

function renderDensity() {
  const box = $("workspace-density");
  if (!box) return;
  const state = workspaceState.density;
  if (state.failed) {
    box.innerHTML = `<div class="viz-empty-state"><p>${escapeHtml(wt("densityFailed"))}</p></div>`;
    return;
  }
  const svg = state.data ? densitySvg(state.data) : "";
  if (!svg) {
    box.innerHTML = '<div class="viz-empty-state visualization-prompt"><span class="loading-spinner" aria-hidden="true"></span></div>';
    return;
  }
  const cohortSize = Array.isArray(state.data.cohort_prs) ? state.data.cohort_prs.length : null;
  box.innerHTML = `${svg}
    <div class="ws-density__metrics">
      <div>${escapeHtml(wt("densityPercentile"))}<b>${escapeHtml(formatWorkspacePercentile(Number(state.data.percentile)))}</b></div>
      <div>${escapeHtml(wt("densityZ"))}<b>${escapeHtml(formatSigned(Number(state.data.prs_value), 2))}</b></div>
      ${cohortSize ? `<div>${escapeHtml(wt("densityCohort"))}<b>${cohortSize.toLocaleString()}</b></div>` : ""}
    </div>`;
}

async function loadDensity(pid) {
  const key = `${getActiveCohortSlug()}|${pid}|${getActiveDiseaseSlug()}`;
  const state = workspaceState.density;
  if (state.key === key && (state.data || state.failed)) {
    renderDensity();
    return;
  }
  const requestId = ++state.requestId;
  state.key = key;
  state.data = null;
  state.failed = false;
  renderDensity();
  try {
    // Shares dashboard.js's plot request (and its cache) instead of fetching twice.
    await loadPlotsForIndividual(pid);
  } catch (error) {
    console.warn("Density unavailable:", error);
  }
  if (requestId !== state.requestId) return;
  if (currentDensityData) state.data = currentDensityData;
  else state.failed = true;
  renderDensity();
}

function refreshEvidence(pid) {
  void loadDensity(pid);
  void loadGeneRanking(pid);
}

function renderWorkspace() {
  renderStrip();
  renderDiseaseList();
  renderTraits();
  renderEvidenceHeading();
  renderDensity();
  renderGenes();
}

async function loadWorkspaceData(pid) {
  const requestId = ++workspaceState.requestId;
  workspaceState.loading = true;
  workspaceState.failed = false;
  workspaceState.diseases = [];
  workspaceState.traits = null;
  renderWorkspace();
  const cohort = getActiveCohortSlug();
  try {
    const [overview, traits] = await Promise.all([
      postJSON("/api/disease-risk-overview", { individual_id: pid, cohort }),
      cohort === "kpredict"
        ? fetch(`/api/kpredict/trait-overview?${new URLSearchParams({ individual_id: pid })}`)
          .then((res) => (res.ok ? res.json() : null))
          .catch(() => null)
        : Promise.resolve(null),
    ]);
    if (requestId !== workspaceState.requestId) return;
    workspaceState.diseases = Array.isArray(overview.diseases) ? overview.diseases : [];
    workspaceState.traits = traits;
  } catch (error) {
    console.warn("Workspace data unavailable:", error);
    if (requestId !== workspaceState.requestId) return;
    workspaceState.failed = true;
  } finally {
    if (requestId === workspaceState.requestId) workspaceState.loading = false;
  }
  renderWorkspace();

  if (pid !== currentIndividualId) return;
  // A URL without a disease, or with one that does not apply to this
  // individual, opens the highest-percentile applicable disease instead.
  const active = workspaceState.diseases.find((item) => item.slug === getActiveDiseaseSlug());
  if (isDiseaseSelectable(active)) {
    refreshEvidence(pid);
    return;
  }
  const first = orderedDiseases().find(isDiseaseSelectable);
  if (first) await switchDisease(first.slug);
}

function onWorkspaceContextChanged() {
  // dashboard.js resets the plots right after announcing an individual
  // change, so act on the next tick.
  window.setTimeout(() => {
    const pid = currentIndividualId;
    const key = `${getActiveCohortSlug()}|${pid || ""}`;
    if (pid && key !== workspaceState.loadedKey) {
      workspaceState.loadedKey = key;
      void loadWorkspaceData(pid);
    } else {
      renderWorkspace();
    }
    // Plots wait for the disease list, so a disease that does not apply to
    // this individual is never requested.
    if (pid && !workspaceState.loading) {
      const active = workspaceState.diseases.find((item) => item.slug === getActiveDiseaseSlug());
      if (isDiseaseSelectable(active)) refreshEvidence(pid);
    }
  }, 0);
}

document.addEventListener("xprs:context-changed", onWorkspaceContextChanged);
document.addEventListener("xprs:busy-changed", renderDiseaseList);
document.addEventListener("xprs:ui-text-updated", renderWorkspace);
document.addEventListener("xprs:theme-changed", renderWorkspace);

document.addEventListener("click", (event) => {
  const disease = event.target.closest?.(".ws-disease[data-disease]");
  if (disease && !disease.disabled) {
    void switchDisease(disease.dataset.disease).then(renderWorkspace);
    return;
  }
  const group = event.target.closest?.(".ws-trait-group__toggle");
  if (group) {
    const key = group.dataset.traitGroup;
    workspaceState.openTraitGroup = workspaceState.openTraitGroup === key ? null : key;
    renderTraits();
  }
});

// ----------------------------
// Individual picker and disclaimer popovers
// ----------------------------
// The picker reuses the former modal's elements (dashboard.js opens and closes
// it); here it is placed under the header button and a pick applies at once.
function placeBelow(panel, anchor, panelWidth) {
  if (!panel || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  const left = Math.max(16, Math.min(rect.right - panelWidth, window.innerWidth - panelWidth - 16));
  panel.style.top = `${Math.round(rect.bottom + 6)}px`;
  panel.style.left = `${Math.round(left)}px`;
}

function isPickerOpen() {
  return Boolean($("landing-overlay")?.classList.contains("is-open"));
}

function placePicker() {
  const overlay = $("landing-overlay");
  const panel = overlay?.querySelector(".ws-picker__panel");
  if (!overlay || !panel || !isPickerOpen()) return;
  placeBelow(overlay, $("individual-selector-btn"), panel.offsetWidth || 300);
}

function placeDisclaimer() {
  const panel = $("workspace-disclaimer");
  if (!panel || panel.hidden) return;
  placeBelow(panel, document.querySelector(".ws-strip__disclaimer-btn"), panel.offsetWidth || 380);
}

function setDisclaimerOpen(open) {
  const panel = $("workspace-disclaimer");
  if (!panel) return;
  panel.hidden = !open;
  document.querySelectorAll(".ws-strip__disclaimer-btn").forEach((btn) => btn.setAttribute("aria-expanded", String(open)));
  placeDisclaimer();
}

function commitPickedIndividual() {
  if (!getSelectedIndividualId()) return;
  void changeIndividual();
}

function wireIndividualPicker() {
  const overlay = $("landing-overlay");
  if (!overlay) return;
  new MutationObserver(() => {
    if (!isPickerOpen()) return;
    placePicker();
    const search = $("individual-search");
    if (search && document.activeElement !== search) {
      search.focus();
      search.select();
    }
  }).observe(overlay, { attributes: true, attributeFilter: ["class"] });
  placePicker();

  const select = $("individual-id");
  select?.addEventListener("click", (event) => {
    if (event.target instanceof HTMLOptionElement) commitPickedIndividual();
  });
  select?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitPickedIndividual();
    }
  });
  $("individual-search")?.addEventListener("keydown", (event) => {
    if (!select || !select.options.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (select.selectedIndex < 0) select.selectedIndex = 0;
      select.focus();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (select.selectedIndex < 0) select.selectedIndex = 0;
      commitPickedIndividual();
    }
  });

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (target.closest?.(".ws-strip__disclaimer-btn")) {
      setDisclaimerOpen($("workspace-disclaimer")?.hidden ?? false);
      return;
    }
    if (!target.closest?.("#workspace-disclaimer")) setDisclaimerOpen(false);
    if (isPickerOpen() && !target.closest?.(".ws-picker__panel") && !target.closest?.("#individual-selector-btn")) {
      closeLandingModal();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setDisclaimerOpen(false);
  });
  window.addEventListener("resize", () => {
    placePicker();
    placeDisclaimer();
  });
}

wireIndividualPicker();

// Authors line in the abstract viewer: click toggles between one line and
// the full author list (the title attribute holds the full list).
document.addEventListener("click", (event) => {
  const line = event.target.closest?.("#paper-body .paper-view__header .paper-meta:not(.paper-meta--secondary)");
  if (!line) return;
  const full = line.getAttribute("title") || "";
  if (!line.dataset.shortText) line.dataset.shortText = line.textContent.trim();
  const expand = !line.classList.contains("is-expanded");
  line.classList.toggle("is-expanded", expand);
  line.textContent = expand && full ? full : line.dataset.shortText;
});

// ----------------------------
// PDF figures
// ----------------------------
// The PDF report embeds PNG versions of the workspace's own charts. These SVGs
// carry their styling inline (no page CSS inside an <img>), always use the
// light palette, and write the key figures into the image.
const PDF_FONT = "Inter, 'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', Helvetica, Arial, sans-serif";

function pdfDensitySvg(density) {
  const xs = (density?.density?.x || []).map(Number);
  const ys = (density?.density?.y || []).map(Number);
  const value = Number(density?.prs_value);
  if (xs.length < 2 || xs.length !== ys.length || !Number.isFinite(value)) return null;
  const width = 900;
  const plotTop = 20;
  const base = 330;
  const height = 430;
  const xMin = xs[0];
  const xMax = xs[xs.length - 1];
  const yMax = Math.max(...ys) || 1;
  const sx = (x) => 20 + ((x - xMin) / (xMax - xMin)) * (width - 40);
  const sy = (y) => base - (y / yMax) * (base - plotTop - 20);
  const points = xs.map((x, i) => [sx(x), sy(ys[i])]);
  const path = (list) => list.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = (list) => (list.length ? `${path(list)} L${list[list.length - 1][0].toFixed(1)},${base} L${list[0][0].toFixed(1)},${base} Z` : "");
  const markerX = Math.min(sx(xMax), Math.max(sx(xMin), sx(value)));
  const after = xs.findIndex((x) => x >= value);
  let markerDensity = ys[ys.length - 1];
  if (after === 0) markerDensity = ys[0];
  else if (after > 0) {
    const t = (value - xs[after - 1]) / (xs[after] - xs[after - 1]);
    markerDensity = ys[after - 1] + t * (ys[after] - ys[after - 1]);
  }
  const below = points.filter(([x]) => x <= markerX);
  if (below.length) below.push([markerX, sy(markerDensity)]);
  const ticks = niceTicks(xMin, xMax).map((tick) => `<text x="${sx(tick).toFixed(1)}" y="${base + 26}" font-size="17" fill="#6b7a88" text-anchor="middle">${escapeHtml(formatSigned(tick, Number.isInteger(tick) ? 0 : 1))}</text>`).join("");
  const cohortSize = Array.isArray(density.cohort_prs) ? density.cohort_prs.length : null;
  const figures = [
    `${wt("densityPercentile")} ${formatWorkspacePercentile(Number(density.percentile))}`,
    `${wt("densityZ")} ${formatSigned(value, 2)}`,
    cohortSize ? `${wt("densityCohort")} ${cohortSize.toLocaleString()}` : "",
  ].filter(Boolean).join("   ·   ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${PDF_FONT}">
    <rect width="${width}" height="${height}" fill="#ffffff"/>
    <line x1="20" y1="${base}" x2="${width - 20}" y2="${base}" stroke="#c9d3dc" stroke-width="1.5"/>
    <path d="${area(points)}" fill="#e6eef5"/>
    <path d="${area(below)}" fill="#c9dbea"/>
    <path d="${path(points)}" fill="none" stroke="#5b87b0" stroke-width="3"/>
    <line x1="${markerX.toFixed(1)}" y1="${plotTop}" x2="${markerX.toFixed(1)}" y2="${base}" stroke="#d64541" stroke-width="4"/>
    <circle cx="${markerX.toFixed(1)}" cy="${sy(markerDensity).toFixed(1)}" r="7" fill="#d64541"/>
    ${ticks}
    <text x="${width / 2}" y="${base + 54}" font-size="17" fill="#6b7a88" text-anchor="middle">${escapeHtml(density.x_label || "PRS")}</text>
    <text x="${width / 2}" y="${height - 14}" font-size="21" font-weight="700" fill="#25343b" text-anchor="middle">${escapeHtml(figures)}</text>
  </svg>`;
  return { svg, width, height };
}

function pdfGeneChartSvg(ranking) {
  const top = ranking?.top || [];
  const bottom = ranking?.bottom || [];
  if (!top.length && !bottom.length) return null;
  const width = 900;
  const rowHeight = 32;
  const groupHeight = 38;
  const nameWidth = 210;
  const valueWidth = 110;
  const trackLeft = nameWidth + 10;
  const trackWidth = width - trackLeft - valueWidth - 10;
  const center = trackLeft + trackWidth / 2;
  const scale = Math.max(0, ...[...top, ...bottom].map((row) => Math.abs(Number(row.contribution)) || 0));
  let y = 12;
  const parts = [];
  const group = (title, rows) => {
    if (!rows.length) return;
    parts.push(`<text x="0" y="${y + 24}" font-size="17" font-weight="800" fill="#6b7a88" letter-spacing="1">${escapeHtml(title.toUpperCase())}</text>`);
    y += groupHeight;
    rows.forEach((row) => {
      const value = Number(row.contribution);
      const length = scale > 0 ? Math.max(3, (Math.abs(value) / scale) * (trackWidth / 2)) : 0;
      const x = value < 0 ? center - length : center;
      const mid = y + rowHeight / 2;
      parts.push(`<text x="0" y="${mid + 6}" font-size="18" font-weight="600" fill="#25343b">${escapeHtml(row.gene)}</text>`);
      parts.push(`<rect x="${x.toFixed(1)}" y="${(mid - 9).toFixed(1)}" width="${length.toFixed(1)}" height="18" rx="3" fill="${value < 0 ? "#6b9ccc" : "#d9824a"}"/>`);
      parts.push(`<text x="${width}" y="${mid + 6}" font-size="17" fill="#4a5a68" text-anchor="end">${escapeHtml(formatContribution(value))}</text>`);
      y += rowHeight;
    });
    y += 6;
  };
  group(wt("genesHigh"), top);
  group(wt("genesLow"), bottom);
  const height = Math.round(y + 8);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${PDF_FONT}">
    <rect width="${width}" height="${height}" fill="#ffffff"/>
    <line x1="${center}" y1="40" x2="${center}" y2="${height - 6}" stroke="#c9d3dc" stroke-width="1.5"/>
    ${parts.join("")}
  </svg>`;
  return { svg, width, height };
}

function svgToPngDataUrl(figure, scale = 2) {
  if (!figure) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = figure.width * scale;
      canvas.height = figure.height * scale;
      const context = canvas.getContext("2d");
      context.scale(scale, scale);
      context.drawImage(image, 0, 0, figure.width, figure.height);
      resolve(canvas.toDataURL("image/png"));
    };
    image.onerror = () => resolve(null);
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(figure.svg)}`;
  });
}

// Called by dashboard.js when the PDF report is downloaded.
async function workspacePdfImages(pid) {
  if (!pid) return { density: null, geneChart: null };
  await Promise.all([loadDensity(pid), loadGeneRanking(pid)]);
  const [density, geneChart] = await Promise.all([
    svgToPngDataUrl(pdfDensitySvg(workspaceState.density.data)),
    svgToPngDataUrl(pdfGeneChartSvg(workspaceState.genes.data)),
  ]);
  return { density, geneChart };
}
