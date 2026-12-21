// 纯函数校验与计分；不读写 DOM 或 localStorage，可在 Node 中独立复算。
import { DIMENSION_BY_ID, DIMENSIONS, ITEM_BY_ID, ITEMS } from "./dimensions.js";

export const MIN_SCORE = 0;
export const MAX_SCORE = 100;
export const MIN_ANSWER = 1;
export const MAX_ANSWER = 5;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isLikertValue(value) {
  return Number.isInteger(value) && value >= MIN_ANSWER && value <= MAX_ANSWER;
}

export function validateAnswers(answers) {
  if (!isPlainObject(answers)) {
    return {
      valid: false,
      missingIds: ITEMS.map((item) => item.id),
      invalidIds: [],
      unknownIds: [],
    };
  }

  const missingIds = [];
  const invalidIds = [];
  for (const item of ITEMS) {
    if (!Object.hasOwn(answers, item.id)) missingIds.push(item.id);
    else if (!isLikertValue(answers[item.id])) invalidIds.push(item.id);
  }
  const unknownIds = Object.keys(answers).filter((id) => !Object.hasOwn(ITEM_BY_ID, id));
  return {
    valid: missingIds.length === 0 && invalidIds.length === 0 && unknownIds.length === 0,
    missingIds,
    invalidIds,
    unknownIds,
  };
}

export function findFirstInvalidItemId(answers) {
  if (!isPlainObject(answers)) return ITEMS[0]?.id ?? null;
  for (const item of ITEMS) {
    if (!Object.hasOwn(answers, item.id) || !isLikertValue(answers[item.id])) return item.id;
  }
  return null;
}

export function adjustedAnswer(itemOrId, rawValue) {
  const item = typeof itemOrId === "string" ? ITEM_BY_ID[itemOrId] : itemOrId;
  if (!item || !isLikertValue(rawValue)) {
    throw new RangeError(`无效作答：${item?.id ?? String(itemOrId)}=${String(rawValue)}`);
  }
  return item.reverse ? MAX_ANSWER + MIN_ANSWER - rawValue : rawValue;
}

export function scoreAssessment(answers) {
  const validation = validateAnswers(answers);
  if (!validation.valid) {
    const error = new Error("答案不完整或包含非法值，无法计分");
    error.code = "INVALID_ANSWERS";
    error.validation = validation;
    throw error;
  }

  const byDimension = {};
  const ranked = DIMENSIONS.map((dimension, canonicalIndex) => {
    const dimensionItems = ITEMS.filter((item) => item.dimensionId === dimension.id);
    const rawScore = dimensionItems.reduce(
      (sum, item) => sum + adjustedAnswer(item, answers[item.id]),
      0,
    );
    const minimum = dimensionItems.length * MIN_ANSWER;
    const maximum = dimensionItems.length * MAX_ANSWER;
    const score = Math.round(
      ((rawScore - minimum) / (maximum - minimum)) * (MAX_SCORE - MIN_SCORE) + MIN_SCORE,
    );
    const entry = {
      id: dimension.id,
      name: dimension.name,
      focus: dimension.focus,
      score,
      rawScore,
      maxRawScore: maximum,
      dimension: DIMENSION_BY_ID[dimension.id],
    };
    byDimension[dimension.id] = entry;
    return { ...entry, canonicalIndex };
  }).sort((left, right) => right.score - left.score || left.canonicalIndex - right.canonicalIndex);

  return {
    byDimension,
    ranked: ranked.map(({ canonicalIndex, ...entry }) => entry),
    totalItems: ITEMS.length,
    totalDimensions: DIMENSIONS.length,
  };
}

