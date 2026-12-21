import assert from "node:assert/strict";
import test from "node:test";
import { DIMENSIONS, ITEMS } from "../js/dimensions.js";
import {
  adjustedAnswer,
  findFirstInvalidItemId,
  scoreAssessment,
  validateAnswers,
} from "../js/scoring.js";

const neutral = Object.fromEntries(ITEMS.map((item) => [item.id, 3]));
const maxFor = (dimensionId) => ({
  ...neutral,
  ...Object.fromEntries(
    ITEMS.filter((item) => item.dimensionId === dimensionId).map((item) => [
      item.id,
      item.reverse ? 1 : 5,
    ]),
  ),
});

test("题库包含五个中性维度各六题及每维两道反向题", () => {
  assert.equal(DIMENSIONS.length, 5);
  assert.equal(ITEMS.length, 30);
  assert.equal(new Set(ITEMS.map((item) => item.id)).size, 30);
  assert.deepEqual(ITEMS.map((item) => item.order), Array.from({ length: 30 }, (_, index) => index));
  for (const dimension of DIMENSIONS) {
    const items = ITEMS.filter((item) => item.dimensionId === dimension.id);
    assert.equal(items.length, 6);
    assert.equal(items.filter((item) => item.reverse).length, 2);
    assert.match(dimension.name, /^[\u4e00-\u9fff]{4}$/);
  }
});

test("题库通用性防回归：题面与维度说明不含职业名词、岗位预设与绝对化措辞", () => {
  const text = [
    ...ITEMS.map((item) => item.text),
    ...DIMENSIONS.flatMap((dimension) => [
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
    ]),
  ].join("\n");
  assert.doesNotMatch(
    text,
    /程序员|产品经理|运营|设计|销售|教师|医生|律师|财务|护士|会计|工程师|经理|主管|老板|员工|同事|领导|上司|下属|客户|岗位|职位|职场|公司|工作|带团队|团队|绩效|会议|项目|产品|行业|KPI|OKR/,
  );
  assert.doesNotMatch(text, /总是|从不|绝对/);
});

test("每个维度都有 100 分路径", () => {
  for (const dimension of DIMENSIONS) {
    const result = scoreAssessment(maxFor(dimension.id));
    assert.equal(result.byDimension[dimension.id].score, 100);
    assert.equal(result.byDimension[dimension.id].rawScore, 30);
  }
});

test("反向题使用 6 减原值，不销毁正向语义", () => {
  const reverse = ITEMS.find((item) => item.reverse);
  assert.equal(adjustedAnswer(reverse, 1), 5);
  assert.equal(adjustedAnswer(reverse, 5), 1);
  assert.equal(adjustedAnswer(reverse, 3), 3);
  const direct = ITEMS.find((item) => !item.reverse);
  assert.equal(adjustedAnswer(direct, 4), 4);
});

test("全部中立得到五维 50 分", () => {
  const result = scoreAssessment(neutral);
  assert.deepEqual(result.ranked.map((entry) => entry.score), Array(5).fill(50));
  assert.equal(result.totalItems, 30);
  assert.equal(result.totalDimensions, 5);
});

test("同分按固定维度顺序稳定排序且与输入键顺序无关", () => {
  const result = scoreAssessment(neutral);
  assert.deepEqual(result.ranked.map((entry) => entry.id), DIMENSIONS.map((dimension) => dimension.id));
  const reversedKeys = Object.fromEntries(Object.entries(neutral).reverse());
  assert.deepEqual(
    scoreAssessment(reversedKeys).ranked.map((entry) => entry.id),
    DIMENSIONS.map((dimension) => dimension.id),
  );
});

test("分数改变后按降序排列并保持固定维度描述", () => {
  const result = scoreAssessment(maxFor("reliability"));
  assert.equal(result.ranked[0].id, "reliability");
  assert.equal(result.ranked[0].score, 100);
  assert.deepEqual(
    result.ranked.slice(1).map((entry) => entry.id),
    DIMENSIONS.filter((dimension) => dimension.id !== "reliability").map((dimension) => dimension.id),
  );
  assert.deepEqual(
    result.ranked[0].dimension,
    DIMENSIONS.find((dimension) => dimension.id === "reliability"),
  );
});

test("缺答、越界、小数、字符串、多选与空值均被拒绝并定位首题", () => {
  const missing = { ...neutral };
  delete missing["curiosity-1"];
  assert.equal(validateAnswers(missing).valid, false);
  assert.equal(findFirstInvalidItemId(missing), "curiosity-1");

  for (const invalidValue of [0, 6, 2.5, "3", [1, 2], null]) {
    const answers = { ...neutral, "order-2": invalidValue };
    assert.equal(validateAnswers(answers).valid, false);
    assert.equal(findFirstInvalidItemId(answers), "order-2");
  }
});

test("非法答案提交时 scoreAssessment fail-closed", () => {
  const answers = { ...neutral };
  delete answers["stability-6"];
  assert.throws(() => scoreAssessment(answers), { code: "INVALID_ANSWERS" });
  assert.equal(findFirstInvalidItemId(null), ITEMS[0].id);
});

test("未知答案键不会被当作合法提交", () => {
  const answers = { ...neutral, injected: 5 };
  const validation = validateAnswers(answers);
  assert.equal(validation.valid, false);
  assert.deepEqual(validation.unknownIds, ["injected"]);
});

test("结果对象不暴露旧类型代码或角色字段", () => {
  const result = scoreAssessment(neutral);
  for (const entry of result.ranked) {
    assert.equal(Object.hasOwn(entry, "code"), false);
    assert.equal(Object.hasOwn(entry, "role"), false);
    assert.equal(Object.hasOwn(entry, "roleId"), false);
    assert.deepEqual(Object.keys(entry).sort(), [
      "dimension",
      "focus",
      "id",
      "maxRawScore",
      "name",
      "rawScore",
      "score",
    ]);
  }
});

