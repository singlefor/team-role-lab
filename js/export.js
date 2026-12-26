// 本地结果导出：只构造内存数据与 Canvas 图像，不发起任何网络请求。
import { DIMENSIONS, ITEMS, LIKERT_LABELS } from "./dimensions.js";
import { TEAM_ROLE_DISCLAIMER, TEAM_ROLE_QUESTIONS, TEAM_ROLES } from "./team-role.js";

export const DISCLAIMER = "受大五人格维度研究启发，非官方测评，未经本土心理测量学验证，仅供自我反思与协作对话，不用于招聘、绩效或人事决策。";
export const SCORE_NOTE = "分数仅反映本次自评的相对倾向，不是能力高低或人格定论。";
export const APP_URL = "https://singlefor.github.io/team-role-lab/";

const DIMENSION_COLORS = {
  curiosity: "#d94e32",
  order: "#946713",
  connection: "#176f67",
  stability: "#3f5e9e",
  reliability: "#604b9e",
};

function pad(value) {
  return String(value).padStart(2, "0");
}

export function resultFileStem(now = new Date(), type = "profile") {
  return `team-role-lab-${type}-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export function buildExportPayload(result, draft, now = new Date()) {
  return {
    schema: "team-role-lab-result/v2",
    type: "profile",
    app: {
      name: "团队角色实验室 Team Role Lab",
      version: "2.0.0",
      url: APP_URL,
    },
    generatedAt: now.toISOString(),
    startedAt: draft.startedAt,
    completedAt: draft.completedAt,
    method: {
      model: "五个中性连续维度的原创自评",
      itemCount: ITEMS.length,
      dimensionCount: DIMENSIONS.length,
      scale: LIKERT_LABELS,
      scoreRange: "0-100",
      reverseScoring: "reverse = 6 - raw",
      scoreNote: SCORE_NOTE,
      validation: "原创中文陈述，未经本土心理测量学验证",
      disclaimer: DISCLAIMER,
    },
    answers: Object.fromEntries(ITEMS.map((item) => [item.id, draft.answers[item.id]])),
    scores: result.ranked.map((entry, index) => ({
      rank: index + 1,
      id: entry.id,
      name: entry.name,
      focus: entry.focus,
      score: entry.score,
    })),
  };
}

export function buildTeamRoleExportPayload(result, draft, now = new Date()) {
  return {
    schema: "team-role-lab-result/team-role-v1",
    type: "team-role",
    app: {
      name: "团队角色实验室 Team Role Lab",
      version: "3.0.0",
      url: APP_URL,
    },
    generatedAt: now.toISOString(),
    startedAt: draft.startedAt,
    completedAt: draft.completedAt,
    method: {
      model: "非官方团队角色反思测评",
      itemCount: TEAM_ROLE_QUESTIONS.length,
      roleCount: TEAM_ROLES.length,
      pointsPerQuestion: 10,
      scoring: `每题 8 个角色点选 0–10 整数分，总和必须为 10；按角色累计 ${TEAM_ROLE_QUESTIONS.length} 题总分`,
      ordering: "总分降序，同分按固定角色顺序",
      disclaimer: TEAM_ROLE_DISCLAIMER,
    },
    questionIds: result.questionIds,
    answers: Object.fromEntries(result.questionIds.map((questionId) => [
      questionId,
      Object.fromEntries(TEAM_ROLES.map((role) => [
        role.id,
        draft.answers[questionId][role.id],
      ])),
    ])),
    matrix: result.matrix.map((row, index) => ({
      rank: index + 1,
      code: row.code,
      name: row.name,
      total: row.total,
      byQuestion: [...row.byQuestion],
    })),
  };
}

function roundedRect(context, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function wrapCanvasText(context, text, maxWidth) {
  const lines = [];
  let line = "";
  for (const character of text) {
    if (character === "\n") {
      lines.push(line);
      line = "";
      continue;
    }
    const test = line + character;
    if (line && context.measureText(test).width > maxWidth) {
      lines.push(line);
      line = character;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawWrappedText(context, text, x, y, maxWidth, lineHeight, maxLines = Infinity) {
  const lines = wrapCanvasText(context, text, maxWidth).slice(0, maxLines);
  lines.forEach((line, index) => context.fillText(line, x, y + index * lineHeight));
  return y + lines.length * lineHeight;
}

function drawRadar(context, result, centerX, centerY, radius) {
  const entries = DIMENSIONS.map((dimension) => result.byDimension[dimension.id]);
  const total = entries.length;
  const pointAt = (index, amount) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / total;
    return [
      centerX + Math.cos(angle) * radius * amount,
      centerY + Math.sin(angle) * radius * amount,
    ];
  };

  context.save();
  context.lineWidth = 1.5;
  for (let ring = 1; ring <= 5; ring += 1) {
    context.beginPath();
    entries.forEach((_, index) => {
      const [x, y] = pointAt(index, ring / 5);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.closePath();
    context.strokeStyle = ring === 5 ? "rgba(24,28,32,.28)" : "rgba(24,28,32,.12)";
    context.stroke();
  }

  entries.forEach((_, index) => {
    const [x, y] = pointAt(index, 1);
    context.beginPath();
    context.moveTo(centerX, centerY);
    context.lineTo(x, y);
    context.strokeStyle = "rgba(24,28,32,.12)";
    context.stroke();
  });

  context.beginPath();
  entries.forEach((entry, index) => {
    const [x, y] = pointAt(index, Math.max(0.04, entry.score / 100));
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
  context.fillStyle = "rgba(23,111,103,.2)";
  context.strokeStyle = "#176f67";
  context.lineWidth = 4;
  context.fill();
  context.stroke();

  entries.forEach((entry, index) => {
    const [dotX, dotY] = pointAt(index, Math.max(0.04, entry.score / 100));
    context.beginPath();
    context.arc(dotX, dotY, 5, 0, Math.PI * 2);
    context.fillStyle = DIMENSION_COLORS[entry.id] || "#176f67";
    context.fill();

    const [labelX, labelY] = pointAt(index, 1.28);
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / total;
    const cosine = Math.cos(angle);
    context.textAlign = cosine > 0.25 ? "left" : cosine < -0.25 ? "right" : "center";
    context.textBaseline = "middle";
    context.fillStyle = "#181c20";
    context.font = '700 20px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(entry.name, labelX, labelY - 10);
    context.fillStyle = DIMENSION_COLORS[entry.id] || "#176f67";
    context.font = '800 19px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(`${entry.score}`, labelX, labelY + 14);
  });
  context.restore();
}

export function renderResultCardCanvas(result, draft, now = new Date()) {
  if (typeof document === "undefined") {
    throw new Error("Canvas 导出只能在浏览器中运行");
  }
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 1500;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器不支持 Canvas");

  context.fillStyle = "#f4f0e7";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#d94e32";
  context.beginPath();
  context.arc(1120, 58, 220, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "rgba(23,111,103,.16)";
  context.beginPath();
  context.arc(55, 1440, 230, 0, Math.PI * 2);
  context.fill();

  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillStyle = "#ffffff";
  context.font = '800 24px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("团队角色实验室  TEAM ROLE LAB", 60, 68);
  context.fillStyle = "#181c20";
  context.font = '800 62px "Songti SC", "STSong", Georgia, serif';
  context.fillText("你的协作风格画像", 60, 145);
  context.fillStyle = "#5d646b";
  context.font = '400 23px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText(
    `${ITEMS.length} 道原创自述 · ${DIMENSIONS.length} 个连续维度 · 生成于 ${now.toISOString().slice(0, 10)}`,
    62,
    188,
  );

  roundedRect(context, 60, 235, 640, 800, 28);
  context.fillStyle = "#fffdf8";
  context.fill();
  context.strokeStyle = "rgba(24,28,32,.12)";
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = "#626970";
  context.font = '700 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("五个连续维度（按本次分数排列，非类型）", 92, 286);

  const sortedEntries = DIMENSIONS
    .map((dimension, canonicalIndex) => ({ ...result.byDimension[dimension.id], canonicalIndex }))
    .sort((left, right) => right.score - left.score || left.canonicalIndex - right.canonicalIndex);
  sortedEntries.forEach((entry, index) => {
    const y = 356 + index * 128;
    const color = DIMENSION_COLORS[entry.id] || "#176f67";
    context.fillStyle = "rgba(24,28,32,.5)";
    context.font = '800 17px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.textAlign = "left";
    context.fillText(String(index + 1).padStart(2, "0"), 92, y);
    context.beginPath();
    context.arc(132, y - 7, 7, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
    context.fillStyle = "#181c20";
    context.font = '800 30px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(entry.name, 152, y);
    context.fillStyle = color;
    context.font = '800 34px "Songti SC", "STSong", Georgia, serif';
    context.textAlign = "right";
    context.fillText(String(entry.score), 668, y);
    context.textAlign = "left";
    context.fillStyle = "#626970";
    context.font = '400 17px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(entry.focus, 152, y + 27);
    roundedRect(context, 92, y + 45, 560, 10, 5);
    context.fillStyle = "rgba(24,28,32,.1)";
    context.fill();
    roundedRect(context, 92, y + 45, Math.max(8, 560 * (entry.score / 100)), 10, 5);
    context.fillStyle = color;
    context.fill();
  });

  roundedRect(context, 720, 235, 420, 800, 28);
  context.fillStyle = "#fffdf8";
  context.fill();
  context.strokeStyle = "rgba(24,28,32,.12)";
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = "#626970";
  context.font = '700 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.textAlign = "left";
  context.fillText("五维倾向雷达", 752, 286);
  drawRadar(context, result, 930, 650, 138);

  roundedRect(context, 60, 1070, 1080, 330, 28);
  context.fillStyle = "#181c20";
  context.fill();
  context.fillStyle = "rgba(255,255,255,.62)";
  context.font = '700 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("如何读这份结果", 92, 1112);
  context.fillStyle = "#ffffff";
  context.font = '700 25px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText(SCORE_NOTE, 92, 1162);
  context.fillStyle = "rgba(255,255,255,.78)";
  context.font = '400 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  drawWrappedText(context, DISCLAIMER, 92, 1212, 1008, 33, 3);
  context.fillStyle = "rgba(255,255,255,.56)";
  context.font = '500 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("本卡片由浏览器本地生成 · 不上传 · 可在页面中重新计算", 92, 1360);

  context.fillStyle = "#626970";
  context.font = '500 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.textAlign = "left";
  context.fillText("仅作自我反思与协作对话，不用于招聘、绩效或人事决策。", 60, 1452);
  return canvas;
}

export function renderTeamRoleResultCardCanvas(result, draft, now = new Date()) {
  if (typeof document === "undefined") {
    throw new Error("Canvas 导出只能在浏览器中运行");
  }
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 1700;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器不支持 Canvas");
  context.fillStyle = "#f4f0e7";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#d94e32";
  context.beginPath();
  context.arc(1110, 54, 210, 0, Math.PI * 2);
  context.fill();

  context.textAlign = "left";
  context.fillStyle = "#ffffff";
  context.font = '800 24px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("团队角色实验室  TEAM ROLE LAB", 60, 68);
  context.fillStyle = "#181c20";
  context.font = '800 62px "Songti SC", "STSong", Georgia, serif';
  context.fillText("你的团队角色分数矩阵", 60, 148);
  context.fillStyle = "#5d646b";
  context.font = '400 23px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText(
    `类型：team-role · ${TEAM_ROLE_QUESTIONS.length} 道情境题 · 每题分配 10 分 · 生成于 ${now.toISOString().slice(0, 10)}`,
    62,
    192,
  );

  roundedRect(context, 60, 238, 1080, 780, 28);
  context.fillStyle = "#fffdf8";
  context.fill();
  context.strokeStyle = "rgba(24,28,32,.12)";
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = "#626970";
  context.font = '700 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText(`总分降序 · Q1–Q${TEAM_ROLE_QUESTIONS.length} 为各题分数`, 92, 286);
  context.textAlign = "right";
  context.fillText("总分", 430, 286);
  context.font = '700 15px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.textAlign = "center";
  for (let index = 0; index < TEAM_ROLE_QUESTIONS.length; index += 1) {
    context.fillText(`Q${index + 1}`, 480 + index * 44, 286);
  }
  context.textAlign = "left";
  result.matrix.forEach((row, index) => {
    const y = 376 + index * 77;
    if (index > 0) {
      context.strokeStyle = "rgba(24,28,32,.1)";
      context.beginPath();
      context.moveTo(92, y - 44);
      context.lineTo(1108, y - 44);
      context.stroke();
    }
    context.fillStyle = "#181c20";
    context.font = '800 24px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(`${index + 1}. ${row.code} ${row.name}`, 92, y);
    context.fillStyle = "#d94e32";
    context.font = '800 31px "Songti SC", "STSong", Georgia, serif';
    context.textAlign = "right";
    context.fillText(String(row.total), 430, y);
    context.fillStyle = "#181c20";
    context.font = '700 21px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.textAlign = "center";
    row.byQuestion.forEach((score, scoreIndex) => {
      context.fillText(String(score), 480 + scoreIndex * 44, y);
    });
    context.textAlign = "left";
  });

  roundedRect(context, 60, 1058, 1080, 470, 28);
  context.fillStyle = "#181c20";
  context.fill();
  context.fillStyle = "rgba(255,255,255,.62)";
  context.font = '700 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("如何读这份结果", 92, 1106);
  context.fillStyle = "#ffffff";
  context.font = '700 25px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("角色分数是本次相对投入，不是能力、身份或诊断结论。", 92, 1158);
  context.fillStyle = "rgba(255,255,255,.78)";
  context.font = '400 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  let y = 1210;
  result.matrix.slice(0, 3).forEach((row) => {
    context.fillStyle = "#ffffff";
    context.font = '700 21px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(`${row.code} ${row.name} · ${row.total} 分`, 92, y);
    context.fillStyle = "rgba(255,255,255,.76)";
    context.font = '400 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    y = drawWrappedText(context, row.contribution, 92, y + 28, 1000, 26, 2) + 14;
  });
  context.fillStyle = "rgba(255,255,255,.68)";
  context.font = '400 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  drawWrappedText(context, TEAM_ROLE_DISCLAIMER, 92, 1450, 1000, 29, 2);

  context.fillStyle = "#626970";
  context.font = '500 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("本卡片由浏览器本地生成 · 不上传 · 仅作自我反思与协作对话", 60, 1625);
  return canvas;
}

export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("无法生成 PNG 文件"));
    }, "image/png");
  });
}

export function triggerDownload(blob, filename, documentRef = document) {
  const url = URL.createObjectURL(blob);
  const link = documentRef.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  documentRef.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

