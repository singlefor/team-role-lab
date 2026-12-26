// 页面状态、交互编排与无障碍焦点；所有评分和导出都在浏览器本地完成。
import { DIMENSIONS, ITEMS, LIKERT_LABELS } from "./dimensions.js";
import { findFirstInvalidItemId, scoreAssessment, validateAnswers } from "./scoring.js";
import { planAnswerAdvance } from "./navigation.js";
import {
  clearAssessment,
  createNewAssessment,
  loadAssessment,
  saveAssessment,
} from "./storage.js";
import {
  DISCLAIMER,
  SCORE_NOTE,
  buildExportPayload,
  canvasToPngBlob,
  renderResultCardCanvas,
  resultFileStem,
  triggerDownload,
} from "./export.js";
import { buildHash, parseHash } from "./types.js";
import { createTeamRoleController } from "./team-role-app.js";

const byId = (id) => document.getElementById(id);
const dom = {
  views: {
    intro: byId("view-intro"),
    assessment: byId("view-assessment"),
    results: byId("view-results"),
    "team-intro": byId("view-team-intro"),
    "team-assessment": byId("view-team-assessment"),
    "team-results": byId("view-team-results"),
  },
  introTitle: byId("intro-title"),
  assessmentTitle: byId("assessment-title"),
  resultsTitle: byId("results-title"),
  teamIntroTitle: byId("team-intro-title"),
  teamResultsTitle: byId("team-results-title"),
  typeButtons: [...document.querySelectorAll("[data-type-switch]")],
  storageAlert: byId("storage-alert"),
  storageAlertText: byId("storage-alert-text"),
  storageAlertClose: byId("storage-alert-close"),
  appStatus: byId("app-status"),
  primaryAction: byId("primary-action"),
  secondaryAction: byId("secondary-action"),
  bottomStart: byId("bottom-start"),
  clearFromIntro: byId("clear-from-intro"),
  localStateTitle: byId("local-state-title"),
  localStateCopy: byId("local-state-copy"),
  dimensionsGrid: byId("dimensions-grid"),
  navIntro: byId("nav-intro"),
  navPrivacy: byId("nav-privacy"),
  brandLink: byId("brand-link"),
  progress: byId("assessment-progress"),
  answeredCount: byId("answered-count"),
  progressPercent: byId("progress-percent"),
  questionNav: byId("question-nav"),
  contextChip: byId("context-chip"),
  questionPosition: byId("question-position"),
  questionForm: byId("question-form"),
  formError: byId("form-error"),
  questionLegend: byId("question-legend"),
  answerOptions: byId("answer-options"),
  advanceFeedback: byId("advance-feedback"),
  prevQuestion: byId("prev-question"),
  nextQuestion: byId("next-question"),
  submitPrimary: byId("submit-assessment-primary"),
  returnIntro: byId("return-intro"),
  autosaveStatus: byId("autosave-status"),
  resultSummary: byId("result-summary"),
  resultMeta: byId("result-meta"),
  resultStorageNote: byId("result-storage-note"),
  dimensionCards: byId("dimension-cards"),
  radarChart: byId("radar-chart"),
  scoreTable: byId("score-table"),
  downloadPng: byId("download-png"),
  downloadJson: byId("download-json"),
  printResults: byId("print-results"),
  editAnswers: byId("edit-answers"),
  resultActionStatus: byId("result-action-status"),
  retakeAssessment: byId("retake-assessment"),
  clearFromResults: byId("clear-from-results"),
};

const ISSUE_COPY = {
  "invalid-json": "检测到一份损坏的本地草稿，已安全回退为空白状态。",
  "unsupported-version": "检测到旧版本格式的本地数据，当前版本不会读取。题库与维度已更新，请重新测评。",
  "invalid-data": "检测到无法验证的本地数据，已安全回退为空白状态。",
  "legacy-version": "检测到上一版九角色测评记录；题库和五维模型已更新，旧答案不会套用到新题目，请重新测评。",
  "storage-unavailable": "浏览器阻止了本地存储；本次仍可使用，但刷新或关闭后可能无法恢复。",
};

let storage = getLocalStorage();
const initial = loadAssessment(storage);
let draft = initial.data;
let storageIssue = initial.issue;
let memoryOnly = initial.issue === "storage-unavailable";
let currentView = "intro";
let latestResult = null;
let pendingAdvanceTimer = null;
let pendingAdvanceToken = 0;
let activeType = "profile";
let teamController = null;

