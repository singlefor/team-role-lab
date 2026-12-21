// 页面状态、交互编排与无障碍焦点；所有评分和导出都在浏览器本地完成。
import { ITEMS, LIKERT_LABELS, ROLE_BY_ID, ROLES } from "./roles.js";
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

const byId = (id) => document.getElementById(id);
const dom = {
  views: {
    intro: byId("view-intro"),
    assessment: byId("view-assessment"),
    results: byId("view-results"),
  },
  introTitle: byId("intro-title"),
  assessmentTitle: byId("assessment-title"),
  resultsTitle: byId("results-title"),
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
  rolesGrid: byId("roles-grid"),
  navIntro: byId("nav-intro"),
  navPrivacy: byId("nav-privacy"),
  brandLink: byId("brand-link"),
  progress: byId("assessment-progress"),
  answeredCount: byId("answered-count"),
  progressPercent: byId("progress-percent"),
  questionNav: byId("question-nav"),
  roleChip: byId("role-chip"),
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
  topThree: byId("top-three"),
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
  "invalid-json": "检测到一份损坏的旧草稿，已安全回退为空白状态。",
  "unsupported-version": "检测到旧版本的本地数据，当前版本不会读取它。",
  "invalid-data": "检测到无法验证的本地数据，已安全回退为空白状态。",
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

function renderRoles() {
  dom.rolesGrid.innerHTML = ROLES.map((role, index) => `
    <article class="role-card role-${role.id.toLowerCase()}">
      <div class="role-card-top">
        <span class="role-code">${role.code}</span>
        <span class="role-index">${String(index + 1).padStart(2, "0")}</span>
      </div>
      <h3>${role.name}</h3>
      <p class="role-focus">${role.focus}</p>
      <p>${role.summary}</p>
    </article>
  `).join("");
}

function renderIntroState() {
  if (storageIssue && storageIssue !== "storage-unavailable") {
    dom.localStateTitle.textContent = "发现无法读取的旧数据";
    dom.localStateCopy.textContent = "应用没有载入它，也没有把它猜成默认答案。你可以开始一份新测评。";
  } else if (memoryOnly) {
    dom.localStateTitle.textContent = "本地存储当前不可用";
    dom.localStateCopy.textContent = "你仍然可以完成测评和导出结果，但刷新或关闭后可能无法恢复。";
  } else if (isResultReady()) {
    dom.localStateTitle.textContent = `上次测评完成于 ${formatDateTime(draft.completedAt)}`;
    dom.localStateCopy.textContent = "结果仍保存在这个浏览器中，可随时打开、重新计算或导出。";
  } else if (draft) {
    dom.localStateTitle.textContent = `已恢复上次草稿 · ${answeredCount()} / ${ITEMS.length} 题`;
    dom.localStateCopy.textContent = `上次停在第 ${draft.currentIndex + 1} 题。继续后会从原位置接着作答。`;
  } else {
    dom.localStateTitle.textContent = "本机还没有测评记录";
    dom.localStateCopy.textContent = "开始后，草稿会自动保存在当前浏览器，刷新页面也能接着答。";
  }

  const hasSavedState = Boolean(draft) || (storageIssue && storageIssue !== "storage-unavailable");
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
  const { historyMode = "push", focus = true } = options;
  cancelPendingAdvance();
  let targetView = view;
  if (targetView === "assessment" && !draft) targetView = "intro";
  if (targetView === "results" && !isResultReady()) targetView = "intro";
  if (!Object.hasOwn(dom.views, targetView)) targetView = "intro";

  currentView = targetView;
  for (const [name, element] of Object.entries(dom.views)) {
    element.hidden = name !== targetView;
  }
  document.body.dataset.view = targetView;

  if (targetView === "intro") renderIntroState();
  if (targetView === "assessment") renderQuestion({ focus: false });
  if (targetView === "results") renderResults();

  const hash = `#${targetView}`;
  if (historyMode === "push" && window.location.hash !== hash) {
    window.history.pushState({ view: targetView }, "", hash);
  } else if (historyMode === "replace") {
    window.history.replaceState({ view: targetView }, "", hash);
  }

  if (focus) {
    window.requestAnimationFrame(() => {
      const target = targetView === "intro"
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
    message = saved
      ? `全部 ${ITEMS.length} 题已答完，可以提交测评。`
      : `全部 ${ITEMS.length} 题已答完，可以提交测评；本次仅保留在当前页面。`;
  } else {
    const invalidCount = new Set([
      ...validation.missingIds,
      ...validation.invalidIds,
      ...validation.unknownIds,
    ]).size;
    message = `最后一题已记录。还有 ${invalidCount} 道题未答，可直接提交定位并补答。`;
    if (!saved) message += " 本次仅保留在当前页面。";
  }
  dom.advanceFeedback.hidden = false;
  dom.advanceFeedback.textContent = message;
  dom.submitPrimary.classList.add("submit-ready");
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
  const role = ROLE_BY_ID[item.roleId];

  dom.roleChip.className = `role-chip role-${role.id.toLowerCase()}`;
  dom.roleChip.textContent = `${role.code} · ${role.name} / ${role.focus}`;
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
    window.requestAnimationFrame(() => {
      dom.questionLegend.focus({ preventScroll: true });
    });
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
  const centerX = 300;
  const centerY = 226;
  const radius = 142;
  const point = (index, scale) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / result.ranked.length;
    return [
      centerX + Math.cos(angle) * radius * scale,
      centerY + Math.sin(angle) * radius * scale,
    ];
  };
  const points = (scaleFor) => result.ranked.map((entry, index) => {
    const [x, y] = point(index, scaleFor(entry));
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  const rings = [0.2, 0.4, 0.6, 0.8, 1].map((scale) => (
    `<polygon class="radar-grid${scale === 1 ? " outer" : ""}" points="${points(() => scale)}"></polygon>`
  )).join("");
  const axes = result.ranked.map((_, index) => {
    const [x, y] = point(index, 1);
    return `<line class="radar-axis" x1="${centerX}" y1="${centerY}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"></line>`;
  }).join("");
  const area = `<polygon class="radar-area" points="${points((entry) => Math.max(0.04, entry.score / 100))}"></polygon>`;
  const dots = result.ranked.map((entry, index) => {
    const [x, y] = point(index, Math.max(0.04, entry.score / 100));
    return `<circle class="radar-dot role-${entry.id.toLowerCase()}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5"></circle>`;
  }).join("");
  const labels = result.ranked.map((entry, index) => {
    const [x, y] = point(index, 1.25);
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / result.ranked.length;
    const anchor = Math.cos(angle) > 0.28 ? "start" : Math.cos(angle) < -0.28 ? "end" : "middle";
    return `
      <text class="radar-label role-${entry.id.toLowerCase()}" x="${x.toFixed(1)}" y="${(y - 2).toFixed(1)}" text-anchor="${anchor}">
        <tspan class="radar-code">${entry.code}</tspan>
        <tspan class="radar-name" x="${x.toFixed(1)}" dy="16">${entry.name} ${entry.score}</tspan>
      </text>
    `;
  }).join("");

  return `
    <svg class="radar-svg" viewBox="0 0 600 452" role="img" aria-labelledby="radar-title radar-desc">
      <title id="radar-title">九种团队角色得分雷达图</title>
      <desc id="radar-desc">${result.ranked.map((entry) => `${entry.name} ${entry.score} 分`).join("，")}。</desc>
      <g aria-hidden="true">
        ${rings}${axes}${area}${dots}${labels}
      </g>
    </svg>
  `;
}

function renderTopThree(result) {
  return result.ranked.slice(0, 3).map((entry, index) => `
    <article class="top-role-card role-${entry.id.toLowerCase()}">
      <div class="top-role-head">
        <span class="rank-label">TOP ${String(index + 1).padStart(2, "0")}</span>
        <span class="role-code">${entry.code}</span>
      </div>
      <div class="top-role-score">
        <div>
          <h3>${entry.name}</h3>
          <p>${entry.focus}</p>
        </div>
        <strong>${entry.score}<span>/100</span></strong>
      </div>
      <p class="top-role-summary">${entry.role.summary}</p>
      <dl>
        <div>
          <dt>你的典型贡献</dt>
          <dd>${entry.role.contribution}</dd>
        </div>
        <div>
          <dt>可能的盲点</dt>
          <dd>${entry.role.blindSpot}</dd>
        </div>
        <div>
          <dt>与这类人协作</dt>
          <dd>${entry.role.collaborate}</dd>
        </div>
      </dl>
    </article>
  `).join("");
}

function renderScoreTable(result) {
  return `
    <table class="score-table">
      <caption class="sr-only">九个团队角色的归一化得分排序</caption>
      <thead>
        <tr>
          <th scope="col">排序</th>
          <th scope="col">角色</th>
          <th scope="col">观察角度</th>
          <th scope="col">得分</th>
        </tr>
      </thead>
      <tbody>
        ${result.ranked.map((entry, index) => `
          <tr class="role-${entry.id.toLowerCase()}">
            <td><span class="table-rank">${String(index + 1).padStart(2, "0")}</span></td>
            <td><span class="table-role"><span class="role-code">${entry.code}</span>${entry.name}</span></td>
            <td>${entry.focus}</td>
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

function renderResults() {
  if (!isResultReady()) return;
  const result = scoreAssessment(draft.answers);
  latestResult = result;
  const [first, second, third] = result.ranked;
  dom.resultSummary.textContent = `你的前三偏好依次是${first.name}、${second.name}与${third.name}。这不是能力排名，而是你在这 45 道题中更常选择的协作方式。`;
  dom.resultMeta.textContent = `${ITEMS.length} 题 · 开始于 ${formatDateTime(draft.startedAt)} · 完成于 ${formatDateTime(draft.completedAt)}`;
  dom.resultStorageNote.hidden = !memoryOnly;
  dom.resultStorageNote.textContent = memoryOnly
    ? "本地存储当前不可用；这次结果只保留在本页。请在关闭前导出 JSON 或 PNG。"
    : "";
  dom.topThree.innerHTML = renderTopThree(result);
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
  triggerDownload(blob, `${resultFileStem(now)}.json`);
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
    triggerDownload(blob, `${resultFileStem(now)}.png`);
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
  const yes = window.confirm("确定清空本地保存的答案和结果吗？此操作无法撤销。");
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

  dom.storageAlertClose.addEventListener("click", hideAlert);
  window.addEventListener("popstate", () => routeFromLocation({ historyMode: "none", focus: true }));
}

function routeFromLocation(options = {}) {
  const { historyMode = "none", focus = true } = options;
  const requested = window.location.hash.replace(/^#/, "") || "intro";
  if (requested === "privacy") {
    showView("intro", { historyMode: "replace", focus: false });
    scrollToPrivacy();
    return;
  }
  if (requested === "results" && isResultReady()) {
    showView("results", { historyMode, focus });
    return;
  }
  if (requested === "assessment" && draft) {
    showView("assessment", { historyMode, focus });
    return;
  }
  const useHistory = historyMode === "none" ? "replace" : historyMode;
  showView("intro", { historyMode: useHistory, focus });
}

function initialize() {
  renderRoles();
  bindEvents();
  if (storageIssue) {
    showAlert(ISSUE_COPY[storageIssue] ?? ISSUE_COPY["invalid-data"], "warning");
  }
  routeFromLocation({ historyMode: "replace", focus: false });
}

initialize();

export {
  DISCLAIMER,
  SCORE_NOTE,
};

