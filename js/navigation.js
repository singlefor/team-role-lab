// 答题后的导航计划；纯函数确保延迟、减少动态效果与最后一题边界可独立测试。

export const AUTO_ADVANCE_DELAY_MS = 300;
export const REDUCED_MOTION_DELAY_MS = 80;

export function planAnswerAdvance({ currentIndex, totalItems, reducedMotion = false }) {
  if (
    !Number.isInteger(currentIndex)
    || !Number.isInteger(totalItems)
    || totalItems < 1
    || currentIndex < 0
    || currentIndex >= totalItems
  ) {
    throw new RangeError(`无效题号：${String(currentIndex)} / ${String(totalItems)}`);
  }
  if (currentIndex === totalItems - 1) {
    return {
      action: "stay",
      targetIndex: currentIndex,
      delayMs: 0,
      reason: "last-question",
    };
  }
  return {
    action: "advance",
    targetIndex: currentIndex + 1,
    delayMs: reducedMotion ? REDUCED_MOTION_DELAY_MS : AUTO_ADVANCE_DELAY_MS,
    reason: "answer-recorded",
  };
}

