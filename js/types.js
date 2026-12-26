// 测评类型与 hash 路由唯一事实源；旧 hash 按 profile 解析，避免既有分享链接失效。
export const ASSESSMENT_TYPES = [
  {
    id: "profile",
    name: "五维协作画像",
    shortName: "五维画像",
    description: "30 道日常自述，查看五个可以同时存在的连续协作倾向；不会给出单一角色标签。",
  },
  {
    id: "team-role",
    name: "团队角色",
    shortName: "团队角色",
    description: "14 道短情境题，每题点选 0–10 分分配 10 分，返回 8 个角色的逐题分数矩阵；属于非官方的团队角色反思工具。",
  },
];

export const DEFAULT_TYPE = "profile";
export const DEFAULT_VIEW = "intro";
export const VIEWS = ["intro", "assessment", "results"];

export function isAssessmentType(type) {
  return ASSESSMENT_TYPES.some((entry) => entry.id === type);
}

export function parseHash(hash = "") {
  const raw = String(hash).replace(/^#/, "");
  if (!raw) return { type: DEFAULT_TYPE, view: DEFAULT_VIEW };
  if (raw === "privacy") return { type: DEFAULT_TYPE, view: "intro", anchor: "privacy" };
  if (raw === "intro" || raw === "results") return { type: DEFAULT_TYPE, view: raw };
  if (raw === "assessment") return { type: DEFAULT_TYPE, view: "assessment" };
  const [type, view, extra] = raw.split("/");
  if (extra !== undefined || !isAssessmentType(type) || !VIEWS.includes(view)) {
    return { type: DEFAULT_TYPE, view: DEFAULT_VIEW };
  }
  return { type, view };
}

export function buildHash(type, view) {
  if (!isAssessmentType(type) || !VIEWS.includes(view)) {
    return `#${DEFAULT_TYPE}/${DEFAULT_VIEW}`;
  }
  return `#${type}/${view}`;
}