if (draft?.status === "complete" && !validateAnswers(draft.answers).valid) {
  draft = null;
  storageIssue = "invalid-data";
}

function getLocalStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function announce(message) {
  dom.appStatus.textContent = "";
  window.setTimeout(() => {
    dom.appStatus.textContent = message;
  }, 20);
}

function showAlert(message, kind = "warning") {
  dom.storageAlertText.textContent = message;
  dom.storageAlert.dataset.kind = kind;
  dom.storageAlert.hidden = false;
}

function hideAlert() {
  dom.storageAlert.hidden = true;
  dom.storageAlertText.textContent = "";
}

function formatDateTime(value) {
  if (!value) return "未完成";
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function formatClock(value) {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(value));
  } catch {
    return "";
  }
}

function answeredCount() {
  if (!draft) return 0;
  return ITEMS.reduce((count, item) => {
    const value = draft.answers[item.id];
    return count + (Number.isInteger(value) && value >= 1 && value <= 5 ? 1 : 0);
  }, 0);
}

function isResultReady() {
  return Boolean(
    draft
    && draft.status === "complete"
    && validateAnswers(draft.answers).valid,
  );
}

function renderDimensions() {
  dom.dimensionsGrid.innerHTML = DIMENSIONS.map((dimension, index) => `
    <article class="dimension-card intro-dimension dimension-${dimension.id}">
      <div class="dimension-card-top">
        <span class="dimension-dot"></span>
        <span class="dimension-index">${String(index + 1).padStart(2, "0")}</span>
      </div>
      <h3>${dimension.name}</h3>
      <p class="dimension-focus">${dimension.focus}</p>
      <p>${dimension.summary}</p>
    </article>
  `).join("");
}

function renderIntroState() {
  if (storageIssue === "legacy-version") {
    dom.localStateTitle.textContent = "发现上一版测评记录";
    dom.localStateCopy.textContent = "题库与结果已升级为五维连续画像；旧版答案不会套用到新题目，请重新测评。";
  } else if (storageIssue && storageIssue !== "storage-unavailable") {
    dom.localStateTitle.textContent = "发现无法读取的旧数据";
    dom.localStateCopy.textContent = "应用没有载入它，也没有把它猜成默认答案。你可以开始一份新测评。";
  } else if (memoryOnly) {
    dom.localStateTitle.textContent = "本地存储当前不可用";
    dom.localStateCopy.textContent = "你仍然可以完成测评和导出结果，但刷新或关闭后可能无法恢复。";
  } else if (isResultReady()) {
    dom.localStateTitle.textContent = `上次自评完成于 ${formatDateTime(draft.completedAt)}`;
    dom.localStateCopy.textContent = "五个维度的结果仍保存在这个浏览器中，可随时打开、重新计算或导出。";
  } else if (draft) {
    dom.localStateTitle.textContent = `已恢复上次草稿 · ${answeredCount()} / ${ITEMS.length} 题`;
    dom.localStateCopy.textContent = `上次停在第 ${draft.currentIndex + 1} 题。继续后会从原位置接着作答。`;
  } else {
    dom.localStateTitle.textContent = "本机还没有测评记录";
    dom.localStateCopy.textContent = "开始后，草稿会自动保存在当前浏览器，刷新页面也能接着答。";
  }

  const hasSavedState = Boolean(draft) || Boolean(storageIssue && storageIssue !== "storage-unavailable");
  if (isResultReady()) {
    dom.primaryAction.textContent = "查看上次结果";
    dom.bottomStart.textContent = "查看上次结果";
  } else if (draft && answeredCount() > 0) {
    dom.primaryAction.textContent = "继续上次测评";
    dom.bottomStart.textContent = "继续上次测评";
  } else {
    dom.primaryAction.textContent = "开始测评";
    dom.bottomStart.textContent = "开始测评";
  }

  dom.secondaryAction.hidden = !hasSavedState;
  dom.secondaryAction.textContent = "重新测评";
  dom.clearFromIntro.hidden = !hasSavedState;
}

function showView(view, options = {}) {
  return navigateTo("profile", view, options);
}

function updateTypeSwitcher() {
  for (const button of dom.typeButtons) {
    const selected = button.dataset.typeSwitch === activeType;
    button.setAttribute("aria-pressed", String(selected));
    button.classList.toggle("is-active", selected);
  }
}

