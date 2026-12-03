let allIndividuals = [];
let diseases = [];
let cohorts = [];
let selectedCohortSlug = "1000_genomes";
let selectedIndividualId = "";
let currentLanguage = "en";
let currentTheme = "light";
let cohortsLoaded = false;
let individualsLoaded = false;
let diseasesLoaded = false;
let visibleDiseaseCards = [];
let privateAccessPromptShown = false;
let individualSearchIndex = [];
let individualSearchTimer = null;
let renderedIndividualKey = "";
let geneHeatmapData = null;
let geneHeatmapRequestId = 0;
let riskFilteredIndividuals = null;
let riskPercentileById = new Map();
let activeRiskFilter = null;
let riskFilterRequestId = 0;
// Panel genes per disease for the finder's gene list (disease slug -> rows).
const panelGenesByDisease = new Map();
const RARE_STATUS_TEXT_KEYS = {
  all: "rareStatusAll",
  finding: "rareStatusFinding",
  alert: "rareStatusAlert",
  carrier: "rareStatusCarrier",
  none: "rareStatusNone",
};
let rareOverviewData = null;
let rareOverviewRequestId = 0;
let diseaseOverviewRequestId = 0;
let traitOverviewData = null;
let traitOverviewRequestId = 0;
let activeOverviewView = "diseases";
let traitsAvailable = false;
// One trait group is open at a time (advisor feedback, 25 Nov: all 42 traits
// open looked busy). `undefined` means "not chosen yet", which opens the first
// group; `null` means the user closed the open group. Collapsed headers show
// only the group name and trait count. The choice survives switching
// individuals.
let openTraitGroup;
const OVERVIEW_VIEW_PREFERENCE_KEY = "xprs.overview_view";
// Neutral flag for the tails; not a clinical threshold.
const TRAIT_TAIL_PERCENT = 5;

const LANGUAGE_PREFERENCE_KEY = "xprs.language";
const THEME_PREFERENCE_KEY = "xprs.theme";
const INDIVIDUAL_PREFERENCE_KEY = "xprs.individual_id";
const INDIVIDUAL_SEARCH_LIMIT = 200;
const INDIVIDUAL_SEARCH_DEBOUNCE_MS = 120;
const OVERVIEW_NETWORK_RETRY_DELAYS_MS = [0, 400, 1200];
const RISK_BANDS = {
  top_1: { minimum: 99, maximum: 100 },
  top_5: { minimum: 95, maximum: 100 },
  top_10: { minimum: 90, maximum: 100 },
  top_25: { minimum: 75, maximum: 100 },
  middle_50: { minimum: 25, maximum: 75 },
  bottom_25: { minimum: 0, maximum: 25 },
  bottom_10: { minimum: 0, maximum: 10 },
  bottom_5: { minimum: 0, maximum: 5 },
  bottom_1: { minimum: 0, maximum: 1 },
  all: { minimum: 0, maximum: 100 },
};
const RISK_BAND_TEXT_KEYS = {
  top_1: "riskBandTop1",
  top_5: "riskBandTop5",
  top_10: "riskBandTop10",
  top_25: "riskBandTop25",
  middle_50: "riskBandMiddle50",
  bottom_25: "riskBandBottom25",
  bottom_10: "riskBandBottom10",
  bottom_5: "riskBandBottom5",
  bottom_1: "riskBandBottom1",
  all: "riskBandAll",
};

