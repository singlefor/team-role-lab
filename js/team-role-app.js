// 团队角色页面的状态与交互编排；与五维画像共享外壳，但只写自己的命名空间。
import {
  TEAM_ROLE_QUESTIONS,
  TEAM_ROLES,
  getTeamRoleOptions,
} from "./team-role.js";
import {
  findFirstInvalidTeamRoleQuestionId,
  scoreTeamRole,
  validateTeamRoleAnswers,
} from "./team-role-scoring.js";
import {
  clearTeamRoleAssessment,
  createNewTeamRoleAssessment,
  loadTeamRoleAssessment,
  saveTeamRoleAssessment,
} from "./team-role-storage.js";
import {
  buildTeamRoleExportPayload,
  canvasToPngBlob,
  renderTeamRoleResultCardCanvas,
  resultFileStem,
  triggerDownload,
} from "./export.js";

const byId = (id) => document.getElementById(id);

export function createTeamRoleController({
  storage,
  navigate,
  announce,
  showAlert,
  hideAlert,
  prefersReducedMotion,
  formatDateTime,
  formatClock,
  onSwitchToProfile,
}) {
  const dom = {
    introTitle: byId("team-intro-title"),
    resultsTitle: byId("team-results-title"),
    roleGrid: byId("team-role-grid"),
    primary: byId("team-primary-action"),
    secondary: byId("team-secondary-action"),
    bottomStart: byId("team-bottom-start"),
    clearIntro: byId("team-clear-from-intro"),
    localTitle: byId("team-local-state-title"),
    localCopy: byId("team-local-state-copy"),
    progress: byId("team-assessment-progress"),
    answeredCount: byId("team-answered-count"),
    progressPercent: byId("team-progress-percent"),
    questionNav: byId("team-question-nav"),
    position: byId("team-question-position"),
    form: byId("team-question-form"),
    fieldset: byId("team-answer-fieldset"),
    error: byId("team-form-error"),
    legend: byId("team-question-legend"),
    prompt: byId("team-question-prompt"),
    allocation: byId("team-allocation"),
    statements: byId("team-statement-grid"),
    prev: byId("team-prev-question"),
    next: byId("team-next-question"),
    submit: byId("team-submit-assessment"),
    returnIntro: byId("team-return-intro"),
    autosave: byId("team-autosave-status"),
    resultSummary: byId("team-result-summary"),
    resultMeta: byId("team-result-meta"),
    resultStorageNote: byId("team-result-storage-note"),
    matrix: byId("team-matrix"),
    topInterpretations: byId("team-top-interpretations"),
    resultStatus: byId("team-result-action-status"),
    downloadPng: byId("team-download-png"),
    downloadJson: byId("team-download-json"),
    print: byId("team-print-results"),
    edit: byId("team-edit-answers"),
    switchOther: byId("team-switch-other"),
    retake: byId("team-retake-assessment"),
    clearResults: byId("team-clear-from-results"),
  };

  const issueCopy = {
    "invalid-json": "团队角色本地草稿已损坏，已安全回退为空白状态。",
    "unsupported-version": "团队角色本地数据版本不受支持，未读取其中的答案。",
    "invalid-data": "团队角色本地数据无法通过校验，已安全回退。",
    "legacy-questionnaire": "检测到旧版 7 题团队角色记录；新题库为 14 题，请重新测评，旧答案不会混入。",
    "storage-unavailable": "浏览器阻止了本地存储；本次团队角色答案仅保留在当前页面。",
  };

  const initial = loadTeamRoleAssessment(storage);
  let draft = initial.data;
  let storageIssue = initial.issue;
  let memoryOnly = initial.issue === "storage-unavailable";
  let currentView = "intro";
  let latestResult = null;

  if (draft?.status === "complete" && !validateTeamRoleAnswers(draft.answers).valid) {
    draft = null;
    storageIssue = "invalid-data";
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function isResultReady() {
    return Boolean(
      draft
      && draft.status === "complete"
      && validateTeamRoleAnswers(draft.answers).valid,
    );
  }

  function validQuestionCount() {
    if (!draft) return 0;
    const invalid = new Set(
      validateTeamRoleAnswers(draft.answers).invalidQuestions.map((entry) => entry.id),
    );
    return TEAM_ROLE_QUESTIONS.length - invalid.size;
  }

  function resolveEntryView() {
    if (isResultReady()) return "results";
    if (draft) return "assessment";
    return "intro";
  }

  function renderRoleGrid() {
    dom.roleGrid.innerHTML = TEAM_ROLES.map((role, index) => `
      <article class="team-role-card">
        <div class="team-role-code"><span>${String(index + 1).padStart(2, "0")}</span>${role.id}</div>
        <h3>${role.name}</h3>
        <p>${role.contribution}</p>
      </article>
    `).join("");
  }

  function renderIntro() {
    if (storageIssue === "legacy-questionnaire") {
      dom.localTitle.textContent = "检测到旧版 7 题团队角色记录";
      dom.localCopy.textContent = "新版扩充为 14 题并使用数字单选，旧答案不会混入。请重新开始本题型测评。";
    } else if (storageIssue && storageIssue !== "storage-unavailable") {
      dom.localTitle.textContent = "发现无法读取的团队角色数据";
      dom.localCopy.textContent = "应用没有把它猜成默认答案。你可以重新开始本题型测评。";
    } else if (memoryOnly) {
      dom.localTitle.textContent = "本地存储当前不可用";
      dom.localCopy.textContent = "你仍可作答和导出，但刷新或关闭后可能无法恢复。";
    } else if (isResultReady()) {
      dom.localTitle.textContent = `上次团队角色测评完成于 ${formatDateTime(draft.completedAt)}`;
      dom.localCopy.textContent = "8 个角色的逐题矩阵仍保存在本机，可随时查看或导出。";
    } else if (draft) {
      dom.localTitle.textContent = `已恢复团队角色草稿 · ${validQuestionCount()} / ${TEAM_ROLE_QUESTIONS.length} 题已满 10 分`;
      dom.localCopy.textContent = `上次停在第 ${draft.currentIndex + 1} 题；本题型与五维画像记录分开保存。`;
    } else {
      dom.localTitle.textContent = "还没有团队角色记录";
      dom.localCopy.textContent = "开始后会自动保存本题型草稿；切换到五维画像不会覆盖或删除它。";
    }
    const label = isResultReady()
      ? "查看上次矩阵"
      : draft && validQuestionCount() > 0
        ? "继续团队角色测评"
        : "开始团队角色测评";
    dom.primary.textContent = label;
    dom.bottomStart.textContent = label;
    dom.secondary.hidden = !draft;
    dom.clearIntro.hidden = !draft && storageIssue !== "legacy-questionnaire";
  }

  function persist() {
    if (!draft) return false;
    const result = saveTeamRoleAssessment(storage, draft);
    if (result.ok) {
      if (memoryOnly || storageIssue) hideAlert();
      memoryOnly = false;
      storageIssue = null;
      return true;
    }
    memoryOnly = true;
    storageIssue = "storage-unavailable";
    showAlert(issueCopy["storage-unavailable"], "warning");
    return false;
  }

  function updateProgressAndNav() {
    const completed = validQuestionCount();
    const percent = Math.round((completed / TEAM_ROLE_QUESTIONS.length) * 100);
    dom.progress.value = completed;
    dom.progress.textContent = `${completed} / ${TEAM_ROLE_QUESTIONS.length}`;
    dom.answeredCount.textContent = `${completed} / ${TEAM_ROLE_QUESTIONS.length} 题已分配合格`;
    dom.progressPercent.textContent = `${percent}%`;
    const validation = validateTeamRoleAnswers(draft?.answers);
    dom.questionNav.innerHTML = TEAM_ROLE_QUESTIONS.map((question, index) => {
      const invalid = validation.invalidQuestions.some((entry) => entry.id === question.id);
      const active = index === draft?.currentIndex;
      return `
        <button type="button"
          class="question-dot${invalid ? "" : " is-answered"}${active ? " is-active" : ""}"
          data-team-index="${index}"
          aria-label="第 ${index + 1} 题，${invalid ? "尚未恰好分配 10 分" : "已分配 10 分"}${active ? "，当前题" : ""}"
          ${active ? 'aria-current="step"' : ""}>${index + 1}</button>
      `;
    }).join("");
    dom.questionNav.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => moveToQuestion(Number(button.dataset.teamIndex)));
    });
  }

  function renderAllocation(sum) {
    const safeSum = Number.isInteger(sum) ? sum : 0;
    const difference = safeSum - 10;
    const balance = difference === 0
      ? "恰好 10 分"
      : difference < 0
        ? `还差 ${Math.abs(difference)} 分`
        : `超出 ${difference} 分`;
    dom.allocation.innerHTML = `已分配 <strong>${safeSum}</strong> / 10 · <span data-remaining>${balance}</span>`;
    dom.allocation.classList.toggle("is-valid", safeSum === 10);
    dom.allocation.classList.toggle("is-invalid", safeSum !== 10);
  }

  function updateAllocation() {
    const question = TEAM_ROLE_QUESTIONS[draft.currentIndex];
    const sum = TEAM_ROLES.reduce((total, role) => total + draft.answers[question.id][role.id], 0);
    renderAllocation(sum);
  }

  function renderStatements() {
    const question = TEAM_ROLE_QUESTIONS[draft.currentIndex];
    dom.statements.innerHTML = getTeamRoleOptions(question).map((option) => {
      const groupId = `team-statement-${question.id}-${option.roleId}`;
      const groupName = `team-points-${question.id}-${option.roleId}`;
      const value = draft.answers[question.id][option.roleId];
      return `
        <div class="team-statement" role="radiogroup" aria-labelledby="${groupId}" data-role="${option.roleId}">
          <div class="team-statement-label" id="${groupId}">
            <span class="team-letter" aria-hidden="true">${option.letter}</span>
            <span class="team-statement-copy">${option.text}</span>
            <span class="team-statement-current">当前 <output data-output="${option.roleId}">${value}</output> 分</span>
          </div>
          <div class="team-points">
            ${Array.from({ length: 11 }, (_, points) => {
              const inputId = `${groupName}-${points}`;
              return `
                <input class="sr-only team-point-input" id="${inputId}" type="radio"
                  name="${groupName}" value="${points}" data-role="${option.roleId}"
                  aria-label="${points} 分" ${points === value ? "checked" : ""}>
                <label class="team-point-button" for="${inputId}" data-value="${points}">${points}</label>
              `;
            }).join("")}
          </div>
        </div>
      `;
    }).join("");
  }

  function renderQuestion({ focus = false, error = "" } = {}) {
    if (!draft) return;
    if (
      !Number.isInteger(draft.currentIndex)
      || draft.currentIndex < 0
      || draft.currentIndex >= TEAM_ROLE_QUESTIONS.length
    ) draft.currentIndex = 0;
    const question = TEAM_ROLE_QUESTIONS[draft.currentIndex];
    dom.position.textContent = `第 ${draft.currentIndex + 1} / ${TEAM_ROLE_QUESTIONS.length} 题`;
    dom.legend.textContent = question.title;
    dom.prompt.textContent = question.prompt;
    dom.prev.disabled = draft.currentIndex === 0;
    dom.next.textContent = draft.currentIndex === TEAM_ROLE_QUESTIONS.length - 1
      ? "提交并查看矩阵"
      : "下一题";
    dom.error.hidden = !error;
    dom.error.textContent = error;
    renderStatements();
    updateAllocation();
    updateProgressAndNav();
    dom.autosave.textContent = memoryOnly
      ? "仅保留在当前页面 · 本地存储不可用"
      : draft
        ? `已自动保存在此设备 · ${formatClock(draft.updatedAt)}`
        : "";
    if (focus) {
      dom.legend.focus({ preventScroll: true });
      if (typeof window.matchMedia === "function" && window.matchMedia("(max-width: 959px)").matches) {
        dom.form.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "start",
        });
      }
    }
  }

  function renderView(view, focus = false) {
    currentView = view;
    if (view === "intro") renderIntro();
    if (view === "assessment" && draft) renderQuestion({ focus });
    if (view === "results" && isResultReady()) renderResults();
    if (focus) {
      const target = view === "intro"
        ? dom.introTitle
        : view === "results"
          ? dom.resultsTitle
          : dom.legend;
      target?.focus({ preventScroll: true });
    }
  }

  function moveToQuestion(index, focus = true) {
    if (!draft) return;
    draft.currentIndex = Math.max(0, Math.min(TEAM_ROLE_QUESTIONS.length - 1, index));
    draft.updatedAt = nowIso();
    persist();
    renderQuestion({ focus });
    announce(`第 ${draft.currentIndex + 1} 题，共 ${TEAM_ROLE_QUESTIONS.length} 题。`);
  }

  function startNew(confirmed = false) {
    if (draft && !confirmed) {
      const yes = window.confirm("确定重新测试团队角色吗？只会覆盖本题型的草稿和结果，不影响五维画像。");
      if (!yes) return;
    }
    draft = createNewTeamRoleAssessment();
    latestResult = null;
    storageIssue = null;
    hideAlert();
    persist();
    navigate("team-role", "assessment", { focus: true });
    announce("已开始团队角色测评，每题需要恰好分配 10 分。");
  }

  function handlePrimary() {
    if (isResultReady()) return navigate("team-role", "results", { focus: true });
    if (draft) return navigate("team-role", "assessment", { focus: true });
    return startNew(true);
  }

  function setPoints(roleId, rawValue) {
    if (!draft) return;
    const question = TEAM_ROLE_QUESTIONS[draft.currentIndex];
    const value = Number(rawValue);
    if (!Number.isInteger(value) || value < 0 || value > 10) {
      // 非法值不写入答案；把单选状态恢复为已存分，避免界面选中态与计分数据不一致。
      const current = draft.answers[question.id][roleId];
      const input = dom.statements.querySelector(
        `input[type="radio"][data-role="${roleId}"][value="${current}"]`,
      );
      if (input) input.checked = true;
      return;
    }
    draft.answers[question.id][roleId] = value;
    draft.status = "draft";
    draft.completedAt = null;
    draft.updatedAt = nowIso();
    persist();
    const output = dom.statements.querySelector(`output[data-output="${roleId}"]`);
    if (output) output.textContent = String(value);
    dom.error.hidden = true;
    dom.error.textContent = "";
    updateAllocation();
    updateProgressAndNav();
    dom.autosave.textContent = memoryOnly
      ? "仅保留在当前页面 · 本地存储不可用"
      : `已自动保存在此设备 · ${formatClock(draft.updatedAt)}`;
  }

  function submit() {
    if (!draft) return navigate("team-role", "intro", { focus: true });
    const validation = validateTeamRoleAnswers(draft.answers);
    if (!validation.valid) {
      const firstId = findFirstInvalidTeamRoleQuestionId(draft.answers);
      const firstIndex = TEAM_ROLE_QUESTIONS.findIndex((question) => question.id === firstId);
      draft.currentIndex = Math.max(0, firstIndex);
      draft.updatedAt = nowIso();
      persist();
      const problem = validation.invalidQuestions.find((entry) => entry.id === firstId);
      let reason = "存在非整数、缺失或未知的角色分数";
      if (problem?.code === "under") {
        reason = `不足 10 分（已分配 ${problem.sum} 分，还差 ${10 - problem.sum} 分）`;
      } else if (problem?.code === "over") {
        reason = `超出 10 分（已分配 ${problem.sum} 分，多 ${problem.sum - 10} 分）`;
      }
      const message = `第 ${draft.currentIndex + 1} 题${reason}，已定位到第一道不合格的题，请调整后再提交。`;
      renderQuestion({ focus: false, error: message });
      announce(message);
      dom.form.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "center",
      });
      dom.legend.focus({ preventScroll: true });
      return;
    }
    const timestamp = nowIso();
    draft.status = "complete";
    draft.completedAt = timestamp;
    draft.updatedAt = timestamp;
    persist();
    latestResult = null;
    navigate("team-role", "results", { focus: true });
    announce("提交成功，团队角色分数矩阵已在本机计算完成。");
  }

  function matrixMarkup(result) {
    return `
      <div class="team-matrix-scroll" role="region" aria-label="团队角色逐题分数矩阵，可横向滚动" tabindex="0">
        <table class="team-matrix">
          <caption class="sr-only">8 个团队角色按总分降序排列，Q1 到 Q${result.questionIds.length} 为逐题得分，横向滚动可查看全部题目</caption>
          <thead>
            <tr><th scope="col">角色</th><th scope="col">总分</th>${result.questionIds.map((_, index) => `<th scope="col">Q${index + 1}</th>`).join("")}</tr>
          </thead>
          <tbody>
            ${result.matrix.map((row) => `
              <tr data-role-code="${row.code}">
                <th scope="row"><strong>${row.code}</strong> ${row.name}</th>
                <td class="team-matrix-total" data-total="${row.total}">${row.total}</td>
                ${row.byQuestion.map((score, scoreIndex) => `<td data-question="${result.questionIds[scoreIndex]}">${score}</td>`).join("")}
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderResults() {
    if (!isResultReady()) return;
    const result = scoreTeamRole(draft.answers);
    latestResult = result;
    dom.resultSummary.textContent = "下方保留每个角色在 14 道题中的逐题得分。排名只表示这次如何分配关注，不表示谁更有能力或更适合某种固定身份。";
    dom.resultMeta.textContent = `类型：team-role · ${TEAM_ROLE_QUESTIONS.length} 题 × ${TEAM_ROLES.length} 角色 · 开始于 ${formatDateTime(draft.startedAt)} · 完成于 ${formatDateTime(draft.completedAt)}`;
    dom.resultStorageNote.hidden = !memoryOnly;
    dom.resultStorageNote.textContent = memoryOnly
      ? "本地存储当前不可用；这次矩阵只保留在本页。请在关闭前导出 JSON 或 PNG。"
      : "";
    dom.matrix.innerHTML = matrixMarkup(result);
    dom.topInterpretations.innerHTML = result.matrix.slice(0, 3).map((row, index) => `
      <article class="team-interpretation-card">
        <div class="team-interpretation-top"><span>${String(index + 1).padStart(2, "0")}</span><strong>${row.code} ${row.name} · ${row.total} 分</strong></div>
        <dl>
          <div><dt>可能贡献</dt><dd>${row.contribution}</dd></div>
          <div><dt>可能盲点</dt><dd>${row.blindSpot}</dd></div>
          <div><dt>协作建议</dt><dd>${row.collaboration}</dd></div>
        </dl>
      </article>
    `).join("");
    const profileStatus = onSwitchToProfile("status");
    dom.switchOther.textContent = profileStatus === "results"
      ? "查看五维协作画像结果"
      : profileStatus === "assessment"
        ? "继续五维协作画像"
        : "去做五维协作画像";
    dom.resultStatus.textContent = "";
  }

  function handleJson() {
    if (!isResultReady()) return;
    const result = latestResult ?? scoreTeamRole(draft.answers);
    const now = new Date();
    const payload = buildTeamRoleExportPayload(result, draft, now);
    const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], {
      type: "application/json;charset=utf-8",
    });
    triggerDownload(blob, `${resultFileStem(now, "team-role")}.json`);
    dom.resultStatus.textContent = "团队角色 JSON 已在本机生成并开始下载。";
    announce("团队角色 JSON 已开始下载。");
  }

  async function handlePng() {
    if (!isResultReady()) return;
    const result = latestResult ?? scoreTeamRole(draft.answers);
    const now = new Date();
    dom.downloadPng.disabled = true;
    dom.resultStatus.textContent = "正在本机绘制团队角色矩阵卡片…";
    try {
      const canvas = renderTeamRoleResultCardCanvas(result, draft, now);
      const blob = await canvasToPngBlob(canvas);
      triggerDownload(blob, `${resultFileStem(now, "team-role")}.png`);
      dom.resultStatus.textContent = "团队角色 PNG 矩阵卡片已在本机生成并开始下载。";
      announce("团队角色 PNG 矩阵卡片已开始下载。");
    } catch {
      dom.resultStatus.textContent = "生成 PNG 失败；你仍可打印结果或导出 JSON。";
    } finally {
      dom.downloadPng.disabled = false;
    }
  }

  function clearCurrent() {
    if (!window.confirm("确定只清空团队角色数据吗？五维协作画像的数据不会受影响。")) return;
    const result = clearTeamRoleAssessment(storage);
    draft = null;
    latestResult = null;
    storageIssue = null;
    if (result.ok) {
      memoryOnly = false;
      hideAlert();
      navigate("team-role", "intro", { focus: true });
      showAlert("团队角色本地数据已清空，五维画像数据保持不变。", "success");
    } else {
      memoryOnly = true;
      navigate("team-role", "intro", { focus: true });
      showAlert("当前页面中的团队角色状态已清除，但浏览器阻止访问本地存储。", "warning");
    }
  }

  function bind() {
    dom.primary.addEventListener("click", handlePrimary);
    dom.bottomStart.addEventListener("click", handlePrimary);
    dom.secondary.addEventListener("click", () => startNew());
    dom.clearIntro.addEventListener("click", clearCurrent);
    dom.statements.addEventListener("change", (event) => {
      if (event.target instanceof HTMLInputElement && event.target.matches('input[type="radio"][data-role]')) {
        setPoints(event.target.dataset.role, event.target.value);
      }
    });
    dom.form.addEventListener("submit", (event) => {
      event.preventDefault();
      submit();
    });
    dom.prev.addEventListener("click", () => {
      if (draft?.currentIndex > 0) moveToQuestion(draft.currentIndex - 1);
    });
    dom.next.addEventListener("click", () => {
      if (!draft) return;
      if (draft.currentIndex === TEAM_ROLE_QUESTIONS.length - 1) submit();
      else moveToQuestion(draft.currentIndex + 1);
    });
    dom.submit.addEventListener("click", submit);
    dom.returnIntro.addEventListener("click", () => {
      if (draft) {
        draft.updatedAt = nowIso();
        persist();
      }
      navigate("team-role", "intro", { focus: true });
      announce("团队角色草稿已保留。");
    });
    dom.downloadJson.addEventListener("click", handleJson);
    dom.downloadPng.addEventListener("click", handlePng);
    dom.print.addEventListener("click", () => window.print());
    dom.edit.addEventListener("click", () => {
      if (!draft) return;
      draft.status = "draft";
      draft.completedAt = null;
      draft.currentIndex = 0;
      draft.updatedAt = nowIso();
      persist();
      navigate("team-role", "assessment", { focus: true });
    });
    dom.switchOther.addEventListener("click", () => onSwitchToProfile("navigate"));
    dom.retake.addEventListener("click", () => {
      if (window.confirm("确定重新测试团队角色吗？五维协作画像数据不会受影响。")) startNew(true);
    });
    dom.clearResults.addEventListener("click", clearCurrent);
  }

  bind();
  renderRoleGrid();

  return {
    render: renderView,
    resolveEntryView,
    hasResult: isResultReady,
    hasDraft: () => Boolean(draft),
    issue: () => storageIssue,
    cancelTransient: () => {},
  };
}