function navigateTo(type, view, options = {}) {
  const { historyMode = "push", focus = true } = options;
  cancelPendingAdvance();
  activeType = type === "team-role" ? "team-role" : "profile";
  let targetView = view;
  if (!["intro", "assessment", "results"].includes(targetView)) targetView = "intro";
  if (activeType === "profile") {
    if (targetView === "assessment" && !draft) targetView = "intro";
    if (targetView === "results" && !isResultReady()) targetView = "intro";
  } else {
    if (targetView === "assessment" && !teamController?.hasDraft()) targetView = "intro";
    if (targetView === "results" && !teamController?.hasResult()) targetView = "intro";
  }
  const domViewKey = activeType === "profile" ? targetView : `team-${targetView}`;
  const targetElement = dom.views[domViewKey] ?? dom.views.intro;

  currentView = targetView;
  for (const [name, element] of Object.entries(dom.views)) {
    element.hidden = name !== domViewKey;
  }
  document.body.dataset.view = targetView;
  document.body.dataset.type = activeType;
  updateTypeSwitcher();

  if (activeType === "profile") {
    if (targetView === "intro") renderIntroState();
    if (targetView === "assessment") renderQuestion({ focus: false });
    if (targetView === "results") renderResults();
  } else {
    teamController?.render(targetView, false);
  }

  const hash = buildHash(activeType, targetView);
  if (historyMode === "push" && window.location.hash !== hash) {
    window.history.pushState({ type: activeType, view: targetView }, "", hash);
  } else if (historyMode === "replace") {
    window.history.replaceState({ type: activeType, view: targetView }, "", hash);
  }

  if (focus) {
    window.requestAnimationFrame(() => {
      const target = activeType === "team-role"
        ? targetView === "intro"
          ? dom.teamIntroTitle
          : targetView === "assessment"
            ? byId("team-question-legend")
            : dom.teamResultsTitle
        : targetView === "intro"
          ? dom.introTitle
          : targetView === "assessment"
            ? dom.questionLegend
            : dom.resultsTitle;
      target?.focus({ preventScroll: true });
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    });
  }
  return targetElement;
}

function persistDraft() {
  if (!draft) return false;
  const result = saveAssessment(storage, draft);
  if (result.ok) {
    const recoveredFromIssue = memoryOnly || Boolean(storageIssue);
    memoryOnly = false;
    storageIssue = null;
    if (recoveredFromIssue) hideAlert();
    return true;
  }
  memoryOnly = true;
  storageIssue = "storage-unavailable";
  showAlert(ISSUE_COPY["storage-unavailable"], "warning");
  return false;
}

function updateProgressAndNav() {
  const completed = answeredCount();
  const percent = Math.round((completed / ITEMS.length) * 100);
  dom.progress.value = completed;
  dom.progress.textContent = `${completed} / ${ITEMS.length}`;
  dom.answeredCount.textContent = `${completed} / ${ITEMS.length} 已完成`;
  dom.progressPercent.textContent = `${percent}%`;

  dom.questionNav.innerHTML = ITEMS.map((item, index) => {
    const value = draft?.answers[item.id];
    const answered = Number.isInteger(value) && value >= 1 && value <= 5;
    const active = index === draft?.currentIndex;
    return `
      <button
        type="button"
        class="question-dot${answered ? " is-answered" : ""}${active ? " is-active" : ""}"
        data-index="${index}"
        aria-label="第 ${index + 1} 题，${answered ? "已答" : "未答"}${active ? "，当前题" : ""}"
        ${active ? 'aria-current="step"' : ""}
      >${index + 1}</button>
    `;
  }).join("");

  dom.questionNav.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      moveToQuestion(Number(button.dataset.index));
    });
  });
}

function updateAutosaveStatus(saved = !memoryOnly) {
  if (!draft) {
    dom.autosaveStatus.textContent = "";
    return;
  }
  if (memoryOnly || !saved) {
    dom.autosaveStatus.textContent = "仅保留在当前页面 · 本地存储不可用";
  } else {
    dom.autosaveStatus.textContent = `已自动保存在此设备 · ${formatClock(draft.updatedAt)}`;
  }
}

function clearAdvanceFeedback() {
  dom.advanceFeedback.hidden = true;
  dom.advanceFeedback.textContent = "";
  dom.answerOptions.classList.remove("is-advancing");
  dom.submitPrimary.classList.remove("submit-ready");
  dom.nextQuestion.classList.remove("submit-ready");
}

