import assert from "node:assert/strict";
import test from "node:test";
import {
  AUTO_ADVANCE_DELAY_MS,
  REDUCED_MOTION_DELAY_MS,
  planAnswerAdvance,
} from "../js/navigation.js";

test("普通模式记录后保留 300ms 可见反馈再进入下一题", () => {
  assert.deepEqual(
    planAnswerAdvance({ currentIndex: 3, totalItems: 30 }),
    {
      action: "advance",
      targetIndex: 4,
      delayMs: AUTO_ADVANCE_DELAY_MS,
      reason: "answer-recorded",
    },
  );
  assert.equal(AUTO_ADVANCE_DELAY_MS, 300);
});

test("减少动态效果时缩短等待但不跳过确认", () => {
  const plan = planAnswerAdvance({
    currentIndex: 8,
    totalItems: 30,
    reducedMotion: true,
  });
  assert.equal(plan.action, "advance");
  assert.equal(plan.delayMs, REDUCED_MOTION_DELAY_MS);
  assert.ok(plan.delayMs > 0 && plan.delayMs < AUTO_ADVANCE_DELAY_MS);
});

test("所有非最后一题都只前进一步", () => {
  for (let index = 0; index < 29; index += 1) {
    const plan = planAnswerAdvance({ currentIndex: index, totalItems: 30 });
    assert.equal(plan.action, "advance");
    assert.equal(plan.targetIndex, index + 1);
  }
});

test("最后一题停留并明确不安排自动跳转延迟", () => {
  assert.deepEqual(
    planAnswerAdvance({ currentIndex: 29, totalItems: 30 }),
    {
      action: "stay",
      targetIndex: 29,
      delayMs: 0,
      reason: "last-question",
    },
  );
});

test("非法题号 fail-closed", () => {
  for (const input of [
    { currentIndex: -1, totalItems: 30 },
    { currentIndex: 30, totalItems: 30 },
    { currentIndex: 1.5, totalItems: 30 },
    { currentIndex: 0, totalItems: 0 },
    { currentIndex: "2", totalItems: 30 },
  ]) {
    assert.throws(() => planAnswerAdvance(input), RangeError);
  }
});

