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
  LEGACY_TEAM_ROLE_STORAGE_KEY,
  TEAM_ROLE_STORAGE_KEY,
  clearTeamRoleAssessment,
  createNewTeamRoleAssessment,
  loadTeamRoleAssessment,
  parseTeamRoleAssessment,
  saveTeamRoleAssessment,
  validateStoredTeamRoleAssessment,
} from "../js/team-role-storage.js";
import {
  STORAGE_KEY,
  clearAssessment,
  createMemoryStorage,
  createNewAssessment,
  saveAssessment,
} from "../js/storage.js";
import { buildHash, parseHash } from "../js/types.js";

const THEME_IDS = [
  "contribution",
  "weakness",
  "collaboration",
  "team-traits",
  "satisfaction",
  "challenge",
  "friction",
];

function fullAnswers() {
  return Object.fromEntries(TEAM_ROLE_QUESTIONS.map((question) => [
    question.id,
    Object.fromEntries(TEAM_ROLES.map((role) => [role.id, role.id === "PL" ? 10 : 0])),
  ]));
}

test("14 题覆盖 7 个主题各两轮，每题使用不同的 8 角色字母映射", () => {
  const mappings = TEAM_ROLE_QUESTIONS.map((question) => question.roleOrder.join(","));
  assert.equal(TEAM_ROLE_QUESTIONS.length, 14);
  assert.equal(new Set(mappings).size, 14);
  for (const themeId of THEME_IDS) {
    const themed = TEAM_ROLE_QUESTIONS.filter((question) => question.themeId === themeId);
    assert.equal(themed.length, 2, `${themeId} 应有两题`);
    assert.deepEqual(themed.map((question) => question.round).sort(), [1, 2]);
  }
  for (const question of TEAM_ROLE_QUESTIONS) {
    assert.equal(question.roleOrder.length, 8);
    assert.equal(new Set(question.roleOrder).size, 8);
    assert.deepEqual(
      [...question.roleOrder].sort(),
      TEAM_ROLES.map((role) => role.id).sort(),
    );
    const options = getTeamRoleOptions(question);
    assert.deepEqual(options.map((entry) => entry.letter), ["A", "B", "C", "D", "E", "F", "G", "H"]);
    assert.deepEqual(options.map((entry) => entry.roleId), question.roleOrder);
    assert.equal(new Set(options.map((entry) => entry.text)).size, 8);
  }
  for (const role of TEAM_ROLES) {
    assert.equal(
      TEAM_ROLE_QUESTIONS.filter((question) => question.roleOrder.includes(role.id)).length,
      14,
      `${role.id} 应在 14 题中各出现一次`,
    );
  }
});

