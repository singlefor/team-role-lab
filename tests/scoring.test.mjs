import assert from "node:assert/strict";
import test from "node:test";
import { ITEMS, ROLES } from "../js/roles.js";
import {
  adjustedAnswer,
  findFirstInvalidItemId,
  scoreAssessment,
  validateAnswers,
} from "../js/scoring.js";

const neutral = Object.fromEntries(ITEMS.map((item) => [item.id, 3]));
const maxFor = (roleId) => ({
  ...neutral,
  ...Object.fromEntries(
    ITEMS.filter((item) => item.roleId === roleId).map((item) => [
      item.id,
      item.reverse ? 1 : 5,
    ]),
  ),
});

test("题库包含九角色各五题及每题一条反向陈述", () => {
  assert.equal(ROLES.length, 9);
  assert.equal(ITEMS.length, 45);
  for (const role of ROLES) {
    const items = ITEMS.filter((item) => item.roleId === role.id);
    assert.equal(items.length, 5);
    assert.equal(items.filter((item) => item.reverse).length, 1);
  }
});

test("每个角色都有 100 分路径", () => {
  for (const role of ROLES) {
    const result = scoreAssessment(maxFor(role.id));
    assert.equal(result.byRole[role.id].score, 100);
  }
});

test("反向题使用 6 减原值，不销毁正向语义", () => {
  const reverse = ITEMS.find((item) => item.reverse);
  assert.equal(adjustedAnswer(reverse, 1), 5);
  assert.equal(adjustedAnswer(reverse, 5), 1);
  const direct = ITEMS.find((item) => !item.reverse);
  assert.equal(adjustedAnswer(direct, 4), 4);
});

test("全部中立得到九角色 50 分", () => {
  const result = scoreAssessment(neutral);
  assert.deepEqual(result.ranked.map((role) => role.score), Array(9).fill(50));
});

test("同分按固定角色顺序稳定排序", () => {
  const result = scoreAssessment(neutral);
  assert.deepEqual(result.ranked.map((role) => role.id), ROLES.map((role) => role.id));
});

test("分数改变后按降序排列且不依赖输入插入顺序", () => {
  const answers = maxFor("CF");
  const reversedInput = Object.fromEntries(Object.entries(answers).reverse());
  const result = scoreAssessment(reversedInput);
  assert.equal(result.ranked[0].id, "CF");
  assert.equal(result.ranked[0].score, 100);
});

test("缺答、越界、小数、字符串与多选均被拒绝", () => {
  const missing = { ...neutral };
  delete missing["pl-1"];
  assert.equal(validateAnswers(missing).valid, false);
  assert.equal(findFirstInvalidItemId(missing), "pl-1");

  for (const invalidValue of [0, 6, 2.5, "3", [1, 2], null]) {
    const answers = { ...neutral, "ri-2": invalidValue };
    assert.equal(validateAnswers(answers).valid, false);
    assert.equal(findFirstInvalidItemId(answers), "ri-2");
  }
});

test("非法答案提交时 scoreAssessment fail-closed", () => {
  const answers = { ...neutral };
  delete answers["sp-5"];
  assert.throws(() => scoreAssessment(answers), { code: "INVALID_ANSWERS" });
});

test("未知答案键不会被视为合法提交", () => {
  const answers = { ...neutral, injected: 5 };
  const validation = validateAnswers(answers);
  assert.equal(validation.valid, false);
  assert.deepEqual(validation.unknownIds, ["injected"]);
});

