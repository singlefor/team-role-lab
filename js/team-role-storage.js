// 团队角色草稿使用独立命名空间；读写失败或坏数据只安全回退，不触碰五维画像数据。
import {
  TEAM_ROLE_BY_ID,
  TEAM_ROLE_QUESTIONS,
  TEAM_ROLES,
} from "./team-role.js";
import {
  createEmptyTeamRoleAnswers,
  validateTeamRoleAnswers,
} from "./team-role-scoring.js";

export const TEAM_ROLE_STORAGE_KEY = "team-role-lab:v3:team-role";
export const TEAM_ROLE_STORAGE_VERSION = 1;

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

export function createNewTeamRoleAssessment(now = new Date()) {
  const timestamp = now.toISOString();
  return {
    version: TEAM_ROLE_STORAGE_VERSION,
    type: "team-role",
    status: "draft",
    answers: createEmptyTeamRoleAnswers(),
    currentIndex: 0,
    startedAt: timestamp,
    updatedAt: timestamp,
    completedAt: null,
  };
}

export function validateStoredTeamRoleAssessment(value) {
  if (!isPlainObject(value)) return { valid: false, reason: "invalid-data" };
  if (value.version !== TEAM_ROLE_STORAGE_VERSION) {
    return { valid: false, reason: "unsupported-version" };
  }
  if (value.type !== "team-role") return { valid: false, reason: "invalid-data" };
  if (!["draft", "complete"].includes(value.status)) {
    return { valid: false, reason: "invalid-data" };
  }
  if (!isPlainObject(value.answers)) return { valid: false, reason: "invalid-data" };
  if (
    !Number.isInteger(value.currentIndex)
    || value.currentIndex < 0
    || value.currentIndex >= TEAM_ROLE_QUESTIONS.length
  ) {
    return { valid: false, reason: "invalid-data" };
  }
  if (!isTimestamp(value.startedAt) || !isTimestamp(value.updatedAt)) {
    return { valid: false, reason: "invalid-data" };
  }
  if (Object.keys(value.answers).some((id) => !TEAM_ROLE_QUESTIONS.some((q) => q.id === id))) {
    return { valid: false, reason: "invalid-data" };
  }
  for (const question of TEAM_ROLE_QUESTIONS) {
    const entry = value.answers[question.id];
    if (!isPlainObject(entry) || Object.keys(entry).some((id) => !Object.hasOwn(TEAM_ROLE_BY_ID, id))) {
      return { valid: false, reason: "invalid-data" };
    }
    for (const role of TEAM_ROLES) {
      const points = entry[role.id];
      if (!Number.isInteger(points) || points < 0 || points > 10) {
        return { valid: false, reason: "invalid-data" };
      }
    }
  }
  if (value.status === "complete") {
    if (!isTimestamp(value.completedAt) || !validateTeamRoleAnswers(value.answers).valid) {
      return { valid: false, reason: "invalid-data" };
    }
  } else if (value.completedAt !== null) {
    return { valid: false, reason: "invalid-data" };
  }
  // 草稿允许暂时不足或超出 10 分，方便刷新恢复用户当前分配；提交后再执行总和校验。
  return { valid: true, reason: null };
}

export function parseTeamRoleAssessment(raw) {
  if (raw === null || raw === undefined || raw === "") return { data: null, issue: null };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { data: null, issue: "invalid-json" };
  }
  const validation = validateStoredTeamRoleAssessment(parsed);
  if (!validation.valid) return { data: null, issue: validation.reason };
  return { data: cloneData(parsed), issue: null };
}

export function loadTeamRoleAssessment(storage) {
  if (!storage || typeof storage.getItem !== "function") {
    return { data: null, issue: "storage-unavailable" };
  }
  try {
    return parseTeamRoleAssessment(storage.getItem(TEAM_ROLE_STORAGE_KEY));
  } catch {
    return { data: null, issue: "storage-unavailable" };
  }
}

export function saveTeamRoleAssessment(storage, assessment) {
  const validation = validateStoredTeamRoleAssessment(assessment);
  if (!validation.valid) return { ok: false, issue: validation.reason };
  if (!storage || typeof storage.setItem !== "function") {
    return { ok: false, issue: "storage-unavailable" };
  }
  try {
    storage.setItem(TEAM_ROLE_STORAGE_KEY, JSON.stringify(assessment));
    return { ok: true, issue: null };
  } catch {
    return { ok: false, issue: "storage-unavailable" };
  }
}

export function clearTeamRoleAssessment(storage) {
  if (!storage || typeof storage.removeItem !== "function") {
    return { ok: false, issue: "storage-unavailable" };
  }
  try {
    storage.removeItem(TEAM_ROLE_STORAGE_KEY);
    return { ok: true, issue: null };
  } catch {
    return { ok: false, issue: "storage-unavailable" };
  }
}