function cancelPendingAdvance() {
  pendingAdvanceToken += 1;
  if (pendingAdvanceTimer !== null) {
    window.clearTimeout(pendingAdvanceTimer);
    pendingAdvanceTimer = null;
  }
  clearAdvanceFeedback();
}

function showCompletionPrompt(saved) {
  const validation = validateAnswers(draft.answers);
  let message;
  if (validation.valid) {
    message = `全部 ${ITEMS.length} 题已答完，请点击“检查并查看结果”提交。`;
    if (!saved) message += " 本次仅保留在当前页面。";
  } else {
    const invalidCount = new Set([
      ...validation.missingIds,
      ...validation.invalidIds,
      ...validation.unknownIds,
    ]).size;
    message = `最后一题已记录。还有 ${invalidCount} 道题未答或无效，可直接提交定位并补答。`;
    if (!saved) message += " 本次仅保留在当前页面。";
  }
  dom.advanceFeedback.hidden = false;
  dom.advanceFeedback.textContent = message;
  dom.submitPrimary.classList.add("submit-ready");
  dom.nextQuestion.classList.add("submit-ready");
  announce(message);
}

function scheduleAutoAdvance(completedIndex, saved) {
  cancelPendingAdvance();
  const plan = planAnswerAdvance({
    currentIndex: completedIndex,
    totalItems: ITEMS.length,
    reducedMotion: prefersReducedMotion(),
  });
  if (plan.action === "stay") {
    showCompletionPrompt(saved);
    return;
  }

  const token = pendingAdvanceToken;
  dom.answerOptions.classList.add("is-advancing");
  dom.advanceFeedback.hidden = false;
  dom.advanceFeedback.textContent = saved
    ? "已记录，即将进入下一题…"
    : "仅保留在当前页面，即将进入下一题…";
  pendingAdvanceTimer = window.setTimeout(() => {
    if (
      token !== pendingAdvanceToken
      || currentView !== "assessment"
      || !draft
      || draft.currentIndex !== completedIndex
    ) {
      return;
    }
    pendingAdvanceTimer = null;
    moveToQuestion(plan.targetIndex, { focus: true });
    announce(`已自动进入第 ${draft.currentIndex + 1} 题，共 ${ITEMS.length} 题。`);
  }, plan.delayMs);
}

function renderQuestion(options = {}) {
  const { focus = false } = options;
  if (!draft) return;
  if (!Number.isInteger(draft.currentIndex) || draft.currentIndex < 0 || draft.currentIndex >= ITEMS.length) {
    draft.currentIndex = 0;
  }
  const item = ITEMS[draft.currentIndex];
  dom.contextChip.textContent = "通用日常自述 · 无职业预设";
  dom.questionPosition.textContent = `第 ${draft.currentIndex + 1} / ${ITEMS.length} 题`;
  dom.questionLegend.textContent = item.text;
  dom.answerOptions.innerHTML = [1, 2, 3, 4, 5].map((value) => {
    const checked = draft.answers[item.id] === value;
    return `
      <label class="likert-option likert-${value}">
        <input type="radio" name="answer" value="${value}" ${checked ? "checked" : ""}>
        <span class="likert-number" aria-hidden="true">${value}</span>
        <span class="likert-label">${LIKERT_LABELS[value]}</span>
      </label>
    `;
  }).join("");
  dom.prevQuestion.disabled = draft.currentIndex === 0;
  dom.nextQuestion.textContent = draft.currentIndex === ITEMS.length - 1
    ? "提交并查看结果"
    : "下一题";
  dom.formError.hidden = true;
  dom.formError.textContent = "";
  clearAdvanceFeedback();
  updateProgressAndNav();
  updateAutosaveStatus();

  if (focus) {
    // DOM 已同步渲染，直接聚焦可避免后台/隐藏页面暂停 rAF 时丢失焦点。
    dom.questionLegend.focus({ preventScroll: true });
  }
}

function moveToQuestion(index, options = {}) {
  if (!draft) return;
  cancelPendingAdvance();
  const bounded = Math.max(0, Math.min(ITEMS.length - 1, index));
  draft.currentIndex = bounded;
  draft.updatedAt = nowIso();
  persistDraft();
  renderQuestion({ focus: options.focus !== false });
}