const UI_TEXT = {
  en: {
    documentTitle: "XPRS Disease Overview",
    diseaseNavigation: "Disease navigation",
    portalTitle: "XPRS Portal",
    diseaseOverview: "Disease overview",
    breastCancerPortal: "Breast cancer portal",
    userEvaluation: "User evaluation survey",
    pageTitle: "XPRS Disease Overview",
    cohortAnalysis: "Cohort Analysis",
    individualWorkspace: "Individual workspace",
    aboutXprs: "About XPRS",
    individualSelection: "Individual Selection",
    cohort: "Cohort",
    availableCohorts: "Available cohorts",
    individualId: "ID",
    searchIndividualId: "Search individual ID",
    availableIndividualIds: "Individual ID list",
    riskOverview: "Overall Individual Risk Overview",
    traitOverviewTitle: "Overall Individual Trait Overview",
    overviewViewDiseases: (count) => `Diseases (${count})`,
    overviewViewTraits: (count) => `Traits (${count})`,
    traitOverviewNote: "Genetically predicted trait level relative to the K-PREDICT cohort (percentile 0–100). A higher percentile is not necessarily unfavourable (e.g. HDL cholesterol, eGFR). Measured values are not available.",
    traitColumnTrait: "Trait",
    traitColumnPercentile: "Percentile",
    traitTop5: "top 5%",
    traitBottom5: "bottom 5%",
    traitNotApplicable: "n/a",
    loadingTraits: "Loading trait PRS...",
    selectIndividualForTraits: "Select an individual to view trait PRS.",
    traitGroups: {
      lipids: "Lipids", glucose: "Glucose", blood_pressure: "Blood pressure", body_size: "Body size",
      kidney: "Kidney", liver: "Liver", blood_count: "Blood count",
      minerals_inflammation: "Minerals & inflammation", other: "Other",
    },
    singleDiseaseRiskOverview: "Breast Cancer Risk Overview",
    refreshRiskCards: "Refresh risk cards",
    switchToKorean: "Switch to Korean",
    switchToEnglish: "Switch to English",
    darkMode: "Dark mode",
    lightMode: "Light mode",
    loadingCohorts: "Loading cohorts...",
    loadingIndividuals: "Loading individuals...",
    loadingDiseaseWorkspaces: "Loading disease data...",
    loadingRiskCards: "Loading risk density cards...",
    noDiseaseWorkspaces: "No diseases are configured.",
    noModelData: "No data available yet.",
    modelDataUnavailable: "No data available for this disease.",
    prsNotApplicable: "The PRS model is not applicable to this individual.",
    prsUnavailableStatus: "PRS unavailable",
    cohortDataUnavailable: "No data available for this cohort.",
    available: "Available",
    unavailable: "Unavailable",
    percentile: "Percentile",
    riskTintLegend: "Plot shading reflects the individual's within-cohort PRS percentile",
    lowerPrsPercentile: "Lower PRS percentile",
    higherPrsPercentile: "Higher PRS percentile",
    portalLoadFailed: "Failed to load portal data",
    overviewConnectionFailed: "The connection was interrupted while loading this individual. Please refresh the overview.",
    individualCount: (count, shown = count) => shown < count
      ? `${count} individuals found · showing first ${shown}`
      : `${count} individual${count === 1 ? "" : "s"} found`,
    failedToLoadCohorts: (status) => `Failed to load cohorts: HTTP ${status}`,
    failedToLoadDiseases: (status) => `Failed to load diseases: HTTP ${status}`,
    failedToLoadIndividuals: (status) => `Failed to load individuals: HTTP ${status}`,
    privateAccessRequired: "Enter the K-PREDICT access code to view private cohort data.",
    privateAccessPrompt: "K-PREDICT access code",
    privateAccessFailed: "The K-PREDICT access code was not accepted.",
    restrictedCohort: "Restricted cohort",
    kpredictAccessTitle: "Access K-PREDICT",
    kpredictAccessSubtitle: "Enter a K-PREDICT or administrator access code to continue.",
    accessCode: "Access code",
    accessCodePlaceholder: "Enter access code",
    accessCodeRequired: "Enter an access code.",
    checkingAccessCode: "Checking access code...",
    continueAction: "Continue",
    closeKpredictAccess: "Close K-PREDICT access dialog",
    findIndividualsByRisk: "Find individuals",
    clearRiskFilter: "Clear disease-risk filter",
    cohortFinder: "K-PREDICT cohort",
    riskFilterTitle: "Find individuals",
    riskFilterSubtitle: "Filter the K-PREDICT cohort by disease PRS percentile and disease-panel rare-variant findings.",
    rareVariantStatus: "Rare-variant status",
    rareStatusAll: "Any",
    rareStatusFinding: "Any panel finding",
    rareStatusAlert: "Panel alert",
    rareStatusCarrier: "Carrier only",
    rareStatusNone: "No panel finding",
    panelGene: "Gene with a panel finding",
    anyGene: "Any gene",
    panelGeneOption: (gene, alerts, carriers) => `${gene} (${alerts} alert${alerts === 1 ? "" : "s"}, ${carriers} carrier${carriers === 1 ? "" : "s"})`,
    closeRiskFilter: "Close risk filter",
    diseaseModel: "Disease model",
    percentileBand: "Percentile band",
    resultOrder: "Result order",
    riskBandTop1: "Top 1%",
    riskBandTop5: "Top 5%",
    riskBandTop10: "Top 10%",
    riskBandTop25: "Top 25%",
    riskBandMiddle50: "Middle 50%",
    riskBandBottom25: "Bottom 25%",
    riskBandBottom10: "Bottom 10%",
    riskBandBottom5: "Bottom 5%",
    riskBandBottom1: "Bottom 1%",
    riskBandAll: "All applicable individuals",
    highestFirst: "Highest percentile first",
    lowestFirst: "Lowest percentile first",
    cancel: "Cancel",
    applyRiskFilter: "Apply filter",
    applyingRiskFilter: "Searching the full cohort...",
    riskFilterFailed: "The disease-risk filter could not be applied.",
    riskFilterNote: "Percentiles describe position within the disease-specific applicable K-PREDICT reference population. They are not absolute disease probabilities.",
    riskFilterSummary: (disease, band, count, extra) => `${disease} · ${band}${extra ? ` · ${extra}` : ""} · ${count} individual${count === 1 ? "" : "s"}`,
    riskFilterResult: (count, applicable) => `${count} of ${applicable} applicable individuals match this filter.`,
    riskFilteredIndividualCount: (matches, total, shown = matches) => {
      const narrowed = matches < total ? `${matches} ID match${matches === 1 ? "" : "es"} within ${total} risk-filtered individuals` : `${total} risk-filtered individual${total === 1 ? "" : "s"}`;
      return shown < matches ? `${narrowed} · showing first ${shown}` : narrowed;
    },
    individualFindings: "Individual findings",
    rareVariantOverview: "Rare Variants",
    loadingRareVariants: "Loading rare variants...",
    rareOverviewLoadFailed: "Rare-variant findings could not be loaded.",
    rareOverviewNoFindings: "No curated rare-variant findings are recorded for this individual.",
    rareOverviewSelectIndividual: "Select an individual to view rare-variant findings.",
    rareOverviewGeneCount: (count) => `${count} gene${count === 1 ? "" : "s"}`,
    // Counts are genes; the noun follows the number of findings, so one gene
    // with two alert variants reads "1 gene with alerts".
    rareOverviewAlertGenes: (genes, findings) => `${genes} gene${genes === 1 ? "" : "s"} with ${findings === 1 ? "an alert" : "alerts"}`,
    rareOverviewCarrierGenes: (genes, findings) => `${genes} gene${genes === 1 ? "" : "s"} with ${findings === 1 ? "a carrier finding" : "carrier findings"}`,
    rareOverviewGeneVariants: (count) => `${count} variants`,
    rareOverviewVariantsInGenes: (variants, genes) => `${variants} variants in ${genes} gene${genes === 1 ? "" : "s"}`,
    rareAlert: "Alert",
    rareCarrier: "Carrier",
    rareFinding: "Finding",
    rareOther: "Other",
    viewRareDetails: "View rare-variant details",
    rarePanelAssignments: (count) => `${count} disease panel${count === 1 ? "" : "s"}`,
    diseaseLinkedRareFindings: "Disease-linked rare findings",
    cardAlertCount: (count) => `${count} alert${count === 1 ? "" : "s"}`,
    cardCarrierCount: (count) => `${count} carrier finding${count === 1 ? "" : "s"}`,
    separateRareEvidence: "Separate rare-variant evidence",
    cardPanelAlertCount: (count) => `Rare-variant panel · ${count} alert${count === 1 ? "" : "s"}`,
    cardPanelCarrierCount: (count) => `Rare-variant panel · ${count} carrier finding${count === 1 ? "" : "s"}`,
    rareEvidenceWithoutPrsHelp: "This supplied disease-panel finding is separate from the unavailable PRS model and does not provide a PRS percentile.",
    geneHeatmap: "Gene Heatmap",
    exploratoryAnalysis: "Cross-Disease Comparison",
    geneHeatmapTitle: "Standout Genes Across Diseases",
    closeGeneHeatmap: "Close gene comparison",
    geneHeatmapLoading: "Comparing gene contributions across diseases...",
    geneHeatmapFailed: "The gene contribution comparison could not be loaded.",
    geneHeatmapPlotlyUnavailable: "The gene heatmap could not be displayed.",
    geneHeatmapScale: "Difference from K-PREDICT average (SD)",
    geneHeatmapMissingValue: "No value for this gene in this disease model",
    geneHeatmapLinkedGenes: "Also in this row (+N)",
    geneHeatmapLowers: "Lowers this disease's PRS",
    geneHeatmapRaises: "Raises this disease's PRS",
    geneHeatmapSubtitle: (pid, count) => `${pid} · ${count} disease models included`,
    geneHeatmapMethod: (fraction, minimum, shown, loci, unavailable) => {
      const excluded = unavailable
        ? ` ${unavailable} disease model${unavailable === 1 ? " does" : "s do"} not apply to this individual.`
        : "";
      return `Each row is a gene that is among this individual's most unusual (top ${fraction}% of genes) in at least ${minimum} disease models; ${shown} of ${loci} such regions are shown. Colour shows how far this individual is from the K-PREDICT average, in SD (see the key above the chart). Genes that share SNPs are shown together on one row (e.g. GENE1 / GENE2). Why it matters: one region standing out in several models means a single part of this individual's genome is shifting several disease scores at once. Grey cells have no value. This is not a combined risk score or evidence of a biological mechanism.${excluded}`;
    },
  },
  ko: {
    documentTitle: "XPRS 질환 위험 개요",
    diseaseNavigation: "질환 탐색",
    portalTitle: "XPRS 포털",
    diseaseOverview: "질환 위험 개요",
    breastCancerPortal: "유방암 포털",
    userEvaluation: "사용성 평가 설문",
    pageTitle: "XPRS 질환 위험 개요",
    cohortAnalysis: "코호트 분석",
    individualWorkspace: "개인 워크스페이스",
    aboutXprs: "XPRS 소개",
    individualSelection: "개인 선택",
    cohort: "코호트",
    availableCohorts: "코호트 목록",
    individualId: "개인 ID",
    searchIndividualId: "개인 ID 검색",
    availableIndividualIds: "개인 ID 목록",
    riskOverview: "개인별 질환 위험 개요",
    traitOverviewTitle: "개인별 연속형 형질 개요",
    overviewViewDiseases: (count) => `질환 (${count})`,
    overviewViewTraits: (count) => `형질 (${count})`,
    traitOverviewNote: "K-PREDICT 코호트 내에서 유전적으로 예측된 형질 수준의 백분위(0–100)입니다. 백분위가 높다고 반드시 불리한 것은 아닙니다(예: HDL 콜레스테롤, eGFR). 실제 측정값은 제공되지 않습니다.",
    traitColumnTrait: "형질",
    traitColumnPercentile: "백분위",
    traitTop5: "상위 5%",
    traitBottom5: "하위 5%",
    traitNotApplicable: "해당 없음",
    loadingTraits: "형질 PRS를 불러오는 중...",
    selectIndividualForTraits: "형질 PRS를 보려면 개인을 선택하세요.",
    traitGroups: {
      lipids: "지질", glucose: "혈당", blood_pressure: "혈압", body_size: "체격",
      kidney: "신장", liver: "간", blood_count: "혈구",
      minerals_inflammation: "무기질·염증", other: "기타",
    },
    singleDiseaseRiskOverview: "유방암 위험 개요",
    refreshRiskCards: "위험 카드 새로고침",
    switchToKorean: "한국어로 전환",
    switchToEnglish: "영어로 전환",
    darkMode: "다크 모드",
    lightMode: "라이트 모드",
    loadingCohorts: "코호트 불러오는 중...",
    loadingIndividuals: "개인 목록 불러오는 중...",
    loadingDiseaseWorkspaces: "질환 정보를 불러오는 중...",
    loadingRiskCards: "위험 분포 카드 불러오는 중...",
    noDiseaseWorkspaces: "표시할 질환이 없습니다.",
    noModelData: "아직 데이터가 없습니다.",
    modelDataUnavailable: "이 질환에 해당하는 데이터가 없습니다.",
    prsNotApplicable: "이 개인에게는 PRS 모델이 적용되지 않습니다.",
    prsUnavailableStatus: "PRS 적용 불가",
    cohortDataUnavailable: "이 코호트에 해당하는 데이터가 없습니다.",
    available: "조회 가능",
    unavailable: "데이터 없음",
    percentile: "백분위",
    riskTintLegend: "플롯 음영은 코호트 내 개인의 PRS 백분위를 나타냅니다",
    lowerPrsPercentile: "낮은 PRS 백분위",
    higherPrsPercentile: "높은 PRS 백분위",
    portalLoadFailed: "포털 데이터를 불러오지 못했습니다",
    overviewConnectionFailed: "개인 데이터를 불러오는 중 연결이 끊겼습니다. 개요를 새로고침해 주세요.",
    individualCount: (count, shown = count) => shown < count
      ? `총 ${count}명 · 처음 ${shown}명 표시`
      : `총 ${count}명`,
    failedToLoadCohorts: (status) => `코호트를 불러오지 못했습니다: HTTP ${status}`,
    failedToLoadDiseases: (status) => `질환 목록을 불러오지 못했습니다: HTTP ${status}`,
    failedToLoadIndividuals: (status) => `개인 ID를 불러오지 못했습니다: HTTP ${status}`,
    privateAccessRequired: "비공개 코호트 데이터를 보려면 K-PREDICT 접근 코드를 입력하세요.",
    privateAccessPrompt: "K-PREDICT 접근 코드",
    privateAccessFailed: "K-PREDICT 접근 코드가 올바르지 않습니다.",
    restrictedCohort: "제한된 코호트",
    kpredictAccessTitle: "K-PREDICT 접근",
    kpredictAccessSubtitle: "K-PREDICT 또는 관리자 접근 코드를 입력하세요.",
    accessCode: "접근 코드",
    accessCodePlaceholder: "접근 코드 입력",
    accessCodeRequired: "접근 코드를 입력하세요.",
    checkingAccessCode: "접근 코드를 확인하는 중...",
    continueAction: "계속",
    closeKpredictAccess: "K-PREDICT 접근 창 닫기",
    findIndividualsByRisk: "개인 검색",
    clearRiskFilter: "위험도 검색 조건 지우기",
    cohortFinder: "K-PREDICT 코호트",
    riskFilterTitle: "개인 검색",
    riskFilterSubtitle: "질환별 PRS 백분위와 질환 패널 희귀변이 소견으로 K-PREDICT 코호트에서 개인을 검색합니다.",
    rareVariantStatus: "희귀변이 상태",
    rareStatusAll: "전체",
    rareStatusFinding: "패널 소견 있음",
    rareStatusAlert: "패널 주의 소견",
    rareStatusCarrier: "보인자 소견만",
    rareStatusNone: "패널 소견 없음",
    panelGene: "패널 소견이 있는 유전자",
    anyGene: "모든 유전자",
    panelGeneOption: (gene, alerts, carriers) => `${gene} (주의 ${alerts}, 보인자 ${carriers})`,
    closeRiskFilter: "검색 창 닫기",
    diseaseModel: "질환 모델",
    percentileBand: "백분위 구간",
    resultOrder: "결과 정렬",
    riskBandTop1: "상위 1%",
    riskBandTop5: "상위 5%",
    riskBandTop10: "상위 10%",
    riskBandTop25: "상위 25%",
    riskBandMiddle50: "중간 50%",
    riskBandBottom25: "하위 25%",
    riskBandBottom10: "하위 10%",
    riskBandBottom5: "하위 5%",
    riskBandBottom1: "하위 1%",
    riskBandAll: "전체 대상자",
    highestFirst: "백분위 높은 순",
    lowestFirst: "백분위 낮은 순",
    cancel: "취소",
    applyRiskFilter: "검색",
    applyingRiskFilter: "전체 코호트에서 검색하는 중...",
    riskFilterFailed: "위험도 검색 결과를 불러오지 못했습니다.",
    riskFilterNote: "백분위는 이 질환 모델의 적용 대상인 K-PREDICT 참조 집단에서의 상대적 위치이며, 실제 발병 확률을 의미하지 않습니다.",
    riskFilterSummary: (disease, band, count, extra) => `${disease} · ${band}${extra ? ` · ${extra}` : ""} · ${count}명`,
    riskFilterResult: (count, applicable) => `대상자 ${applicable}명 중 ${count}명이 조건에 맞습니다.`,
    riskFilteredIndividualCount: (matches, total, shown = matches) => {
      const narrowed = matches < total ? `위험도 조건에 맞는 ${total}명 중 ${matches}명 검색됨` : `위험도 조건에 맞는 ${total}명`;
      return shown < matches ? `${narrowed} · 처음 ${shown}명 표시` : narrowed;
    },
    individualFindings: "개인별 소견",
    rareVariantOverview: "희귀 변이",
    loadingRareVariants: "희귀 변이를 불러오는 중...",
    rareOverviewLoadFailed: "희귀 변이 소견을 불러올 수 없습니다.",
    rareOverviewNoFindings: "이 개인에게 등록된 희귀 변이 소견이 없습니다.",
    rareOverviewSelectIndividual: "희귀 변이 소견을 보려면 개인을 선택하세요.",
    rareOverviewGeneCount: (count) => `유전자 ${count}개`,
    rareOverviewAlertGenes: (genes) => `주의 소견 유전자 ${genes}개`,
    rareOverviewCarrierGenes: (genes) => `보인자 소견 유전자 ${genes}개`,
    rareOverviewGeneVariants: (count) => `변이 ${count}개`,
    rareOverviewVariantsInGenes: (variants, genes) => `유전자 ${genes}개의 변이 ${variants}개`,
    rareAlert: "주의",
    rareCarrier: "보인자",
    rareFinding: "소견",
    rareOther: "기타",
    viewRareDetails: "희귀 변이 상세 보기",
    rarePanelAssignments: (count) => `질환 패널 ${count}개`,
    diseaseLinkedRareFindings: "질환 연계 희귀 변이 소견",
    cardAlertCount: (count) => `주의 소견 ${count}건`,
    cardCarrierCount: (count) => `보인자 소견 ${count}건`,
    separateRareEvidence: "별도의 희귀 변이 근거",
    cardPanelAlertCount: (count) => `희귀 변이 패널 · 주의 소견 ${count}건`,
    cardPanelCarrierCount: (count) => `희귀 변이 패널 · 보인자 소견 ${count}건`,
    rareEvidenceWithoutPrsHelp: "원자료의 질환 패널 소견은 적용할 수 없는 PRS 모델과 별개의 근거이며 PRS 백분위를 제공하지 않습니다.",
    geneHeatmap: "유전자 히트맵",
    exploratoryAnalysis: "질환 간 비교",
    geneHeatmapTitle: "질환 간 두드러진 유전자",
    closeGeneHeatmap: "유전자 기여도 비교 닫기",
    geneHeatmapLoading: "질환별 유전자 기여도를 비교하는 중...",
    geneHeatmapFailed: "유전자 기여도 비교 결과를 불러오지 못했습니다.",
    geneHeatmapPlotlyUnavailable: "유전자 히트맵을 표시할 수 없습니다.",
    geneHeatmapScale: "K-PREDICT 평균과의 차이 (표준편차)",
    geneHeatmapMissingValue: "이 질환 모델에 해당 유전자 값 없음",
    geneHeatmapLinkedGenes: "이 행의 다른 유전자 (+N)",
    geneHeatmapLowers: "해당 질환 PRS를 낮춤",
    geneHeatmapRaises: "해당 질환 PRS를 높임",
    geneHeatmapSubtitle: (pid, count) => `${pid} · 분석 대상 질환 모델 ${count}개`,
    geneHeatmapMethod: (fraction, minimum, shown, loci, unavailable) => {
      const excluded = unavailable ? ` 이 개인에게 적용되지 않는 질환 모델 ${unavailable}개는 제외했습니다.` : "";
      return `각 행은 최소 ${minimum}개 질환 모델에서 이 개인의 값이 가장 특이한 유전자(상위 ${fraction}%)이며, 해당 영역 ${loci}개 중 ${shown}개를 표시합니다. 색은 K-PREDICT 평균과의 차이(표준편차)를 나타냅니다(그래프 위 범례 참고). SNP를 공유하는 유전자는 한 행에 함께 표시합니다(예: GENE1 / GENE2). 의미: 한 영역이 여러 모델에서 두드러진다면, 이 개인 유전체의 한 부분이 여러 질환 점수를 동시에 움직이고 있다는 뜻입니다. 회색 칸은 값이 없음을 뜻합니다. 여러 질환을 합친 위험 점수나 생물학적 기전의 근거는 아닙니다.${excluded}`;
    },
  },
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

const $ = (id) => document.getElementById(id);

function t(key, ...args) {
  const bundle = UI_TEXT[currentLanguage] || UI_TEXT.en;
  const value = bundle[key] ?? UI_TEXT.en[key] ?? key;
  return typeof value === "function" ? value(...args) : value;
}

function escapeHtml(value) {
  return String(value || "")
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

function setText(id, value) {
  const el = $(id);
  if (el) el.textContent = value || "";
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

function getSelectedCohort() {
  return cohorts.find((cohort) => cohort.slug === selectedCohortSlug) || null;
}

function cohortDisplayLabel(cohort) {
  if (!cohort) return "";
  if (currentLanguage !== "ko") return cohort.display_label || cohort.name || "";
  const access = cohort.access === "private" ? "비공개" : "공개";
  return `${cohort.name} (${access})`;
}

function diseaseDisplayName(card) {
  if (currentLanguage === "ko") {
    return DISEASE_NAMES_KO[card.slug] || card.display_name;
  }
  return card.display_name;
}

function unavailableReason(card) {
  const cohort = getSelectedCohort();
  if (cohort && !cohort.data_available) return t("cohortDataUnavailable");
  if (
    selectedCohortSlug === "kpredict"
    && card.enabled
    && !card.available_for_individual
  ) {
    return t("prsNotApplicable");
  }
  return card.unavailable_reason ? t("modelDataUnavailable") : t("noModelData");
}

function syncLanguageToggle() {
  const button = $("language-toggle-top");
  if (!button) return;
  const label = button.querySelector(".language-toggle-label");
  if (label) label.textContent = currentLanguage === "ko" ? "KO" : "EN";
  const action = currentLanguage === "ko" ? t("switchToEnglish") : t("switchToKorean");
  button.setAttribute("aria-label", action);
  button.setAttribute("title", action);
}

function updateStaticText() {
  document.documentElement.lang = currentLanguage === "ko" ? "ko" : "en";
  document.title = t("documentTitle");

  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    element.setAttribute("placeholder", t(element.dataset.i18nPlaceholder));
  });
  document.querySelectorAll("[data-i18n-title]").forEach((element) => {
    element.setAttribute("title", t(element.dataset.i18nTitle));
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((element) => {
    element.setAttribute("aria-label", t(element.dataset.i18nAria));
  });
  syncLanguageToggle();
  syncThemeToggle();
}

function updateGridSubtitle() {
  const cohortLabel = cohortDisplayLabel(getSelectedCohort());
  const pid = selectedIndividualId || $("individual-id")?.value || "";
  setText("grid-subtitle", pid ? `${cohortLabel} · ${pid}` : cohortLabel);
}

function updateOverviewPresentation() {
  const isPublicSingleDisease = selectedCohortSlug === "1000_genomes";
  const cohortAnalysisLink = $("cohort-analysis-link");
  if (cohortAnalysisLink) {
    cohortAnalysisLink.hidden = selectedCohortSlug !== "kpredict";
  }
  setText(
    "disease-grid-title",
    t(isPublicSingleDisease ? "singleDiseaseRiskOverview" : "riskOverview"),
  );
  document.querySelector(".disease-panel")?.classList.toggle(
    "is-single-disease-overview",
    isPublicSingleDisease,
  );
  syncOverviewViewTabs();
}

function applyLanguage(language) {
  currentLanguage = language === "ko" ? "ko" : "en";
  savePreference(LANGUAGE_PREFERENCE_KEY, currentLanguage);
  updateStaticText();
  syncIndividualWorkspaceLink();

  if (cohortsLoaded) {
    renderCohorts();
  } else {
    setCohortSelectMessage(t("loadingCohorts"));
  }
  if (individualsLoaded) {
    filterIndividuals();
  } else {
    setText("individual-status", t("loadingIndividuals"));
  }
  if (visibleDiseaseCards.length || diseasesLoaded) {
    renderDiseaseCards(visibleDiseaseCards);
  } else {
    const grid = $("disease-grid");
    if (grid) {
      grid.innerHTML = `
        <div class="empty-state">
          <span class="material-symbols-outlined" aria-hidden="true">query_stats</span>
          <p>${escapeHtml(t("loadingDiseaseWorkspaces"))}</p>
        </div>
      `;
    }
  }
  updateGridSubtitle();
  updateOverviewPresentation();
  populateRiskFilterDiseases();
  renderActiveRiskFilter();
  if (rareOverviewData) renderRareOverview(rareOverviewData);
  if (traitOverviewData) renderTraitOverview(traitOverviewData);
  // Gene options carry translated counts; rebuild them from the cache.
  if ($("risk-filter-disease")?.value && panelGenesByDisease.size) loadPanelGenes($("risk-filter-disease").value);
  if (isGeneHeatmapOpen() && geneHeatmapData) renderGeneHeatmap(geneHeatmapData);
  window.XPRSRareVariantDrawer?.refresh({
    language: currentLanguage,
    diseaseLabel: rareDetailDiseaseName,
  });
}

function toggleLanguage() {
  applyLanguage(currentLanguage === "ko" ? "en" : "ko");
}

function syncThemeToggle() {
  const button = $("theme-toggle-top");
  if (!button) return;
  const icon = button.querySelector(".theme-icon");
  if (icon) icon.textContent = currentTheme === "dark" ? "☀" : "☾";
  const action = currentTheme === "dark" ? t("lightMode") : t("darkMode");
  button.setAttribute("aria-label", action);
  button.setAttribute("title", action);
}

function applyTheme(theme) {
  currentTheme = theme === "dark" ? "dark" : "light";
  savePreference(THEME_PREFERENCE_KEY, currentTheme);
  document.body.classList.toggle("dark-theme", currentTheme === "dark");
  syncThemeToggle();
  if (visibleDiseaseCards.length) renderDiseaseCards(visibleDiseaseCards);
  if (isGeneHeatmapOpen() && geneHeatmapData) renderGeneHeatmap(geneHeatmapData);
}

function toggleTheme() {
  applyTheme(currentTheme === "dark" ? "light" : "dark");
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function fetchJSONWithNetworkRetry(url, options = {}, retryDelays = [0]) {
  let lastError = null;
  for (let attempt = 0; attempt < retryDelays.length; attempt += 1) {
    const delay = retryDelays[attempt];
    if (delay) await wait(delay);
    try {
      const response = await fetch(url, options);
      if (!response.ok) {
        const detail = await response.text();
        const error = new Error(`${response.status} ${response.statusText}: ${detail}`);
        error.isHttpError = true;
        throw error;
      }
      return await response.json();
    } catch (error) {
      lastError = error;
      // These overview requests are read-only. Retry only interrupted browser
      // connections; HTTP responses represent real application errors.
      if (error?.isHttpError || !(error instanceof TypeError) || attempt + 1 >= retryDelays.length) {
        throw error;
      }
    }
  }
  throw lastError || new Error("Request failed");
}

async function postJSON(url, payload, retryDelays = [0]) {
  return fetchJSONWithNetworkRetry(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }, retryDelays);
}

function renderIndividuals(individuals, { selectFallback = false } = {}) {
  const select = $("individual-id");
  if (!select) return;
  const preferred = selectedIndividualId || select.value || "";
  let visible = individuals.slice(0, INDIVIDUAL_SEARCH_LIMIT);
  if (preferred && individuals.includes(preferred) && !visible.includes(preferred)) {
    visible = [preferred, ...visible.slice(0, INDIVIDUAL_SEARCH_LIMIT - 1)];
  }
  const nextSelection = visible.includes(preferred)
    ? preferred
    : (selectFallback ? visible[0] || "" : "");
  const renderKey = `${nextSelection}\n${visible.join("\n")}`;
  if (renderKey !== renderedIndividualKey) {
    const fragment = document.createDocumentFragment();
    visible.forEach((pid) => {
      const option = document.createElement("option");
      option.value = pid;
      const percentile = riskPercentileById.get(pid);
      option.textContent = Number.isFinite(percentile)
        ? `${pid} · ${percentile.toFixed(1)}%`
        : pid;
      fragment.appendChild(option);
    });
    select.replaceChildren(fragment);
    if (nextSelection) {
      select.value = nextSelection;
    } else {
      select.selectedIndex = -1;
    }
    renderedIndividualKey = renderKey;
  }
  if (selectFallback && nextSelection) {
    selectedIndividualId = nextSelection;
    if (selectedCohortSlug === "1000_genomes") {
      savePreference(INDIVIDUAL_PREFERENCE_KEY, selectedIndividualId);
    }
  }
  if (!individuals.length && selectFallback) {
    selectedIndividualId = "";
  }
  select.disabled = visible.length === 0;
  const search = $("individual-search");
  if (search) search.disabled = allIndividuals.length === 0;
  const riskTotal = riskFilteredIndividuals?.length;
  setText(
    "individual-status",
    riskFilteredIndividuals !== null
      ? t("riskFilteredIndividualCount", individuals.length, riskTotal, visible.length)
      : t("individualCount", individuals.length, visible.length),
  );
}

function currentIndividualPool() {
  return riskFilteredIndividuals === null ? allIndividuals : riskFilteredIndividuals;
}

function rebuildIndividualSearchIndex() {
  individualSearchIndex = currentIndividualPool().map((pid) => ({
    pid,
    searchValue: pid.toLowerCase(),
  }));
}

function filterIndividuals() {
  const term = ($("individual-search")?.value || "").trim().toLowerCase();
  const filtered = term
    ? individualSearchIndex
        .filter((entry) => entry.searchValue.includes(term))
        .map((entry) => entry.pid)
    : currentIndividualPool();
  renderIndividuals(filtered);
}

function scheduleIndividualFilter() {
  window.clearTimeout(individualSearchTimer);
  individualSearchTimer = window.setTimeout(filterIndividuals, INDIVIDUAL_SEARCH_DEBOUNCE_MS);
}

function clearIndividualSearch() {
  window.clearTimeout(individualSearchTimer);
  const input = $("individual-search");
  if (input) input.value = "";
}

function syncRiskFilterAvailability() {
  const tools = $("risk-filter-tools");
  if (!tools) return;
  tools.hidden = selectedCohortSlug !== "kpredict";
}

function populateRiskFilterDiseases() {
  const select = $("risk-filter-disease");
  if (!select) return;
  const preferred = select.value || activeRiskFilter?.disease || "breast_cancer";
  const fragment = document.createDocumentFragment();
  diseases.forEach((disease) => {
    const option = document.createElement("option");
    option.value = disease.slug;
    option.textContent = diseaseDisplayName(disease);
    fragment.appendChild(option);
  });
  select.replaceChildren(fragment);
  if (diseases.some((disease) => disease.slug === preferred)) select.value = preferred;
}

function renderActiveRiskFilter() {
  const active = $("risk-filter-active");
  if (!active) return;
  if (!activeRiskFilter) {
    active.hidden = true;
    setText("risk-filter-active-text", "");
    return;
  }
  const disease = diseases.find((item) => item.slug === activeRiskFilter.disease);
  const diseaseName = disease ? diseaseDisplayName(disease) : activeRiskFilter.disease;
  const bandName = t(RISK_BAND_TEXT_KEYS[activeRiskFilter.band] || "riskBandAll");
  const extra = [
    activeRiskFilter.rareStatus && activeRiskFilter.rareStatus !== "all"
      ? t(RARE_STATUS_TEXT_KEYS[activeRiskFilter.rareStatus])
      : "",
    activeRiskFilter.gene || "",
  ].filter(Boolean).join(" · ");
  setText(
    "risk-filter-active-text",
    t("riskFilterSummary", diseaseName, bandName, activeRiskFilter.matchingCount, extra),
  );
  active.hidden = false;
}

async function loadPanelGenes(disease) {
  const select = $("risk-filter-gene");
  if (!select || !disease) return;
  const previous = select.value;
  let genes = panelGenesByDisease.get(disease);
  if (!genes) {
    // Clear the previous disease's genes at once so they cannot be picked
    // while this disease's list is loading.
    select.replaceChildren(new Option(t("anyGene"), ""));
    syncRareStatusOptions();
    try {
      const data = await fetchJSONWithNetworkRetry(
        `/api/kpredict/panel-genes?${new URLSearchParams({ disease }).toString()}`,
        {},
        OVERVIEW_NETWORK_RETRY_DELAYS_MS,
      );
      genes = Array.isArray(data.genes) ? data.genes : [];
      panelGenesByDisease.set(disease, genes);
    } catch (_error) {
      genes = [];
    }
  }
  if ($("risk-filter-disease")?.value !== disease) return;
  const options = [new Option(t("anyGene"), "")];
  genes.forEach((row) => {
    options.push(new Option(t("panelGeneOption", row.gene, row.alert_count, row.carrier_count), row.gene));
  });
  select.replaceChildren(...options);
  select.value = genes.some((row) => row.gene === previous) ? previous : "";
  syncRareStatusOptions();
}

// "No panel finding" cannot be combined with a gene: switch to "Any panel finding".
function syncRareStatusOptions() {
  const status = $("risk-filter-rare-status");
  const gene = $("risk-filter-gene")?.value || "";
  const noneOption = status?.querySelector('option[value="none"]');
  if (!status || !noneOption) return;
  noneOption.disabled = Boolean(gene);
  if (gene && status.value === "none") status.value = "finding";
}

function openRiskFilter() {
  if (selectedCohortSlug !== "kpredict") return;
  populateRiskFilterDiseases();
  if (activeRiskFilter) {
    $("risk-filter-disease").value = activeRiskFilter.disease;
    $("risk-filter-band").value = activeRiskFilter.band;
    $("risk-filter-order").value = activeRiskFilter.order;
    $("risk-filter-rare-status").value = activeRiskFilter.rareStatus || "all";
    $("risk-filter-gene").value = activeRiskFilter.gene || "";
    setText(
      "risk-filter-status",
      t("riskFilterResult", activeRiskFilter.matchingCount, activeRiskFilter.applicableCount),
    );
  } else {
    setText("risk-filter-status", "");
  }
  $("risk-filter-status")?.classList.remove("is-error");
  const overlay = $("risk-filter-overlay");
  if (overlay) overlay.hidden = false;
  $("risk-filter-disease")?.focus();
  loadPanelGenes($("risk-filter-disease")?.value).then(() => {
    if (activeRiskFilter?.gene && $("risk-filter-disease")?.value === activeRiskFilter.disease) {
      $("risk-filter-gene").value = activeRiskFilter.gene;
      syncRareStatusOptions();
    }
  });
}

function closeRiskFilter({ cancelRequest = true } = {}) {
  if (cancelRequest) riskFilterRequestId += 1;
  const overlay = $("risk-filter-overlay");
  const wasOpen = Boolean(overlay && !overlay.hidden);
  if (overlay) overlay.hidden = true;
  if (wasOpen) $("risk-filter-open-btn")?.focus();
}

async function applyRiskFilter(event) {
  event?.preventDefault();
  if (selectedCohortSlug !== "kpredict") return;
  const disease = $("risk-filter-disease")?.value || "breast_cancer";
  const band = $("risk-filter-band")?.value || "all";
  const order = $("risk-filter-order")?.value || "desc";
  const rareStatus = $("risk-filter-rare-status")?.value || "all";
  const gene = $("risk-filter-gene")?.value || "";
  const bounds = RISK_BANDS[band] || RISK_BANDS.all;
  const status = $("risk-filter-status");
  const applyButton = $("risk-filter-apply-btn");
  if (status) {
    status.textContent = t("applyingRiskFilter");
    status.classList.remove("is-error");
  }
  if (applyButton) applyButton.disabled = true;
  const requestId = ++riskFilterRequestId;
  const params = new URLSearchParams({
    disease,
    percentile_min: String(bounds.minimum),
    percentile_max: String(bounds.maximum),
    order,
    limit: "5000",
    rare_status: rareStatus,
    gene,
  });
  try {
    const response = await fetch(`/api/kpredict/individual-risk-filter?${params.toString()}`);
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.detail || `${t("riskFilterFailed")} (HTTP ${response.status})`);
    }
    const data = await response.json();
    if (requestId !== riskFilterRequestId) return;
    const results = Array.isArray(data.results) ? data.results : [];
    riskFilteredIndividuals = results.map((result) => result.individual_id);
    riskPercentileById = new Map(
      results.map((result) => [result.individual_id, Number(result.percentile)]),
    );
    activeRiskFilter = {
      disease,
      band,
      order,
      rareStatus,
      gene,
      matchingCount: Number(data.matching_count) || 0,
      applicableCount: Number(data.applicable_count) || 0,
    };
    clearIndividualSearch();
    rebuildIndividualSearchIndex();
    renderedIndividualKey = "";
    renderIndividuals(riskFilteredIndividuals, { selectFallback: true });
    renderActiveRiskFilter();
    syncCrossDiseaseHeatmapButton();
    if (applyButton) applyButton.disabled = false;
    closeRiskFilter({ cancelRequest: false });
    await loadDiseaseOverview();
  } catch (error) {
    if (requestId !== riskFilterRequestId) return;
    if (status) {
      status.textContent = error.message || t("riskFilterFailed");
      status.classList.add("is-error");
    }
  } finally {
    if (requestId === riskFilterRequestId && applyButton) applyButton.disabled = false;
  }
}

async function applyFinderPresetFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const disease = params.get("finder_disease");
  if (selectedCohortSlug !== "kpredict" || !disease) return false;
  populateRiskFilterDiseases();
  const diseaseSelect = $("risk-filter-disease");
  if (!diseaseSelect || ![...diseaseSelect.options].some((option) => option.value === disease)) return false;
  diseaseSelect.value = disease;
  const band = params.get("finder_band") || "all";
  $("risk-filter-band").value = RISK_BANDS[band] ? band : "all";
  const status = params.get("finder_status") || "finding";
  $("risk-filter-rare-status").value = RARE_STATUS_TEXT_KEYS[status] ? status : "finding";
  await loadPanelGenes(disease);
  const gene = params.get("finder_gene") || "";
  if ([...$("risk-filter-gene").options].some((option) => option.value === gene)) {
    $("risk-filter-gene").value = gene;
  }
  syncRareStatusOptions();
  await applyRiskFilter();
  return true;
}

