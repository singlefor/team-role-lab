import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildTeamRoleExportPayload } from "../js/export.js";
import {
  TEAM_ROLE_QUESTIONS,
  TEAM_ROLES,
  getTeamRoleOptions,
} from "../js/team-role.js";
import {
  createEmptyTeamRoleAnswers,
  findFirstInvalidTeamRoleQuestionId,
  scoreTeamRole,
  validateTeamRoleAnswers,
} from "../js/team-role-scoring.js";
import {
  TEAM_ROLE_STORAGE_KEY,
  clearTeamRoleAssessment,
  createNewTeamRoleAssessment,
  loadTeamRoleAssessment,
  parseTeamRoleAssessment,
  saveTeamRoleAssessment,
  validateStoredTeamRoleAssessment,
} from "../js/team-role-storage.js";
import {
  clearAssessment,
  createMemoryStorage,
  createNewAssessment,
  saveAssessment,
  STORAGE_KEY,
} from "../js/storage.js";
import { buildHash, parseHash } from "../js/types.js";

function fullAnswers() {
  return Object.fromEntries(TEAM_ROLE_QUESTIONS.map((question) => [
    question.id,
    Object.fromEntries(TEAM_ROLES.map((role) => [role.id, role.id === "PL" ? 10 : 0])),
  ]));
}

test("7 题各自使用不同的 8 角色字母映射，选项 A–H 完整对应", () => {
  const mappings = TEAM_ROLE_QUESTIONS.map((question) => question.roleOrder.join(","));
  assert.equal(new Set(mappings).size, 7);
  for (const question of TEAM_ROLE_QUESTIONS) {
    const options = getTeamRoleOptions(question);
    assert.deepEqual(options.map((entry) => entry.letter), ["A", "B", "C", "D", "E", "F", "G", "H"]);
    assert.deepEqual(options.map((entry) => entry.roleId), question.roleOrder);
    assert.equal(new Set(options.map((entry) => entry.text)).size, 8);
  }
});

test("团队角色陈述避免职业、岗位与工作预设", () => {
  const text = TEAM_ROLE_QUESTIONS.flatMap((question) => [
    question.title,
    question.prompt,
    ...Object.values(question.statements),
  ]).join("\n");
  assert.doesNotMatch(
    text,
    /程序员|产品经理|运营|设计|销售|教师|医生|律师|财务|护士|会计|工程师|经理|主管|老板|员工|同事|领导|上司|下属|客户|岗位|职位|职场|公司|工作|带团队|绩效|会议|项目|产品|行业|KPI|OKR|总是|从不|绝对/,
  );
});

test("每角色总分只累计对应角色，矩阵列严格保持 Q1–Q7 顺序", () => {
  const answers = createEmptyTeamRoleAnswers();
  answers.q1.PL = 4;
  answers.q1.SH = 6;
  answers.q2.PL = 6;
  answers.q2.CW = 4;
  answers.q3.RI = 10;
  answers.q4.SH = 7;
  answers.q4.CW = 3;
  answers.q5.TW = 10;
  answers.q6.CO = 10;
  answers.q7.FI = 10;
  const result = scoreTeamRole(answers);
  const pl = result.matrix.find((row) => row.code === "PL");
  assert.deepEqual(pl.byQuestion, [4, 6, 0, 0, 0, 0, 0]);
  assert.equal(pl.total, 10);
  const sh = result.matrix.find((row) => row.code === "SH");
  assert.deepEqual(sh.byQuestion, [6, 0, 0, 7, 0, 0, 0]);
});

test("总分为降序，同分按固定角色顺序稳定排列且与键顺序无关", () => {
  const answers = fullAnswers();
  answers.q1.PL = 0;
  answers.q1.FI = 10;
  answers.q2.PL = 10;
  const first = scoreTeamRole(answers);
  const reversed = Object.fromEntries(Object.entries(structuredClone(answers)).reverse());
  const second = scoreTeamRole(reversed);
  assert.deepEqual(
    first.matrix.map((row) => [row.code, row.total]),
    second.matrix.map((row) => [row.code, row.total]),
  );
  assert.deepEqual(first.matrix.slice(0, 3).map((row) => row.code), ["PL", "FI", "SH"]);
});