test("14 题陈述短而利落：10–22 个汉字、112 条唯一且无职业或绝对化措辞", () => {
  const statements = TEAM_ROLE_QUESTIONS.flatMap((question) => (
    TEAM_ROLES.map((role) => question.statements[role.id])
  ));
  assert.equal(statements.length, 112);
  assert.equal(new Set(statements).size, 112);
  for (const question of TEAM_ROLE_QUESTIONS) {
    for (const role of TEAM_ROLES) {
      const text = question.statements[role.id];
      const hanLength = (text.match(/\p{Script=Han}/gu) ?? []).length;
      assert.ok(
        hanLength >= 10 && hanLength <= 22,
        `${question.id} ${role.id} 陈述长度 ${hanLength} 不在 10–22 汉字：${text}`,
      );
    }
  }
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

test("每角色总分只累计对应角色，矩阵列严格保持 Q1–Q14 题序", () => {
  const answers = createEmptyTeamRoleAnswers();
  answers.q01.PL = 4;
  answers.q01.SH = 6;
  answers.q02.PL = 6;
  answers.q02.CW = 4;
  answers.q03.RI = 10;
  answers.q04.SH = 7;
  answers.q04.CW = 3;
  answers.q05.TW = 10;
  answers.q06.CO = 10;
  answers.q07.FI = 10;
  answers.q08.PL = 10;
  answers.q09.FI = 10;
  answers.q10.RI = 10;
  answers.q11.ME = 10;
  answers.q12.CO = 10;
  answers.q13.TW = 10;
  answers.q14.SH = 10;
  const result = scoreTeamRole(answers);
  assert.equal(result.questionIds.length, 14);
  assert.deepEqual(result.questionIds, TEAM_ROLE_QUESTIONS.map((question) => question.id));
  assert.equal(result.matrix.length, 8);
  const pl = result.matrix.find((row) => row.code === "PL");
  assert.deepEqual(pl.byQuestion, [4, 6, 0, 0, 0, 0, 0, 10, 0, 0, 0, 0, 0, 0]);
  assert.equal(pl.total, 20);
  const sh = result.matrix.find((row) => row.code === "SH");
  assert.deepEqual(sh.byQuestion, [6, 0, 0, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10]);
  assert.equal(sh.total, 23);
  const fi = result.matrix.find((row) => row.code === "FI");
  assert.deepEqual(fi.byQuestion, [0, 0, 0, 0, 0, 0, 10, 0, 10, 0, 0, 0, 0, 0]);
  assert.equal(fi.total, 20);
  for (const row of result.matrix) {
    assert.equal(row.byQuestion.length, 14);
    assert.equal(row.byQuestion.reduce((sum, value) => sum + value, 0), row.total);
  }
  assert.ok(result.matrix.every((row) => row.byQuestion.every((value) => Number.isInteger(value))));
});

test("总分为降序，同分按固定角色顺序稳定排列且与键顺序无关", () => {
  const answers = fullAnswers();
  answers.q01.PL = 0;
  answers.q01.FI = 10;
  answers.q03.PL = 0;
  answers.q03.FI = 10;
  const first = scoreTeamRole(answers);
  const reversed = Object.fromEntries(Object.entries(structuredClone(answers)).reverse());
  const second = scoreTeamRole(reversed);
  assert.deepEqual(
    first.matrix.map((row) => [row.code, row.total]),
    second.matrix.map((row) => [row.code, row.total]),
  );
  assert.equal(first.matrix[0].total, 120);
  assert.equal(first.matrix[1].total, 20);
  assert.deepEqual(first.matrix.slice(0, 3).map((row) => row.code), ["PL", "FI", "SH"]);
  assert.ok(first.matrix.every((row, index) => index === 0 || first.matrix[index - 1].total >= row.total));
});

test("不足、超出、非整数、缺失和未知角色均拒绝并定位第一道不合格题", () => {
  const cases = [
    ["under", (answer) => { answer.q01.PL = 9; }],
    ["over", (answer) => { answer.q02.PL = 10; answer.q02.SH = 1; }],
    ["non-integer", (answer) => { answer.q03.PL = 1.5; answer.q03.SH = 8.5; }],
    ["missing-role", (answer) => { delete answer.q04.PL; answer.q04.SH = 10; }],
    ["missing-question", (answer) => { delete answer.q05; }],
    ["unknown-role", (answer) => { answer.q06.EXTRA = 0; }],
    ["out-of-range", (answer) => { answer.q07.PL = 11; answer.q07.SH = -1; }],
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
  assert.equal(validateTeamRoleAnswers(createEmptyTeamRoleAnswers()).invalidQuestions.length, 14);
  assert.equal(validateTeamRoleAnswers(null).invalidQuestions.length, 14);
});

test("存储命名空间隔离，新键为 v4/version 2，旧 7 题键提示重测且不混用", () => {
  assert.equal(TEAM_ROLE_STORAGE_KEY, "team-role-lab:v4:team-role");
  assert.equal(LEGACY_TEAM_ROLE_STORAGE_KEY, "team-role-lab:v3:team-role");
  const storage = createMemoryStorage({ "another-app": "keep" });
  const profile = createNewAssessment(new Date("2026-12-27T00:00:00.000Z"));
  profile.answers["curiosity-1"] = 5;
  const team = createNewTeamRoleAssessment(new Date("2026-12-27T00:01:00.000Z"));
  assert.equal(team.version, 2);
  assert.equal(team.type, "team-role");
  assert.equal(Object.keys(team.answers).length, 14);
  assert.equal(saveAssessment(storage, profile).ok, true);
  assert.equal(saveTeamRoleAssessment(storage, team).ok, true);
  assert.equal(storage.getItem(STORAGE_KEY) !== null, true);
  assert.equal(storage.getItem(TEAM_ROLE_STORAGE_KEY) !== null, true);
  assert.equal(loadTeamRoleAssessment(storage).issue, null);
  assert.equal(clearTeamRoleAssessment(storage).ok, true);
  assert.equal(storage.getItem(STORAGE_KEY) !== null, true);
  assert.equal(storage.getItem("another-app"), "keep");
  assert.equal(clearAssessment(storage).ok, true);
  assert.equal(storage.getItem(TEAM_ROLE_STORAGE_KEY), null);
  assert.equal(storage.getItem("another-app"), "keep");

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
  const legacyOnly = createMemoryStorage({
    [LEGACY_TEAM_ROLE_STORAGE_KEY]: JSON.stringify(legacyRecord),
    "another-app": "keep",
  });
  assert.deepEqual(loadTeamRoleAssessment(legacyOnly), {
    data: null,
    issue: "legacy-questionnaire",
  });
  assert.equal(
    parseTeamRoleAssessment(JSON.stringify(legacyRecord)).issue,
    "unsupported-version",
  );
  const fresh = createNewTeamRoleAssessment(new Date("2026-12-27T00:02:00.000Z"));
  fresh.answers.q01.PL = 3;
  fresh.answers.q01.SH = 7;
  assert.equal(saveTeamRoleAssessment(legacyOnly, fresh).ok, true);
  assert.equal(legacyOnly.getItem(LEGACY_TEAM_ROLE_STORAGE_KEY), null);
  assert.equal(legacyOnly.getItem(TEAM_ROLE_STORAGE_KEY) !== null, true);
  assert.equal(legacyOnly.getItem("another-app"), "keep");
  assert.equal(loadTeamRoleAssessment(legacyOnly).data.answers.q01.PL, 3);
  assert.equal(clearTeamRoleAssessment(legacyOnly).ok, true);
  assert.equal(legacyOnly.getItem(TEAM_ROLE_STORAGE_KEY), null);
  assert.equal(legacyOnly.getItem(LEGACY_TEAM_ROLE_STORAGE_KEY), null);
  assert.equal(legacyOnly.getItem("another-app"), "keep");
});

test("团队角色损坏、未知字段、越界与矛盾完成状态安全回退", () => {
  assert.equal(parseTeamRoleAssessment("{broken").issue, "invalid-json");
  const draft = createNewTeamRoleAssessment(new Date("2026-12-27T00:00:00.000Z"));
  assert.equal(validateStoredTeamRoleAssessment(draft).valid, true);
  assert.equal(validateStoredTeamRoleAssessment({ ...draft, version: 9 }).reason, "unsupported-version");
  assert.equal(validateStoredTeamRoleAssessment({ ...draft, version: 1 }).reason, "unsupported-version");
  const contradiction = { ...structuredClone(draft), status: "complete", completedAt: draft.startedAt };
  assert.equal(validateStoredTeamRoleAssessment(contradiction).reason, "invalid-data");
  const unknownRole = structuredClone(draft);
  unknownRole.answers.q01.EXTRA = 1;
  assert.equal(parseTeamRoleAssessment(JSON.stringify(unknownRole)).issue, "invalid-data");
  const unknownQuestion = structuredClone(draft);
  unknownQuestion.answers.q99 = { PL: 0 };
  assert.equal(parseTeamRoleAssessment(JSON.stringify(unknownQuestion)).issue, "invalid-data");
  const decimal = structuredClone(draft);
  decimal.answers.q01.PL = 1.5;
  assert.equal(parseTeamRoleAssessment(JSON.stringify(decimal)).issue, "invalid-data");
  const outOfRange = structuredClone(draft);
  outOfRange.answers.q01.PL = 11;
  assert.equal(parseTeamRoleAssessment(JSON.stringify(outOfRange)).issue, "invalid-data");
  const badIndex = { ...structuredClone(draft), currentIndex: 14 };
  assert.equal(validateStoredTeamRoleAssessment(badIndex).reason, "invalid-data");
  const lastIndex = { ...structuredClone(draft), currentIndex: 13 };
  assert.equal(validateStoredTeamRoleAssessment(lastIndex).valid, true);
});

test("类型路由兼容旧 hash 并输出规范分享链接", () => {
  assert.deepEqual(parseHash(""), { type: "profile", view: "intro" });
  assert.deepEqual(parseHash("#results"), { type: "profile", view: "results" });
  assert.deepEqual(parseHash("#team-role/intro"), { type: "team-role", view: "intro" });
  assert.deepEqual(parseHash("#team-role/assessment"), {
    type: "team-role",
    view: "assessment",
  });
  assert.deepEqual(parseHash("#team-role/results"), {
    type: "team-role",
    view: "results",
  });
  assert.deepEqual(parseHash("#team-role/results/extra"), { type: "profile", view: "intro" });
  assert.equal(buildHash("team-role", "results"), "#team-role/results");
  assert.equal(buildHash("bad", "results"), "#profile/intro");
});

test("团队角色导出 JSON 标明类型、14 题逐题矩阵、总分与声明", () => {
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
  assert.equal(payload.questionIds.length, 14);
  assert.equal(payload.method.itemCount, 14);
  assert.match(payload.method.scoring, /14 题/);
  assert.equal(payload.matrix.length, 8);
  assert.ok(payload.matrix.every((row) => row.byQuestion.length === 14));
  assert.equal(payload.matrix[0].byQuestion.reduce((sum, value) => sum + value, 0), payload.matrix[0].total);
  assert.equal(payload.matrix[0].code, "PL");
  assert.equal(payload.matrix[0].total, 140);
  assert.match(payload.method.disclaimer, /非官方/);
  assert.match(payload.method.disclaimer, /不用于招聘、绩效或人事决策/);
  assert.equal(Object.hasOwn(payload, "answers"), true);
  assert.equal(Object.keys(payload.answers).length, 14);
});

test("运行时团队角色使用数字单选，不含滑块、步进、远程资源或网络 API", () => {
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
  const app = readFileSync(new URL("../js/team-role-app.js", import.meta.url), "utf8");
  assert.doesNotMatch(app, /type=["']range["']|team-stepper|data-adjust/);
  assert.match(app, /role="radiogroup"/);
  assert.match(app, /type="radio"/);
  assert.match(app, /\.checked\s*=\s*true/);
  const css = readFileSync(new URL("../css/styles.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /\.team-stepper|\.team-statement[^{]*input\[type="range"\]/);
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /<input[^>]+type=["']range["']/);
});