function clearRiskFilter({ refreshOverview = true, render = true } = {}) {
  riskFilterRequestId += 1;
  riskFilteredIndividuals = null;
  riskPercentileById = new Map();
  activeRiskFilter = null;
  clearIndividualSearch();
  rebuildIndividualSearchIndex();
  if (render) {
    renderedIndividualKey = "";
    renderIndividuals(allIndividuals, { selectFallback: true });
  }
  renderActiveRiskFilter();
  syncCrossDiseaseHeatmapButton();
  if (refreshOverview) loadDiseaseOverview();
}

function syncRareOverviewAvailability() {
  const panel = $("rare-overview-panel");
  const layout = document.querySelector(".overview-layout");
  const visible = selectedCohortSlug === "kpredict";
  if (panel) panel.hidden = !visible;
  layout?.classList.toggle("has-rare-pane", visible);
}

function rareOverviewDiseaseName(disease) {
  if (currentLanguage === "ko") {
    return DISEASE_NAMES_KO[disease.slug] || disease.display_name || disease.slug;
  }
  return disease.display_name || disease.slug;
}

function rareDetailDiseaseName(slug, fallback = "") {
  if (currentLanguage === "ko") {
    return DISEASE_NAMES_KO[slug] || fallback || slug;
  }
  return fallback || slug;
}

