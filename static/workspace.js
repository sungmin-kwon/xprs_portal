// Individual workspace (/individual): one page per individual across diseases.
//
// dashboard.js still runs the chat, plots, rare-variant panel and references,
// and keeps one conversation per individual. This script adds what is specific to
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
    percentileHint: "Percentile within the cohort for this disease's own PRS model; not comparable as risk across diseases.",
    summarised: "Summarised",
    modelsApply: (applicable, total) => `${applicable} of ${total} disease models apply`,
    traitCount: (count) => `${count} continuous traits`,
    chipTop10: (count) => `${count} ${count === 1 ? "disease" : "diseases"} in the top 10%`,
    chipAlert: (count) => `Rare-variant alert in ${count} disease ${count === 1 ? "panel" : "panels"}`,
    chipCarrier: (count) => `Carrier finding in ${count} disease ${count === 1 ? "panel" : "panels"}`,
    chipTraits: (count, total) => `${count} of ${total} traits in top/bottom 5%`,
    flagged: (count) => `${count} in top/bottom 5%`,
    standoutTop: "Diseases in the top 10% of the cohort",
    standoutAlert: "Rare-variant alerts in disease panels",
    standoutCarrier: "Carrier findings in disease panels",
    standoutTraits: "Traits in the top or bottom 5%",
    standoutPrsNote: "Each percentile is this individual's position within the cohort for one disease model. It is not a disease probability, and percentiles are not comparable as risk across diseases.",
    standoutRareNote: "Rare-variant findings are listed separately from the PRS and are never combined with it.",
    standoutTraitNote: "A high or low trait percentile is not a risk in itself.",
    standoutSelect: "Select this disease",
    standoutShowTrait: "Show in the trait list",
    disclaimerButton: "Not a diagnostic tool",
    loading: "Loading…",
    loadFailed: "Could not load this individual's results.",
    selectIndividual: "Select an individual to begin.",
    filterButton: "Filter",
    filterDisease: "Disease",
    filterBand: "Percentile band",
    filterOrder: "Order",
    filterRare: "Rare-variant status",
    filterGene: "Gene with a panel finding",
    filterApply: "Apply",
    filterCancel: "Cancel",
    filterClear: "Clear filter",
    filterApplying: "Searching the cohort…",
    filterFailed: "The filter could not be applied.",
    filterNote: "Percentiles are positions within the applicable K-PREDICT cohort, not disease probabilities.",
    filterSummary: (disease, band, extra, count) => `${disease} · ${band}${extra ? ` · ${extra}` : ""} · ${count}`,
    filterActive: "Picker filter active",
    bands: {
      top_1: "Top 1%", top_5: "Top 5%", top_10: "Top 10%", top_25: "Top 25%", middle_50: "Middle 50%",
      bottom_25: "Bottom 25%", bottom_10: "Bottom 10%", bottom_5: "Bottom 5%", bottom_1: "Bottom 1%",
      all: "All applicable",
    },
    orders: { desc: "Highest first", asc: "Lowest first" },
    rareStatuses: {
      all: "Any", finding: "Any panel finding", alert: "Panel alert", carrier: "Carrier only", none: "No panel finding",
    },
    anyGene: "Any gene",
    panelGeneOption: (gene, alerts, carriers) => `${gene} (${alerts} alert${alerts === 1 ? "" : "s"}, ${carriers} carrier${carriers === 1 ? "" : "s"})`,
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
    percentileHint: "이 질환의 PRS 모델 기준 코호트 내 백분위입니다. 질환 간 위험도로 비교할 수 없습니다.",
    summarised: "요약 작성됨",
    modelsApply: (applicable, total) => `질환 모델 ${total}개 중 ${applicable}개 적용`,
    traitCount: (count) => `연속형 형질 ${count}개`,
    chipTop10: (count) => `상위 10% 질환 ${count}개`,
    chipAlert: (count) => `희귀 변이 주의: 질환 패널 ${count}개`,
    chipCarrier: (count) => `보인자 소견: 질환 패널 ${count}개`,
    chipTraits: (count, total) => `형질 ${total}개 중 ${count}개가 상·하위 5%`,
    flagged: (count) => `상·하위 5% ${count}개`,
    standoutTop: "코호트 상위 10% 질환",
    standoutAlert: "질환 패널의 희귀 변이 주의 소견",
    standoutCarrier: "질환 패널의 보인자 소견",
    standoutTraits: "상·하위 5% 형질",
    standoutPrsNote: "각 백분위는 질환 모델별 코호트 내 이 개인의 상대적 위치입니다. 발병 확률이 아니며, 질환 간 위험도로 비교할 수 없습니다.",
    standoutRareNote: "희귀 변이 소견은 PRS와 별도로 표시되며 PRS와 합산되지 않습니다.",
    standoutTraitNote: "형질 백분위가 높거나 낮다는 것 자체가 위험을 뜻하지는 않습니다.",
    standoutSelect: "이 질환 선택",
    standoutShowTrait: "형질 목록에서 보기",
    disclaimerButton: "진단 도구가 아닙니다",
    loading: "불러오는 중…",
    loadFailed: "이 개인의 결과를 불러오지 못했습니다.",
    selectIndividual: "개인을 선택해 주세요.",
    filterButton: "필터",
    filterDisease: "질환",
    filterBand: "백분위 구간",
    filterOrder: "정렬",
    filterRare: "희귀변이 상태",
    filterGene: "패널 소견이 있는 유전자",
    filterApply: "적용",
    filterCancel: "취소",
    filterClear: "필터 해제",
    filterApplying: "코호트에서 검색하는 중…",
    filterFailed: "필터를 적용하지 못했습니다.",
    filterNote: "백분위는 적용 대상 K-PREDICT 코호트 내 상대적 위치이며, 발병 확률이 아닙니다.",
    filterSummary: (disease, band, extra, count) => `${disease} · ${band}${extra ? ` · ${extra}` : ""} · ${count}명`,
    filterActive: "목록 필터 적용 중",
    bands: {
      top_1: "상위 1%", top_5: "상위 5%", top_10: "상위 10%", top_25: "상위 25%", middle_50: "중간 50%",
      bottom_25: "하위 25%", bottom_10: "하위 10%", bottom_5: "하위 5%", bottom_1: "하위 1%",
      all: "전체 대상자",
    },
    orders: { desc: "높은 순", asc: "낮은 순" },
    rareStatuses: {
      all: "전체", finding: "패널 소견 있음", alert: "패널 주의 소견", carrier: "보인자 소견만", none: "패널 소견 없음",
    },
    anyGene: "모든 유전자",
    panelGeneOption: (gene, alerts, carriers) => `${gene} (주의 ${alerts}, 보인자 ${carriers})`,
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
  standout: null, // open "what stands out" list: top | alert | carrier | traits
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
    const summarised = typeof summarisedDiseases !== "undefined" && summarisedDiseases.has(item.slug);
    const doneMark = summarised
      ? `<span class="material-symbols-outlined ws-disease__done" title="${escapeHtml(wt("summarised"))}" aria-label="${escapeHtml(wt("summarised"))}">check</span>`
      : "";
    return `
      <button type="button" role="listitem" class="ws-disease${isActive ? " is-active" : ""}"
              data-disease="${escapeHtml(item.slug)}" aria-current="${isActive ? "true" : "false"}"
              aria-label="${escapeHtml(wt("percentileAria", workspaceDiseaseName(item), shown))}"
              ${conversationBusy ? "disabled" : ""}>
        <div class="ws-disease__line">
          <span class="ws-disease__name">${name}${doneMark}</span>
          <span class="ws-disease__pct" style="color:${color}" title="${escapeHtml(wt("percentileHint"))}">${escapeHtml(shown)}</span>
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
  const chip = (kind, modifier, text) => {
    const open = workspaceState.standout === kind;
    return `<button type="button" class="ws-chip${modifier}" data-standout="${kind}" aria-haspopup="dialog"
        aria-controls="workspace-standout" aria-expanded="${open}">${escapeHtml(text)}<span class="material-symbols-outlined ws-chip__caret" aria-hidden="true">${open ? "expand_less" : "expand_more"}</span></button>`;
  };
  const chips = [];
  if (top) chips.push(chip("top", " ws-chip--high", wt("chipTop10", top)));
  if (alertPanels) chips.push(chip("alert", " ws-chip--alert", wt("chipAlert", alertPanels)));
  if (carrierPanels) chips.push(chip("carrier", "", wt("chipCarrier", carrierPanels)));
  if (traitTails) chips.push(chip("traits", "", wt("chipTraits", traitTails, traits.length)));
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
  renderStandout();
}

// ----------------------------
// What stands out: the strip's chips open the diseases or traits they count
// ----------------------------
// Built from the data already on the page; nothing is sent to a model. PRS
// percentiles and rare-variant findings stay in separate lists.
function standoutTraitRows() {
  const groups = workspaceState.traits?.groups || [];
  return groups.flatMap((group) => (group.traits || [])
    .filter(traitIsTail)
    .map((trait) => ({ group: group.key, label: trait.label, percentile: Number(trait.percentile) })))
    .sort((a, b) => Math.abs(b.percentile - 50) - Math.abs(a.percentile - 50));
}

function standoutDiseaseRow(item, trailing) {
  const name = escapeHtml(workspaceDiseaseName(item));
  if (!isDiseaseSelectable(item)) {
    const status = item.enabled === false ? wt("noData") : wt("notApplicable");
    return `<li class="ws-standout__item is-unavailable"><span class="ws-standout__name">${name}</span>
      <span class="ws-standout__value">${trailing}<span class="ws-muted">${escapeHtml(status)}</span></span></li>`;
  }
  return `<li><button type="button" class="ws-standout__item" data-standout-disease="${escapeHtml(item.slug)}"
      title="${escapeHtml(wt("standoutSelect"))}"${conversationBusy ? " disabled" : ""}>
      <span class="ws-standout__name">${name}</span><span class="ws-standout__value">${trailing}</span></button></li>`;
}

function standoutContent(kind) {
  const diseases = workspaceState.diseases;
  if (kind === "top") {
    const rows = diseases
      .filter((item) => isDiseaseSelectable(item) && diseasePercentile(item) >= WORKSPACE_TOP_PERCENTILE)
      .sort((a, b) => diseasePercentile(b) - diseasePercentile(a))
      .map((item) => {
        const fraction = diseasePercentile(item);
        return standoutDiseaseRow(item, `<span class="ws-standout__pct" style="color:${workspacePercentileColor(fraction)}">${escapeHtml(formatWorkspacePercentile(fraction))}</span>`);
      });
    return { title: wt("standoutTop"), rows, note: wt("standoutPrsNote") };
  }
  if (kind === "alert" || kind === "carrier") {
    const field = kind === "alert" ? "alerts" : "carriers";
    const rows = diseases
      .filter((item) => panelCounts(item)[field] > 0)
      .sort((a, b) => panelCounts(b)[field] - panelCounts(a)[field])
      .map((item) => {
        const count = panelCounts(item)[field];
        const badge = `<span class="ws-badge ws-badge--${kind}">${escapeHtml(wt(kind))}${count > 1 ? ` ${count}` : ""}</span>`;
        return standoutDiseaseRow(item, badge);
      });
    return { title: wt(kind === "alert" ? "standoutAlert" : "standoutCarrier"), rows, note: wt("standoutRareNote") };
  }
  if (kind === "traits") {
    const names = TRAIT_GROUP_NAMES[currentLanguage] || TRAIT_GROUP_NAMES.en;
    const rows = standoutTraitRows().map((trait) => `
      <li><button type="button" class="ws-standout__item" data-standout-trait-group="${escapeHtml(trait.group)}"
          data-standout-trait="${escapeHtml(trait.label)}" title="${escapeHtml(wt("standoutShowTrait"))}">
        <span class="ws-standout__name">${escapeHtml(trait.label)}<span class="ws-muted"> · ${escapeHtml(names[trait.group] || trait.group)}</span></span>
        <span class="ws-standout__pct">${escapeHtml(trait.percentile.toFixed(1))}</span></button></li>`);
    return { title: wt("standoutTraits"), rows, note: wt("standoutTraitNote") };
  }
  return { title: "", rows: [], note: "" };
}

function placeStandout() {
  const panel = $("workspace-standout");
  if (!panel || panel.hidden) return;
  const chip = document.querySelector(`.ws-chip[data-standout="${workspaceState.standout}"]`);
  if (!chip) return;
  const rect = chip.getBoundingClientRect();
  const width = panel.offsetWidth || 340;
  panel.style.top = `${Math.round(rect.bottom + 6)}px`;
  panel.style.left = `${Math.round(Math.max(16, Math.min(rect.left, window.innerWidth - width - 16)))}px`;
}

function renderStandout() {
  const panel = $("workspace-standout");
  if (!panel) return;
  const kind = workspaceState.standout;
  const content = kind ? standoutContent(kind) : null;
  if (!content?.rows.length || !document.querySelector(`.ws-chip[data-standout="${kind}"]`)) {
    if (kind) workspaceState.standout = null;
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }
  panel.innerHTML = `
    <h3 id="workspace-standout-title">${escapeHtml(content.title)}</h3>
    <ul class="ws-standout__list">${content.rows.join("")}</ul>
    <p class="ws-standout__note">${escapeHtml(content.note)}</p>`;
  panel.hidden = false;
  placeStandout();
}

// Updates the chips in place, so a chip keeps keyboard focus when toggled.
function setStandout(kind) {
  if (workspaceState.standout === kind) return;
  workspaceState.standout = kind;
  document.querySelectorAll(".ws-chip[data-standout]").forEach((chip) => {
    const open = chip.dataset.standout === kind;
    chip.setAttribute("aria-expanded", String(open));
    const caret = chip.querySelector(".ws-chip__caret");
    if (caret) caret.textContent = open ? "expand_less" : "expand_more";
  });
  renderStandout();
}

function showTraitInList(groupKey, label) {
  workspaceState.openTraitGroup = groupKey;
  renderTraits();
  const rows = document.querySelectorAll("#workspace-traits .ws-trait");
  const row = [...rows].find((element) => element.querySelector(".ws-trait__name")?.textContent === label);
  const target = row || document.querySelector(`.ws-trait-group__toggle[data-trait-group="${CSS.escape(groupKey)}"]`);
  if (!target) return;
  target.scrollIntoView({ block: "nearest" });
  target.classList.add("is-flash");
  window.setTimeout(() => target.classList.remove("is-flash"), 1600);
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
  // The conversation's intro and summary offer depend on the individual's
  // diseases (dashboard.js).
  if (typeof syncThreadDisease === "function") syncThreadDisease();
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
  workspaceState.standout = null;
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
document.addEventListener("xprs:summaries-changed", renderDiseaseList);
document.addEventListener("xprs:busy-changed", () => {
  renderDiseaseList();
  renderStandout();
});
document.addEventListener("xprs:ui-text-updated", renderWorkspace);
document.addEventListener("xprs:theme-changed", renderWorkspace);

document.addEventListener("click", (event) => {
  const standoutChip = event.target.closest?.(".ws-chip[data-standout]");
  if (standoutChip) {
    const kind = standoutChip.dataset.standout;
    setStandout(workspaceState.standout === kind ? null : kind);
    return;
  }
  const standoutDisease = event.target.closest?.("[data-standout-disease]");
  if (standoutDisease) {
    if (standoutDisease.disabled) return;
    setStandout(null);
    void switchDisease(standoutDisease.dataset.standoutDisease).then(renderWorkspace);
    return;
  }
  const standoutTrait = event.target.closest?.("[data-standout-trait-group]");
  if (standoutTrait) {
    setStandout(null);
    showTraitInList(standoutTrait.dataset.standoutTraitGroup, standoutTrait.dataset.standoutTrait);
    return;
  }
  if (workspaceState.standout && !event.target.closest?.("#workspace-standout")) setStandout(null);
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
  // A match from the picker filter opens on the disease that was searched.
  void changeIndividual({ disease: pickerFilter.active?.disease || "" });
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
    if (event.key !== "Escape") return;
    setDisclaimerOpen(false);
    setStandout(null);
  });
  window.addEventListener("resize", () => {
    placePicker();
    placeDisclaimer();
    placeStandout();
  });
}

wireIndividualPicker();

// ----------------------------
// Picker filter (K-PREDICT)
// ----------------------------
// Narrows the picker's list by one disease's PRS percentile band and its
// panel rare-variant findings (/api/kpredict/individual-risk-filter). The
// filter stays active while moving between individuals, until cleared.
const PICKER_FILTER_BANDS = {
  top_1: [99, 100], top_5: [95, 100], top_10: [90, 100], top_25: [75, 100],
  middle_50: [25, 75], bottom_25: [0, 25], bottom_10: [0, 10], bottom_5: [0, 5],
  bottom_1: [0, 1], all: [0, 100],
};

const pickerFilter = {
  active: null, // {disease, band, order, rareStatus, gene, matchingCount}
  fullList: null, // the unfiltered list, restored on Clear
  percentiles: new Map(), // individual ID -> percentile (0-100) for the filtered disease
  panelGenes: new Map(), // disease slug -> panel gene rows
  requestId: 0,
};

window.individualOptionLabel = (pid) => {
  const percentile = pickerFilter.active ? pickerFilter.percentiles.get(pid) : undefined;
  return Number.isFinite(percentile) ? `${pid}  ·  ${percentile.toFixed(1)}%` : pid;
};

function pickerFilterAvailable() {
  return getActiveCohortSlug() === "kpredict";
}

// All registry diseases: the registry's `enabled` flag describes the public
// cohort's models, while K-PREDICT carries every disease.
function pickerFilterDiseases() {
  return Object.values(diseaseRegistry || {});
}

function pickerFilterDefaults() {
  const diseases = pickerFilterDiseases();
  const current = getActiveDiseaseSlug();
  return {
    disease: diseases.some((item) => item.slug === current) ? current : diseases[0]?.slug || "",
    band: "all",
    order: "desc",
    rareStatus: "all",
    gene: "",
  };
}

function filterSelect(id, entries, selected) {
  const select = document.createElement("select");
  select.id = id;
  entries.forEach(([value, label]) => select.appendChild(new Option(label, value, false, value === selected)));
  return select;
}

function filterField(labelText, control, wide = false) {
  const label = document.createElement("label");
  label.className = `ws-filter__field${wide ? " ws-filter__field--wide" : ""}`;
  const span = document.createElement("span");
  span.textContent = labelText;
  label.append(span, control);
  return label;
}

function renderPickerFilterForm(values) {
  const form = $("picker-filter-form");
  if (!form) return;
  const diseaseSelect = filterSelect(
    "picker-filter-disease",
    pickerFilterDiseases().map((item) => [item.slug, workspaceDiseaseName(item)]),
    values.disease,
  );
  const bandSelect = filterSelect("picker-filter-band", Object.entries(wt("bands")), values.band);
  const orderSelect = filterSelect("picker-filter-order", Object.entries(wt("orders")), values.order);
  const rareSelect = filterSelect("picker-filter-rare", Object.entries(wt("rareStatuses")), values.rareStatus);
  const geneSelect = filterSelect("picker-filter-gene", [["", wt("anyGene")]], "");

  const note = document.createElement("p");
  note.className = "ws-filter__note";
  note.textContent = wt("filterNote");
  const status = document.createElement("p");
  status.id = "picker-filter-status";
  status.className = "ws-filter__status";
  status.setAttribute("role", "status");
  const actions = document.createElement("div");
  actions.className = "ws-filter__actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.id = "picker-filter-cancel";
  cancel.className = "ws-filter__btn";
  cancel.textContent = wt("filterCancel");
  const apply = document.createElement("button");
  apply.type = "submit";
  apply.id = "picker-filter-apply";
  apply.className = "ws-filter__btn ws-filter__btn--primary";
  apply.textContent = wt("filterApply");
  actions.append(cancel, apply);

  form.replaceChildren(
    filterField(wt("filterDisease"), diseaseSelect, true),
    filterField(wt("filterBand"), bandSelect),
    filterField(wt("filterOrder"), orderSelect),
    filterField(wt("filterRare"), rareSelect, true),
    filterField(wt("filterGene"), geneSelect, true),
    note,
    status,
    actions,
  );
  void loadPickerFilterGenes(values.disease, values.gene);
}

async function loadPickerFilterGenes(disease, selected = "") {
  const select = $("picker-filter-gene");
  if (!select || !disease) return;
  let genes = pickerFilter.panelGenes.get(disease);
  if (!genes) {
    // Drop the previous disease's genes at once so they cannot be picked.
    select.replaceChildren(new Option(wt("anyGene"), ""));
    syncPickerFilterRareOptions();
    try {
      const response = await fetch(`/api/kpredict/panel-genes?${new URLSearchParams({ disease })}`);
      if (!response.ok) return;
      const data = await response.json();
      genes = Array.isArray(data.genes) ? data.genes : [];
      pickerFilter.panelGenes.set(disease, genes);
    } catch (_error) {
      return;
    }
  }
  if ($("picker-filter-disease")?.value !== disease) return;
  select.replaceChildren(
    new Option(wt("anyGene"), ""),
    ...genes.map((row) => new Option(wt("panelGeneOption", row.gene, row.alert_count, row.carrier_count), row.gene)),
  );
  select.value = genes.some((row) => row.gene === selected) ? selected : "";
  syncPickerFilterRareOptions();
}

// "No panel finding" cannot be combined with a gene.
function syncPickerFilterRareOptions() {
  const status = $("picker-filter-rare");
  const gene = $("picker-filter-gene")?.value || "";
  const none = status?.querySelector('option[value="none"]');
  if (!status || !none) return;
  none.disabled = Boolean(gene);
  if (gene && status.value === "none") status.value = "finding";
}

function readPickerFilterForm() {
  return {
    disease: $("picker-filter-disease")?.value || "",
    band: $("picker-filter-band")?.value || "all",
    order: $("picker-filter-order")?.value || "desc",
    rareStatus: $("picker-filter-rare")?.value || "all",
    gene: $("picker-filter-gene")?.value || "",
  };
}

function isPickerFilterFormOpen() {
  return !($("picker-filter-form")?.hidden ?? true);
}

function setPickerFilterFormOpen(open) {
  const form = $("picker-filter-form");
  if (!form) return;
  if (open) {
    if (!pickerFilterAvailable()) return;
    renderPickerFilterForm(pickerFilter.active || pickerFilterDefaults());
  } else {
    pickerFilter.requestId += 1; // drop a search still in flight
  }
  form.hidden = !open;
  document.querySelector(".ws-picker__panel")?.classList.toggle("is-filtering", open);
  syncPickerFilterControls();
  placePicker();
  if (open) $("picker-filter-disease")?.focus();
}

function syncPickerFilterControls() {
  const available = pickerFilterAvailable();
  const active = Boolean(pickerFilter.active);
  const toggle = $("picker-filter-toggle");
  if (toggle) {
    toggle.hidden = !available;
    toggle.setAttribute("aria-expanded", String(isPickerFilterFormOpen()));
    toggle.classList.toggle("is-active", active);
  }
  const toggleLabel = $("picker-filter-toggle-label");
  if (toggleLabel) toggleLabel.textContent = wt("filterButton");

  const summary = $("picker-filter-summary");
  if (summary) summary.hidden = !active || isPickerFilterFormOpen();
  const indicator = $("individual-filter-indicator");
  if (indicator) {
    indicator.hidden = !active;
    indicator.title = wt("filterActive");
  }
  const clear = $("picker-filter-clear");
  if (clear) {
    clear.title = wt("filterClear");
    clear.setAttribute("aria-label", wt("filterClear"));
  }
  if (!active) return;
  const filter = pickerFilter.active;
  const extra = [
    filter.rareStatus !== "all" ? wt("rareStatuses")[filter.rareStatus] : "",
    filter.gene,
  ].filter(Boolean).join(" · ");
  const text = wt(
    "filterSummary",
    workspaceDiseaseName(diseaseRegistry?.[filter.disease] || { slug: filter.disease }),
    wt("bands")[filter.band],
    extra,
    filter.matchingCount.toLocaleString(),
  );
  const summaryText = $("picker-filter-summary-text");
  if (summaryText) {
    summaryText.textContent = text;
    summaryText.title = text;
  }
}

function setPickerList(ids) {
  allIndividuals = ids;
  individualSearchIndex = ids.map((pid) => ({ pid, searchValue: pid.toLowerCase() }));
  renderedIndividualKey = "";
  const search = $("individual-search");
  if (search) search.value = "";
  renderIndividualOptions(ids);
}

async function applyPickerFilter(event) {
  event?.preventDefault();
  if (!pickerFilterAvailable()) return;
  const values = readPickerFilterForm();
  const [minimum, maximum] = PICKER_FILTER_BANDS[values.band] || PICKER_FILTER_BANDS.all;
  const status = $("picker-filter-status");
  const apply = $("picker-filter-apply");
  if (status) {
    status.textContent = wt("filterApplying");
    status.classList.remove("is-error");
  }
  if (apply) apply.disabled = true;
  const requestId = ++pickerFilter.requestId;
  const params = new URLSearchParams({
    disease: values.disease,
    percentile_min: String(minimum),
    percentile_max: String(maximum),
    order: values.order,
    limit: "5000",
    rare_status: values.rareStatus,
    gene: values.gene,
  });
  try {
    const response = await fetch(`/api/kpredict/individual-risk-filter?${params}`);
    if (!response.ok) throw new Error(wt("filterFailed"));
    const data = await response.json();
    if (requestId !== pickerFilter.requestId) return;
    const results = Array.isArray(data.results) ? data.results : [];
    if (pickerFilter.fullList === null) pickerFilter.fullList = allIndividuals;
    pickerFilter.percentiles = new Map(results.map((row) => [row.individual_id, Number(row.percentile)]));
    pickerFilter.active = { ...values, matchingCount: Number(data.matching_count) || results.length };
    setPickerList(results.map((row) => row.individual_id));
    setPickerFilterFormOpen(false);
    $("individual-search")?.focus();
  } catch (error) {
    if (requestId !== pickerFilter.requestId) return;
    if (status) {
      status.textContent = error.message || wt("filterFailed");
      status.classList.add("is-error");
    }
  } finally {
    if (apply) apply.disabled = false;
  }
}

function clearPickerFilter() {
  if (pickerFilter.fullList !== null) setPickerList(pickerFilter.fullList);
  pickerFilter.fullList = null;
  pickerFilter.active = null;
  pickerFilter.percentiles = new Map();
  if (currentIndividualId) selectIndividualById(currentIndividualId);
  syncPickerFilterControls();
  placePicker();
  $("individual-search")?.focus();
}

function wirePickerFilter() {
  $("picker-filter-toggle")?.addEventListener("click", () => setPickerFilterFormOpen(!isPickerFilterFormOpen()));
  $("picker-filter-clear")?.addEventListener("click", clearPickerFilter);
  const form = $("picker-filter-form");
  form?.addEventListener("submit", applyPickerFilter);
  form?.addEventListener("click", (event) => {
    if (event.target.closest?.("#picker-filter-cancel")) setPickerFilterFormOpen(false);
  });
  form?.addEventListener("change", (event) => {
    const id = event.target.id;
    if (id === "picker-filter-disease") void loadPickerFilterGenes(event.target.value, "");
    if (id === "picker-filter-gene") syncPickerFilterRareOptions();
    if (id === "picker-filter-band") {
      // Bottom bands read naturally from the lowest percentile up.
      const order = $("picker-filter-order");
      if (order) order.value = event.target.value.startsWith("bottom_") ? "asc" : "desc";
    }
  });
  document.addEventListener("xprs:ui-text-updated", () => {
    if (isPickerFilterFormOpen()) renderPickerFilterForm(readPickerFilterForm());
    syncPickerFilterControls();
  });
  syncPickerFilterControls();
}

wirePickerFilter();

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