function startNewAssessment(confirmed = false) {
  const hasAnswers = draft && (
    draft.status === "complete" || Object.keys(draft.answers).length > 0
  );
  if (hasAnswers && !confirmed) {
    const yes = window.confirm("确定重新测评吗？当前答案和已完成结果会被新草稿覆盖。");
    if (!yes) return;
  }
  draft = createNewAssessment();
  storageIssue = null;
  latestResult = null;
  hideAlert();
  persistDraft();
  showView("assessment", { focus: true });
  announce("已开始新的测评，草稿会自动保存在当前设备。");
}

function handlePrimaryAction() {
  if (isResultReady()) {
    showView("results", { focus: true });
    return;
  }
  if (draft && answeredCount() > 0) {
    showView("assessment", { focus: true });
    announce(`已恢复上次进度，第 ${draft.currentIndex + 1} 题。`);
    return;
  }
  startNewAssessment(true);
}

function handleReturnIntro() {
  if (draft) {
    draft.updatedAt = nowIso();
    persistDraft();
  }
  showView("intro", { focus: true });
  announce("进度已保留，可稍后继续。");
}

function handleAnswerChange(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.name !== "answer" || !draft) return;
  const value = Number(input.value);
  if (!Number.isInteger(value) || value < 1 || value > 5) return;
  const item = ITEMS[draft.currentIndex];
  draft.answers[item.id] = value;
  draft.status = "draft";
  draft.completedAt = null;
  draft.updatedAt = nowIso();
  const saved = persistDraft();
  dom.formError.hidden = true;
  dom.formError.textContent = "";
  updateProgressAndNav();
  updateAutosaveStatus(saved);
  scheduleAutoAdvance(draft.currentIndex, saved);
}

function handleNextQuestion() {
  if (!draft) return;
  if (draft.currentIndex === ITEMS.length - 1) {
    submitAssessment();
    return;
  }
  moveToQuestion(draft.currentIndex + 1);
  announce(`第 ${draft.currentIndex + 1} 题，共 ${ITEMS.length} 题。`);
}

function handlePreviousQuestion() {
  if (!draft || draft.currentIndex === 0) return;
  moveToQuestion(draft.currentIndex - 1);
  announce(`第 ${draft.currentIndex + 1} 题，共 ${ITEMS.length} 题。`);
}

function submitAssessment() {
  cancelPendingAdvance();
  if (!draft) {
    showView("intro", { focus: true });
    return;
  }
  const validation = validateAnswers(draft.answers);
  if (!validation.valid) {
    const incomplete = new Set([...validation.missingIds, ...validation.invalidIds]);
    const firstId = findFirstInvalidItemId(draft.answers);
    const firstIndex = firstId ? ITEMS.findIndex((item) => item.id === firstId) : 0;
    draft.currentIndex = firstIndex >= 0 ? firstIndex : 0;
    draft.updatedAt = nowIso();
    persistDraft();
    renderQuestion({ focus: false });
    const totalInvalid = incomplete.size || validation.unknownIds.length || 1;
    const message = `还有 ${totalInvalid} 道题未完成或答案无效。已定位到第 ${draft.currentIndex + 1} 题，请补答后再提交。`;
    dom.formError.textContent = message;
    dom.formError.hidden = false;
    announce(message);
    window.requestAnimationFrame(() => {
      const firstRadio = dom.answerOptions.querySelector('input[type="radio"]');
      firstRadio?.focus({ preventScroll: false });
    });
    return;
  }

  const timestamp = nowIso();
  draft.status = "complete";
  draft.completedAt = timestamp;
  draft.updatedAt = timestamp;
  persistDraft();
  latestResult = null;
  showView("results", { focus: true });
  announce("提交成功。结果已在本机计算完成。");
}

