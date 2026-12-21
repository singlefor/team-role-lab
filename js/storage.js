// 本地数据适配与严格 schema 校验；坏数据只回退，不映射为看似有效的默认答案。
import { ITEM_BY_ID, ITEMS } from "./roles.js";

export const STORAGE_KEY = "team-role-lab:v1";
export const STORAGE_VERSION = 1;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isTimestamp(value) {
  return typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && !Number.isNaN(Date.parse(value));
}

function cloneData(data) {
  return data ? JSON.parse(JSON.stringify(data)) : data;
}

export function createNewAssessment(now = new Date()) {
  const timestamp = now.toISOString();
  return {
    version: STORAGE_VERSION,
    status: "draft",
    answers: {},
    currentIndex: 0,
    startedAt: timestamp,
    updatedAt: timestamp,
    completedAt: null,
  };
}

export function validateStoredAssessment(value) {
  if (!isPlainObject(value)) return { valid: false, reason: "invalid-data" };
  if (value.version !== STORAGE_VERSION) return { valid: false, reason: "unsupported-version" };
  if (!["draft", "complete"].includes(value.status)) return { valid: false, reason: "invalid-data" };
  if (!isPlainObject(value.answers)) return { valid: false, reason: "invalid-data" };
  for (const [id, answer] of Object.entries(value.answers)) {
    if (!Object.hasOwn(ITEM_BY_ID, id)) return { valid: false, reason: "invalid-data" };
    if (!Number.isInteger(answer) || answer < 1 || answer > 5) {
      return { valid: false, reason: "invalid-data" };
    }
  }
  if (
    !Number.isInteger(value.currentIndex)
    || value.currentIndex < 0
    || value.currentIndex >= ITEMS.length
  ) {
    return { valid: false, reason: "invalid-data" };
  }
  if (!isTimestamp(value.startedAt) || !isTimestamp(value.updatedAt)) {
    return { valid: false, reason: "invalid-data" };
  }
  if (value.completedAt !== null && !isTimestamp(value.completedAt)) {
    return { valid: false, reason: "invalid-data" };
  }
  if (value.status === "complete" && !isTimestamp(value.completedAt)) {
    return { valid: false, reason: "invalid-data" };
  }
  return { valid: true, reason: null };
}

export function parseAssessment(raw) {
  if (raw === null || raw === undefined || raw === "") return { data: null, issue: null };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { data: null, issue: "invalid-json" };
  }
  const validation = validateStoredAssessment(parsed);
  if (!validation.valid) return { data: null, issue: validation.reason };
  return { data: cloneData(parsed), issue: null };
}

export function createMemoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
    snapshot() {
      return Object.fromEntries(values);
    },
  };
}

export function loadAssessment(storage) {
  if (!storage || typeof storage.getItem !== "function") {
    return { data: null, issue: "storage-unavailable" };
  }
  try {
    return parseAssessment(storage.getItem(STORAGE_KEY));
  } catch {
    return { data: null, issue: "storage-unavailable" };
  }
}

export function saveAssessment(storage, assessment) {
  const validation = validateStoredAssessment(assessment);
  if (!validation.valid) return { ok: false, issue: validation.reason };
  if (!storage || typeof storage.setItem !== "function") {
    return { ok: false, issue: "storage-unavailable" };
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(assessment));
    return { ok: true, issue: null };
  } catch {
    return { ok: false, issue: "storage-unavailable" };
  }
}

export function clearAssessment(storage) {
  if (!storage || typeof storage.removeItem !== "function") {
    return { ok: false, issue: "storage-unavailable" };
  }
  try {
    storage.removeItem(STORAGE_KEY);
    return { ok: true, issue: null };
  } catch {
    return { ok: false, issue: "storage-unavailable" };
  }
}