function openRareOverviewDetail(index) {
  const variants = Array.isArray(rareOverviewData?.variants) ? rareOverviewData.variants : [];
  const item = variants[Number(index)];
  if (!item) return;
  window.XPRSRareVariantDrawer?.open(item, {
    language: currentLanguage,
    diseaseLabel: rareDetailDiseaseName,
  });
}

function renderRareOverview(data) {
  const content = $("rare-overview-content");
  const summary = $("rare-overview-summary");
  if (!content || !summary) return;
  if (!data) {
    summary.hidden = true;
    setText("rare-overview-subtitle", "");
    content.innerHTML = `<div class="rare-overview-state">${escapeHtml(t("rareOverviewSelectIndividual"))}</div>`;
    return;
  }

  const variants = Array.isArray(data.variants) ? data.variants : [];
  const alertGenes = new Set(
    variants
      .filter((item) => item.call === "alert" && item.gene)
      .map((item) => String(item.gene)),
  );
  const carrierGenes = new Set(
    variants
      .filter((item) => item.call === "carrier" && item.gene)
      .map((item) => String(item.gene)),
  );
  const geneCount = Number(data.gene_count) || 0;
  const variantCount = Number(data.variant_count) || 0;
  // Variant and gene counts are equal for >99% of individuals; mention the
  // variants only when someone carries two different variants in one gene.
  const totalLabel = variantCount > geneCount
    ? t("rareOverviewVariantsInGenes", variantCount, geneCount)
    : t("rareOverviewGeneCount", geneCount);
  const summaryMetrics = [
    `<span class="rare-summary-metric is-total">${escapeHtml(totalLabel)}</span>`,
  ];
  if (alertGenes.size) {
    summaryMetrics.push(
      `<span class="rare-summary-metric is-alert">${escapeHtml(t("rareOverviewAlertGenes", alertGenes.size, variants.filter((item) => item.call === "alert").length))}</span>`,
    );
  }
  if (carrierGenes.size) {
    summaryMetrics.push(
      `<span class="rare-summary-metric">${escapeHtml(t("rareOverviewCarrierGenes", carrierGenes.size, variants.filter((item) => item.call === "carrier").length))}</span>`,
    );
  }
  setText("rare-overview-subtitle", data.individual_id || "");
  summary.innerHTML = `
    <div class="rare-overview-summary__metrics">${summaryMetrics.join('<span class="rare-summary-separator" aria-hidden="true">·</span>')}</div>
  `;
  summary.hidden = false;
  if (!variants.length) {
    content.innerHTML = `<div class="rare-overview-state">${escapeHtml(t("rareOverviewNoFindings"))}</div>`;
    return;
  }

  // One card per gene. Genes with several different variants (27 individuals)
  // get one section per variant, so they are visibly in the same gene. Each
  // variant keeps its index in data.variants, which the detail drawer uses.
  const geneGroups = new Map();
  variants.forEach((item, index) => {
    const key = String(item.gene || `—${index}`);
    if (!geneGroups.has(key)) geneGroups.set(key, []);
    geneGroups.get(key).push({ item, index });
  });
  content.innerHTML = [...geneGroups.values()].map((entries) => {
    const gene = entries[0].item.gene || "—";
    if (entries.length === 1) {
      const { item, index } = entries[0];
      return `
      <article class="rare-overview-item">
        <div class="rare-overview-item__header">
          <span class="rare-overview-item__gene">${escapeHtml(gene)}</span>
          <div class="rare-overview-item__actions">${rareCallBadge(item)}${rareDetailButton(index)}</div>
        </div>
        ${rareVariantLines(item)}
      </article>
    `;
    }
    const sections = entries.map(({ item, index }) => `
        <div class="rare-overview-variant">
          <div class="rare-overview-variant__header">${rareCallBadge(item)}${rareDetailButton(index)}</div>
          ${rareVariantLines(item)}
        </div>
    `).join("");
    return `
      <article class="rare-overview-item is-multi">
        <div class="rare-overview-item__header">
          <span class="rare-overview-item__gene">${escapeHtml(gene)}</span>
          <span class="rare-overview-item__count">${escapeHtml(t("rareOverviewGeneVariants", entries.length))}</span>
        </div>
        ${sections}
      </article>
    `;
  }).join("");
}