function radarMarkup(result) {
  const entries = DIMENSIONS.map((dimension) => result.byDimension[dimension.id]);
  const centerX = 320;
  const centerY = 222;
  const radius = 136;
  const point = (index, scale) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / entries.length;
    return [
      centerX + Math.cos(angle) * radius * scale,
      centerY + Math.sin(angle) * radius * scale,
    ];
  };
  const points = (scaleFor) => entries.map((entry, index) => {
    const [x, y] = point(index, scaleFor(entry));
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  const rings = [0.2, 0.4, 0.6, 0.8, 1].map((scale) => (
    `<polygon class="radar-grid${scale === 1 ? " outer" : ""}" points="${points(() => scale)}"></polygon>`
  )).join("");
  const axes = entries.map((_, index) => {
    const [x, y] = point(index, 1);
    return `<line class="radar-axis" x1="${centerX}" y1="${centerY}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"></line>`;
  }).join("");
  const area = `<polygon class="radar-area" points="${points((entry) => Math.max(0.04, entry.score / 100))}"></polygon>`;
  const dots = entries.map((entry, index) => {
    const [x, y] = point(index, Math.max(0.04, entry.score / 100));
    return `<circle class="radar-dot dimension-${entry.id}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6"></circle>`;
  }).join("");
  const labels = entries.map((entry, index) => {
    const [x, y] = point(index, 1.3);
    return `
      <text class="radar-label dimension-${entry.id}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle">
        <tspan class="radar-name" x="${x.toFixed(1)}" dy="0">${entry.name}</tspan>
        <tspan class="radar-score" x="${x.toFixed(1)}" dy="18">${entry.score}</tspan>
      </text>
    `;
  }).join("");

  return `
    <svg class="radar-svg" viewBox="0 0 640 464" role="img" aria-labelledby="radar-title radar-desc">
      <title id="radar-title">五个连续维度的本次自评雷达图</title>
      <desc id="radar-desc">${entries.map((entry) => `${entry.name} ${entry.score} 分`).join("，")}。</desc>
      <g aria-hidden="true">
        ${rings}${axes}${area}${dots}${labels}
      </g>
    </svg>
  `;
}

function renderScoreTable(result) {
  return `
    <table class="score-table">
      <caption class="sr-only">五个连续维度的本次自评得分，按分数降序排列</caption>
      <thead>
        <tr>
          <th scope="col">排序</th>
          <th scope="col">维度</th>
          <th scope="col">关注范围</th>
          <th scope="col">得分</th>
        </tr>
      </thead>
      <tbody>
        ${result.ranked.map((entry, index) => `
          <tr>
            <td><span class="table-rank">${String(index + 1).padStart(2, "0")}</span></td>
            <td>
              <span class="table-dimension dimension-${entry.id}">
                <span class="dimension-dot" aria-hidden="true"></span>${entry.name}
              </span>
            </td>
            <td class="table-focus">${entry.focus}</td>
            <td>
              <div class="table-score">
                <meter min="0" max="100" low="35" high="70" optimum="80" value="${entry.score}" aria-label="${entry.name} ${entry.score} 分">${entry.score}</meter>
                <strong>${entry.score}</strong>
              </div>
            </td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

function renderDimensionCards(result) {
  return DIMENSIONS.map((dimension, index) => {
    const entry = result.byDimension[dimension.id];
    return `
      <article class="dimension-card result-dimension dimension-${dimension.id}" data-dimension="${dimension.id}">
        <div class="result-dimension-head">
          <div>
            <span class="dimension-index">维度 ${String(index + 1).padStart(2, "0")} / ${String(DIMENSIONS.length).padStart(2, "0")}</span>
            <h3>${dimension.name}</h3>
            <p class="dimension-focus">${dimension.focus}</p>
          </div>
          <div class="result-dimension-score">
            <strong>${entry.score}</strong>
            <span>/ 100</span>
          </div>
        </div>
        <progress class="dimension-bar" max="100" value="${entry.score}" aria-label="${dimension.name}得分 ${entry.score} 分，满分 100">${entry.score}</progress>
        <p class="result-dimension-summary">${dimension.summary}</p>
        <dl class="dimension-details">
          <div>
            <dt>典型贡献</dt>
            <dd>${dimension.contribution}</dd>
          </div>
          <div>
            <dt>可能的盲点</dt>
            <dd>${dimension.blindSpot}</dd>
          </div>
          <div>
            <dt>协作建议</dt>
            <dd>${dimension.collaborate}</dd>
          </div>
          <div>
            <dt>适合的环境</dt>
            <dd>${dimension.environment}</dd>
          </div>
        </dl>
        <p class="dimension-low"><strong>如果这一项得分较低：</strong>${dimension.lowerNote}</p>
        <div class="dimension-collab">
          <h4>如何与不同倾向的人协作</h4>
          <p><strong>与这一倾向更明显的人：</strong>${dimension.withHigher}</p>
          <p><strong>与这一倾向较弱的人：</strong>${dimension.withLower}</p>
        </div>
      </article>
    `;
  }).join("");
}

function renderResults() {
  if (!isResultReady()) return;
  const result = scoreAssessment(draft.answers);
  latestResult = result;
  dom.resultSummary.textContent = `下面是你在 ${ITEMS.length} 道题上的本次自评结果。五个维度可以同时存在，没有“属于哪一种”的答案；排序只方便对照，不代表能力高低。`;
  dom.resultMeta.textContent = `${ITEMS.length} 题 · ${DIMENSIONS.length} 个连续维度 · 开始于 ${formatDateTime(draft.startedAt)} · 完成于 ${formatDateTime(draft.completedAt)}`;
  dom.resultStorageNote.hidden = !memoryOnly;
  dom.resultStorageNote.textContent = memoryOnly
    ? "本地存储当前不可用；这次结果只保留在本页。请在关闭前导出 JSON 或 PNG。"
    : "";
  dom.dimensionCards.innerHTML = renderDimensionCards(result);
  dom.radarChart.innerHTML = radarMarkup(result);
  dom.scoreTable.innerHTML = renderScoreTable(result);
  dom.resultActionStatus.textContent = "";
}

function errorMessage(error) {
  return error instanceof Error ? error.message : "发生未知错误";
}

function handleDownloadJson() {
  if (!isResultReady()) return;
  const result = latestResult ?? scoreAssessment(draft.answers);
  const now = new Date();
  const payload = buildExportPayload(result, draft, now);
  const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], {
    type: "application/json;charset=utf-8",
  });
  triggerDownload(blob, `${resultFileStem(now, "profile")}.json`);
  dom.resultActionStatus.textContent = "JSON 已在本机生成并开始下载。";
  announce("JSON 已开始下载。");
}

