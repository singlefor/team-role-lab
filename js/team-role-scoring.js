// 团队角色纯函数计分与校验；答案始终按角色 ID 存储，防止字母位置变化造成串分。
import {
  TEAM_ROLE_BY_ID,
  TEAM_ROLE_QUESTIONS,
  TEAM_ROLES,
} from "./team-role.js";

export const TEAM_ROLE_POINTS_PER_QUESTION = 10;
export const TEAM_ROLE_MIN_POINTS = 0;
export const TEAM_ROLE_MAX_POINTS = 10;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPointValue(value) {
  return Number.isInteger(value)
    && value >= TEAM_ROLE_MIN_POINTS
    && value <= TEAM_ROLE_MAX_POINTS;
}

export function createEmptyTeamRoleAnswers() {
  return Object.fromEntries(TEAM_ROLE_QUESTIONS.map((question) => [
    question.id,
    Object.fromEntries(TEAM_ROLES.map((role) => [role.id, 0])),
  ]));
}

function inspectQuestion(question, value) {
  if (!isPlainObject(value)) return { valid: false, code: "missing", sum: null };
  const missing = TEAM_ROLES.some((role) => !Object.hasOwn(value, role.id));
  const invalid = TEAM_ROLES.some((role) => (
    Object.hasOwn(value, role.id) && !isPointValue(value[role.id])
  ));
  const unknown = Object.keys(value).some((roleId) => !Object.hasOwn(TEAM_ROLE_BY_ID, roleId));
  if (missing || invalid || unknown) {
    return { valid: false, code: invalid || unknown ? "invalid" : "missing", sum: null };
  }
  const sum = TEAM_ROLES.reduce((total, role) => total + value[role.id], 0);
  if (sum < TEAM_ROLE_POINTS_PER_QUESTION) return { valid: false, code: "under", sum };
  if (sum > TEAM_ROLE_POINTS_PER_QUESTION) return { valid: false, code: "over", sum };
  return { valid: true, code: null, sum };
}

export function validateTeamRoleAnswers(answers) {
  if (!isPlainObject(answers)) {
    return {
      valid: false,
      invalidQuestions: TEAM_ROLE_QUESTIONS.map((question) => ({
        id: question.id,
        code: "missing",
        sum: null,
      })),
      unknownQuestions: [],
    };
  }
  const invalidQuestions = [];
  for (const question of TEAM_ROLE_QUESTIONS) {
    const inspected = inspectQuestion(question, answers[question.id]);
    if (!inspected.valid) {
      invalidQuestions.push({ id: question.id, code: inspected.code, sum: inspected.sum });
    }
  }
  const unknownQuestions = Object.keys(answers)
    .filter((questionId) => !TEAM_ROLE_QUESTIONS.some((question) => question.id === questionId));
  return {
    valid: invalidQuestions.length === 0 && unknownQuestions.length === 0,
    invalidQuestions,
    unknownQuestions,
  };
}

export function findFirstInvalidTeamRoleQuestionId(answers) {
  if (!isPlainObject(answers)) return TEAM_ROLE_QUESTIONS[0]?.id ?? null;
  for (const question of TEAM_ROLE_QUESTIONS) {
    if (!inspectQuestion(question, answers[question.id]).valid) return question.id;
  }
  return Object.keys(answers).some(
    (questionId) => !TEAM_ROLE_QUESTIONS.some((question) => question.id === questionId),
  ) ? TEAM_ROLE_QUESTIONS[0]?.id ?? null : null;
}

export function scoreTeamRole(answers) {
  const validation = validateTeamRoleAnswers(answers);
  if (!validation.valid) {
    const error = new Error("团队角色答案未完成或分配不合法，无法计分");
    error.code = "INVALID_TEAM_ROLE_ANSWERS";
    error.validation = validation;
    throw error;
  }
  const matrix = TEAM_ROLES.map((role, canonicalIndex) => {
    const byQuestion = TEAM_ROLE_QUESTIONS.map((question) => answers[question.id][role.id]);
    return {
      id: role.id,
      code: role.id,
      name: role.name,
      canonicalIndex,
      total: byQuestion.reduce((sum, value) => sum + value, 0),
      byQuestion,
      contribution: role.contribution,
      blindSpot: role.blindSpot,
      collaboration: role.collaboration,
    };
  }).sort((left, right) => right.total - left.total || left.canonicalIndex - right.canonicalIndex);

  return {
    type: "team-role",
    matrix: matrix.map(({ canonicalIndex, ...row }) => row),
    questionIds: TEAM_ROLE_QUESTIONS.map((question) => question.id),
    totalPerQuestion: TEAM_ROLE_QUESTIONS.map((question) => (
      TEAM_ROLES.reduce((sum, role) => sum + answers[question.id][role.id], 0)
    )),
  };
}
