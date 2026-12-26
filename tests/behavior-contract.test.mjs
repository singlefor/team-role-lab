// 行为契约 v2 基线验证：验证成功路径、真实拒绝路径、内容通用性与零远程资源。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { DIMENSIONS, ITEMS } from "../js/dimensions.js";
import { buildExportPayload } from "../js/export.js";
import {
  findFirstInvalidItemId,
  scoreAssessment,
  validateAnswers,
} from "../js/scoring.js";
import {
  LEGACY_STORAGE_KEYS,
  STORAGE_KEY,
  clearAssessment,
  createMemoryStorage,
  loadAssessment,
  saveAssessment,
} from "../js/storage.js";

const root = process.cwd();
const contractPath = join(root, "docs/planning/behavior-contract-v5.md");
const neutralAnswers = Object.fromEntries(ITEMS.map((item) => [item.id, 3]));
const maximumAnswersFor = (dimensionId) => ({
  ...neutralAnswers,
  ...Object.fromEntries(
    ITEMS.filter((item) => item.dimensionId === dimensionId).map((item) => [
      item.id,
      item.reverse ? 1 : 5,
    ]),
  ),
});

test("B0 行为契约 v5 在源码写入前存在并声明成功与真实拒绝路径", () => {
  const contract = readFileSync(contractPath, "utf8");
  assert.match(contract, /## 成功路径/);
  assert.match(contract, /## 真实拒绝路径/);
  assert.match(contract, /心理测量学/);
});

test("B6 多类型路由、新 team-role 命名空间、隔离与旧 7 题安全回退", async () => {
  const types = await import("../js/types.js");
  const storageModule = await import("../js/team-role-storage.js");
  assert.deepEqual(types.parseHash(""), { type: "profile", view: "intro" });
  assert.deepEqual(types.parseHash("#intro"), { type: "profile", view: "intro" });
  assert.deepEqual(types.parseHash("#team-role/results"), {
    type: "team-role",
    view: "results",
  });
  assert.deepEqual(types.parseHash("#unknown/nope"), { type: "profile", view: "intro" });
  assert.equal(storageModule.TEAM_ROLE_STORAGE_KEY, "team-role-lab:v4:team-role");
  assert.equal(
    storageModule.LEGACY_TEAM_ROLE_STORAGE_KEY,
    "team-role-lab:v3:team-role",
  );

  const storage = createMemoryStorage();
  const profileDraft = {
    version: 2,
    status: "draft",
    answers: { [ITEMS[0].id]: 4 },
    currentIndex: 0,
    startedAt: "2026-12-27T00:00:00.000Z",
    updatedAt: "2026-12-27T00:01:00.000Z",
    completedAt: null,
  };
  const teamDraft = storageModule.createNewTeamRoleAssessment(
    new Date("2026-12-27T00:02:00.000Z"),
  );
  saveAssessment(storage, profileDraft);
  assert.equal(storageModule.saveTeamRoleAssessment(storage, teamDraft).ok, true);
  assert.equal(storageModule.clearTeamRoleAssessment(storage).ok, true);
  assert.deepEqual(loadAssessment(storage).data.answers, profileDraft.answers);
  assert.equal(storageModule.parseTeamRoleAssessment("{broken").issue, "invalid-json");

  const legacyRecord = {
    version: 1,
    type: "team-role",
    status: "draft",
    answers: { q1: { PL: 10, SH: 0, RI: 0, CW: 0, ME: 0, TW: 0, CO: 0, FI: 0 } },
    currentIndex: 0,
    startedAt: "2026-12-27T00:00:00.000Z",
    updatedAt: "2026-12-27T00:01:00.000Z",
    completedAt: null,
  };
  const legacyStorage = createMemoryStorage({
    [storageModule.LEGACY_TEAM_ROLE_STORAGE_KEY]: JSON.stringify(legacyRecord),
  });
  assert.deepEqual(storageModule.loadTeamRoleAssessment(legacyStorage), {
    data: null,
    issue: "legacy-questionnaire",
  });
  assert.equal(storageModule.parseTeamRoleAssessment(JSON.stringify(legacyRecord)).issue, "unsupported-version");
});

test("B7 14 题短陈述、数字单选、强制十分与 14 列稳定矩阵", async () => {
  const content = await import("../js/team-role.js");
  const scoring = await import("../js/team-role-scoring.js");
  const exportModule = await import("../js/export.js");
  const storageModule = await import("../js/team-role-storage.js");
  const roles = content.TEAM_ROLES;
  const questions = content.TEAM_ROLE_QUESTIONS;
  assert.equal(roles.length, 8);
  assert.equal(questions.length, 14);
  assert.equal(new Set(questions.map((question) => question.roleOrder.join(","))).size, 14);
  for (const themeId of [
    "contribution",
    "weakness",
    "collaboration",
    "team-traits",
    "satisfaction",
    "challenge",
    "friction",
  ]) {
    assert.equal(questions.filter((question) => question.themeId === themeId).length, 2);
  }
  for (const question of questions) {
    assert.equal(new Set(question.roleOrder).size, 8);
    assert.equal(Object.keys(question.statements).length, 8);
    for (const text of Object.values(question.statements)) {
      const hanLength = (text.match(/\p{Script=Han}/gu) ?? []).length;
      assert.ok(hanLength >= 10 && hanLength <= 22, `${question.id} 陈述长度 ${hanLength}：${text}`);
    }
  }
  for (const role of roles) {
    assert.equal(questions.filter((question) => question.roleOrder.includes(role.id)).length, 14);
  }

  const pointPlan = [3, 1, 2, 4, 0, 0, 0, 0];
  const answers = Object.fromEntries(questions.map((question, index) => [
    question.id,
    Object.fromEntries(roles.map((role, roleIndex) => [
      role.id,
      pointPlan[roleIndex],
    ])),
  ]));
  assert.equal(scoring.validateTeamRoleAnswers(answers).valid, true);
  const result = scoring.scoreTeamRole(answers);
  assert.equal(result.matrix.length, 8);
  assert.equal(result.matrix[0].total, 56);
  assert.equal(result.questionIds.length, 14);
  for (const row of result.matrix) {
    assert.equal(row.byQuestion.length, 14);
    assert.equal(row.byQuestion.reduce((sum, value) => sum + value, 0), row.total);
  }

  const under = structuredClone(answers);
  under.q01[roles[0].id] = 2;
  assert.equal(scoring.validateTeamRoleAnswers(under).valid, false);
  assert.equal(scoring.findFirstInvalidTeamRoleQuestionId(under), "q01");
  const over = structuredClone(answers);
  over.q02[roles[1].id] = 2;
  assert.equal(scoring.validateTeamRoleAnswers(over).valid, false);
  const decimal = structuredClone(answers);
  decimal.q03[roles[2].id] = 1.5;
  assert.equal(scoring.validateTeamRoleAnswers(decimal).valid, false);
  const missing = structuredClone(answers);
  delete missing.q04[roles[3].id];
  assert.equal(scoring.validateTeamRoleAnswers(missing).valid, false);

  const draft = storageModule.createNewTeamRoleAssessment(
    new Date("2026-12-27T00:00:00.000Z"),
  );
  Object.assign(draft, {
    status: "complete",
    answers,
    completedAt: "2026-12-27T00:04:00.000Z",
  });
  const payload = exportModule.buildTeamRoleExportPayload(
    result,
    draft,
    new Date("2026-12-27T00:05:00.000Z"),
  );
  assert.equal(payload.type, "team-role");
  assert.equal(payload.schema, "team-role-lab-result/team-role-v1");
  assert.equal(payload.questionIds.length, 14);
  assert.equal(payload.matrix[0].byQuestion.length, 14);
  assert.match(payload.method.disclaimer, /非官方/);

  const teamApp = readFileSync(join(root, "js/team-role-app.js"), "utf8");
  assert.doesNotMatch(teamApp, /type=["']range["']|team-stepper|data-adjust/);
  assert.match(teamApp, /role="radiogroup"/);
  assert.match(teamApp, /type="radio"/);
  assert.match(teamApp, /\.checked\s*=\s*true|checked/);
});

test("B1 题库为五维各六题、每维两道反向题，且每维存在合法 100 分路径", () => {
  assert.equal(DIMENSIONS.length, 5);
  assert.equal(ITEMS.length, 30);
  for (const dimension of DIMENSIONS) {
    const items = ITEMS.filter((item) => item.dimensionId === dimension.id);
    assert.equal(items.length, 6);
    assert.equal(items.filter((item) => item.reverse).length, 2);
    const answers = maximumAnswersFor(dimension.id);
    assert.equal(validateAnswers(answers).valid, true);
    assert.equal(scoreAssessment(answers).byDimension[dimension.id].score, 100);
  }
});

test("B1 全中立为 50 分且同分排序稳定", () => {
  const result = scoreAssessment(neutralAnswers);
  assert.deepEqual(result.ranked.map((entry) => entry.score), Array(5).fill(50));
  assert.deepEqual(result.ranked.map((entry) => entry.id), DIMENSIONS.map((dimension) => dimension.id));
});

test("B1 合法 v2 草稿往返、清空边界与旧版键隔离", () => {
  const draft = {
    version: 2,
    status: "draft",
    answers: { [ITEMS[0].id]: 5 },
    currentIndex: 3,
    startedAt: "2026-12-21T00:00:00.000Z",
    updatedAt: "2026-12-21T00:01:00.000Z",
    completedAt: null,
  };
  const storage = createMemoryStorage({
    [LEGACY_STORAGE_KEYS[0]]: "{\"version\":1}",
    "another-app": "keep",
  });
  assert.equal(saveAssessment(storage, draft).ok, true);
  assert.equal(storage.getItem(LEGACY_STORAGE_KEYS[0]), null);
  const loaded = loadAssessment(storage);
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.data.answers, { [ITEMS[0].id]: 5 });
  assert.equal(loaded.data.currentIndex, 3);
  assert.equal(clearAssessment(storage).ok, true);
  assert.equal(storage.getItem(STORAGE_KEY), null);
  assert.equal(storage.getItem("another-app"), "keep");
});

test("B2 缺答、多选、越界和未知键均被拒绝并定位首题", () => {
  const missing = { ...neutralAnswers };
  delete missing[ITEMS[4].id];
  assert.equal(validateAnswers(missing).valid, false);
  assert.equal(findFirstInvalidItemId(missing), ITEMS[4].id);

  const multi = { ...neutralAnswers, [ITEMS[0].id]: [1, 2] };
  assert.equal(validateAnswers(multi).valid, false);
  assert.equal(findFirstInvalidItemId(multi), ITEMS[0].id);

  const outOfRange = { ...neutralAnswers, [ITEMS[1].id]: 6 };
  assert.equal(validateAnswers(outOfRange).valid, false);
  assert.equal(findFirstInvalidItemId(outOfRange), ITEMS[1].id);

  const unknown = { ...neutralAnswers, injected: 3 };
  assert.equal(validateAnswers(unknown).valid, false);
  assert.throws(() => scoreAssessment(missing), { code: "INVALID_ANSWERS" });
});

test("B2 损坏、旧版本、旧版 v1 键与存储异常安全回退", () => {
  for (const raw of [
    "{broken",
    JSON.stringify({ version: 1, status: "draft", answers: {} }),
    JSON.stringify({
      version: 2,
      status: "draft",
      answers: { unknown: 3 },
      currentIndex: 0,
      startedAt: "2026-12-21T00:00:00.000Z",
      updatedAt: "2026-12-21T00:00:00.000Z",
      completedAt: null,
    }),
  ]) {
    const loaded = loadAssessment(createMemoryStorage({ [STORAGE_KEY]: raw }));
    assert.equal(loaded.data, null);
    assert.match(loaded.issue, /^(invalid-json|unsupported-version|invalid-data)$/);
  }

  const legacy = loadAssessment(createMemoryStorage({
    [LEGACY_STORAGE_KEYS[0]]: JSON.stringify({ version: 1, answers: { "pl-1": 4 } }),
  }));
  assert.deepEqual(legacy, { data: null, issue: "legacy-version" });

  const throwing = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
    removeItem() {
      throw new Error("blocked");
    },
  };
  assert.equal(loadAssessment(throwing).issue, "storage-unavailable");
  assert.equal(saveAssessment(throwing, {
    version: 2,
    status: "draft",
    answers: {},
    currentIndex: 0,
    startedAt: "2026-12-21T00:00:00.000Z",
    updatedAt: "2026-12-21T00:00:00.000Z",
    completedAt: null,
  }).ok, false);
  assert.equal(clearAssessment(throwing).ok, false);
});

test("B3 运行时代码不存在远程资源标签、网络 API 与旧角色身份", () => {
  const html = readFileSync(join(root, "index.html"), "utf8");
  const jsFiles = [
    "js/app.js",
    "js/dimensions.js",
    "js/export.js",
    "js/navigation.js",
    "js/scoring.js",
    "js/storage.js",
  ];
  const css = readFileSync(join(root, "css/styles.css"), "utf8");

  assert.doesNotMatch(html, /<script[^>]+src=["']https?:/i);
  assert.doesNotMatch(
    html,
    /<link[^>]+rel=["'](?:stylesheet|preload|modulepreload|prefetch|icon)["'][^>]+href=["']https?:/i,
  );
  assert.doesNotMatch(html, /<(?:img|source|iframe)[^>]+src=["']https?:/i);
  assert.doesNotMatch(css, /(?:url\(|@import\s+)["']?https?:/i);
  assert.doesNotMatch(css, /Belbin|智多星|外交家|协调员|推进者|监督员|凝聚者|实干家|完美主义者|专业师/i);

  for (const file of [...jsFiles, "index.html"]) {
    const source = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/);
    assert.doesNotMatch(source, /Belbin|智多星|外交家|协调员|推进者|监督员|凝聚者|实干家|完美主义者|专业师/);
    assert.doesNotMatch(source, /\b(?:PL|RI|CO|SH|ME|TW|IMP|CF|SP)\b/);
  }
});

test("B4 题库通用性与中性结果标题防回归", () => {
  const allItemText = ITEMS.map((item) => item.text).join("\n");
  const allDimensionText = DIMENSIONS.flatMap((dimension) => [
    dimension.name,
    dimension.focus,
    dimension.summary,
    dimension.contribution,
    dimension.blindSpot,
    dimension.collaborate,
    dimension.environment,
    dimension.lowerNote,
    dimension.withHigher,
    dimension.withLower,
  ]).join("\n");
  const forbidden = /程序员|产品经理|运营|设计|销售|教师|医生|律师|财务|护士|会计|工程师|经理|主管|老板|员工|同事|领导|上司|下属|客户|岗位|职位|职场|公司|工作|带团队|团队|绩效|会议|项目|产品|行业|KPI|OKR/;
  assert.doesNotMatch(allItemText, forbidden);
  assert.doesNotMatch(allDimensionText, forbidden);
  assert.doesNotMatch(`${allItemText}\n${allDimensionText}`, /总是|从不|绝对/);

  const html = readFileSync(join(root, "index.html"), "utf8");
  assert.match(html, /<h1 id="results-title"[^>]*>你的协作风格画像<\/h1>/);
  assert.match(html, /受大五人格维度研究启发/);
  assert.match(html, /未经本土心理测量学验证/);
  assert.match(html, /不用于招聘、绩效或人事决策/);
});

test("B5 JSON 导出为中性五维 v2 结构，不含旧角色字段", () => {
  const answers = maximumAnswersFor("connection");
  const result = scoreAssessment(answers);
  const draft = {
    version: 2,
    status: "complete",
    answers,
    currentIndex: 29,
    startedAt: "2026-12-21T00:00:00.000Z",
    updatedAt: "2026-12-21T00:03:00.000Z",
    completedAt: "2026-12-21T00:03:00.000Z",
  };
  const payload = buildExportPayload(result, draft, new Date("2026-12-21T00:04:00.000Z"));
  assert.equal(payload.schema, "team-role-lab-result/v2");
  assert.equal(payload.app.version, "2.0.0");
  assert.equal(payload.scores.length, 5);
  assert.equal(Object.keys(payload.answers).length, 30);
  assert.equal(payload.scores[0].id, "connection");
  assert.equal(payload.scores[0].name, "协作联结");
  assert.equal(Object.hasOwn(payload.scores[0], "code"), false);
  assert.equal(Object.hasOwn(payload.scores[0], "role"), false);
  assert.doesNotMatch(JSON.stringify(payload), /Belbin|智多星|外交家|协调员|推进者|监督员|凝聚者|实干家|完美主义者|专业师/);
  assert.match(payload.method.disclaimer, /未经本土心理测量学验证/);
});
