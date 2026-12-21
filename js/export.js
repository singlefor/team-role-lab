// 本地结果导出：只构造内存数据与 Canvas 图像，不发起任何网络请求。
import { ITEMS, LIKERT_LABELS } from "./roles.js";

export const DISCLAIMER = "受 Belbin 团队角色理论启发，非官方测评，未经心理测量学验证，仅供团队协作反思，不用于招聘、绩效或人事决策。";
export const SCORE_NOTE = "分数仅供参考，侧重偏好而非能力。";
export const APP_URL = "https://singlefor.github.io/team-role-lab/";

const ROLE_COLORS = {
  PL: "#f15b3b",
  RI: "#1f8f82",
  CO: "#dc9b24",
  SH: "#d84763",
  ME: "#4366b8",
  TW: "#5b8d45",
  IMP: "#6d59b2",
  CF: "#b65d8d",
  SP: "#3c7e9e",
};

function pad(value) {
  return String(value).padStart(2, "0");
}

export function resultFileStem(now = new Date()) {
  return `team-role-lab-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export function buildExportPayload(result, draft, now = new Date()) {
  return {
    schema: "team-role-lab-result/v1",
    app: {
      name: "团队角色实验室 Team Role Lab",
      version: "1.0.0",
      url: APP_URL,
    },
    generatedAt: now.toISOString(),
    startedAt: draft.startedAt,
    completedAt: draft.completedAt,
    method: {
      itemCount: ITEMS.length,
      scale: LIKERT_LABELS,
      scoreRange: "0-100",
      reverseScoring: "reverse = 6 - raw",
      scoreNote: SCORE_NOTE,
      disclaimer: DISCLAIMER,
    },
    answers: Object.fromEntries(ITEMS.map((item) => [item.id, draft.answers[item.id]])),
    scores: result.ranked.map((entry, index) => ({
      rank: index + 1,
      id: entry.id,
      code: entry.code,
      name: entry.name,
      focus: entry.focus,
      score: entry.score,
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

function drawRadar(context, ranked, centerX, centerY, radius) {
  const total = ranked.length;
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
    ranked.forEach((_, index) => {
      const [x, y] = pointAt(index, ring / 5);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.closePath();
    context.strokeStyle = ring === 5 ? "rgba(24,28,32,.28)" : "rgba(24,28,32,.12)";
    context.stroke();
  }

  ranked.forEach((_, index) => {
    const [x, y] = pointAt(index, 1);
    context.beginPath();
    context.moveTo(centerX, centerY);
    context.lineTo(x, y);
    context.strokeStyle = "rgba(24,28,32,.12)";
    context.stroke();
  });

  context.beginPath();
  ranked.forEach((entry, index) => {
    const [x, y] = pointAt(index, Math.max(0.04, entry.score / 100));
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
  context.fillStyle = "rgba(241,91,59,.2)";
  context.strokeStyle = "#f15b3b";
  context.lineWidth = 4;
  context.fill();
  context.stroke();

  ranked.forEach((entry, index) => {
    const [dotX, dotY] = pointAt(index, Math.max(0.04, entry.score / 100));
    context.beginPath();
    context.arc(dotX, dotY, 5, 0, Math.PI * 2);
    context.fillStyle = ROLE_COLORS[entry.id] || "#f15b3b";
    context.fill();

    const [labelX, labelY] = pointAt(index, 1.23);
    context.fillStyle = "#181c20";
    context.font = '700 22px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(entry.code, labelX, labelY - 8);
    context.fillStyle = "#62686f";
    context.font = '500 17px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(`${entry.score}`, labelX, labelY + 15);
  });
  context.restore();
}

export function renderResultCardCanvas(result, draft, now = new Date()) {
  if (typeof document === "undefined") {
    throw new Error("Canvas 导出只能在浏览器中运行");
  }
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 1600;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器不支持 Canvas");

  context.fillStyle = "#f4f0e7";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#e45b3d";
  context.beginPath();
  context.arc(1110, 70, 260, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "rgba(31,143,130,.16)";
  context.beginPath();
  context.arc(70, 1510, 250, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#181c20";
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.font = '700 25px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("团队角色实验室  TEAM ROLE LAB", 60, 72);
  context.font = '800 66px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("我的协作偏好切片", 60, 155);
  context.fillStyle = "#5d646b";
  context.font = '400 25px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText(
    `45 道原创陈述 · 九种团队角色 · 生成于 ${now.toISOString().slice(0, 10)}`,
    62,
    197,
  );

  result.ranked.slice(0, 3).forEach((entry, index) => {
    const x = 60 + index * 370;
    const y = 245;
    roundedRect(context, x, y, 340, 315, 24);
    context.fillStyle = "#fffdf8";
    context.fill();
    context.strokeStyle = "rgba(24,28,32,.12)";
    context.lineWidth = 2;
    context.stroke();

    roundedRect(context, x + 22, y + 22, 56, 34, 17);
    context.fillStyle = ROLE_COLORS[entry.id] || "#f15b3b";
    context.fill();
    context.fillStyle = "#ffffff";
    context.font = '700 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.textAlign = "center";
    context.fillText(entry.code, x + 50, y + 45);

    context.textAlign = "left";
    context.fillStyle = "#181c20";
    context.font = '800 36px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(entry.name, x + 22, y + 102);
    context.fillStyle = ROLE_COLORS[entry.id] || "#f15b3b";
    context.font = '800 48px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(`${entry.score}`, x + 22, y + 160);
    context.fillStyle = "#697078";
    context.font = '500 20px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText("/ 100", x + 96, y + 158);
    context.fillStyle = "#4f565d";
    context.font = '400 21px "PingFang SC", "Microsoft YaHei", sans-serif';
    drawWrappedText(context, entry.role.contribution, x + 22, y + 205, 286, 30, 4);
  });

  roundedRect(context, 60, 620, 620, 610, 28);
  context.fillStyle = "#fffdf8";
  context.fill();
  context.strokeStyle = "rgba(24,28,32,.12)";
  context.stroke();
  context.fillStyle = "#181c20";
  context.font = '800 34px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.textAlign = "left";
  context.fillText("九角色雷达图", 92, 678);
  drawRadar(context, result.ranked, 370, 925, 190);

  roundedRect(context, 720, 620, 420, 720, 28);
  context.fillStyle = "#fffdf8";
  context.fill();
  context.strokeStyle = "rgba(24,28,32,.12)";
  context.stroke();
  context.fillStyle = "#181c20";
  context.font = '800 34px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("全量分数", 752, 678);
  result.ranked.forEach((entry, index) => {
    const y = 746 + index * 61;
    context.fillStyle = "#7a8087";
    context.font = '600 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(String(index + 1).padStart(2, "0"), 752, y);
    context.fillStyle = ROLE_COLORS[entry.id] || "#f15b3b";
    context.beginPath();
    context.arc(798, y - 7, 6, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#181c20";
    context.font = '600 23px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.fillText(`${entry.code} ${entry.name}`, 816, y);
    context.fillStyle = "#181c20";
    context.font = '800 25px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.textAlign = "right";
    context.fillText(String(entry.score), 1106, y);
    context.textAlign = "left";
    if (index < 8) {
      context.fillStyle = "rgba(24,28,32,.08)";
      context.fillRect(752, y + 18, 354, 1);
    }
  });

  context.fillStyle = "#181c20";
  context.font = '700 25px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText(SCORE_NOTE, 60, 1312);
  context.fillStyle = "#5d646b";
  context.font = '400 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  drawWrappedText(context, DISCLAIMER, 60, 1364, 1080, 35, 3);
  context.fillStyle = "#7a8087";
  context.font = '500 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("本地生成 · 不上传 · 可在浏览器中重新计算", 60, 1528);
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