function rareCallBadge(item) {
  const call = item.call === "alert"
    ? t("rareAlert")
    : (item.call === "carrier" ? t("rareCarrier") : t("rareFinding"));
  const callClass = item.call === "alert" ? " is-alert" : "";
  return `<span class="rare-call-badge${callClass}">${escapeHtml(call)}</span>`;
}

function rareDetailButton(index) {
  return `<button class="rare-detail-trigger" type="button" data-rare-detail-index="${index}" aria-label="${escapeHtml(t("viewRareDetails"))}" title="${escapeHtml(t("viewRareDetails"))}">
              <span class="material-symbols-outlined" aria-hidden="true">info</span>
            </button>`;
}

function rareVariantLink(item) {
  const primaryVariant = item.hgvs || item.variant || item.rsid || "—";
  return clinvarVariantLink(item.hgvs, primaryVariant);
}

function rareVariantLines(item) {
  const metadata = [];
  if (item.rsid) metadata.push(String(item.rsid));
  if (item.consequence) metadata.push(String(item.consequence).replaceAll("_", " "));
  if (item.clnsig) metadata.push(String(item.clnsig));
  if (Number(item.stars)) metadata.push(`ClinVar ${"★".repeat(Math.min(4, Number(item.stars)))}`);
  if (item.genotype) metadata.push(`GT ${item.genotype}`);
  if (Array.isArray(item.diseases) && item.diseases.length > 1) {
    metadata.push(t("rarePanelAssignments", item.diseases.length));
  }
  const diseaseBadges = (Array.isArray(item.diseases) ? item.diseases : [])
    .map((disease) => `<span class="rare-disease-badge">${escapeHtml(rareOverviewDiseaseName(disease))}</span>`)
    .join("");
  const unassignedBadge = item.unassigned
    ? `<span class="rare-disease-badge is-unassigned">${escapeHtml(t("rareOther"))}</span>`
    : "";
  return `
        <div class="rare-overview-item__variant">${rareVariantLink(item)}</div>
        ${metadata.length ? `<div class="rare-overview-item__meta">${metadata.map(escapeHtml).join(" · ")}</div>` : ""}
        <div class="rare-disease-badges">${diseaseBadges}${unassignedBadge}</div>`;
}

async function loadRareOverview(individualId) {
  const content = $("rare-overview-content");
  const summary = $("rare-overview-summary");
  if (selectedCohortSlug !== "kpredict" || !content || !summary) return;
  if (!individualId) {
    rareOverviewData = null;
    renderRareOverview(null);
    return;
  }
  const requestId = ++rareOverviewRequestId;
  summary.hidden = true;
  setText("rare-overview-subtitle", individualId);
  content.innerHTML = `<div class="rare-overview-state">${escapeHtml(t("loadingRareVariants"))}</div>`;
  const params = new URLSearchParams({ individual_id: individualId });
  try {
    const data = await fetchJSONWithNetworkRetry(
      `/api/kpredict/rare-findings-overview?${params.toString()}`,
      {},
      OVERVIEW_NETWORK_RETRY_DELAYS_MS,
    );
    if (requestId !== rareOverviewRequestId || individualId !== selectedIndividualId) return;
    rareOverviewData = data;
    renderRareOverview(data);
  } catch (error) {
    if (requestId !== rareOverviewRequestId) return;
    rareOverviewData = null;
    summary.hidden = true;
    const message = error instanceof TypeError
      ? t("overviewConnectionFailed")
      : (error.message || t("rareOverviewLoadFailed"));
    content.innerHTML = `<div class="rare-overview-state">${escapeHtml(message)}</div>`;
  }
}

function renderCohorts() {
  const select = $("cohort-select");
  if (!select) return;
  select.disabled = false;
  select.innerHTML = "";
  cohorts.forEach((cohort) => {
    const option = document.createElement("option");
    option.value = cohort.slug;
    option.textContent = cohortDisplayLabel(cohort);
    select.appendChild(option);
  });
  if (cohorts.some((cohort) => cohort.slug === selectedCohortSlug)) {
    select.value = selectedCohortSlug;
  } else if (cohorts.length) {
    selectedCohortSlug = cohorts[0].slug;
    select.value = selectedCohortSlug;
  }
  updateCohortStatus();
}

function updateCohortStatus() {
  const cohort = getSelectedCohort();
  if (!cohort) return;
  updateOverviewPresentation();
}

function setCohortSelectMessage(message) {
  const select = $("cohort-select");
  if (!select) return;
  const option = document.createElement("option");
  option.textContent = message;
  option.selected = true;
  select.replaceChildren(option);
  select.disabled = true;
}

function densityCardShell(card) {
  const isAvailable = Boolean(card.enabled && card.available_for_individual && card.density);
  const isPrsInapplicable = Boolean(
    selectedCohortSlug === "kpredict"
    && card.enabled
    && !card.available_for_individual
  );
  const tag = isAvailable ? "button" : "div";
  const disabledClass = isAvailable ? "" : " is-disabled";
  const status = isAvailable
    ? t("available")
    : (isPrsInapplicable ? t("prsUnavailableStatus") : t("unavailable"));
  const displayName = diseaseDisplayName(card);
  const reason = unavailableReason(card);
  const panelFindings = card.panel_findings || {};
  const alertCount = Number(panelFindings.alert_count) || 0;
  const carrierCount = Number(panelFindings.carrier_count) || 0;
  const rareBadges = [];
  if (alertCount) {
    const label = isPrsInapplicable
      ? t("cardPanelAlertCount", alertCount)
      : t("cardAlertCount", alertCount);
    rareBadges.push(`
      <span class="card-rare-badge${isPrsInapplicable ? " is-prs-separate" : " is-alert"}"${isPrsInapplicable ? ` title="${escapeHtml(t("rareEvidenceWithoutPrsHelp"))}"` : ""}>
        <span class="material-symbols-outlined" aria-hidden="true">${isPrsInapplicable ? "genetics" : "priority_high"}</span>
        ${escapeHtml(label)}
      </span>
    `);
  }
  if (carrierCount) {
    const label = isPrsInapplicable
      ? t("cardPanelCarrierCount", carrierCount)
      : t("cardCarrierCount", carrierCount);
    rareBadges.push(`
      <span class="card-rare-badge${isPrsInapplicable ? " is-prs-separate" : ""}"${isPrsInapplicable ? ` title="${escapeHtml(t("rareEvidenceWithoutPrsHelp"))}"` : ""}>
        <span class="material-symbols-outlined" aria-hidden="true">genetics</span>
        ${escapeHtml(label)}
      </span>
    `);
  }
  const rareEvidence = rareBadges.length
    ? `<div class="card-rare-evidence${isPrsInapplicable ? " is-prs-separate" : ""}" aria-label="${escapeHtml(t("diseaseLinkedRareFindings"))}">${isPrsInapplicable ? `<span class="card-rare-evidence__label">${escapeHtml(t("separateRareEvidence"))}</span>` : ""}${rareBadges.join("")}</div>`
    : "";
  return `
    <${tag}
      class="disease-card${disabledClass}"
      ${isAvailable ? `type="button" data-disease="${escapeHtml(card.slug)}"` : ""}
      aria-label="${escapeHtml(displayName)}"
    >
      <div class="disease-card__header">
        <div class="disease-card__title">
          <span class="material-symbols-outlined" aria-hidden="true">${escapeHtml(card.icon || "monitoring")}</span>
          <h3>${escapeHtml(displayName)}</h3>
        </div>
        <span class="card-status">${status}</span>
      </div>
      ${
        isAvailable
          ? `<div id="mini-plot-${escapeHtml(card.slug)}" class="mini-plot"></div>`
          : `<div class="mini-plot mini-plot--unavailable"><p>${escapeHtml(reason)}</p></div>`
      }
      ${rareEvidence}
      <div class="card-footer">
        ${
          isAvailable
            ? `<div class="card-metric"><span>${escapeHtml(t("percentile"))}</span><strong>${(Number(card.density.percentile || 0) * 100).toFixed(2)}%</strong></div>
               <div class="card-metric"><span>PRS</span><strong>${Number(card.density.prs_value || 0).toFixed(3)}</strong></div>
               <span class="material-symbols-outlined open-indicator" aria-hidden="true">arrow_forward</span>`
            : ""
        }
      </div>
    </${tag}>
  `;
}