test("不足、超出、非整数、缺失和未知角色均拒绝并定位第一道不合格题", () => {
  const cases = [
    ["under", (answer) => { answer.q1.PL = 9; }],
    ["over", (answer) => { answer.q2.PL = 10; answer.q2.SH = 1; }],
    ["non-integer", (answer) => { answer.q3.PL = 1.5; answer.q3.SH = 8.5; }],
    ["missing-role", (answer) => { delete answer.q4.PL; answer.q4.SH = 10; }],
    ["missing-question", (answer) => { delete answer.q5; }],
    ["unknown-role", (answer) => { answer.q6.EXTRA = 0; }],
  ];
  for (const [name, mutate] of cases) {
    const answers = fullAnswers();
    mutate(answers);
    const validation = validateTeamRoleAnswers(answers);
    assert.equal(validation.valid, false, name);
    assert.ok(validation.invalidQuestions.length >= 1, name);
    assert.equal(findFirstInvalidTeamRoleQuestionId(answers), validation.invalidQuestions[0].id, name);
  }
  assert.throws(() => scoreTeamRole({}), { code: "INVALID_TEAM_ROLE_ANSWERS" });
  assert.equal(validateTeamRoleAnswers(createEmptyTeamRoleAnswers()).invalidQuestions.length, 7);
});

test("存储命名空间隔离，重测与清空只影响团队角色", () => {
  assert.equal(TEAM_ROLE_STORAGE_KEY, "team-role-lab:v3:team-role");
  const storage = createMemoryStorage({ "another-app": "keep" });
  const profile = createNewAssessment(new Date("2026-12-27T00:00:00.000Z"));
  profile.answers["curiosity-1"] = 5;
  const team = createNewTeamRoleAssessment(new Date("2026-12-27T00:01:00.000Z"));
  assert.equal(saveAssessment(storage, profile).ok, true);
  assert.equal(saveTeamRoleAssessment(storage, team).ok, true);
  assert.equal(storage.getItem(STORAGE_KEY) !== null, true);
  assert.equal(storage.getItem(TEAM_ROLE_STORAGE_KEY) !== null, true);
  assert.equal(clearTeamRoleAssessment(storage).ok, true);
  assert.equal(storage.getItem(STORAGE_KEY) !== null, true);
  assert.equal(storage.getItem("another-app"), "keep");
  assert.equal(clearAssessment(storage).ok, true);
  assert.equal(storage.getItem(TEAM_ROLE_STORAGE_KEY), null);
  assert.equal(storage.getItem("another-app"), "keep");
});

test("团队角色损坏、未知字段与矛盾完成状态安全回退", () => {
  assert.equal(parseTeamRoleAssessment("{broken").issue, "invalid-json");
  const draft = createNewTeamRoleAssessment(new Date("2026-12-27T00:00:00.000Z"));
  const badVersion = { ...draft, version: 9 };
  assert.equal(validateStoredTeamRoleAssessment(badVersion).reason, "unsupported-version");
  const contradiction = { ...structuredClone(draft), status: "complete", completedAt: draft.startedAt };
  assert.equal(validateStoredTeamRoleAssessment(contradiction).reason, "invalid-data");
  const unknown = structuredClone(draft);
  unknown.answers.q1.EXTRA = 1;
  assert.equal(parseTeamRoleAssessment(JSON.stringify(unknown)).issue, "invalid-data");
});

test("类型路由兼容旧 hash 并输出规范分享链接", () => {
  assert.deepEqual(parseHash(""), { type: "profile", view: "intro" });
  assert.deepEqual(parseHash("#results"), { type: "profile", view: "results" });
  assert.deepEqual(parseHash("#team-role/assessment"), {
    type: "team-role",
    view: "assessment",
  });
  assert.deepEqual(parseHash("#team-role/results/extra"), { type: "profile", view: "intro" });
  assert.equal(buildHash("team-role", "results"), "#team-role/results");
  assert.equal(buildHash("bad", "results"), "#profile/intro");
});

test("团队角色导出 JSON 标明类型、逐题矩阵、总分与声明", () => {
  const answers = fullAnswers();
  const result = scoreTeamRole(answers);
  const draft = {
    ...createNewTeamRoleAssessment(new Date("2026-12-27T00:00:00.000Z")),
    status: "complete",
    answers,
    completedAt: "2026-12-27T00:05:00.000Z",
  };
  const payload = buildTeamRoleExportPayload(
    result,
    draft,
    new Date("2026-12-27T00:06:00.000Z"),
  );
  assert.equal(payload.type, "team-role");
  assert.equal(payload.schema, "team-role-lab-result/team-role-v1");
  assert.equal(payload.questionIds.length, 7);
  assert.equal(payload.matrix.length, 8);
  assert.equal(payload.matrix[0].byQuestion.length, 7);
  assert.equal(payload.matrix[0].byQuestion.reduce((sum, value) => sum + value, 0), payload.matrix[0].total);
  assert.match(payload.method.disclaimer, /非官方/);
  assert.match(payload.method.disclaimer, /不用于招聘、绩效或人事决策/);
  assert.equal(Object.hasOwn(payload, "answers"), true);
});

test("运行时团队角色模块不包含远程资源或网络 API", () => {
  const files = [
    "js/team-role.js",
    "js/team-role-scoring.js",
    "js/team-role-storage.js",
    "js/team-role-app.js",
    "js/types.js",
  ];
  for (const file of files) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/);
  }
});