async function handleDownloadPng() {
  if (!isResultReady()) return;
  const result = latestResult ?? scoreAssessment(draft.answers);
  const now = new Date();
  dom.downloadPng.disabled = true;
  dom.resultActionStatus.textContent = "正在本机绘制结果卡片…";
  try {
    const canvas = renderResultCardCanvas(result, draft, now);
    const blob = await canvasToPngBlob(canvas);
    triggerDownload(blob, `${resultFileStem(now, "profile")}.png`);
    dom.resultActionStatus.textContent = "PNG 结果卡片已在本机生成并开始下载。";
    announce("PNG 结果卡片已开始下载。");
  } catch (error) {
    dom.resultActionStatus.textContent = `生成 PNG 失败：${errorMessage(error)}。你仍可打印结果或导出 JSON。`;
    announce("生成 PNG 失败，请尝试打印或导出 JSON。");
  } finally {
    dom.downloadPng.disabled = false;
  }
}

function handleEditAnswers() {
  if (!draft) return;
  draft.status = "draft";
  draft.completedAt = null;
  draft.currentIndex = 0;
  draft.updatedAt = nowIso();
  persistDraft();
  showView("assessment", { focus: true });
  announce("已进入修改模式。现有答案均已保留。");
}

function handleRetake() {
  const yes = window.confirm("确定重新测评吗？当前答案和已完成结果会被新草稿覆盖。");
  if (!yes) return;
  startNewAssessment(true);
}

function handleClearData() {
  const yes = window.confirm("确定只清空五维协作画像的数据吗？团队角色记录不会受影响。");
  if (!yes) return;
  const result = clearAssessment(storage);
  draft = null;
  latestResult = null;
  storageIssue = null;
  if (result.ok) {
    memoryOnly = false;
    hideAlert();
    showView("intro", { historyMode: "push", focus: true });
    showAlert("本地数据已清空。", "success");
    announce("本地保存的答案和结果已清空。");
  } else {
    memoryOnly = true;
    showView("intro", { historyMode: "push", focus: true });
    showAlert("已清除当前页面中的状态，但浏览器阻止访问本地存储，无法确认持久化副本已删除。", "warning");
    announce("当前页面状态已清除，但无法确认本地存储已移除。");
  }
}

function scrollToPrivacy() {
  if (currentView !== "intro") showView("intro", { historyMode: "push", focus: false });
  window.requestAnimationFrame(() => {
    const section = byId("privacy");
    section?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
    const title = byId("privacy-title");
    title?.setAttribute("tabindex", "-1");
    title?.focus({ preventScroll: true });
  });
}