function mixRgb(left, right, amount) {
  const ratio = Math.max(0, Math.min(1, amount));
  return left.map((value, index) => Math.round(value + ((right[index] - value) * ratio)));
}

function percentileTint(percentile, darkTheme = false) {
  const value = Math.max(0, Math.min(1, Number(percentile) || 0));
  const low = darkTheme ? [91, 169, 224] : [42, 123, 181];
  const middle = darkTheme ? [151, 164, 176] : [111, 127, 141];
  const high = darkTheme ? [244, 125, 115] : [196, 67, 58];
  // The neutral midpoint has less chroma than either endpoint, so give it
  // slightly more opacity. This keeps average percentiles intentionally
  // neutral without making the center of the scale look faded or disabled.
  const midpointStrength = 1 - (Math.abs(value - 0.5) * 2);
  const fillAlpha = (darkTheme ? 0.26 : 0.18) + (midpointStrength * 0.06);
  const backgroundAlpha = (darkTheme ? 0.09 : 0.06) + (midpointStrength * 0.03);
  const rgb = value <= 0.5
    ? mixRgb(low, middle, value / 0.5)
    : mixRgb(middle, high, (value - 0.5) / 0.5);
  return {
    fill: `rgba(${rgb.join(", ")}, ${fillAlpha.toFixed(3)})`,
    background: `rgba(${rgb.join(", ")}, ${backgroundAlpha.toFixed(3)})`,
  };
}

function plotMiniDensity(card) {
  const el = $(`mini-plot-${card.slug}`);
  const density = card?.density;
  if (!el || !density || !window.Plotly) return;

  const x = density?.density?.x || [];
  const y = density?.density?.y || [];
  const prsValue = Number(density?.prs_value);
  if (!x.length || !y.length || !Number.isFinite(prsValue)) return;

  const darkTheme = currentTheme === "dark";
  const percentile = Math.max(0, Math.min(1, Number(density?.percentile) || 0));
  const tint = percentileTint(percentile, darkTheme);
  el.setAttribute("aria-label", `${diseaseDisplayName(card)}: ${t("percentile")} ${(percentile * 100).toFixed(1)}%`);
  const trace = {
    type: "scatter",
    mode: "lines",
    x,
    y,
    line: { color: darkTheme ? "#c8d0d8" : "#343a40", width: 2.2 },
    fill: "tozeroy",
    fillcolor: tint.fill,
    hoverinfo: "skip",
  };

  const layout = {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: tint.background,
    dragmode: false,
    margin: { l: 28, r: 12, t: 12, b: 28 },
    xaxis: {
      title: "",
      fixedrange: true,
      zeroline: false,
      showgrid: false,
      tickfont: { size: 10, color: darkTheme ? "#a9bac8" : "#66727d" },
    },
    yaxis: {
      title: "",
      fixedrange: true,
      zeroline: false,
      showgrid: true,
      gridcolor: darkTheme ? "#26364c" : "#eef2f5",
      tickfont: { size: 10, color: darkTheme ? "#a9bac8" : "#66727d" },
    },
    shapes: [{
      type: "line",
      x0: prsValue,
      x1: prsValue,
      y0: 0,
      y1: 1,
      xref: "x",
      yref: "paper",
      line: { color: "#d23f31", width: 2 },
    }],
  };

  window.Plotly.newPlot(el, [trace], layout, {
    displayModeBar: false,
    displaylogo: false,
    responsive: true,
    scrollZoom: false,
    doubleClick: false,
    staticPlot: true,
  });
}

function isGeneHeatmapOpen() {
  return !$('gene-heatmap-overlay')?.hidden;
}

function syncCrossDiseaseHeatmapButton() {
  const button = $("cross-disease-heatmap-btn");
  if (!button) return;
  // Top-bar action: shown in both overview views so the bar does not shift.
  button.hidden = selectedCohortSlug !== "kpredict" || !selectedIndividualId;
  syncIndividualWorkspaceLink();
}

// Top-bar link to the individual workspace for the selected individual; the
// disease cards open the same page with that disease selected.
function syncIndividualWorkspaceLink() {
  const link = $("individual-workspace-link");
  if (!link) return;
  link.hidden = !selectedIndividualId;
  if (!selectedIndividualId) return;
  const params = new URLSearchParams({
    individual_id: selectedIndividualId,
    cohort: selectedCohortSlug,
    language: currentLanguage,
  });
  link.href = `/individual?${params.toString()}`;
}

function localizedHeatmapDiseaseName(disease) {
  if (currentLanguage === "ko") {
    return DISEASE_NAMES_KO[disease.slug] || disease.display_name || disease.slug;
  }
  return disease.display_name || disease.slug;
}

function renderGeneHeatmap(data) {
  const plot = $("gene-heatmap-plot");
  const status = $("gene-heatmap-status");
  const note = $("gene-heatmap-note");
  if (!plot || !status || !note) return;
  if (!window.Plotly) {
    status.textContent = t("geneHeatmapPlotlyUnavailable");
    status.classList.add("is-error");
    status.hidden = false;
    plot.hidden = true;
    note.hidden = true;
    return;
  }

  const diseases = Array.isArray(data.diseases) ? data.diseases : [];
  const genes = Array.isArray(data.genes) ? data.genes : [];
  const geneMetrics = Array.isArray(data.gene_metrics) ? data.gene_metrics : [];
  const values = Array.isArray(data.values) ? data.values : [];
  const selection = data.selection || {};
  const unavailable = Array.isArray(data.unavailable_diseases)
    ? data.unavailable_diseases.length
    : 0;
  const diseaseLabels = diseases.map(localizedHeatmapDiseaseName);
  const geneLabels = genes.map((gene, index) => {
    const metric = geneMetrics[index] || {};
    const support = Number(metric.qualifying_disease_count) || 0;
    const linked = Array.isArray(metric.linked_genes) ? metric.linked_genes : [];
    // Genes sharing SNPs share a row: "GENE1 / GENE2", plus "+N" for any further genes.
    const label = linked.length
      ? `${gene} / ${linked[0]}${linked.length > 1 ? ` +${linked.length - 1}` : ""}`
      : gene;
    return support ? `${label} · ${support}/${diseases.length}` : label;
  });
  // The label already names the first linked gene; hover lists only the
  // genes summarised as "+N".
  const linkedText = genes.map((_gene, index) => {
    const linked = (geneMetrics[index] || {}).linked_genes;
    const hidden = Array.isArray(linked) ? linked.slice(1) : [];
    return hidden.length
      ? `<br>${escapeHtml(t("geneHeatmapLinkedGenes"))}: ${hidden.map(escapeHtml).join(", ")}`
      : "";
  });
  const darkTheme = currentTheme === "dark";
  const colorLimit = Math.max(2, Number(data.color_limit) || 2);
  const height = Math.max(500, genes.length * 27 + 165);
  plot.style.height = `${height}px`;
  status.hidden = true;
  status.classList.remove("is-error");
  plot.hidden = false;
  note.textContent = t(
    "geneHeatmapMethod",
    ((Number(selection.top_fraction) || 0.0025) * 100).toFixed(2),
    Number(selection.minimum_qualifying_diseases) || 3,
    genes.length,
    Number(selection.locus_count) || genes.length,
    unavailable,
  );
  note.hidden = false;
  setText("gene-heatmap-subtitle", t("geneHeatmapSubtitle", data.individual_id, diseases.length));

  const missingValues = values.map((row) => row.map((value) => (
    value === null || value === undefined || !Number.isFinite(Number(value)) ? 1 : null
  )));
  const hoverLabels = values.map((row, rowIndex) => row.map((value) => (
    (value === null || value === undefined || !Number.isFinite(Number(value))
      ? t("geneHeatmapMissingValue")
      : `${t("geneHeatmapScale")}: ${Number(value).toFixed(2)}`) + linkedText[rowIndex]
  )));
  const hasMissingValues = missingValues.some((row) => row.some((value) => value === 1));
  const missingTrace = {
    type: "heatmap",
    x: diseaseLabels,
    y: geneLabels,
    z: missingValues,
    text: hoverLabels,
    zmin: 0,
    zmax: 1,
    colorscale: [[0, darkTheme ? "#4a535c" : "#c9cfd6"], [1, darkTheme ? "#4a535c" : "#c9cfd6"]],
    showscale: false,
    xgap: 1,
    ygap: 1,
    hovertemplate: "<b>%{y}</b><br>%{x}<br>%{text}<extra></extra>",
  };
  const trace = {
    type: "heatmap",
    x: diseaseLabels,
    y: geneLabels,
    z: values,
    text: hoverLabels,
    zmin: -colorLimit,
    zmid: 0,
    zmax: colorLimit,
    xgap: 1,
    ygap: 1,
    colorscale: darkTheme
      ? [[0, "#4f92d1"], [0.5, "#2b333b"], [1, "#ef6a6a"]]
      : [[0, "#2166ac"], [0.5, "#edf0f3"], [1, "#b2182b"]],
    colorbar: {
      title: { text: t("geneHeatmapScale"), side: "right", font: { size: 11 } },
      thickness: 14,
      len: 0.82,
    },
    hovertemplate: "<b>%{y}</b><br>%{x}<br>%{text}<extra></extra>",
  };
  const layout = {
    height,
    autosize: true,
    margin: {
      l: Math.max(125, Math.ceil(Math.max(0, ...geneLabels.map((label) => label.length)) * 6.5) + 20),
      r: 105,
      t: 18,
      b: 120,
    },
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: "Inter, sans-serif", color: darkTheme ? "#dee4ea" : "#1f2933" },
    xaxis: {
      fixedrange: true,
      tickangle: -32,
      tickfont: { size: 11 },
      side: "bottom",
    },
    yaxis: {
      fixedrange: true,
      autorange: "reversed",
      tickfont: { size: 11 },
    },
  };
  const traces = hasMissingValues ? [missingTrace, trace] : [trace];
  window.Plotly.react(plot, traces, layout, {
    displayModeBar: false,
    displaylogo: false,
    responsive: true,
    scrollZoom: false,
    doubleClick: false,
  });
}