function bindEvents() {
  dom.primaryAction.addEventListener("click", handlePrimaryAction);
  dom.bottomStart.addEventListener("click", handlePrimaryAction);
  dom.secondaryAction.addEventListener("click", () => startNewAssessment());
  dom.clearFromIntro.addEventListener("click", handleClearData);

  dom.navIntro.addEventListener("click", () => showView("intro", { focus: true }));
  dom.navPrivacy.addEventListener("click", scrollToPrivacy);
  dom.brandLink.addEventListener("click", (event) => {
    event.preventDefault();
    showView("intro", { focus: true });
  });

  dom.answerOptions.addEventListener("change", handleAnswerChange);
  dom.questionForm.addEventListener("submit", (event) => {
    event.preventDefault();
    submitAssessment();
  });
  dom.prevQuestion.addEventListener("click", handlePreviousQuestion);
  dom.nextQuestion.addEventListener("click", handleNextQuestion);
  dom.submitPrimary.addEventListener("click", submitAssessment);
  dom.returnIntro.addEventListener("click", handleReturnIntro);

  dom.downloadPng.addEventListener("click", handleDownloadPng);
  dom.downloadJson.addEventListener("click", handleDownloadJson);
  dom.printResults.addEventListener("click", () => window.print());
  dom.editAnswers.addEventListener("click", handleEditAnswers);
  dom.retakeAssessment.addEventListener("click", handleRetake);
  dom.clearFromResults.addEventListener("click", handleClearData);

  for (const button of dom.typeButtons) {
    button.addEventListener("click", () => switchType(button.dataset.typeSwitch));
  }

  dom.storageAlertClose.addEventListener("click", hideAlert);
  window.addEventListener("popstate", () => routeFromLocation({ historyMode: "none", focus: true }));
}

function profileEntryView() {
  if (isResultReady()) return "results";
  if (draft) return "assessment";
  return "intro";
}

function switchType(type) {
  if (type !== "profile" && type !== "team-role") return;
  if (type === activeType) return;
  const view = type === "profile"
    ? profileEntryView()
    : teamController.resolveEntryView();
  navigateTo(type, view, { historyMode: "push", focus: true });
  announce(`已切换到${type === "profile" ? "五维协作画像" : "团队角色"}，本题型原有记录均已保留。`);
}

function onSwitchToProfile(mode) {
  const status = profileEntryView();
  if (mode === "navigate") switchType("profile");
  return status;
}

function routeFromLocation(options = {}) {
  const { historyMode = "none", focus = true } = options;
  const route = parseHash(window.location.hash);
  if (route.anchor === "privacy") {
    navigateTo("profile", "intro", { historyMode: "replace", focus: false });
    scrollToPrivacy();
    return;
  }
  let view = route.view;
  if (route.type === "profile") {
    if (view === "results" && !isResultReady()) view = "intro";
    if (view === "assessment" && !draft) view = "intro";
  } else {
    if (view === "results" && !teamController.hasResult()) view = "intro";
    if (view === "assessment" && !teamController.hasDraft()) view = "intro";
  }
  const changed = view !== route.view || !window.location.hash;
  const useHistory = historyMode === "none"
    ? "none"
    : changed
      ? "replace"
      : historyMode;
  navigateTo(route.type, view, { historyMode: useHistory, focus });
}

function initialize() {
  renderDimensions();
  teamController = createTeamRoleController({
    storage,
    navigate: (type, view, options) => navigateTo(type, view, options),
    announce,
    showAlert,
    hideAlert,
    prefersReducedMotion,
    formatDateTime,
    formatClock,
    onSwitchToProfile,
  });
  bindEvents();
  if (storageIssue) {
    showAlert(ISSUE_COPY[storageIssue] ?? ISSUE_COPY["invalid-data"], "warning");
  } else if (teamController.issue() === "legacy-questionnaire") {
    showAlert(
      "检测到旧版 7 题团队角色记录；新题库为 14 题，请重新测评，旧答案不会混入，五维协作画像数据不受影响。",
      "warning",
    );
  } else if (teamController.issue()) {
    showAlert("团队角色本地数据无法读取，已安全回退；五维协作画像数据不受影响。", "warning");
  }
  routeFromLocation({ historyMode: "replace", focus: false });
}

initialize();

export {
  DISCLAIMER,
  SCORE_NOTE,
};