async function openGeneHeatmap() {
  const pid = selectedIndividualId || $("individual-id")?.value || "";
  if (selectedCohortSlug !== "kpredict" || !pid) return;
  const overlay = $("gene-heatmap-overlay");
  const status = $("gene-heatmap-status");
  const plot = $("gene-heatmap-plot");
  const note = $("gene-heatmap-note");
  if (!overlay || !status || !plot || !note) return;

  overlay.hidden = false;
  status.hidden = false;
  status.classList.remove("is-error");
  status.textContent = t("geneHeatmapLoading");
  plot.hidden = true;
  note.hidden = true;
  setText("gene-heatmap-subtitle", pid);
  $("gene-heatmap-close-btn")?.focus();
  const requestId = ++geneHeatmapRequestId;
  const params = new URLSearchParams({
    individual_id: pid,
    top_fraction: "0.0025",
    min_diseases: "3",
    max_genes: "20",
  });
  try {
    const response = await fetch(`/api/kpredict/cross-disease-gene-heatmap?${params.toString()}`);
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.detail || `${t("geneHeatmapFailed")} (HTTP ${response.status})`);
    }
    const data = await response.json();
    if (requestId !== geneHeatmapRequestId || overlay.hidden) return;
    geneHeatmapData = data;
    renderGeneHeatmap(data);
  } catch (error) {
    if (requestId !== geneHeatmapRequestId || overlay.hidden) return;
    status.textContent = error.message || t("geneHeatmapFailed");
    status.classList.add("is-error");
  }
}

function closeGeneHeatmap() {
  geneHeatmapRequestId += 1;
  const overlay = $("gene-heatmap-overlay");
  const wasOpen = Boolean(overlay && !overlay.hidden);
  if (overlay) overlay.hidden = true;
  if (wasOpen) $("cross-disease-heatmap-btn")?.focus();
}

function renderDiseaseCards(cards) {
  const grid = $("disease-grid");
  if (!grid) return;
  visibleDiseaseCards = Array.isArray(cards) ? cards : [];
  grid.classList.toggle("is-single-disease", visibleDiseaseCards.length === 1);
  if (!cards.length) {
    grid.innerHTML = `
      <div class="empty-state">
        <span class="material-symbols-outlined" aria-hidden="true">error</span>
        <p>${escapeHtml(t("noDiseaseWorkspaces"))}</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = cards.map(densityCardShell).join("");
  cards.forEach(plotMiniDensity);
}

async function loadDiseases() {
  const res = await fetch("/api/diseases");
  if (!res.ok) throw new Error(t("failedToLoadDiseases", res.status));
  const data = await res.json();
  diseases = Array.isArray(data.diseases) ? data.diseases : [];
  diseasesLoaded = true;
  populateRiskFilterDiseases();
  updateCohortStatus();
}

async function loadCohorts() {
  const res = await fetch("/api/cohorts");
  if (!res.ok) throw new Error(t("failedToLoadCohorts", res.status));
  const data = await res.json();
  cohorts = Array.isArray(data.cohorts) ? data.cohorts : [];
  const requestedCohort = new URLSearchParams(window.location.search).get("cohort");
  selectedCohortSlug = requestedCohort || data.default_cohort || selectedCohortSlug;
  if (!cohorts.some((cohort) => cohort.slug === selectedCohortSlug)) {
    selectedCohortSlug = data.default_cohort || "1000_genomes";
  }
  cohortsLoaded = true;
  renderCohorts();
}

async function exchangeKpredictTokenFromFragment() {
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const token = fragment.get("token");
  if (!token) return;
  const response = await fetch("/api/kpredict/access", {
    method: "POST",
    headers: { "X-XPRS-KPREDICT-Token": token },
  });
  const url = new URL(window.location.href);
  url.searchParams.set("cohort", "kpredict");
  url.hash = "";
  window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  return response.ok;
}

async function loadIndividuals() {
  const params = new URLSearchParams({ cohort: selectedCohortSlug });
  const res = await fetch(`/api/individuals?${params.toString()}`);
  if (!res.ok) throw new Error(t("failedToLoadIndividuals", res.status));
  const data = await res.json();
  const cohort = getSelectedCohort();
  if (data.enabled === false && cohort?.access === "private") {
    selectedIndividualId = "";
    allIndividuals = [];
    individualSearchIndex = [];
    individualsLoaded = false;
    renderedIndividualKey = "";
    const select = $("individual-id");
    if (select) {
      select.replaceChildren();
      select.disabled = true;
    }
    const search = $("individual-search");
    if (search) search.disabled = true;
    setText("individual-status", "");
    syncCrossDiseaseHeatmapButton();
    syncRiskFilterAvailability();
    syncRareOverviewAvailability();
    requestPrivateCohortAccess();
    return;
  }
  allIndividuals = Array.isArray(data.individuals) ? data.individuals : [];
  rebuildIndividualSearchIndex();
  individualsLoaded = true;
  renderedIndividualKey = "";
  renderIndividuals(allIndividuals, { selectFallback: true });
  syncCrossDiseaseHeatmapButton();
  syncRiskFilterAvailability();
  syncRareOverviewAvailability();
}

function setPrivateAccessStatus(message = "", isError = false) {
  const status = $("kpredict-access-status");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("is-error", Boolean(isError));
}

function requestPrivateCohortAccess() {
  if (privateAccessPromptShown) return false;
  privateAccessPromptShown = true;
  const overlay = $("kpredict-access-overlay");
  const input = $("kpredict-access-code");
  if (input) input.value = "";
  setPrivateAccessStatus();
  if (overlay) overlay.hidden = false;
  window.setTimeout(() => input?.focus(), 0);
  return true;
}

function closePrivateCohortAccess({ returnToPublic = false } = {}) {
  const overlay = $("kpredict-access-overlay");
  if (overlay) overlay.hidden = true;
  privateAccessPromptShown = false;
  setPrivateAccessStatus();
  if (!returnToPublic || selectedCohortSlug !== "kpredict") return;
  const publicCohort = cohorts.find((cohort) => cohort.access !== "private");
  const cohortSelect = $("cohort-select");
  if (!publicCohort || !cohortSelect) return;
  cohortSelect.value = publicCohort.slug;
  cohortSelect.dispatchEvent(new Event("change"));
}

async function submitPrivateCohortAccess(event) {
  event?.preventDefault();
  const input = $("kpredict-access-code");
  const submit = $("kpredict-access-submit-btn");
  const token = (input?.value || "").trim();
  if (!token) {
    setPrivateAccessStatus(t("accessCodeRequired"), true);
    input?.focus();
    return false;
  }
  if (submit) submit.disabled = true;
  if (input) input.disabled = true;
  setPrivateAccessStatus(t("checkingAccessCode"));
  try {
    const response = await fetch("/api/kpredict/access", {
      method: "POST",
      headers: { "X-XPRS-KPREDICT-Token": token },
    });
    if (!response.ok) {
      setPrivateAccessStatus(t("privateAccessFailed"), true);
      input?.focus();
      return false;
    }
    const url = new URL(window.location.href);
    url.searchParams.set("cohort", "kpredict");
    url.hash = "";
    window.location.replace(`${url.pathname}${url.search}`);
    return true;
  } catch (_error) {
    setPrivateAccessStatus(t("privateAccessFailed"), true);
    input?.focus();
    return false;
  } finally {
    if (submit) submit.disabled = false;
    if (input) input.disabled = false;
    if ($("kpredict-access-status")?.classList.contains("is-error")) {
      window.setTimeout(() => input?.focus(), 0);
    }
  }
}

function traitGroupLabel(key) {
  const groups = t("traitGroups");
  return (groups && groups[key]) || key;
}

function formatTraitPercentile(value) {
  return Number.isFinite(value) ? value.toFixed(1) : t("traitNotApplicable");
}

function formatTraitZ(value) {
  if (!Number.isFinite(value)) return "";
  return `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}`;
}

function traitTailTag(percentile) {
  if (!Number.isFinite(percentile)) return "";
  if (percentile >= 100 - TRAIT_TAIL_PERCENT) return `<span class="trait-tail-tag">${escapeHtml(t("traitTop5"))}</span>`;
  if (percentile <= TRAIT_TAIL_PERCENT) return `<span class="trait-tail-tag">${escapeHtml(t("traitBottom5"))}</span>`;
  return "";
}

function traitRowHtml(trait) {
  const percentile = Number.isFinite(trait.percentile) ? trait.percentile : null;
  const isTail = percentile !== null && (percentile >= 100 - TRAIT_TAIL_PERCENT || percentile <= TRAIT_TAIL_PERCENT);
  const label = escapeHtml(trait.label);
  const dot = percentile === null
    ? ""
    : `<span class="trait-dot" style="left: ${Math.min(100, Math.max(0, percentile)).toFixed(2)}%"></span>`;
  return `
    <div class="trait-row" role="listitem">
      <span class="trait-label">${label}${traitTailTag(percentile)}</span>
      <span class="trait-track" role="img" aria-label="${label}: ${escapeHtml(t("traitColumnPercentile"))} ${escapeHtml(formatTraitPercentile(percentile))}">
        <span class="trait-track-mid"></span>${dot}
      </span>
      <span class="trait-num trait-percentile${isTail ? " is-tail" : ""}">${escapeHtml(formatTraitPercentile(percentile))}</span>
      <span class="trait-num trait-z">${escapeHtml(formatTraitZ(trait.z))}</span>
    </div>`;
}

// The open group's key, or null when the user closed it. Falls back to the
// first group before any choice, or when the chosen group is absent for this
// individual.
function currentOpenTraitGroup(data) {
  const groups = data?.groups || [];
  if (openTraitGroup === null) return null;
  if (groups.some((group) => group.key === openTraitGroup)) return openTraitGroup;
  return groups[0]?.key ?? null;
}

function renderTraitOverview(data) {
  const container = $("trait-overview");
  if (!container) return;
  if (!data || !Array.isArray(data.groups) || !data.groups.length) {
    container.innerHTML = `<div class="empty-state"><p>${escapeHtml(t("selectIndividualForTraits"))}</p></div>`;
    return;
  }
  const openKey = currentOpenTraitGroup(data);
  const groups = data.groups.map((group) => {
    const open = group.key === openKey;
    const rows = open
      ? `<div class="trait-rows" role="list">${group.traits.map(traitRowHtml).join("")}</div>`
      : "";
    return `
      <section class="trait-group${open ? " is-open" : ""}">
        <button class="trait-group-toggle" type="button" aria-expanded="${open}" data-trait-group="${escapeHtml(group.key)}">
          <span class="trait-group-chevron" aria-hidden="true">${open ? "▾" : "▸"}</span>
          <span class="trait-group-name">${escapeHtml(traitGroupLabel(group.key))}</span>
          <span class="trait-group-count">(${group.traits.length})</span>
        </button>
        ${rows}
      </section>`;
  }).join("");
  container.innerHTML = `
    <p class="trait-overview-note">${escapeHtml(t("traitOverviewNote"))}</p>
    <div class="trait-axis" aria-hidden="true">
      <span>${escapeHtml(t("traitColumnTrait"))}</span>
      <span class="trait-axis-ticks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></span>
      <span class="trait-num">${escapeHtml(t("traitColumnPercentile"))}</span>
      <span class="trait-num">z</span>
    </div>
    ${groups}`;
}

// Disease cards can be re-rendered while the Diseases view is hidden (refresh,
// language or theme change on the Traits view). Plotly then falls back to its
// default 700x450 size, and its responsive mode only reacts to window resizes,
// so resize the plots once the grid is visible again.
function resizeDiseaseCardPlots() {
  if (!window.Plotly) return;
  window.requestAnimationFrame(() => {
    document.querySelectorAll("#disease-grid .js-plotly-plot").forEach((plot) => {
      window.Plotly.Plots.resize(plot);
    });
  });
}

function syncOverviewViewTabs() {
  const tabs = $("overview-view-tabs");
  const showTraits = selectedCohortSlug === "kpredict" && traitsAvailable;
  const view = showTraits ? activeOverviewView : "diseases";
  if (tabs) tabs.hidden = !showTraits;
  const diseaseTab = $("overview-view-diseases");
  const traitTab = $("overview-view-traits");
  if (diseaseTab) diseaseTab.textContent = t("overviewViewDiseases", diseases.length);
  if (traitTab) traitTab.textContent = t("overviewViewTraits", traitOverviewData?.trait_count || 0);
  [[diseaseTab, "diseases"], [traitTab, "traits"]].forEach(([tab, name]) => {
    if (!tab) return;
    tab.classList.toggle("is-active", view === name);
    tab.setAttribute("aria-selected", String(view === name));
  });
  const grid = $("disease-grid");
  const traitPanel = $("trait-overview");
  const gridWasHidden = Boolean(grid?.hidden);
  if (grid) grid.hidden = view === "traits";
  if (grid && gridWasHidden && !grid.hidden) resizeDiseaseCardPlots();
  if (traitPanel) traitPanel.hidden = view !== "traits";
  // Keep the colour key's space in the Traits view (invisible, not removed) so
  // the header wraps the same way and the switch stays in place.
  const tintKey = document.querySelector(".risk-tint-key");
  if (tintKey) {
    tintKey.classList.toggle("is-placeholder", view === "traits");
    tintKey.setAttribute("aria-hidden", String(view === "traits"));
  }
  if (view === "traits") setText("disease-grid-title", t("traitOverviewTitle"));
  syncCrossDiseaseHeatmapButton();
}

function setOverviewView(view) {
  activeOverviewView = view === "traits" ? "traits" : "diseases";
  savePreference(OVERVIEW_VIEW_PREFERENCE_KEY, activeOverviewView);
  updateOverviewPresentation();
}

async function loadTraitOverview(individualId) {
  const container = $("trait-overview");
  const requestId = ++traitOverviewRequestId;
  if (selectedCohortSlug !== "kpredict" || !individualId) {
    traitOverviewData = null;
    renderTraitOverview(null);
    syncOverviewViewTabs();
    return;
  }
  if (container) {
    container.innerHTML = `<div class="empty-state"><p>${escapeHtml(t("loadingTraits"))}</p></div>`;
  }
  const params = new URLSearchParams({ individual_id: individualId });
  try {
    const data = await fetchJSONWithNetworkRetry(
      `/api/kpredict/trait-overview?${params.toString()}`,
      {},
      OVERVIEW_NETWORK_RETRY_DELAYS_MS,
    );
    if (requestId !== traitOverviewRequestId || individualId !== selectedIndividualId) return;
    traitOverviewData = data;
    // Releases before 2026-11-19 have no traits; the tab then stays hidden.
    traitsAvailable = (data?.trait_count || 0) > 0;
    renderTraitOverview(data);
  } catch (error) {
    if (requestId !== traitOverviewRequestId) return;
    traitOverviewData = null;
    const message = error instanceof TypeError ? t("overviewConnectionFailed") : error.message;
    if (container) container.innerHTML = `<div class="empty-state"><p>${escapeHtml(message)}</p></div>`;
  }
  syncOverviewViewTabs();
}

async function loadDiseaseOverview() {
  const requestId = ++diseaseOverviewRequestId;
  const pid = selectedIndividualId || $("individual-id")?.value || "";
  if (!pid) {
    syncCrossDiseaseHeatmapButton();
    loadRareOverview("");
    loadTraitOverview("");
    renderDiseaseCards(diseases);
    updateGridSubtitle();
    return;
  }

  selectedIndividualId = pid;
  syncCrossDiseaseHeatmapButton();
  updateGridSubtitle();
  loadRareOverview(pid);
  loadTraitOverview(pid);
  const grid = $("disease-grid");
  if (grid) {
    grid.innerHTML = `
      <div class="empty-state">
        <span class="material-symbols-outlined" aria-hidden="true">query_stats</span>
        <p>${escapeHtml(t("loadingRiskCards"))}</p>
      </div>
    `;
  }

  try {
    const data = await postJSON(
      "/api/disease-risk-overview",
      {
        individual_id: pid,
        cohort: selectedCohortSlug,
      },
      OVERVIEW_NETWORK_RETRY_DELAYS_MS,
    );
    if (requestId !== diseaseOverviewRequestId || pid !== selectedIndividualId) return;
    renderDiseaseCards(Array.isArray(data.diseases) ? data.diseases : []);
  } catch (err) {
    if (requestId !== diseaseOverviewRequestId) return;
    if (grid) {
      const message = err instanceof TypeError
        ? t("overviewConnectionFailed")
        : err.message;
      grid.innerHTML = `
        <div class="empty-state">
          <span class="material-symbols-outlined" aria-hidden="true">error</span>
          <p>${escapeHtml(message)}</p>
        </div>
      `;
    }
  }
}

function openDashboardForDisease(slug) {
  if (!slug || !selectedIndividualId) return;
  const params = new URLSearchParams({
    individual_id: selectedIndividualId,
    disease: slug,
    cohort: selectedCohortSlug,
    language: currentLanguage,
  });
  window.location.href = `/individual?${params.toString()}`;
}

window.addEventListener("DOMContentLoaded", async () => {
  applyTheme(readPreference(THEME_PREFERENCE_KEY, "light"));
  activeOverviewView = readPreference(OVERVIEW_VIEW_PREFERENCE_KEY, "diseases") === "traits" ? "traits" : "diseases";
  applyLanguage(readPreference(LANGUAGE_PREFERENCE_KEY, "en"));
  selectedIndividualId = new URLSearchParams(window.location.search).get("individual_id") || "";

  try {
    await exchangeKpredictTokenFromFragment();
    await loadCohorts();
    await loadDiseases();
    await loadIndividuals();
    if (!(await applyFinderPresetFromUrl())) await loadDiseaseOverview();
  } catch (err) {
    setCohortSelectMessage(t("portalLoadFailed"));
    setText("individual-status", err.message);
  }

  $("language-toggle-top")?.addEventListener("click", toggleLanguage);
  $("theme-toggle-top")?.addEventListener("click", toggleTheme);

  window.addEventListener("storage", (event) => {
    if (event.key === LANGUAGE_PREFERENCE_KEY && event.newValue) {
      applyLanguage(event.newValue);
    }
    if (event.key === THEME_PREFERENCE_KEY && event.newValue) {
      applyTheme(event.newValue);
    }
  });

  $("individual-search")?.addEventListener("input", scheduleIndividualFilter);
  $("rare-overview-content")?.addEventListener("click", (event) => {
    const trigger = event.target?.closest?.("[data-rare-detail-index]");
    if (trigger) openRareOverviewDetail(trigger.dataset.rareDetailIndex);
  });
  $("kpredict-access-form")?.addEventListener("submit", submitPrivateCohortAccess);
  $("kpredict-access-close-btn")?.addEventListener("click", () => {
    closePrivateCohortAccess({ returnToPublic: true });
  });
  $("kpredict-access-cancel-btn")?.addEventListener("click", () => {
    closePrivateCohortAccess({ returnToPublic: true });
  });

  $("cohort-select")?.addEventListener("change", async () => {
    window.XPRSRareVariantDrawer?.close();
    selectedCohortSlug = $("cohort-select").value || "1000_genomes";
    selectedIndividualId = "";
    clearRiskFilter({ refreshOverview: false, render: false });
    rareOverviewRequestId += 1;
    rareOverviewData = null;
    traitOverviewRequestId += 1;
    traitOverviewData = null;
    traitsAvailable = false;
    geneHeatmapData = null;
    closeGeneHeatmap();
    clearIndividualSearch();
    updateCohortStatus();
    syncCrossDiseaseHeatmapButton();
    syncRiskFilterAvailability();
    syncRareOverviewAvailability();
    await loadIndividuals();
    await loadDiseaseOverview();
  });

  $("individual-id")?.addEventListener("change", () => {
    window.XPRSRareVariantDrawer?.close();
    selectedIndividualId = $("individual-id").value || "";
    geneHeatmapData = null;
    closeGeneHeatmap();
    syncCrossDiseaseHeatmapButton();
    if (selectedCohortSlug === "1000_genomes" && selectedIndividualId) {
      savePreference(INDIVIDUAL_PREFERENCE_KEY, selectedIndividualId);
    }
    loadDiseaseOverview();
  });

  $("overview-view-diseases")?.addEventListener("click", () => setOverviewView("diseases"));
  $("overview-view-traits")?.addEventListener("click", () => setOverviewView("traits"));
  $("trait-overview")?.addEventListener("click", (event) => {
    const toggle = event.target.closest(".trait-group-toggle");
    if (!toggle) return;
    const key = toggle.dataset.traitGroup;
    openTraitGroup = currentOpenTraitGroup(traitOverviewData) === key ? null : key;
    renderTraitOverview(traitOverviewData);
    // Closing a long group above the clicked one shifts the page up; keep the
    // clicked header in view.
    const header = [...document.querySelectorAll("#trait-overview .trait-group-toggle")]
      .find((button) => button.dataset.traitGroup === key);
    header?.focus({ preventScroll: true });
    header?.scrollIntoView({ block: "nearest" });
  });

  $("refresh-grid-btn")?.addEventListener("click", () => {
    loadDiseaseOverview();
  });

  $("cross-disease-heatmap-btn")?.addEventListener("click", openGeneHeatmap);
  $("gene-heatmap-close-btn")?.addEventListener("click", closeGeneHeatmap);
  $("gene-heatmap-overlay")?.addEventListener("click", (event) => {
    if (event.target === $("gene-heatmap-overlay")) closeGeneHeatmap();
  });
  $("risk-filter-open-btn")?.addEventListener("click", openRiskFilter);
  $("risk-filter-close-btn")?.addEventListener("click", closeRiskFilter);
  $("risk-filter-cancel-btn")?.addEventListener("click", closeRiskFilter);
  $("risk-filter-clear-btn")?.addEventListener("click", () => clearRiskFilter());
  $("risk-filter-form")?.addEventListener("submit", applyRiskFilter);
  $("risk-filter-disease")?.addEventListener("change", (event) => loadPanelGenes(event.target.value));
  $("risk-filter-gene")?.addEventListener("change", syncRareStatusOptions);
  $("risk-filter-band")?.addEventListener("change", () => {
    const band = $("risk-filter-band")?.value || "all";
    const order = $("risk-filter-order");
    if (order) order.value = band.startsWith("bottom_") ? "asc" : "desc";
  });
  $("risk-filter-overlay")?.addEventListener("click", (event) => {
    if (event.target === $("risk-filter-overlay")) closeRiskFilter();
  });
  document.addEventListener("keydown", (event) => {
    const rareDetailOverlay = $("rare-detail-overlay");
    if (event.key === "Escape" && rareDetailOverlay && !rareDetailOverlay.hidden) {
      window.XPRSRareVariantDrawer?.close();
      return;
    }
    if (event.key === "Escape" && isGeneHeatmapOpen()) closeGeneHeatmap();
    if (event.key === "Escape" && !$("risk-filter-overlay")?.hidden) closeRiskFilter();
    if (event.key === "Escape" && !$("kpredict-access-overlay")?.hidden) {
      closePrivateCohortAccess({ returnToPublic: true });
    }
  });

  $("disease-grid")?.addEventListener("click", (event) => {
    const card = event.target?.closest?.("[data-disease]");
    if (!card) return;
    openDashboardForDisease(card.dataset.disease);
  });

});
