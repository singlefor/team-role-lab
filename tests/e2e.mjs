#!/usr/bin/env node
// 零依赖 Chrome CDP 端到端验证：本地静态站点或线上 E2E_URL，执行同一套 v2 真实交互。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";
import { DIMENSIONS, ITEMS } from "../js/dimensions.js";
import { scoreAssessment, validateAnswers } from "../js/scoring.js";
import {
  TEAM_ROLE_QUESTIONS,
  TEAM_ROLES,
} from "../js/team-role.js";
import { scoreTeamRole } from "../js/team-role-scoring.js";

const root = resolve(process.cwd());
const STORAGE_KEY = "team-role-lab:v2";
const LEGACY_KEY = "team-role-lab:v1";
const TEAM_ROLE_STORAGE_KEY = "team-role-lab:v4:team-role";
const TEAM_ROLE_LEGACY_KEY = "team-role-lab:v3:team-role";
const ANSWER_PLAN = [
  2, 1, 5, 5, 4,
  4, 5, 4, 5, 4,
  5, 3, 5, 5, 4,
  3, 4, 4, 3, 4,
  2, 2, 2, 1, 2,
  2, 1, 2, 2, 1,
];
assert.equal(ANSWER_PLAN.length, ITEMS.length, "答案计划长度必须等于题库题数");

const chromeCandidates = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);
const chromePath = chromeCandidates.find((candidate) => existsSync(candidate));
if (!chromePath) {
  console.error("未找到 Chrome；设置 CHROME_PATH 后重试。");
  process.exit(2);
}

const mime = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
};

const externalUrl = process.env.E2E_URL
  ? (() => {
      const candidate = new URL(process.env.E2E_URL);
      if (!["http:", "https:"].includes(candidate.protocol)) {
        throw new Error("E2E_URL 只允许 http/https 地址");
      }
      candidate.hash = "";
      candidate.search = "";
      return candidate.href.replace(/\/?$/, "/");
    })()
  : null;

const server = createServer((request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
    const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const absolutePath = resolve(root, normalize(relativePath));
    if (absolutePath !== root && !absolutePath.startsWith(`${root}${sep}`)) {
      response.writeHead(403).end("forbidden");
      return;
    }
    if (!existsSync(absolutePath)) {
      response.writeHead(404).end("not found");
      return;
    }
    const body = readFileSync(absolutePath);
    response.writeHead(200, {
      "Content-Type": mime[extname(absolutePath)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    response.end(body);
  } catch {
    response.writeHead(500).end("server error");
  }
});

let origin;
let baseUrl;
if (externalUrl) {
  origin = new URL(externalUrl).origin;
  baseUrl = externalUrl;
} else {
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const port = server.address().port;
  origin = `http://127.0.0.1:${port}`;
  baseUrl = `${origin}/`;
}

const profileDir = mkdtempSync(join(tmpdir(), "team-role-lab-chrome-"));
const outputDir = mkdtempSync(join(tmpdir(), "team-role-lab-e2e-"));
const downloadDir = join(outputDir, "downloads");
mkdirSync(downloadDir, { recursive: true });
const chrome = spawn(chromePath, [
  "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-sync",
  "--disable-extensions",
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-features=OptimizationHints,MediaRouter,Translate",
  "--remote-debugging-port=0",
  `--user-data-dir=${profileDir}`,
  "--window-size=1440,1100",
  "about:blank",
], { stdio: "ignore" });

function sleep(milliseconds) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, milliseconds));
}

async function waitForFile(path, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(path)) return readFileSync(path, "utf8");
    await sleep(80);
  }
  throw new Error(`等待文件超时：${path}`);
}

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
        else pending.resolve(message.result ?? {});
        return;
      }
      for (const listener of this.listeners.get(message.method) ?? []) {
        listener(message.params ?? {});
      }
    });
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) ?? [];
    listeners.push(listener);
    this.listeners.set(method, listeners);
    return () => {
      this.listeners.set(method, (this.listeners.get(method) ?? []).filter((item) => item !== listener));
    };
  }

  send(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolveSend, rejectSend) => {
      this.pending.set(id, { method, resolve: resolveSend, reject: rejectSend });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
}

let chromeExit;
const cleanup = () => {
  try {
    if (server.listening) server.close();
  } catch {}
  try {
    chrome.kill("SIGTERM");
  } catch {}
  try {
    rmSync(profileDir, { recursive: true, force: true });
  } catch {}
};
process.on("exit", cleanup);

const VIEWPORT_TOLERANCE = 1;
const SAFE_GUTTER = 20;
const GUTTER_SYMMETRY_TOLERANCE = 2;
const EDGE_TOLERANCE = 0.5;
const MEASURE_EXPRESSION = `(() => {
  const doc = document.documentElement;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const round = (value) => Math.round(value * 100) / 100;
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: round(r.left), top: round(r.top), right: round(r.right), bottom: round(r.bottom), width: round(r.width), height: round(r.height) };
  };
  const inside = (r) => Boolean(r) && r.left >= -1 && r.top >= -1 && r.right <= vw + 1 && r.bottom <= vh + 1 && r.width > 0 && r.height > 0;
  const hit = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (r.width <= 0 || r.height <= 0 || x < 0 || y < 0 || x > vw || y > vh) return false;
    const target = document.elementFromPoint(x, y);
    return Boolean(target && (target === el || el.contains(target) || target.contains(el)));
  };
  const legend = document.getElementById('question-legend');
  const panel = document.querySelector('.question-panel');
  const aside = document.querySelector('.assessment-aside');
  const feedback = document.getElementById('advance-feedback');
  const controls = {
    legend,
    scaleHint: document.querySelector('.scale-hint'),
    view: document.querySelector('.assessment-view'),
    brand: document.querySelector('.brand'),
    siteNav: document.querySelector('.site-nav'),
    panel,
    aside,
    positionLabel: document.getElementById('question-position'),
    contextChip: document.getElementById('context-chip'),
    progress: document.getElementById('assessment-progress'),
    prev: document.getElementById('prev-question'),
    next: document.getElementById('next-question'),
    submit: document.getElementById('submit-assessment-primary'),
    returnIntro: document.getElementById('return-intro'),
    autosave: document.getElementById('autosave-status'),
    firstNav: document.querySelector('#question-nav .question-dot'),
    lastNav: document.querySelector('#question-nav button[data-index="29"]'),
    feedback: feedback && !feedback.hidden ? feedback : null,
  };
  const optionEls = [...document.querySelectorAll('#answer-options .likert-option')];
  const navDots = [...document.querySelectorAll('#question-nav .question-dot')];
  const viewRect = rectOf(controls.view);
  const gutter = viewRect ? {
    left: round(viewRect.left),
    right: round(vw - viewRect.right),
    symmetricDiff: round(Math.abs(viewRect.left - (vw - viewRect.right))),
  } : null;
  const rects = {};
  const insideMap = {};
  for (const [key, el] of Object.entries(controls)) {
    rects[key] = rectOf(el);
    insideMap[key] = el ? inside(rects[key]) : null;
  }
  const overflow = (el) => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      x: cs.overflowX,
      y: cs.overflowY,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    };
  };
  return {
    viewport: { width: vw, height: vh },
    page: {
      scrollHeight: doc.scrollHeight,
      innerHeight: vh,
      scrollWidth: doc.scrollWidth,
      innerWidth: vw,
      bodyScrollHeight: document.body.scrollHeight,
      scrollY: window.scrollY,
    },
    position: document.getElementById('question-position')?.textContent ?? '',
    gutter,
    legendText: legend?.textContent ?? '',
    legendMetrics: legend ? {
      scrollHeight: legend.scrollHeight,
      clientHeight: legend.clientHeight,
      overflowX: getComputedStyle(legend).overflowX,
      overflowY: getComputedStyle(legend).overflowY,
      maxHeight: getComputedStyle(legend).maxHeight,
      webkitLineClamp: getComputedStyle(legend).webkitLineClamp,
    } : null,
    rects,
    inside: insideMap,
    hit: {
      legend: hit(legend),
      prev: hit(controls.prev),
      next: hit(controls.next),
      submit: hit(controls.submit),
      returnIntro: hit(controls.returnIntro),
      firstNav: hit(controls.firstNav),
      lastNav: hit(controls.lastNav),
    },
    options: optionEls.map((el) => {
      const rect = rectOf(el);
      return { rect, inside: inside(rect), hit: hit(el) };
    }),
    navDots: {
      count: navDots.length,
      minHeight: round(Math.min(...navDots.map((el) => el.getBoundingClientRect().height))),
      allInsideWidth: navDots.every((el) => {
        const r = el.getBoundingClientRect();
        return r.left >= ${SAFE_GUTTER} - ${EDGE_TOLERANCE} && r.right <= vw - ${SAFE_GUTTER} + ${EDGE_TOLERANCE} && r.width > 0;
      }),
    },
    buttonHeights: Object.fromEntries(
      ['prev', 'next', 'submit', 'returnIntro'].map((key) => [key, rects[key]?.height ?? 0]),
    ),
    prevDisabled: document.getElementById('prev-question')?.disabled ?? null,
    feedbackVisible: Boolean(feedback && !feedback.hidden),
    feedbackText: feedback?.textContent ?? '',
    submitReady: document.getElementById('submit-assessment-primary')?.classList.contains('submit-ready') ?? false,
    overflow: {
      html: overflow(doc),
      body: overflow(document.body),
      panel: overflow(panel),
      aside: overflow(aside),
    },
  };
})()`;

const FOCUS_RING_EXPRESSION = `(() => {
  const active = document.activeElement;
  if (!active || active.getAttribute('type') !== 'radio' || !active.closest('#answer-options')) return null;
  const label = active.closest('.likert-option');
  const panel = document.querySelector('.question-panel');
  if (!label || !panel) return null;
  const labelRect = label.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  const styles = getComputedStyle(label);
  const outlineWidth = parseFloat(styles.outlineWidth) || 0;
  const outlineOffset = parseFloat(styles.outlineOffset) || 0;
  const spread = outlineWidth + outlineOffset;
  const round = (value) => Math.round(value * 100) / 100;
  return {
    focusVisible: active.matches(':focus-visible'),
    labelFocusVisible: label.matches(':has(input:focus-visible)'),
    outlineWidth,
    outlineOffset,
    left: round(labelRect.left - spread),
    right: round(labelRect.right + spread),
    top: round(labelRect.top - spread),
    bottom: round(labelRect.bottom + spread),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    withinPanel: labelRect.left - spread >= panelRect.left - 0.5
      && labelRect.right + spread <= panelRect.right + 0.5
      && labelRect.top - spread >= panelRect.top - 0.5
      && labelRect.bottom + spread <= panelRect.bottom + 0.5,
  };
})()`;

function layoutProblems(state, label, { expectPrompt = false } = {}) {
  const problems = [];
  const add = (message) => problems.push(`${label}：${message}`);
  if (state.page.scrollHeight > state.page.innerHeight + VIEWPORT_TOLERANCE) {
    add(`页面纵向溢出 scrollHeight=${state.page.scrollHeight} > innerHeight=${state.page.innerHeight}`);
  }
  if (state.page.scrollWidth > state.page.innerWidth + VIEWPORT_TOLERANCE) {
    add(`页面横向溢出 scrollWidth=${state.page.scrollWidth} > innerWidth=${state.page.innerWidth}`);
  }
  for (const target of ["html", "body", "panel", "aside"]) {
    const overflow = state.overflow[target];
    if (!overflow) {
      add(`${target} 缺失`);
      continue;
    }
    if (["hidden", "clip"].includes(overflow.x) || ["hidden", "clip"].includes(overflow.y)) {
      add(`${target} 使用裁切溢出 overflow=${overflow.x}/${overflow.y}`);
    }
  }
  for (const target of ["panel", "aside"]) {
    const overflow = state.overflow[target];
    if (overflow && overflow.scrollHeight > overflow.clientHeight + VIEWPORT_TOLERANCE) {
      add(`${target} 内部纵向溢出 ${overflow.scrollHeight} > ${overflow.clientHeight}`);
    }
    if (overflow && overflow.scrollWidth > overflow.clientWidth + VIEWPORT_TOLERANCE) {
      add(`${target} 内部横向溢出 ${overflow.scrollWidth} > ${overflow.clientWidth}`);
    }
  }
  const keys = [
    "view", "legend", "scaleHint", "panel", "aside", "positionLabel", "contextChip", "progress",
    "prev", "next", "submit", "returnIntro", "autosave", "brand", "siteNav", "firstNav", "lastNav",
  ];
  if (expectPrompt) keys.push("feedback");
  for (const key of keys) {
    if (state.inside[key] !== true) {
      add(`${key} 不在视口内 ${JSON.stringify(state.rects[key])}`);
    }
  }
  if (!state.gutter) {
    add("缺少 .assessment-view 容器几何");
  } else {
    if (state.gutter.left + EDGE_TOLERANCE < SAFE_GUTTER) {
      add(`容器左侧安全留白不足 left=${state.gutter.left} < ${SAFE_GUTTER}`);
    }
    if (state.gutter.right + EDGE_TOLERANCE < SAFE_GUTTER) {
      add(`容器右侧安全留白不足 right=${state.gutter.right} < ${SAFE_GUTTER}`);
    }
    if (state.gutter.symmetricDiff > GUTTER_SYMMETRY_TOLERANCE + 0.01) {
      add(`容器左右留白不对称 diff=${state.gutter.symmetricDiff} > ${GUTTER_SYMMETRY_TOLERANCE}`);
    }
  }
  const safeKeys = [
    "brand", "siteNav", "aside", "panel", "legend", "scaleHint", "positionLabel", "contextChip",
    "progress", "prev", "next", "submit", "returnIntro", "autosave", "firstNav", "lastNav",
  ];
  if (expectPrompt) safeKeys.push("feedback");
  for (const key of safeKeys) {
    const rect = state.rects[key];
    if (!rect) continue;
    const leftGap = rect.left;
    const rightGap = state.viewport.width - rect.right;
    if (leftGap + EDGE_TOLERANCE < SAFE_GUTTER) {
      add(`${key} 左侧贴边/安全留白不足 left=${leftGap} < ${SAFE_GUTTER}`);
    }
    if (rightGap + EDGE_TOLERANCE < SAFE_GUTTER) {
      add(`${key} 右侧贴边/安全留白不足 rightGap=${Math.round(rightGap * 100) / 100} < ${SAFE_GUTTER}`);
    }
  }
  if (
    state.legendMetrics
    && (
      ["hidden", "clip"].includes(state.legendMetrics.overflowX)
      || ["hidden", "clip"].includes(state.legendMetrics.overflowY)
      || state.legendMetrics.maxHeight !== "none"
      || (state.legendMetrics.webkitLineClamp && state.legendMetrics.webkitLineClamp !== "none")
    )
  ) {
    add(`题干存在裁切样式 ${JSON.stringify(state.legendMetrics)}`);
  }
  if (state.rects.legend && state.rects.scaleHint && state.rects.legend.bottom > state.rects.scaleHint.top + 2) {
    add(`题干与提示重叠 legend.bottom=${state.rects.legend.bottom} scaleHint.top=${state.rects.scaleHint.top}`);
  }
  if (!state.hit.legend) add("题干中心被遮挡");
  if (state.options.length !== 5) add(`选项数 ${state.options.length} 不等于 5`);
  state.options.forEach((option, index) => {
    if (!option.inside) add(`选项 ${index + 1} 不在视口内 ${JSON.stringify(option.rect)}`);
    if (option.rect.height < 44) add(`选项 ${index + 1} 高度 ${option.rect.height} < 44`);
    if (!option.hit) add(`选项 ${index + 1} 被遮挡或不可点`);
    if (option.rect.left + EDGE_TOLERANCE < SAFE_GUTTER) {
      add(`选项 ${index + 1} 左侧安全留白不足 left=${option.rect.left}`);
    }
    if (state.viewport.width - option.rect.right + EDGE_TOLERANCE < SAFE_GUTTER) {
      add(`选项 ${index + 1} 右侧安全留白不足 rightGap=${Math.round((state.viewport.width - option.rect.right) * 100) / 100}`);
    }
  });
  for (const key of ["next", "submit", "returnIntro"]) {
    if (state.buttonHeights[key] < 44) add(`${key} 高度 ${state.buttonHeights[key]} < 44`);
    if (!state.hit[key]) add(`${key} 被遮挡或不可点`);
  }
  if (!state.prevDisabled) {
    if (state.buttonHeights.prev < 44) add(`prev 高度 ${state.buttonHeights.prev} < 44`);
    if (!state.hit.prev) add("prev 被遮挡或不可点");
  }
  if (state.navDots.count !== ITEMS.length || state.navDots.minHeight < 44 || !state.navDots.allInsideWidth) {
    add(`题号导航异常 ${JSON.stringify(state.navDots)}`);
  }
  if (!state.hit.firstNav) add("题号导航首项被遮挡或不可点");
  return problems;
}

let report;
try {
  const activePort = await waitForFile(join(profileDir, "DevToolsActivePort"));
  const debuggingPort = activePort.trim().split(/\r?\n/)[0];
  let pageTarget;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const targets = await fetch(`http://127.0.0.1:${debuggingPort}/json/list`).then((response) => response.json());
      pageTarget = targets.find((target) => target.type === "page");
      if (pageTarget) break;
    } catch {}
    await sleep(100);
  }
  assert.ok(pageTarget, "未找到 Chrome 页面目标");

  const socket = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    socket.addEventListener("open", resolveOpen, { once: true });
    socket.addEventListener("error", rejectOpen, { once: true });
  });
  const cdp = new CdpClient(socket);
  const requests = [];
  const runtimeErrors = [];
  const logErrors = [];
  cdp.on("Network.requestWillBeSent", ({ request }) => {
    if (request?.url) requests.push(request.url);
  });
  cdp.on("Runtime.exceptionThrown", ({ exceptionDetails }) => {
    runtimeErrors.push(exceptionDetails?.text || "runtime exception");
  });
  cdp.on("Log.entryAdded", ({ entry }) => {
    if (entry?.level === "error") logErrors.push(entry.text || "log error");
  });

  for (const domain of ["Page", "Runtime", "Network", "Log"]) {
    await cdp.send(`${domain}.enable`);
  }
  await cdp.send("Page.bringToFront");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  try {
    await cdp.send("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: downloadDir,
      eventsEnabled: true,
    });
  } catch {
    await cdp.send("Page.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: downloadDir,
    });
  }

  const evaluate = async (expression) => {
    const result = await cdp.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result?.value;
  };

  const waitUntil = async (expression, timeoutMs = 12000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(50);
    }
    throw new Error(`等待页面条件超时：${expression}`);
  };

  const reload = async () => {
    const loaded = new Promise((resolveLoaded) => {
      const off = cdp.on("Page.loadEventFired", () => {
        off();
        resolveLoaded();
      });
    });
    await cdp.send("Page.reload", { ignoreCache: true });
    await loaded;
    await waitUntil("document.readyState === 'complete'");
    await cdp.send("Page.bringToFront");
  };

  const screenshots = [];
  const evidenceDir = process.env.E2E_SCREENSHOT_DIR ? resolve(process.cwd(), process.env.E2E_SCREENSHOT_DIR) : null;
  const screenshot = async (filename) => {
    await sleep(420);
    const result = await cdp.send("Page.captureScreenshot", { format: "png" });
    const bytes = Buffer.from(result.data, "base64");
    const path = join(outputDir, filename);
    writeFileSync(path, bytes);
    if (evidenceDir) {
      mkdirSync(evidenceDir, { recursive: true });
      writeFileSync(join(evidenceDir, filename), bytes);
    }
    screenshots.push(path);
    return path;
  };

  const mouseClickAt = async (x, y) => {
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" });
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1,
    });
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1,
    });
  };

  const clickSelectorByMouse = async (selector) => {
    const info = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const target = document.elementFromPoint(x, y);
      return {
        x, y, width: rect.width, height: rect.height,
        hit: Boolean(target && (target === el || el.contains(target) || target.contains(el))),
      };
    })()`);
    assert.ok(info, `找不到可点击元素：${selector}`);
    assert.ok(info.hit, `元素被遮挡或不可点击：${selector}`);
    await mouseClickAt(info.x, info.y);
    return info;
  };

  const clickOptionByMouse = async (value) => {
    const info = await evaluate(`(() => {
      const label = document.querySelectorAll('#answer-options .likert-option')[${value - 1}];
      if (!label) return null;
      label.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const rect = label.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const target = document.elementFromPoint(x, y);
      return {
        x, y, width: rect.width, height: rect.height,
        hit: Boolean(target && (target === label || label.contains(target))),
      };
    })()`);
    assert.ok(info, `找不到选项 ${value}`);
    assert.ok(info.hit, `选项 ${value} 不可点击`);
    assert.ok(info.height >= 44, `选项 ${value} 高度不足 44px：${info.height}`);
    await mouseClickAt(info.x, info.y);
  };

  const installAdvanceProbe = async (toPosition, midDelayMs = 120) => {
    await evaluate(`(() => {
      window.__advanceProbe = { changeAt: null, advancedAt: null, midFeedback: null };
      const options = document.getElementById('answer-options');
      options.addEventListener('change', () => {
        if (window.__advanceProbe.changeAt !== null) return;
        window.__advanceProbe.changeAt = performance.now();
        ${midDelayMs > 0 ? `setTimeout(() => {
          if (window.__advanceProbe.changeAt === null) return;
          window.__advanceProbe.midFeedback = {
            afterMs: Math.round(performance.now() - window.__advanceProbe.changeAt),
            position: document.getElementById('question-position').textContent,
            feedbackVisible: !document.getElementById('advance-feedback').hidden,
            feedbackText: document.getElementById('advance-feedback').textContent,
          };
        }, ${midDelayMs});` : ""}
      }, { capture: true });
      const pos = document.getElementById('question-position');
      const expected = '第 ${toPosition} / ${ITEMS.length} 题';
      const observer = new MutationObserver(() => {
        if (pos.textContent === expected && window.__advanceProbe.changeAt !== null && window.__advanceProbe.advancedAt === null) {
          window.__advanceProbe.advancedAt = performance.now();
          observer.disconnect();
        }
      });
      observer.observe(pos, { childList: true, characterData: true, subtree: true });
    })()`);
  };

  const readProbe = () => evaluate(`(() => {
    const probe = window.__advanceProbe;
    return {
      changeAt: probe?.changeAt ?? null,
      advancedAt: probe?.advancedAt ?? null,
      delayMs: probe?.changeAt !== null && probe?.advancedAt !== null ? Math.round((probe.advancedAt - probe.changeAt) * 10) / 10 : null,
      midFeedback: probe?.midFeedback ?? null,
    };
  })()`);

  const resetScroll = () => evaluate("window.scrollTo({ top: 0, left: 0, behavior: 'instant' })");
  const scrollBelowHeader = (selector) => evaluate(`(() => {
    const target = document.querySelector(${JSON.stringify(selector)});
    const header = document.querySelector('.site-header');
    if (!target || !header) return;
    const top = target.getBoundingClientRect().top + window.scrollY - header.getBoundingClientRect().height - 12;
    window.scrollTo({ top: Math.max(0, top), left: 0, behavior: 'instant' });
  })()`);

  const primeKeyboardModality = async () => {
    await evaluate("document.activeElement?.blur?.()");
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyDown", key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16,
    });
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyUp", key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16,
    });
  };

  const assertOptionFocusRing = async (label, optionIndex) => {
    await evaluate(`document.querySelectorAll('#answer-options input[name=answer]')[${optionIndex}].focus({ preventScroll: true })`);
    const ring = await evaluate(FOCUS_RING_EXPRESSION);
    const problems = [];
    if (!ring) {
      const diagnostic = await evaluate(`(() => {
        const el = document.activeElement;
        const radios = [...document.querySelectorAll('#answer-options input[name=answer]')];
        return {
          activeTag: el?.tagName ?? null,
          activeId: el?.id ?? '',
          activeType: el?.getAttribute?.('type') ?? '',
          inAnswerOptions: Boolean(el?.closest?.('#answer-options')),
          radioCount: radios.length,
          radioZeroConnected: radios[${optionIndex}]?.isConnected ?? null,
          radioZeroDisabled: radios[${optionIndex}]?.disabled ?? null,
          radioZeroTabIndex: radios[${optionIndex}]?.tabIndex ?? null,
          position: document.getElementById('question-position')?.textContent ?? '',
          feedbackHidden: document.getElementById('advance-feedback')?.hidden ?? null,
          position2: el?.closest?.('#answer-options') ? 'inside' : 'outside',
        };
      })()`);
      problems.push(`未检测到选项焦点环 ${JSON.stringify(diagnostic)}`);
    } else {
      if (!ring.focusVisible || !ring.labelFocusVisible) {
        problems.push(`焦点环未处于 focus-visible 状态 ${JSON.stringify({ focusVisible: ring.focusVisible, labelFocusVisible: ring.labelFocusVisible })}`);
      }
      if (!(ring.outlineWidth > 0)) problems.push(`outlineWidth=${ring.outlineWidth} 未显示`);
      if (ring.left + EDGE_TOLERANCE < SAFE_GUTTER) {
        problems.push(`焦点环左侧安全留白不足 left=${ring.left} < ${SAFE_GUTTER}`);
      }
      if (ring.viewport.width - ring.right + EDGE_TOLERANCE < SAFE_GUTTER) {
        problems.push(`焦点环右侧安全留白不足 rightGap=${Math.round((ring.viewport.width - ring.right) * 100) / 100} < ${SAFE_GUTTER}`);
      }
      if (ring.top < -EDGE_TOLERANCE || ring.bottom > ring.viewport.height + EDGE_TOLERANCE) {
        problems.push(`焦点环纵向被视口裁切 top=${ring.top} bottom=${ring.bottom} vh=${ring.viewport.height}`);
      }
      if (!ring.withinPanel) {
        problems.push(`焦点环超出主卡片 ${JSON.stringify(ring)}`);
      }
    }
    assert.deepEqual(problems, [], `${label} 选项 ${optionIndex + 1} 焦点环安全区失败：\n${problems.join("\n")}`);
    return ring;
  };

  const startedAt = Date.now();
  await cdp.send("Page.navigate", { url: baseUrl });
  await waitUntil("document.readyState === 'complete' && document.querySelectorAll('#dimensions-grid .dimension-card').length === 5", 20000);
  await sleep(460);

  const introSnapshot = await evaluate(`({
    title: document.title,
    lang: document.documentElement.lang,
    h1: document.getElementById('intro-title')?.innerText.replace(/\\s+/g, ' ').trim(),
    dimensions: [...document.querySelectorAll('#dimensions-grid .dimension-card h3')].map((node) => node.textContent),
    boundary: document.querySelector('.boundary-banner')?.innerText ?? '',
    privacy: document.getElementById('privacy')?.innerText ?? '',
    primary: document.getElementById('primary-action')?.textContent,
    bodyText: document.body.innerText,
    resources: performance.getEntriesByType('resource').map((entry) => entry.name),
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
  })`);
  assert.match(introSnapshot.title, /团队角色实验室/);
  assert.equal(introSnapshot.lang, "zh-CN");
  assert.equal(introSnapshot.h1, "不急着贴标签， 先看清协作习惯。");
  assert.deepEqual(introSnapshot.dimensions, DIMENSIONS.map((dimension) => dimension.name));
  assert.match(introSnapshot.boundary, /非官方测评/);
  assert.match(introSnapshot.boundary, /未经本土心理测量学验证/);
  assert.match(introSnapshot.boundary, /不用于招聘、绩效或人事决策/);
  assert.match(introSnapshot.privacy, /运行时网络请求/);
  assert.equal(introSnapshot.primary, "开始测评");
  assert.doesNotMatch(introSnapshot.bodyText, /智多星|Belbin|实干家|外交家|协调员|推进者|监督员|凝聚者|完美主义者|专业师/);
  assert.equal(introSnapshot.horizontalOverflow, false);
  assert.ok(introSnapshot.resources.every((url) => new URL(url).origin === origin));
  await screenshot("intro-desktop.png");

  await clickSelectorByMouse("#primary-action");
  await waitUntil("!document.getElementById('view-assessment').hidden && document.querySelectorAll('#question-nav button').length === 30");
  await sleep(460);
  assert.equal(await evaluate("document.getElementById('answer-fieldset').tagName"), "FIELDSET");
  assert.equal(await evaluate("document.getElementById('question-legend').tagName"), "LEGEND");
  assert.equal(await evaluate("document.querySelectorAll('input[name=answer]').length"), 5);

  // 空提交：完整校验拒绝并定位第一题。
  await clickSelectorByMouse("#submit-assessment-primary");
  await waitUntil("!document.getElementById('form-error').hidden && document.activeElement?.getAttribute('type') === 'radio'");
  assert.match(await evaluate("document.getElementById('form-error').textContent"), /还有 30 道题未完成或答案无效/);
  assert.equal(await evaluate("document.activeElement?.closest('label')?.textContent.includes('非常不同意')"), true);

  // 跳到最后一题先答一题，确认不会自动提交，且缺答时提交会定位到第一道未答。
  await evaluate("document.querySelector('#question-nav button[data-index=\"29\"]').click()");
  await waitUntil("document.getElementById('question-position').textContent === '第 30 / 30 题'");
  await clickOptionByMouse(3);
  await waitUntil("!document.getElementById('advance-feedback').hidden && document.getElementById('advance-feedback').textContent.includes('还有 29 道题未答或无效')");
  await sleep(600);
  const lastWithMissing = await evaluate(`({
    view: document.getElementById('view-assessment').hidden ? 'hidden' : 'shown',
    resultsHidden: document.getElementById('view-results').hidden,
    position: document.getElementById('question-position').textContent,
    feedback: document.getElementById('advance-feedback').textContent,
    submitReady: document.getElementById('submit-assessment-primary').classList.contains('submit-ready'),
  })`);
  assert.deepEqual(lastWithMissing, {
    view: "shown",
    resultsHidden: true,
    position: "第 30 / 30 题",
    feedback: "最后一题已记录。还有 29 道题未答或无效，可直接提交定位并补答。",
    submitReady: true,
  });
  await clickSelectorByMouse("#submit-assessment-primary");
  await waitUntil("!document.getElementById('form-error').hidden && document.getElementById('question-position').textContent === '第 1 / 30 题' && document.activeElement?.getAttribute('type') === 'radio'");
  assert.match(await evaluate("document.getElementById('form-error').textContent"), /还有 29 道题未完成或答案无效。已定位到第 1 题/);

  // 第 1 题：真实鼠标选中后先显示反馈，约 300ms 后自动进入第 2 题并聚焦新题干。
  await installAdvanceProbe(2, 120);
  await clickOptionByMouse(4);
  await waitUntil("document.getElementById('question-position').textContent === '第 2 / 30 题'", 3000);
  await waitUntil("document.activeElement?.id === 'question-legend'");
  const probeQ1 = await readProbe();
  assert.ok(probeQ1.delayMs !== null, "未记录到自动跳题延迟");
  assert.ok(probeQ1.delayMs >= 250 && probeQ1.delayMs <= 700, `普通模式自动跳题延迟异常：${probeQ1.delayMs}ms`);
  assert.ok(probeQ1.midFeedback, "缺少中途可见反馈采样");
  assert.equal(probeQ1.midFeedback.position, "第 1 / 30 题");
  assert.equal(probeQ1.midFeedback.feedbackVisible, true);
  assert.match(probeQ1.midFeedback.feedbackText, /已记录，即将进入下一题/);
  const afterQ1 = await evaluate(`(() => {
    const draft = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}));
    const dots = [...document.querySelectorAll('#question-nav .question-dot')];
    return {
      activeId: document.activeElement?.id ?? '',
      answered: document.getElementById('answered-count').textContent,
      percent: document.getElementById('progress-percent').textContent,
      progressValue: document.getElementById('assessment-progress').value,
      navAnswered: dots.filter((dot) => dot.classList.contains('is-answered')).length,
      navActive: dots.findIndex((dot) => dot.classList.contains('is-active')),
      navActiveCurrent: dots[1]?.getAttribute('aria-current') ?? null,
      formErrorHidden: document.getElementById('form-error').hidden,
      feedbackCleared: document.getElementById('advance-feedback').hidden,
      answerFirst: draft.answers[${JSON.stringify(ITEMS[0].id)}],
      answerLast: draft.answers[${JSON.stringify(ITEMS[29].id)}],
      savedCount: Object.keys(draft.answers).length,
      status: draft.status,
      currentIndex: draft.currentIndex,
      version: draft.version,
    };
  })()`);
  assert.equal(afterQ1.activeId, "question-legend");
  assert.match(afterQ1.answered, /^2 \/ 30/);
  assert.equal(afterQ1.percent, "7%");
  assert.equal(afterQ1.progressValue, 2);
  assert.equal(afterQ1.navAnswered, 2);
  assert.equal(afterQ1.navActive, 1);
  assert.equal(afterQ1.navActiveCurrent, "step");
  assert.equal(afterQ1.formErrorHidden, true);
  assert.equal(afterQ1.feedbackCleared, true);
  assert.equal(afterQ1.answerFirst, 4);
  assert.equal(afterQ1.answerLast, 3);
  assert.equal(afterQ1.savedCount, 2);
  assert.equal(afterQ1.status, "draft");
  assert.equal(afterQ1.currentIndex, 1);
  assert.equal(afterQ1.version, 2);

  // 第 2 题：真实键盘 Space 选中第一个选项触发 change，同样自动进入下一题。
  await evaluate("document.querySelectorAll('#answer-options input[name=answer]')[0].focus()");
  await waitUntil("document.activeElement?.getAttribute('type') === 'radio'");
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, text: " ",
  });
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32,
  });
  await waitUntil("document.getElementById('question-position').textContent === '第 3 / 30 题'", 3000);
  await waitUntil("document.activeElement?.id === 'question-legend'");
  const afterQ2 = await evaluate(`(() => {
    const draft = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}));
    return {
      answer: draft.answers[${JSON.stringify(ITEMS[1].id)}],
      answered: document.getElementById('answered-count').textContent,
      currentIndex: draft.currentIndex,
    };
  })()`);
  assert.equal(afterQ2.answer, 1);
  assert.match(afterQ2.answered, /^3 \/ 30/);
  assert.equal(afterQ2.currentIndex, 2);

  // 第 3 题：选中后立刻点“上一题”，旧定时器必须被取消，650ms 后仍停留在第 2 题。
  await clickOptionByMouse(5);
  await evaluate("document.getElementById('prev-question').click()");
  await waitUntil("document.getElementById('question-position').textContent === '第 2 / 30 题'");
  await sleep(650);
  const afterManualCancel = await evaluate(`(() => {
    const draft = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}));
    return {
      position: document.getElementById('question-position').textContent,
      feedbackHidden: document.getElementById('advance-feedback').hidden,
      currentIndex: draft.currentIndex,
      answerQ3: draft.answers[${JSON.stringify(ITEMS[2].id)}],
    };
  })()`);
  assert.equal(afterManualCancel.position, "第 2 / 30 题");
  assert.equal(afterManualCancel.feedbackHidden, true);
  assert.equal(afterManualCancel.currentIndex, 1);
  assert.equal(afterManualCancel.answerQ3, 5);

  // 第 4 题：300ms 内连续改选两次，只允许跳一次到第 5 题，不能重复跳到第 6 题。
  await evaluate("document.querySelector('#question-nav button[data-index=\"3\"]').click()");
  await waitUntil("document.getElementById('question-position').textContent === '第 4 / 30 题'");
  await evaluate(`(() => {
    const labels = document.querySelectorAll('#answer-options .likert-option');
    labels[0].click();
    labels[4].click();
  })()`);
  await waitUntil("document.getElementById('question-position').textContent === '第 5 / 30 题'", 3000);
  await sleep(650);
  const afterRapidReselect = await evaluate(`(() => {
    const draft = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}));
    return {
      position: document.getElementById('question-position').textContent,
      currentIndex: draft.currentIndex,
      answerQ4: draft.answers[${JSON.stringify(ITEMS[3].id)}],
    };
  })()`);
  assert.equal(afterRapidReselect.position, "第 5 / 30 题");
  assert.equal(afterRapidReselect.currentIndex, 4);
  assert.equal(afterRapidReselect.answerQ4, 5);

  // 回改已答题仍遵循自动跳题规则。
  await evaluate("document.querySelector('#question-nav button[data-index=\"0\"]').click()");
  await waitUntil("document.getElementById('question-position').textContent === '第 1 / 30 题'");
  assert.equal(await evaluate("document.querySelector('#answer-options input[name=answer]:checked')?.value"), "4");
  await evaluate("document.querySelectorAll('#answer-options .likert-option')[1].click()");
  await waitUntil("document.getElementById('question-position').textContent === '第 2 / 30 题'", 3000);
  const afterEdit = await evaluate(`(() => {
    const draft = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}));
    return {
      answerQ1: draft.answers[${JSON.stringify(ITEMS[0].id)}],
      currentIndex: draft.currentIndex,
      activeId: document.activeElement?.id ?? '',
    };
  })()`);
  assert.equal(afterEdit.answerQ1, 2);
  assert.equal(afterEdit.currentIndex, 1);
  assert.equal(afterEdit.activeId, "question-legend");

  // 第 5–29 题顺序作答，并在第 10 题后刷新验证草稿恢复。
  await evaluate("document.querySelector('#question-nav button[data-index=\"4\"]').click()");
  await waitUntil("document.getElementById('question-position').textContent === '第 5 / 30 题'");
  for (let index = 4; index <= 28; index += 1) {
    await waitUntil(`document.getElementById('question-position').textContent === '第 ${index + 1} / 30 题'`);
    await evaluate(`document.querySelectorAll('#answer-options .likert-option')[${ANSWER_PLAN[index] - 1}].click()`);
    if (index === 9) {
      await waitUntil("document.getElementById('question-position').textContent === '第 11 / 30 题'", 3000);
      await reload();
      await waitUntil("document.readyState === 'complete' && !document.getElementById('view-assessment').hidden");
      await waitUntil("document.getElementById('question-position').textContent === '第 11 / 30 题'");
      const restored = await evaluate(`(() => {
        const draft = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}));
        return {
          answered: document.getElementById('answered-count').textContent,
          navAnswered: document.querySelectorAll('#question-nav .question-dot.is-answered').length,
          currentIndex: draft.currentIndex,
          answerQ10: draft.answers[${JSON.stringify(ITEMS[9].id)}],
          answerQ11: draft.answers[${JSON.stringify(ITEMS[10].id)}] ?? null,
        };
      })()`);
      assert.match(restored.answered, /^11 \/ 30/);
      assert.equal(restored.navAnswered, 11);
      assert.equal(restored.currentIndex, 10);
      assert.equal(restored.answerQ10, ANSWER_PLAN[9]);
      assert.equal(restored.answerQ11, null);
      await sleep(460);
      continue;
    }
    await waitUntil(`document.getElementById('question-position').textContent === '第 ${index + 2} / 30 题'`, 3000);
  }
  await waitUntil("document.getElementById('question-position').textContent === '第 30 / 30 题'");
  const beforeViewportLoop = await evaluate(`(() => {
    const draft = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}));
    return {
      status: draft.status,
      currentIndex: draft.currentIndex,
      answerLast: draft.answers[${JSON.stringify(ITEMS[29].id)}],
      feedbackHidden: document.getElementById('advance-feedback').hidden,
      view: document.getElementById('view-assessment').hidden ? 'hidden' : 'shown',
    };
  })()`);
  assert.equal(beforeViewportLoop.status, "draft");
  assert.equal(beforeViewportLoop.currentIndex, 29);
  assert.equal(beforeViewportLoop.answerLast, 3);
  assert.equal(beforeViewportLoop.feedbackHidden, true);
  assert.equal(beforeViewportLoop.view, "shown");

  // 笔记本一屏检查：遍历全部 30 题和最后一题的完成提示状态。
  const desktopViewports = [
    { width: 1440, height: 705 },
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 1280, height: 650 },
  ];
  const viewportChecks = [];
  for (const viewport of desktopViewports) {
    const label = `${viewport.width}×${viewport.height}`;
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(140);
    await evaluate(`(() => {
      document.querySelector('#question-nav button[data-index="29"]').click();
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    })()`);
    await waitUntil("document.getElementById('question-position').textContent === '第 30 / 30 题'");
    const checkedBefore = await evaluate("document.querySelector('#answer-options input[name=answer]:checked')?.value ?? null");
    const toggleValue = checkedBefore === "5" ? 1 : 5;
    await evaluate(`document.querySelectorAll('#answer-options .likert-option')[${toggleValue - 1}].click()`);
    await waitUntil("!document.getElementById('advance-feedback').hidden && document.getElementById('advance-feedback').textContent.includes('全部 30 题已答完')");
    await resetScroll();
    await sleep(40);
    const promptState = await evaluate(MEASURE_EXPRESSION);
    const promptProblems = layoutProblems(promptState, `${label} 最后一题提示`, { expectPrompt: true });
    if (!promptState.submitReady) promptProblems.push(`${label} 提交按钮未突出显示`);
    if (promptState.position !== "第 30 / 30 题") promptProblems.push(`${label} 最后一题题号异常`);
    if (!promptState.feedbackVisible) promptProblems.push(`${label} 完成提示不可见`);
    if (!promptState.feedbackText.includes("全部 30 题已答完，请点击“检查并查看结果”提交。")) {
      promptProblems.push(`${label} 完成提示文本异常：${promptState.feedbackText}`);
    }
    assert.deepEqual(promptProblems, [], `最后一题提示状态不满足一屏要求：\n${promptProblems.join("\n")}`);
    await screenshot(`assessment-${viewport.width}x${viewport.height}.png`);

    await primeKeyboardModality();
    await assertOptionFocusRing(`${label} 最后一题提示`, 0);
    await assertOptionFocusRing(`${label} 最后一题提示`, 4);
    if (viewport.width === 1440 && viewport.height === 705) {
      await evaluate("document.querySelector('#answer-options input[name=answer]:checked')?.focus({ preventScroll: true })");
      await screenshot("assessment-1440x705-focus.png");
    }
    await resetScroll();

    const itemProblems = [];
    let maxLegendHeight = 0;
    let maxLegendIndex = 0;
    let maxScrollHeight = promptState.page.scrollHeight;
    let maxScrollWidth = promptState.page.scrollWidth;
    let minOptionHeight = Infinity;
    let minButtonHeight = Infinity;
    let minViewGutter = Math.min(promptState.gutter?.left ?? Infinity, promptState.gutter?.right ?? Infinity);
    let maxGutterSymmetryDiff = promptState.gutter?.symmetricDiff ?? 0;
    let minElementSafeEdge = Infinity;
    let focusRingsChecked = 2;
    const recordSafeEdges = (state) => {
      for (const rect of [...Object.values(state.rects), ...state.options.map((option) => option.rect)]) {
        if (!rect) continue;
        minElementSafeEdge = Math.min(minElementSafeEdge, rect.left, state.viewport.width - rect.right);
      }
    };
    recordSafeEdges(promptState);
    for (let index = 0; index < ITEMS.length; index += 1) {
      await evaluate(`(() => {
        document.querySelector('#question-nav button[data-index="${index}"]').click();
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      })()`);
      const state = await evaluate(MEASURE_EXPRESSION);
      const itemLabel = `${label} 第 ${index + 1} 题（${ITEMS[index].id}）`;
      if (state.position !== `第 ${index + 1} / 30 题`) {
        itemProblems.push(`${itemLabel} 题号文本异常：${state.position}`);
      }
      if (state.legendText !== ITEMS[index].text) {
        itemProblems.push(`${itemLabel} 题干文本异常`);
      }
      itemProblems.push(...layoutProblems(state, itemLabel));
      recordSafeEdges(state);
      if (state.gutter) {
        minViewGutter = Math.min(minViewGutter, state.gutter.left, state.gutter.right);
        maxGutterSymmetryDiff = Math.max(maxGutterSymmetryDiff, state.gutter.symmetricDiff);
      }
      await primeKeyboardModality();
      try {
        await assertOptionFocusRing(itemLabel, 0);
        await assertOptionFocusRing(itemLabel, 4);
      } catch (error) {
        itemProblems.push(error?.message || String(error));
      }
      focusRingsChecked += 2;
      if (state.rects.legend.height > maxLegendHeight) {
        maxLegendHeight = state.rects.legend.height;
        maxLegendIndex = index;
      }
      maxScrollHeight = Math.max(maxScrollHeight, state.page.scrollHeight);
      maxScrollWidth = Math.max(maxScrollWidth, state.page.scrollWidth);
      for (const option of state.options) minOptionHeight = Math.min(minOptionHeight, option.rect.height);
      for (const height of Object.values(state.buttonHeights)) minButtonHeight = Math.min(minButtonHeight, height);
    }
    assert.deepEqual(itemProblems, [], `${label} 答题一屏布局失败：\n${itemProblems.slice(0, 24).join("\n")}`);
    viewportChecks.push({
      viewport: label,
      innerWidth: viewport.width,
      innerHeight: viewport.height,
      itemsChecked: ITEMS.length,
      promptStateFit: true,
      allItemsFit: true,
      maxScrollHeight: Math.round(maxScrollHeight),
      maxScrollWidth: Math.round(maxScrollWidth),
      maxLegendHeight: Math.round(maxLegendHeight * 10) / 10,
      maxLegendItem: ITEMS[maxLegendIndex].id,
      minOptionHeight: Math.round(minOptionHeight * 10) / 10,
      minButtonHeight: Math.round(minButtonHeight * 10) / 10,
      minViewGutter: Math.round(minViewGutter * 10) / 10,
      maxGutterSymmetryDiff: Math.round(maxGutterSymmetryDiff * 10) / 10,
      minElementSafeEdge: Math.round(minElementSafeEdge * 10) / 10,
      focusRingsChecked,
      gutterRule: { safeGutterPx: SAFE_GUTTER, symmetryTolerancePx: GUTTER_SYMMETRY_TOLERANCE },
    });
  }

  // 视口矩阵会在最后一题来回切换答案；确定性恢复到 ANSWER_PLAN 的末题答案后再提交。
  await evaluate(`(() => {
    document.querySelector('#question-nav button[data-index="29"]').click();
    const target = document.querySelectorAll('#answer-options input[name=answer]')[${ANSWER_PLAN[29] - 1}];
    if (!target.checked) target.closest('.likert-option').click();
  })()`);
  await waitUntil(`JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})).answers[${JSON.stringify(ITEMS[29].id)}] === ${ANSWER_PLAN[29]}`);
  await sleep(40);

  // 回到桌面主视口并提交。
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(140);
  await resetScroll();
  const storedBeforeSubmit = JSON.parse(await evaluate(`localStorage.getItem(${JSON.stringify(STORAGE_KEY)})`));
  const storedAnswers = ITEMS.map((item) => storedBeforeSubmit.answers[item.id]);
  assert.deepEqual(storedAnswers, ANSWER_PLAN);
  assert.equal(validateAnswers(storedBeforeSubmit.answers).valid, true);
  await clickSelectorByMouse("#submit-assessment-primary");
  await waitUntil("document.readyState === 'complete' && !document.getElementById('view-results').hidden");
  await waitUntil("document.querySelectorAll('#dimension-cards .result-dimension').length === 5 && document.querySelector('#radar-chart svg[role=img]') !== null");
  await sleep(460);
  await resetScroll();

  const expectedResult = scoreAssessment(Object.fromEntries(ITEMS.map((item, index) => [item.id, ANSWER_PLAN[index]])));
  assert.deepEqual(expectedResult.ranked.map((entry) => entry.score), [92, 88, 71, 71, 63]);
  assert.deepEqual(expectedResult.ranked.map((entry) => entry.name), ["协作联结", "审慎可靠", "好奇探索", "情绪稳定", "条理执行"]);
  const expectedById = Object.fromEntries(expectedResult.ranked.map((entry) => [entry.id, entry.score]));
  const expectedNameById = Object.fromEntries(DIMENSIONS.map((dimension) => [dimension.id, dimension.name]));

  const resultSnapshot = await evaluate(`(() => {
    const resultsView = document.getElementById('view-results');
    const text = resultsView.innerText;
    const cards = [...document.querySelectorAll('#dimension-cards .result-dimension')].map((el) => ({
      id: el.dataset.dimension,
      name: el.querySelector('h3')?.textContent ?? '',
      score: Number(el.querySelector('.result-dimension-score strong')?.textContent),
      barValue: Number(el.querySelector('progress.dimension-bar')?.value),
      sections: [...el.querySelectorAll('.dimension-details dt')].map((dt) => dt.textContent),
      hasCollab: el.innerText.includes('如何与不同倾向的人协作'),
      hasLowerNote: el.innerText.includes('如果这一项得分较低'),
      hasContribution: el.innerText.includes('典型贡献'),
      hasBlindSpot: el.innerText.includes('可能的盲点'),
      hasEnvironment: el.innerText.includes('适合的环境'),
    }));
    const rows = [...document.querySelectorAll('#score-table tbody tr')].map((row) => ({
      name: row.querySelector('.table-dimension')?.textContent.trim() ?? '',
      score: Number(row.querySelector('.table-score strong')?.textContent),
      meter: Number(row.querySelector('meter')?.value),
    }));
    const radarNames = [...document.querySelectorAll('#radar-chart .radar-name')].map((node) => node.textContent);
    const radarScores = [...document.querySelectorAll('#radar-chart .radar-score')].map((node) => Number(node.textContent));
    const cardsRects = [...document.querySelectorAll('#dimension-cards .result-dimension')].map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width };
    });
    return {
      title: document.getElementById('results-title')?.textContent,
      summary: document.getElementById('result-summary')?.textContent ?? '',
      meta: document.getElementById('result-meta')?.textContent ?? '',
      cards,
      rows,
      radar: {
        exists: Boolean(document.querySelector('#radar-chart svg[role=img]')),
        dots: document.querySelectorAll('#radar-chart .radar-dot').length,
        names: radarNames,
        scores: radarScores,
        desc: document.querySelector('#radar-chart desc')?.textContent ?? '',
      },
      disclaimers: {
        interpretation: document.querySelector('.interpretation-card')?.innerText ?? '',
        scientific: document.querySelector('.scientific-note')?.textContent ?? '',
        scoreNote: document.querySelector('.score-note')?.textContent ?? '',
      },
      oldIdentitySelectors: document.querySelectorAll('#role-chip, #top-three, .role-card, #roles-grid').length,
      oldLabelsPresent: /智多星|Belbin|实干家|外交家|协调员|推进者|监督员|凝聚者|完美主义者|专业师/.test(text),
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      bodyOverflowY: getComputedStyle(document.body).overflowY,
      htmlOverflowY: getComputedStyle(document.documentElement).overflowY,
      cardsWithinWidth: cardsRects.every((rect) => rect.left >= -1 && rect.right <= window.innerWidth + 1 && rect.width > 0),
      storedStatus: JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})).status,
      storedCompletedAt: JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})).completedAt,
    };
  })()`);
  assert.equal(resultSnapshot.title, "你的协作风格画像");
  assert.match(resultSnapshot.summary, /五个维度可以同时存在/);
  assert.match(resultSnapshot.summary, /没有“属于哪一种”的答案/);
  assert.match(resultSnapshot.meta, /30 题 · 5 个连续维度/);
  assert.equal(resultSnapshot.cards.length, 5);
  for (const card of resultSnapshot.cards) {
    assert.equal(card.name, expectedNameById[card.id]);
    assert.equal(card.score, expectedById[card.id]);
    assert.equal(card.barValue, expectedById[card.id]);
    assert.deepEqual(card.sections, ["典型贡献", "可能的盲点", "协作建议", "适合的环境"]);
    assert.equal(card.hasCollab, true);
    assert.equal(card.hasLowerNote, true);
    assert.equal(card.hasContribution, true);
    assert.equal(card.hasBlindSpot, true);
    assert.equal(card.hasEnvironment, true);
  }
  assert.deepEqual(resultSnapshot.rows.map((row) => row.score), [92, 88, 71, 71, 63]);
  assert.deepEqual(resultSnapshot.rows.map((row) => row.meter), [92, 88, 71, 71, 63]);
  assert.deepEqual(resultSnapshot.rows.map((row) => row.name), ["协作联结", "审慎可靠", "好奇探索", "情绪稳定", "条理执行"]);
  assert.equal(resultSnapshot.radar.exists, true);
  assert.equal(resultSnapshot.radar.dots, 5);
  assert.deepEqual(resultSnapshot.radar.names, DIMENSIONS.map((dimension) => dimension.name));
  assert.deepEqual(resultSnapshot.radar.scores, DIMENSIONS.map((dimension) => expectedById[dimension.id]));
  for (const dimension of DIMENSIONS) {
    assert.match(resultSnapshot.radar.desc, new RegExp(`${dimension.name} ${expectedById[dimension.id]} 分`));
  }
  assert.match(resultSnapshot.disclaimers.interpretation, /这是本次自评的倾向，不是身份判决/);
  assert.match(resultSnapshot.disclaimers.scoreNote, /分数仅反映本次自评的相对倾向，不是能力高低或人格定论。/);
  assert.match(resultSnapshot.disclaimers.scientific, /未经本土心理测量学验证/);
  assert.match(resultSnapshot.disclaimers.scientific, /不用于招聘、绩效或人事决策/);
  assert.equal(resultSnapshot.oldIdentitySelectors, 0);
  assert.equal(resultSnapshot.oldLabelsPresent, false);
  assert.equal(resultSnapshot.horizontalOverflow, false);
  assert.ok(!["hidden", "clip"].includes(resultSnapshot.bodyOverflowY));
  assert.ok(!["hidden", "clip"].includes(resultSnapshot.htmlOverflowY));
  assert.equal(resultSnapshot.cardsWithinWidth, true);
  assert.equal(resultSnapshot.storedStatus, "complete");
  assert.ok(resultSnapshot.storedCompletedAt);
  await screenshot("results-desktop.png");

  // JSON 与 PNG 下载。
  await evaluate("document.getElementById('download-json').click()");
  await evaluate("document.getElementById('download-png').click()");
  const downloadDeadline = Date.now() + 15000;
  let downloadedFiles = [];
  while (Date.now() < downloadDeadline) {
    downloadedFiles = existsSync(downloadDir) ? readdirSync(downloadDir) : [];
    const jsonReady = downloadedFiles.some((name) => name.endsWith(".json"));
    const pngReady = downloadedFiles.some((name) => name.endsWith(".png"));
    if (jsonReady && pngReady && !downloadedFiles.some((name) => name.endsWith(".crdownload"))) break;
    await sleep(120);
  }
  const jsonFile = downloadedFiles.find((name) => name.endsWith(".json"));
  const pngFile = downloadedFiles.find((name) => name.endsWith(".png"));
  assert.ok(jsonFile, `未下载 JSON：${downloadedFiles.join(",")}`);
  assert.ok(pngFile, `未下载 PNG：${downloadedFiles.join(",")}`);
  const exportedRaw = readFileSync(join(downloadDir, jsonFile), "utf8");
  const exported = JSON.parse(exportedRaw);
  assert.equal(exported.schema, "team-role-lab-result/v2");
  assert.equal(exported.app.version, "2.0.0");
  assert.equal(exported.scores.length, 5);
  assert.equal(Object.keys(exported.answers).length, 30);
  assert.deepEqual(exported.scores.map((entry) => entry.score), [92, 88, 71, 71, 63]);
  assert.deepEqual(exported.scores.map((entry) => entry.name), ["协作联结", "审慎可靠", "好奇探索", "情绪稳定", "条理执行"]);
  assert.deepEqual(ITEMS.map((item) => exported.answers[item.id]), ANSWER_PLAN);
  assert.doesNotMatch(exportedRaw, /Belbin|智多星|外交家|协调员|推进者|监督员|凝聚者|实干家|完美主义者|专业师/);
  for (const score of exported.scores) {
    assert.equal(Object.hasOwn(score, "role"), false);
    assert.equal(Object.hasOwn(score, "code"), false);
  }
  assert.match(exported.method.disclaimer, /未经本土心理测量学验证/);
  const pngBytes = readFileSync(join(downloadDir, pngFile));
  assert.deepEqual([...pngBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(pngBytes.length > 10000, `PNG 过小：${pngBytes.length}`);

  // 打印样式隐藏操作区但保留结果与声明。
  await cdp.send("Emulation.setEmulatedMedia", { media: "print", features: [] });
  const printSnapshot = await evaluate(`({
    actionsHidden: getComputedStyle(document.querySelector('.results-actions.no-print')).display === 'none',
    bottomActionsHidden: getComputedStyle(document.querySelector('.results-actions-bottom.no-print')).display === 'none',
    resultsVisible: getComputedStyle(document.getElementById('view-results')).display !== 'none',
    interpretationVisible: getComputedStyle(document.querySelector('.interpretation-card')).display !== 'none',
  })`);
  assert.deepEqual(printSnapshot, {
    actionsHidden: true,
    bottomActionsHidden: true,
    resultsVisible: true,
    interpretationVisible: true,
  });
  await cdp.send("Emulation.setEmulatedMedia", { media: "screen", features: [] });

  // 重新测评 / 清空取消不改变数据。
  const cancelSnapshot = await evaluate(`(() => {
    window.confirm = () => false;
    document.getElementById('retake-assessment').click();
    const afterRetake = {
      resultsVisible: !document.getElementById('view-results').hidden,
      stored: JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})).status,
    };
    document.getElementById('clear-from-results').click();
    const afterClear = {
      resultsVisible: !document.getElementById('view-results').hidden,
      v2: Boolean(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})),
      v1: Boolean(localStorage.getItem(${JSON.stringify(LEGACY_KEY)})),
    };
    return { afterRetake, afterClear };
  })()`);
  assert.deepEqual(cancelSnapshot.afterRetake, { resultsVisible: true, stored: "complete" });
  assert.deepEqual(cancelSnapshot.afterClear, { resultsVisible: true, v2: true, v1: false });

  // 375px 移动端结果页：可纵向滚动、无横向溢出、内容可达。
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 812,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await reload();
  await waitUntil("document.readyState === 'complete' && !document.getElementById('view-results').hidden");
  await waitUntil("document.querySelectorAll('#dimension-cards .result-dimension').length === 5");
  await sleep(460);
  const mobileResults = await evaluate(`(() => {
    const doc = document.documentElement;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    const cards = [...document.querySelectorAll('#dimension-cards .result-dimension')].map(rect);
    const actions = [...document.querySelectorAll('#view-results .results-actions.no-print .button')].map(rect);
    const table = rect(document.querySelector('#score-table table'));
    const scrollHeight = doc.scrollHeight;
    window.scrollTo({ top: scrollHeight, behavior: 'instant' });
    const scrolledY = window.scrollY;
    const footer = document.querySelector('.site-footer').getBoundingClientRect();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return {
      innerWidth: vw,
      innerHeight: vh,
      scrollWidth: doc.scrollWidth,
      scrollHeight,
      htmlOverflowX: getComputedStyle(doc).overflowX,
      htmlOverflowY: getComputedStyle(doc).overflowY,
      bodyOverflowX: getComputedStyle(document.body).overflowX,
      bodyOverflowY: getComputedStyle(document.body).overflowY,
      cardsCount: cards.length,
      cardsWithin: cards.every((r) => r.left >= -1 && r.right <= vw + 1 && r.width > 0),
      actionsWithin: actions.length >= 4 && actions.every((r) => r.left >= -1 && r.right <= vw + 1 && r.width > 0),
      tableRight: table.right,
      tableLeft: table.left,
      scrollable: scrollHeight > vh && scrolledY > 0,
      footerReachable: footer.bottom <= vh + 1 && footer.top >= -1,
    };
  })()`);
  assert.ok(mobileResults.scrollWidth <= mobileResults.innerWidth + 1, `移动端结果页横向溢出 ${mobileResults.scrollWidth} > ${mobileResults.innerWidth}`);
  assert.ok(!["hidden", "clip"].includes(mobileResults.htmlOverflowY) && !["hidden", "clip"].includes(mobileResults.bodyOverflowY));
  assert.ok(!["hidden", "clip"].includes(mobileResults.htmlOverflowX) && !["hidden", "clip"].includes(mobileResults.bodyOverflowX));
  assert.equal(mobileResults.cardsWithin, true);
  assert.equal(mobileResults.actionsWithin, true);
  assert.ok(mobileResults.tableLeft >= -1 && mobileResults.tableRight <= mobileResults.innerWidth + 1, "移动端分数表超出视口");
  assert.equal(mobileResults.scrollable, true);
  assert.equal(mobileResults.footerReachable, true);
  await screenshot("results-mobile.png");

  // 回到桌面完成清空确认，验证只删除本应用键。
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await reload();
  await waitUntil("document.readyState === 'complete' && !document.getElementById('view-results').hidden");
  await sleep(300);
  const cleared = await evaluate(`(() => {
    localStorage.setItem('unrelated-app-key', 'keep-me');
    window.confirm = () => true;
    document.getElementById('clear-from-results').click();
    return {
      introVisible: !document.getElementById('view-intro').hidden,
      resultsHidden: document.getElementById('view-results').hidden,
      alertText: document.getElementById('storage-alert-text').textContent,
      alertHidden: document.getElementById('storage-alert').hidden,
      v2: localStorage.getItem(${JSON.stringify(STORAGE_KEY)}),
      v1: localStorage.getItem(${JSON.stringify(LEGACY_KEY)}),
      other: localStorage.getItem('unrelated-app-key'),
      primary: document.getElementById('primary-action').textContent,
      localTitle: document.getElementById('local-state-title').textContent,
    };
  })()`);
  assert.deepEqual(cleared, {
    introVisible: true,
    resultsHidden: true,
    alertText: "本地数据已清空。",
    alertHidden: false,
    v2: null,
    v1: null,
    other: "keep-me",
    primary: "开始测评",
    localTitle: "本机还没有测评记录",
  });

  // 损坏的 v2 数据安全回退。
  await evaluate(`localStorage.setItem(${JSON.stringify(STORAGE_KEY)}, '{broken')`);
  await reload();
  await waitUntil("document.readyState === 'complete' && !document.getElementById('view-intro').hidden && !document.getElementById('storage-alert').hidden");
  const corrupt = await evaluate(`({
    alertText: document.getElementById('storage-alert-text').textContent,
    localTitle: document.getElementById('local-state-title').textContent,
    primary: document.getElementById('primary-action').textContent,
    secondaryHidden: document.getElementById('secondary-action').hidden,
    storedRaw: localStorage.getItem(${JSON.stringify(STORAGE_KEY)}),
    oldLabels: /智多星|Belbin|实干家|外交家|协调员|推进者|监督员|凝聚者|完美主义者|专业师/.test(document.body.innerText),
  })`);
  assert.match(corrupt.alertText, /损坏的本地草稿/);
  assert.equal(corrupt.localTitle, "发现无法读取的旧数据");
  assert.equal(corrupt.primary, "开始测评");
  assert.equal(corrupt.secondaryHidden, false);
  assert.equal(corrupt.storedRaw, "{broken");
  assert.equal(corrupt.oldLabels, false);

  // 旧版 v1 数据只提示重新测评，不迁移旧答案。
  await evaluate(`(() => {
    localStorage.removeItem(${JSON.stringify(STORAGE_KEY)});
    localStorage.setItem(${JSON.stringify(LEGACY_KEY)}, JSON.stringify({ version: 1, status: 'complete', answers: { 'pl-1': 5 }, currentIndex: 44, completedAt: '2026-12-20T10:00:00.000Z' }));
  })()`);
  await reload();
  await waitUntil("document.readyState === 'complete' && !document.getElementById('view-intro').hidden && !document.getElementById('storage-alert').hidden");
  const legacy = await evaluate(`({
    alertText: document.getElementById('storage-alert-text').textContent,
    localTitle: document.getElementById('local-state-title').textContent,
    primary: document.getElementById('primary-action').textContent,
    secondaryHidden: document.getElementById('secondary-action').hidden,
    v2: localStorage.getItem(${JSON.stringify(STORAGE_KEY)}),
    v1: Boolean(localStorage.getItem(${JSON.stringify(LEGACY_KEY)})),
  })`);
  assert.match(legacy.alertText, /上一版九角色测评记录/);
  assert.match(legacy.alertText, /请重新测评/);
  assert.equal(legacy.localTitle, "发现上一版测评记录");
  assert.equal(legacy.primary, "开始测评");
  assert.equal(legacy.secondaryHidden, false);
  assert.equal(legacy.v2, null);
  assert.equal(legacy.v1, true);

  // 清空测试键并切换到 375px，验证介绍页与答题页自然滚动、无横向溢出、触控尺寸与自动跳题。
  await evaluate("localStorage.clear()");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 812,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await reload();
  await waitUntil("document.readyState === 'complete' && !document.getElementById('view-intro').hidden && document.getElementById('storage-alert').hidden");
  await sleep(460);
  const mobileIntro = await evaluate(`(() => {
    const doc = document.documentElement;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const hero = document.querySelector('.hero').getBoundingClientRect();
    const cards = [...document.querySelectorAll('#dimensions-grid .dimension-card')].map((el) => el.getBoundingClientRect());
    const scrollHeight = doc.scrollHeight;
    window.scrollTo({ top: scrollHeight, behavior: 'instant' });
    const scrolledY = window.scrollY;
    const footer = document.querySelector('.site-footer').getBoundingClientRect();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return {
      vw, vh, scrollWidth: doc.scrollWidth, scrollHeight,
      htmlOverflowY: getComputedStyle(doc).overflowY,
      bodyOverflowY: getComputedStyle(document.body).overflowY,
      cardsCount: cards.length,
      cardsWithin: cards.every((r) => r.left >= -1 && r.right <= vw + 1),
      heroWithin: hero.left >= -1 && hero.right <= vw + 1,
      scrollable: scrollHeight > vh && scrolledY > 0,
      footerReachable: footer.bottom <= vh + 1 && footer.top >= -1,
    };
  })()`);
  assert.ok(mobileIntro.scrollWidth <= mobileIntro.vw + 1, `移动端介绍页横向溢出 ${mobileIntro.scrollWidth} > ${mobileIntro.vw}`);
  assert.ok(!["hidden", "clip"].includes(mobileIntro.htmlOverflowY) && !["hidden", "clip"].includes(mobileIntro.bodyOverflowY));
  assert.equal(mobileIntro.cardsCount, 5);
  assert.equal(mobileIntro.cardsWithin, true);
  assert.equal(mobileIntro.heroWithin, true);
  assert.equal(mobileIntro.scrollable, true);
  assert.equal(mobileIntro.footerReachable, true);
  await screenshot("intro-mobile.png");

  await evaluate("window.scrollTo({ top: 0, behavior: 'instant' }); document.getElementById('primary-action').click()");
  await waitUntil("!document.getElementById('view-assessment').hidden && document.querySelectorAll('#question-nav button').length === 30");
  await sleep(500);
  await resetScroll();
  const mobileAssessment = await evaluate(`(() => {
    const doc = document.documentElement;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pageHeight = doc.scrollHeight;
    const options = [...document.querySelectorAll('#answer-options .likert-option')].map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width, height: r.height };
    });
    const panel = document.querySelector('.question-panel').getBoundingClientRect();
    const nextBtn = document.getElementById('next-question');
    nextBtn.scrollIntoView({ block: 'center', behavior: 'instant' });
    const nextRect = nextBtn.getBoundingClientRect();
    const nextTarget = document.elementFromPoint(nextRect.left + nextRect.width / 2, nextRect.top + nextRect.height / 2);
    const nextHit = Boolean(nextTarget && (nextTarget === nextBtn || nextBtn.contains(nextTarget) || nextTarget.contains(nextBtn)));
    window.scrollTo({ top: doc.scrollHeight, behavior: 'instant' });
    const maxScroll = window.scrollY;
    const footer = document.querySelector('.site-footer').getBoundingClientRect();
    const footerReachable = footer.bottom <= vh + 1 && footer.top >= -1;
    window.scrollTo({ top: 0, behavior: 'instant' });
    return {
      vw, vh,
      scrollWidth: doc.scrollWidth,
      pageHeight,
      htmlOverflowY: getComputedStyle(doc).overflowY,
      bodyOverflowY: getComputedStyle(document.body).overflowY,
      htmlOverflowX: getComputedStyle(doc).overflowX,
      bodyOverflowX: getComputedStyle(document.body).overflowX,
      options,
      panelWithin: panel.left >= -1 && panel.right <= vw + 1,
      nextWithin: nextRect.top >= 0 && nextRect.bottom <= vh + 1 && nextRect.left >= 0 && nextRect.right <= vw + 1,
      nextHeight: nextRect.height,
      nextHit,
      maxScroll,
      footerReachable,
    };
  })()`);
  assert.ok(mobileAssessment.scrollWidth <= mobileAssessment.vw + 1, `移动端答题页横向溢出 ${mobileAssessment.scrollWidth} > ${mobileAssessment.vw}`);
  assert.ok(!["hidden", "clip"].includes(mobileAssessment.htmlOverflowY) && !["hidden", "clip"].includes(mobileAssessment.bodyOverflowY));
  assert.ok(!["hidden", "clip"].includes(mobileAssessment.htmlOverflowX) && !["hidden", "clip"].includes(mobileAssessment.bodyOverflowX));
  assert.equal(mobileAssessment.options.length, 5);
  for (const option of mobileAssessment.options) {
    assert.ok(option.left >= -1 && option.right <= mobileAssessment.vw + 1, `移动端选项超出视口：${JSON.stringify(option)}`);
    assert.ok(option.height >= 44, `移动端选项高度不足 44px：${option.height}`);
  }
  assert.equal(mobileAssessment.panelWithin, true);
  assert.equal(mobileAssessment.nextWithin, true);
  assert.ok(mobileAssessment.nextHeight >= 44, `移动端下一题按钮高度不足 44px：${mobileAssessment.nextHeight}`);
  assert.equal(mobileAssessment.nextHit, true);
  assert.ok(mobileAssessment.pageHeight > mobileAssessment.vh && mobileAssessment.maxScroll > 0, "移动端答题页应允许自然纵向滚动");
  assert.equal(mobileAssessment.footerReachable, true);

  // 移动端真实点击选项仍自动跳题。
  const mobileBeforeAdvanceClick = await evaluate(`({
    position: document.getElementById('question-position')?.textContent ?? '',
    activeTag: document.activeElement?.tagName ?? null,
    activeId: document.activeElement?.id ?? '',
    visibility: document.visibilityState,
    hasFocus: document.hasFocus(),
  })`);
  await clickOptionByMouse(4);
  await waitUntil("document.getElementById('question-position').textContent === '第 2 / 30 题'", 3000);
  try {
    await waitUntil("document.activeElement?.id === 'question-legend'", 3000);
  } catch (error) {
    const active = await evaluate(`(() => {
      const el = document.activeElement;
      return {
        tag: el?.tagName ?? null,
        id: el?.id ?? '',
        type: el?.getAttribute?.('type') ?? '',
        position: document.getElementById('question-position')?.textContent ?? '',
        feedback: document.getElementById('advance-feedback')?.textContent ?? '',
        feedbackHidden: document.getElementById('advance-feedback')?.hidden ?? null,
        legendTabIndex: document.getElementById('question-legend')?.getAttribute('tabindex'),
        legendFocusTest: (() => {
          const legend = document.getElementById('question-legend');
          legend?.focus({ preventScroll: true });
          return document.activeElement?.id ?? '';
        })(),
        draftIndex: (() => {
          try { return JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}))?.currentIndex ?? null; } catch { return null; }
        })(),
        visibility: document.visibilityState,
        hasFocus: document.hasFocus(),
      };
    })()`);
    const rafProbe = await evaluate(`new Promise((resolve) => {
      let settled = false;
      requestAnimationFrame(() => { settled = true; resolve('fired'); });
      setTimeout(() => { if (!settled) resolve('timeout'); }, 250);
    })`);
    throw new Error(`${error?.message || String(error)}；before=${JSON.stringify(mobileBeforeAdvanceClick)}；active=${JSON.stringify(active)}；raf=${rafProbe}；runtimeErrors=${JSON.stringify(runtimeErrors)}；logErrors=${JSON.stringify(logErrors)}`);
  }
  await sleep(150);

  // prefers-reduced-motion 下缩短延迟。
  await cdp.send("Emulation.setEmulatedMedia", {
    media: "",
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await sleep(40);
  await installAdvanceProbe(3, 0);
  await evaluate("document.querySelectorAll('#answer-options .likert-option')[1].click()");
  await waitUntil("document.getElementById('question-position').textContent === '第 3 / 30 题'", 2000);
  await waitUntil("document.activeElement?.id === 'question-legend'");
  const probeReduced = await readProbe();
  assert.ok(probeReduced.delayMs !== null, "未记录到减少动态效果延迟");
  assert.ok(probeReduced.delayMs >= 40 && probeReduced.delayMs <= 260, `减少动态效果延迟异常：${probeReduced.delayMs}ms`);
  assert.ok(probeReduced.delayMs < probeQ1.delayMs, "减少动态效果应缩短自动跳题延迟");
  await cdp.send("Emulation.setEmulatedMedia", { media: "", features: [] });
  const mobileAdvance = await evaluate(`(() => {
    const draft = JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}));
    return {
      answered: document.getElementById('answered-count').textContent,
      currentIndex: draft.currentIndex,
      answers: draft.answers,
    };
  })()`);
  assert.equal(mobileAdvance.currentIndex, 2);
  assert.match(mobileAdvance.answered, /^2 \/ 30/);
  assert.equal(mobileAdvance.answers[ITEMS[0].id], 4);
  assert.equal(mobileAdvance.answers[ITEMS[1].id], 2);
  await resetScroll();
  await sleep(460);
  await screenshot("assessment-mobile.png");

  // 多类型 E2E：旧 7 题提示、14 题团队角色数字单选、拒绝路径、矩阵、刷新/历史与两类型隔离。
  const TEAM_POINT_PLAN = TEAM_ROLE_QUESTIONS.map((_, questionIndex) => {
    if (questionIndex === 0) return [10, 0, 0, 0, 0, 0, 0, 0];
    if (questionIndex === 1) return [3, 1, 2, 4, 0, 0, 0, 0];
    const points = Array(8).fill(0);
    points[(questionIndex - 2) % 8] = 10;
    return points;
  });
  const expectedTeamAnswers = Object.fromEntries(TEAM_ROLE_QUESTIONS.map((question, questionIndex) => [
    question.id,
    Object.fromEntries(question.roleOrder.map((roleId, statementIndex) => [
      roleId,
      TEAM_POINT_PLAN[questionIndex][statementIndex],
    ])),
  ]));
  const expectedTeamResult = scoreTeamRole(expectedTeamAnswers);
  const legacyTeamRecord = JSON.stringify({
    version: 1,
    type: "team-role",
    status: "draft",
    answers: { q1: { PL: 10, SH: 0, RI: 0, CW: 0, ME: 0, TW: 0, CO: 0, FI: 0 } },
    currentIndex: 0,
    startedAt: "2026-12-27T00:00:00.000Z",
    updatedAt: "2026-12-27T00:01:00.000Z",
    completedAt: null,
  });
  await evaluate(`(() => {
    localStorage.clear();
    localStorage.setItem(${JSON.stringify(TEAM_ROLE_LEGACY_KEY)}, ${JSON.stringify(legacyTeamRecord)});
  })()`);
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1366,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await evaluate(`location.hash = '#team-role/intro'`);
  await reload();
  await waitUntil("document.readyState === 'complete' && !document.getElementById('view-team-intro').hidden", 16000);
  assert.equal(await evaluate("document.querySelector('[data-type-switch=\"team-role\"]').getAttribute('aria-pressed')"), "true");
  assert.equal(await evaluate("location.hash"), "#team-role/intro");
  const teamLegacyNotice = await evaluate(`({
    title: document.getElementById('team-local-state-title').textContent,
    copy: document.getElementById('team-local-state-copy').textContent,
    alertVisible: !document.getElementById('storage-alert').hidden,
    alertText: document.getElementById('storage-alert-text').textContent,
    resultsHidden: document.getElementById('view-team-results').hidden,
    legacyStillThere: localStorage.getItem(${JSON.stringify(TEAM_ROLE_LEGACY_KEY)}) !== null,
  })`);
  assert.match(teamLegacyNotice.title, /旧版 7 题/);
  assert.match(teamLegacyNotice.copy, /14 题/);
  assert.equal(teamLegacyNotice.alertVisible, true);
  assert.match(teamLegacyNotice.alertText, /旧版 7 题/);
  assert.equal(teamLegacyNotice.resultsHidden, true);
  assert.equal(teamLegacyNotice.legacyStillThere, true);
  await screenshot("team-legacy-notice-1366x768.png");
  await screenshot("team-intro-1366x768.png");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 812,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await resetScroll();
  await sleep(120);
  const teamIntroMobile = await evaluate(`({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    actionHeight: document.getElementById('team-primary-action').getBoundingClientRect().height,
  })`);
  assert.ok(teamIntroMobile.scrollWidth <= teamIntroMobile.innerWidth + 1);
  assert.ok(teamIntroMobile.actionHeight >= 44);
  await screenshot("team-intro-375x812.png");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1366,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(150);
  await resetScroll();
  await clickSelectorByMouse("#team-primary-action");
  await waitUntil("!document.getElementById('view-team-assessment').hidden && document.querySelectorAll('#team-statement-grid .team-point-button').length === 88");
  const teamInitial = await evaluate(`(() => {
    const groups = [...document.querySelectorAll('#team-statement-grid .team-statement[role="radiogroup"]')];
    const stored = JSON.parse(localStorage.getItem(${JSON.stringify(TEAM_ROLE_STORAGE_KEY)}) || 'null');
    return {
      fieldset: document.getElementById('team-answer-fieldset').tagName,
      legend: document.getElementById('team-question-legend').tagName,
      groups: groups.length,
      allLabelled: groups.every((group) => Boolean(document.getElementById(group.getAttribute('aria-labelledby')))),
      radios: document.querySelectorAll('#team-statement-grid input[type="radio"]').length,
      ranges: document.querySelectorAll('#team-statement-grid input[type="range"]').length,
      anyRange: document.querySelectorAll('input[type="range"]').length,
      buttons: document.querySelectorAll('#team-statement-grid .team-point-button').length,
      checkedPerGroup: groups.map((group) => group.querySelectorAll('input[type="radio"]:checked').length),
      zeroChecked: groups.every((group) => group.querySelector('input[type="radio"]:checked')?.value === '0'),
      allocationLive: document.getElementById('team-allocation').getAttribute('aria-live'),
      allocationText: document.getElementById('team-allocation').textContent.trim(),
      legacyRemoved: localStorage.getItem(${JSON.stringify(TEAM_ROLE_LEGACY_KEY)}) === null,
      stored,
    };
  })()`);
  assert.equal(teamInitial.fieldset, "FIELDSET");
  assert.equal(teamInitial.legend, "LEGEND");
  assert.equal(teamInitial.groups, 8);
  assert.equal(teamInitial.allLabelled, true);
  assert.equal(teamInitial.radios, 88);
  assert.equal(teamInitial.ranges, 0);
  assert.equal(teamInitial.anyRange, 0);
  assert.equal(teamInitial.buttons, 88);
  assert.deepEqual(teamInitial.checkedPerGroup, Array(8).fill(1));
  assert.equal(teamInitial.zeroChecked, true);
  assert.equal(teamInitial.allocationLive, "polite");
  assert.match(teamInitial.allocationText, /已分配\s*0\s*\/\s*10/);
  assert.match(teamInitial.allocationText, /还差 10 分/);
  assert.equal(teamInitial.legacyRemoved, true);
  assert.equal(teamInitial.stored.version, 2);
  assert.equal(teamInitial.stored.status, "draft");
  assert.equal(Object.keys(teamInitial.stored.answers).length, 14);

  const clickTeamPoint = async (statementIndex, value) => {
    const selector = `#team-statement-grid .team-statement:nth-child(${statementIndex + 1}) .team-point-button[data-value="${value}"]`;
    const info = await clickSelectorByMouse(selector);
    assert.ok(
      info.width >= 44 && info.height >= 44,
      `团队数字按钮不足 44px：${selector} ${info.width}×${info.height}`,
    );
    return info;
  };

  const readTeamQuestionState = () => evaluate(`(() => {
    const statements = [...document.querySelectorAll('#team-statement-grid .team-statement')];
    return {
      position: document.getElementById('team-question-position').textContent.trim(),
      allocation: document.getElementById('team-allocation').textContent.trim(),
      allocationValid: document.getElementById('team-allocation').classList.contains('is-valid'),
      allocationLive: document.getElementById('team-allocation').getAttribute('aria-live'),
      errorHidden: document.getElementById('team-form-error').hidden,
      errorText: document.getElementById('team-form-error').textContent,
      outputs: statements.map((statement) => statement.querySelector('output[data-output]').textContent),
      checked: statements.map((statement) => statement.querySelector('input[type="radio"]:checked')?.value ?? null),
      checkedCount: statements.reduce((count, statement) => count + statement.querySelectorAll('input[type="radio"]:checked').length, 0),
      selectedMarkers: statements.map((statement) => {
        const label = statement.querySelector('input[type="radio"]:checked + .team-point-button');
        if (!label) return null;
        const style = getComputedStyle(label);
        return {
          content: getComputedStyle(label, '::after').content,
          background: style.backgroundColor,
          borderWidth: style.borderTopWidth,
        };
      }),
      activeId: document.activeElement?.id ?? '',
    };
  })()`);

  // 第 1 题：真实鼠标点击数字按钮 10 与 1，合计 11 分，提交必须被拒绝并定位到第 1 题。
  await clickTeamPoint(0, 10);
  await clickTeamPoint(1, 1);
  const q1Over = await readTeamQuestionState();
  assert.match(q1Over.allocation, /已分配\s*11\s*\/\s*10/);
  assert.match(q1Over.allocation, /超出 1 分/);
  assert.equal(q1Over.allocationValid, false);
  assert.equal(q1Over.allocationLive, "polite");
  assert.equal(q1Over.outputs[0], "10");
  assert.equal(q1Over.outputs[1], "1");
  assert.equal(q1Over.checked[0], "10");
  assert.equal(q1Over.checked[1], "1");
  assert.equal(q1Over.checkedCount, 8);
  assert.ok(q1Over.selectedMarkers[0].content.includes("✓"), "选中按钮应有 ✓ 非颜色信号");
  assert.match(q1Over.selectedMarkers[0].borderWidth, /2px/);
  assert.notEqual(q1Over.selectedMarkers[0].background, q1Over.selectedMarkers[2].background);
  await clickSelectorByMouse("#team-submit-assessment");
  await waitUntil("!document.getElementById('team-form-error').hidden && document.getElementById('team-form-error').textContent.includes('超出 10 分')");
  const q1Rejected = await readTeamQuestionState();
  assert.match(q1Rejected.errorText, /第 1 题.*超出 10 分.*多 1 分/);
  assert.equal(q1Rejected.position, "第 1 / 14 题");
  assert.equal(q1Rejected.activeId, "team-question-legend");
  assert.equal(await evaluate("document.getElementById('view-team-results').hidden"), true);

  // 点回 0 即恢复恰好 10 分，错误提示移除，进度和第 1 题导航同步。
  await clickTeamPoint(1, 0);
  const q1Fixed = await readTeamQuestionState();
  assert.match(q1Fixed.allocation, /已分配\s*10\s*\/\s*10/);
  assert.match(q1Fixed.allocation, /恰好 10 分/);
  assert.equal(q1Fixed.allocationValid, true);
  assert.equal(q1Fixed.outputs[1], "0");
  assert.equal(q1Fixed.checked[1], "0");
  assert.equal(q1Fixed.errorHidden, true);
  assert.equal(await evaluate("document.getElementById('team-answered-count').textContent"), "1 / 14 题已分配合格");
  assert.equal(await evaluate("document.querySelectorAll('#team-question-nav .question-dot.is-answered').length"), 1);

  // 键盘：方向键切换选项、空格选择，并验证焦点环完整可见。
  await primeKeyboardModality();
  const teamFocusRing = await evaluate(`(() => {
    const input = document.querySelectorAll('#team-statement-grid .team-statement')[7].querySelector('input[type="radio"]:checked');
    input.focus({ preventScroll: true });
    const label = input.nextElementSibling;
    const panel = document.querySelector('#view-team-assessment .team-question-panel');
    const rect = label.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const styles = getComputedStyle(label);
    const spread = (parseFloat(styles.outlineWidth) || 0) + (parseFloat(styles.outlineOffset) || 0);
    return {
      focusVisible: input.matches(':focus-visible'),
      outlineWidth: parseFloat(styles.outlineWidth) || 0,
      left: rect.left - spread,
      right: rect.right + spread,
      panelLeft: panelRect.left,
      panelRight: panelRect.right,
    };
  })()`);
  assert.equal(teamFocusRing.focusVisible, true, "数字按钮键盘焦点应处于 focus-visible");
  assert.ok(teamFocusRing.outlineWidth >= 3, `数字按钮焦点环不足 3px：${teamFocusRing.outlineWidth}`);
  assert.ok(
    teamFocusRing.left >= teamFocusRing.panelLeft - 0.5
      && teamFocusRing.right <= teamFocusRing.panelRight + 0.5,
    "数字按钮焦点环被裁切",
  );
  const pressKey = async (key, code, windowsVirtualKeyCode, text = undefined) => {
    const payload = {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
      ...(text === undefined ? {} : { text }),
    };
    await cdp.send("Input.dispatchKeyEvent", payload);
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
    });
  };
  await pressKey("ArrowRight", "ArrowRight", 39);
  await waitUntil(`document.querySelectorAll('#team-statement-grid .team-statement')[7].querySelector('input[type="radio"]:checked')?.value === "1"`);
  const q1Arrow = await readTeamQuestionState();
  assert.equal(q1Arrow.outputs[7], "1");
  assert.match(q1Arrow.allocation, /已分配\s*11\s*\/\s*10/);
  assert.match(q1Arrow.allocation, /超出 1 分/);
  await pressKey("ArrowLeft", "ArrowLeft", 37);
  await waitUntil(`document.querySelectorAll('#team-statement-grid .team-statement')[7].querySelector('input[type="radio"]:checked')?.value === "0"`);
  const q1ArrowBack = await readTeamQuestionState();
  assert.equal(q1ArrowBack.outputs[7], "0");
  assert.match(q1ArrowBack.allocation, /恰好 10 分/);
  await primeKeyboardModality();
  await evaluate(`document.querySelectorAll('#team-statement-grid .team-statement')[7].querySelector('input[type="radio"][value="2"]').focus({ preventScroll: true })`);
  await pressKey(" ", "Space", 32, " ");
  await waitUntil(`document.querySelectorAll('#team-statement-grid .team-statement')[7].querySelector('input[type="radio"]:checked')?.value === "2"`);
  const q1Space = await readTeamQuestionState();
  assert.equal(q1Space.outputs[7], "2");
  assert.match(q1Space.allocation, /已分配\s*12\s*\/\s*10/);
  assert.match(q1Space.allocation, /超出 2 分/);
  await clickTeamPoint(7, 0);
  assert.match((await readTeamQuestionState()).allocation, /恰好 10 分/);

  // 第 2 题：故意只分 9 分被拒绝并定位；随后用 3+1+2+4=10 完成。
  await clickSelectorByMouse("#team-next-question");
  await waitUntil("document.getElementById('team-question-position').textContent.trim() === '第 2 / 14 题'");
  assert.equal(await evaluate("document.activeElement?.id"), "team-question-legend");
  await clickTeamPoint(0, 9);
  const q2Under = await readTeamQuestionState();
  assert.match(q2Under.allocation, /已分配\s*9\s*\/\s*10/);
  assert.match(q2Under.allocation, /还差 1 分/);
  await clickSelectorByMouse("#team-submit-assessment");
  await waitUntil("!document.getElementById('team-form-error').hidden && document.getElementById('team-form-error').textContent.includes('不足 10 分')");
  const q2Rejected = await readTeamQuestionState();
  assert.match(q2Rejected.errorText, /第 2 题.*不足 10 分.*还差 1 分/);
  assert.equal(q2Rejected.position, "第 2 / 14 题");
  assert.equal(q2Rejected.activeId, "team-question-legend");
  assert.equal(await evaluate("document.getElementById('view-team-results').hidden"), true);
  await clickTeamPoint(0, 3);
  await clickTeamPoint(1, 1);
  await clickTeamPoint(2, 2);
  await clickTeamPoint(3, 4);
  const q2Done = await readTeamQuestionState();
  assert.deepEqual(q2Done.outputs, ["3", "1", "2", "4", "0", "0", "0", "0"]);
  assert.deepEqual(q2Done.checked, ["3", "1", "2", "4", "0", "0", "0", "0"]);
  assert.match(q2Done.allocation, /已分配\s*10\s*\/\s*10/);
  assert.match(q2Done.allocation, /恰好 10 分/);
  assert.equal(q2Done.allocationValid, true);
  assert.equal(q2Done.errorHidden, true);

  const measureTeamAssessment = () => evaluate(`(() => {
    const panel = document.querySelector('#view-team-assessment .team-question-panel');
    const panelRect = panel.getBoundingClientRect();
    const buttons = [...document.querySelectorAll('#team-statement-grid .team-point-button')];
    const buttonRects = buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
    });
    const rows = [...document.querySelectorAll('#team-statement-grid .team-statement')].map((row) => {
      const rect = row.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height };
    });
    const progressBlock = document.querySelector('#view-team-assessment .progress-copy')?.parentElement;
    const progressCopy = document.querySelector('#view-team-assessment .progress-copy');
    const progressPercent = document.getElementById('team-progress-percent');
    const progressBlockRect = progressBlock?.getBoundingClientRect();
    const progressCopyRect = progressCopy?.getBoundingClientRect();
    const progressPercentRect = progressPercent?.getBoundingClientRect();
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      panel: { left: panelRect.left, right: panelRect.right, top: panelRect.top, bottom: panelRect.bottom, width: panelRect.width },
      buttonCount: buttons.length,
      minButtonWidth: Math.min(...buttonRects.map((rect) => rect.width)),
      minButtonHeight: Math.min(...buttonRects.map((rect) => rect.height)),
      buttonsWithinViewportX: buttonRects.every((rect) => rect.left >= 20 && rect.right <= window.innerWidth - 20),
      buttonsWithinViewportY: buttonRects.every((rect) => rect.top >= 0 && rect.bottom <= window.innerHeight + 0.5),
      rowsWithinPanel: rows.every((rect) => rect.left >= panelRect.left - 0.5 && rect.right <= panelRect.right + 0.5),
      rowsNoOverlap: rows.every((rect, index) => index === 0 || rect.top >= rows[index - 1].bottom - 0.5),
      allButtonsTextFits: buttons.every((button) => button.scrollWidth <= button.clientWidth + 1 && button.scrollHeight <= button.clientHeight + 1),
      rangeCount: document.querySelectorAll('input[type="range"]').length,
      progress: progressBlockRect && progressCopyRect && progressPercentRect ? {
        blockWidth: progressBlockRect.width,
        copyWidth: progressCopyRect.width,
        percentRightGap: progressBlockRect.right - progressPercentRect.right,
      } : null,
    };
  })()`);
  const assertTeamDesktopFit = (layout, label) => {
    const text = `${label} ${JSON.stringify(layout)}`;
    assert.equal(layout.buttonCount, 88, text);
    assert.equal(layout.rangeCount, 0, text);
    assert.ok(layout.minButtonWidth >= 44 && layout.minButtonHeight >= 44, text);
    assert.ok(layout.scrollWidth <= layout.innerWidth + 1, text);
    assert.ok(layout.scrollHeight <= layout.innerHeight + 1, text);
    assert.ok(layout.panel.left >= 20 && layout.panel.right <= layout.innerWidth - 20, text);
    assert.ok(layout.buttonsWithinViewportX, text);
    assert.ok(layout.buttonsWithinViewportY, text);
    assert.ok(layout.rowsWithinPanel && layout.rowsNoOverlap, text);
    assert.ok(layout.allButtonsTextFits, text);
    assert.ok(layout.progress && layout.progress.copyWidth >= layout.progress.blockWidth - 1, text);
    assert.ok(layout.progress.percentRightGap >= -0.5 && layout.progress.percentRightGap <= 1.5, text);
  };

  await resetScroll();
  await sleep(140);
  const teamLayout1366 = await measureTeamAssessment();
  assertTeamDesktopFit(teamLayout1366, "1366×768");
  await screenshot("team-assessment-1366x768.png");
  await primeKeyboardModality();
  await evaluate(`document.querySelector('#team-statement-grid .team-statement:nth-child(4) input[type="radio"]:checked').focus({ preventScroll: true })`);
  await screenshot("team-assessment-1366x768-focus.png");

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await resetScroll();
  await sleep(150);
  const teamLayout1280 = await measureTeamAssessment();
  assertTeamDesktopFit(teamLayout1280, "1280×720");
  await screenshot("team-assessment-1280x720.png");

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 705,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await resetScroll();
  await sleep(150);
  const teamLayout1440 = await measureTeamAssessment();
  assertTeamDesktopFit(teamLayout1440, "1440×705");
  await screenshot("team-assessment-1440x705.png");

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1024,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await resetScroll();
  await sleep(150);
  const teamLayout1024 = await measureTeamAssessment();
  assert.ok(teamLayout1024.scrollWidth <= teamLayout1024.innerWidth + 1, JSON.stringify(teamLayout1024));
  assert.ok(teamLayout1024.minButtonWidth >= 44 && teamLayout1024.minButtonHeight >= 44);
  assert.ok(teamLayout1024.panel.left >= 20 && teamLayout1024.panel.right <= teamLayout1024.innerWidth - 20);
  assert.ok(teamLayout1024.buttonsWithinViewportX && teamLayout1024.rowsWithinPanel && teamLayout1024.rowsNoOverlap);
  assert.ok(teamLayout1024.progress && teamLayout1024.progress.percentRightGap <= 1.5, JSON.stringify(teamLayout1024));
  assert.ok(
    teamLayout1024.scrollHeight >= teamLayout1024.panel.bottom + 20 || teamLayout1024.buttonsWithinViewportY,
    "1024×768 应先自然滚动到可完整看到面板，不裁切按钮",
  );
  await screenshot("team-assessment-1024x768.png");

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 812,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await resetScroll();
  await sleep(160);
  const teamLayout375 = await measureTeamAssessment();
  assert.ok(teamLayout375.scrollWidth <= teamLayout375.innerWidth + 1, JSON.stringify(teamLayout375));
  assert.ok(teamLayout375.minButtonWidth >= 44 && teamLayout375.minButtonHeight >= 44, JSON.stringify(teamLayout375));
  assert.ok(teamLayout375.panel.left >= 20 && teamLayout375.panel.right <= teamLayout375.innerWidth - 20, JSON.stringify(teamLayout375));
  assert.ok(teamLayout375.buttonsWithinViewportX, JSON.stringify(teamLayout375));
  assert.ok(teamLayout375.rowsWithinPanel && teamLayout375.rowsNoOverlap, JSON.stringify(teamLayout375));
  assert.ok(teamLayout375.progress && teamLayout375.progress.copyWidth >= teamLayout375.progress.blockWidth - 1, JSON.stringify(teamLayout375));
  assert.ok(teamLayout375.progress.percentRightGap >= -0.5 && teamLayout375.progress.percentRightGap <= 1.5, JSON.stringify(teamLayout375));
  assert.ok(teamLayout375.scrollHeight > teamLayout375.innerHeight, "375px 应允许自然纵向滚动");
  await screenshot("team-assessment-375x812.png");
  await scrollBelowHeader("#team-question-legend");
  await sleep(140);
  await screenshot("team-questions-375x812.png");

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1366,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await resetScroll();
  await sleep(150);

  // 完成第 3–14 题：每题按映射给 8 条陈述中等分值（轮换位置），保证每题恰好 10 分。
  for (let questionIndex = 2; questionIndex < TEAM_ROLE_QUESTIONS.length; questionIndex += 1) {
    await clickSelectorByMouse("#team-next-question");
    const targetPosition = `第 ${questionIndex + 1} / 14 题`;
    await waitUntil(`document.getElementById('team-question-position').textContent.trim() === ${JSON.stringify(targetPosition)}`);
    const plan = TEAM_POINT_PLAN[questionIndex];
    for (let statementIndex = 0; statementIndex < plan.length; statementIndex += 1) {
      if (plan[statementIndex] > 0) await clickTeamPoint(statementIndex, plan[statementIndex]);
    }
    const state = await readTeamQuestionState();
    assert.match(state.allocation, /已分配\s*10\s*\/\s*10/, `第 ${questionIndex + 1} 题合计异常`);
    assert.match(state.allocation, /恰好 10 分/);
    assert.equal(state.outputs.join(","), plan.join(","));
  }
  assert.equal(await evaluate("document.getElementById('team-next-question').textContent"), "提交并查看矩阵");
  assert.equal(await evaluate("document.getElementById('team-answered-count').textContent"), "14 / 14 题已分配合格");
  assert.equal(await evaluate("document.querySelectorAll('#team-question-nav .question-dot.is-answered').length"), 14);
  await clickSelectorByMouse("#team-next-question");
  await waitUntil("!document.getElementById('view-team-results').hidden && document.querySelectorAll('#team-matrix tbody tr').length === 8");
  await sleep(140);
  const teamMatrix = await evaluate(`(() => ({
    hash: location.hash,
    rows: [...document.querySelectorAll('#team-matrix tbody tr')].map((row) => ({
      code: row.dataset.roleCode,
      total: Number(row.querySelector('[data-total]').dataset.total),
      cells: [...row.querySelectorAll('[data-question]')].map((cell) => Number(cell.textContent)),
      questionIds: [...row.querySelectorAll('[data-question]')].map((cell) => cell.dataset.question),
    })),
    headerColumns: [...document.querySelectorAll('#team-matrix thead th')].map((cell) => cell.textContent.trim()),
    disclaimer: document.querySelector('.team-role-interpretation').innerText,
    summary: document.getElementById('team-result-summary').textContent,
    meta: document.getElementById('team-result-meta').textContent,
    topCards: [...document.querySelectorAll('#team-top-interpretations .team-interpretation-card')].map((card) => card.innerText),
  }))()`);
  assert.equal(teamMatrix.hash, "#team-role/results");
  assert.equal(teamMatrix.rows.length, 8);
  assert.equal(teamMatrix.headerColumns.length, 16);
  assert.deepEqual(teamMatrix.headerColumns.slice(2), Array.from({ length: 14 }, (_, index) => `Q${index + 1}`));
  assert.ok(teamMatrix.rows.every((row) => row.cells.length === 14));
  assert.ok(teamMatrix.rows.every((row) => (
    JSON.stringify(row.questionIds) === JSON.stringify(TEAM_ROLE_QUESTIONS.map((question) => question.id))
  )));
  assert.ok(teamMatrix.rows.every((row) => row.cells.reduce((sum, value) => sum + value, 0) === row.total));
  assert.ok(teamMatrix.rows.every((row, index) => index === 0 || teamMatrix.rows[index - 1].total >= row.total));
  assert.deepEqual(
    teamMatrix.rows.map((row) => ({ code: row.code, total: row.total, byQuestion: row.cells })),
    expectedTeamResult.matrix.map((row) => ({ code: row.code, total: row.total, byQuestion: row.byQuestion })),
  );
  assert.equal(teamMatrix.topCards.length, 3);
  assert.match(teamMatrix.disclaimer, /非官方/);
  assert.match(teamMatrix.disclaimer, /不用于招聘、绩效或人事决策/);
  assert.match(teamMatrix.summary, /14 道题/);
  assert.match(teamMatrix.meta, /team-role/);
  const teamStorageCompleted = await evaluate(`localStorage.getItem(${JSON.stringify(TEAM_ROLE_STORAGE_KEY)})`);
  const teamStoredCompleted = JSON.parse(teamStorageCompleted);
  assert.equal(teamStoredCompleted.version, 2);
  assert.equal(teamStoredCompleted.status, "complete");
  assert.equal(Object.keys(teamStoredCompleted.answers).length, 14);
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(TEAM_ROLE_LEGACY_KEY)})`), null);

  const teamDesktopMatrix = await evaluate(`(() => {
    const scroller = document.querySelector('.team-matrix-scroll');
    const table = document.querySelector('.team-matrix');
    return {
      scrollerClientWidth: scroller.clientWidth,
      scrollerScrollWidth: scroller.scrollWidth,
      tableWidth: table.getBoundingClientRect().width,
    };
  })()`);
  assert.ok(
    teamDesktopMatrix.scrollerScrollWidth <= teamDesktopMatrix.scrollerClientWidth + 1,
    JSON.stringify(teamDesktopMatrix),
  );
  await screenshot("team-results-1366x768.png");
  await scrollBelowHeader("#team-matrix-title");
  await sleep(120);
  await screenshot("team-matrix-1366x768.png");
  await scrollBelowHeader("#team-top-title");
  await sleep(120);
  await screenshot("team-interpretation-1366x768.png");
  await resetScroll();

  // 打印模拟：团队结果必须可见，14 列矩阵不裁切，首列不再 sticky。
  await cdp.send("Emulation.setEmulatedMedia", { media: "print" });
  const teamPrint = await evaluate(`(() => {
    const results = document.getElementById('view-team-results');
    const scroller = document.querySelector('.team-matrix-scroll');
    const table = document.querySelector('.team-matrix');
    const firstHead = document.querySelector('#team-matrix thead th:first-child');
    return {
      resultsDisplay: getComputedStyle(results).display,
      scrollerOverflowX: getComputedStyle(scroller).overflowX,
      tableScrollWidth: table.scrollWidth,
      tableClientWidth: table.clientWidth,
      headPosition: getComputedStyle(firstHead).position,
      columns: table.querySelectorAll('thead th').length,
    };
  })()`);
  await cdp.send("Emulation.setEmulatedMedia", { media: "" });
  assert.equal(teamPrint.resultsDisplay, "block");
  assert.equal(teamPrint.scrollerOverflowX, "visible");
  assert.equal(teamPrint.headPosition, "static");
  assert.ok(teamPrint.tableScrollWidth <= teamPrint.tableClientWidth + 2, JSON.stringify(teamPrint));
  assert.equal(teamPrint.columns, 16);

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 705,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await resetScroll();
  await sleep(140);
  await screenshot("team-results-1440x705.png");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 812,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await resetScroll();
  await sleep(140);
  const teamMobile = await evaluate(`(() => {
    const wrapper = document.getElementById('team-matrix');
    const scroller = document.querySelector('.team-matrix-scroll');
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      matrixLeft: wrapper.getBoundingClientRect().left,
      matrixRight: wrapper.getBoundingClientRect().right,
      scrollerClientWidth: scroller.clientWidth,
      scrollerScrollWidth: scroller.scrollWidth,
    };
  })()`);
  assert.ok(teamMobile.scrollWidth <= teamMobile.innerWidth + 1, JSON.stringify(teamMobile));
  assert.ok(teamMobile.matrixLeft >= 20 && teamMobile.matrixRight <= teamMobile.innerWidth - 20, JSON.stringify(teamMobile));
  assert.ok(teamMobile.scrollerScrollWidth > teamMobile.scrollerClientWidth + 40, "窄屏矩阵应在容器内部横向滚动");
  await screenshot("team-results-375x812.png");
  await scrollBelowHeader("#team-matrix-title");
  await sleep(120);
  await screenshot("team-matrix-375x812.png");
  const teamMobileSticky = await evaluate(`(() => {
    const scroller = document.querySelector('.team-matrix-scroll');
    scroller.scrollLeft = scroller.scrollWidth;
    const scrollerRect = scroller.getBoundingClientRect();
    const roleCell = document.querySelector('#team-matrix tbody th');
    const roleRect = roleCell.getBoundingClientRect();
    return {
      scrollLeft: scroller.scrollLeft,
      roleLeft: roleRect.left,
      scrollerLeft: scrollerRect.left,
      roleRight: roleRect.right,
      scrollerRight: scrollerRect.right,
      pageScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  })()`);
  assert.ok(teamMobileSticky.scrollLeft > 0, JSON.stringify(teamMobileSticky));
  assert.ok(
    teamMobileSticky.roleLeft >= teamMobileSticky.scrollerLeft - 2
      && teamMobileSticky.roleRight <= teamMobileSticky.scrollerRight + 1,
    `首列角色应固定可见：${JSON.stringify(teamMobileSticky)}`,
  );
  assert.ok(teamMobileSticky.pageScrollWidth <= teamMobileSticky.innerWidth + 1);
  await sleep(120);
  await screenshot("team-matrix-375x812-scrolled.png");
  await scrollBelowHeader("#team-top-title");
  await sleep(120);
  await screenshot("team-interpretation-375x812.png");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1366,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await resetScroll();

  const downloadsBeforeTeam = new Set(readdirSync(downloadDir));
  await evaluate("document.getElementById('team-download-json').click(); document.getElementById('team-download-png').click()");
  let teamDownloads = [];
  for (let attempt = 0; attempt < 80; attempt += 1) {
    teamDownloads = readdirSync(downloadDir).filter((name) => !downloadsBeforeTeam.has(name));
    if (teamDownloads.some((name) => name.endsWith(".json")) && teamDownloads.some((name) => name.endsWith(".png"))) break;
    await sleep(100);
  }
  const teamJsonName = teamDownloads.find((name) => name.endsWith(".json"));
  const teamPngName = teamDownloads.find((name) => name.endsWith(".png"));
  assert.ok(teamJsonName && teamPngName, `团队角色导出缺失：${teamDownloads.join(",")}`);
  assert.match(teamJsonName, /^team-role-lab-team-role-/);
  assert.match(teamPngName, /^team-role-lab-team-role-/);
  const teamJsonRaw = readFileSync(join(downloadDir, teamJsonName), "utf8");
  const teamJson = JSON.parse(teamJsonRaw);
  assert.equal(teamJson.type, "team-role");
  assert.equal(teamJson.schema, "team-role-lab-result/team-role-v1");
  assert.equal(teamJson.questionIds.length, 14);
  assert.equal(Object.keys(teamJson.answers).length, 14);
  assert.equal(teamJson.method.itemCount, 14);
  assert.equal(teamJson.matrix.length, 8);
  assert.ok(teamJson.matrix.every((row) => row.byQuestion.length === 14));
  assert.ok(teamJson.matrix.every((row) => row.byQuestion.reduce((sum, value) => sum + value, 0) === row.total));
  assert.deepEqual(
    teamJson.matrix.map((row) => ({ code: row.code, total: row.total, byQuestion: row.byQuestion })),
    expectedTeamResult.matrix.map((row) => ({ code: row.code, total: row.total, byQuestion: row.byQuestion })),
  );
  const teamPngBytes = readFileSync(join(downloadDir, teamPngName));
  assert.deepEqual([...teamPngBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(teamPngBytes.readUInt32BE(16), 1200);
  assert.equal(teamPngBytes.readUInt32BE(20), 1700);
  if (evidenceDir) {
    copyFileSync(join(downloadDir, teamPngName), join(evidenceDir, "team-export-card.png"));
    writeFileSync(join(evidenceDir, "team-export.json"), teamJsonRaw);
  }

  await reload();
  await waitUntil("!document.getElementById('view-team-results').hidden && document.querySelectorAll('#team-matrix tbody tr').length === 8");
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(TEAM_ROLE_STORAGE_KEY)})`), teamStorageCompleted);
  await clickSelectorByMouse("[data-type-switch=\"profile\"]");
  await waitUntil("!document.getElementById('view-intro').hidden");
  assert.equal(await evaluate("location.hash"), "#profile/intro");
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(STORAGE_KEY)})`), null);
  await clickSelectorByMouse("#primary-action");
  await waitUntil("!document.getElementById('view-assessment').hidden");
  await clickOptionByMouse(4);
  await waitUntil("document.getElementById('question-position').textContent === '第 2 / 30 题'", 3000);
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(TEAM_ROLE_STORAGE_KEY)})`), teamStorageCompleted);
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(STORAGE_KEY)}) !== null`), true);
  await clickSelectorByMouse("[data-type-switch=\"team-role\"]");
  await waitUntil("!document.getElementById('view-team-results').hidden && document.querySelectorAll('#team-matrix tbody tr').length === 8");
  await evaluate("history.back()");
  await waitUntil("!document.getElementById('view-assessment').hidden && location.hash === '#profile/assessment'");
  await evaluate("history.forward()");
  await waitUntil("!document.getElementById('view-team-results').hidden && location.hash === '#team-role/results'");
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(TEAM_ROLE_STORAGE_KEY)})`), teamStorageCompleted);

  const teamRoleSummary = {
    questionCount: TEAM_ROLE_QUESTIONS.length,
    roleCount: TEAM_ROLES.length,
    storageKey: TEAM_ROLE_STORAGE_KEY,
    legacyKey: TEAM_ROLE_LEGACY_KEY,
    legacyNotice: teamLegacyNotice.title,
    radioInputsPerQuestion: teamInitial.radios,
    rangeInputs: teamLayout1366.rangeCount,
    matrixRows: teamMatrix.rows.length,
    matrixColumns: teamMatrix.rows[0].cells.length,
    expectedOrder: expectedTeamResult.matrix.map((row) => `${row.code}:${row.total}`),
    viewportFit: {
      "1366×768": teamLayout1366.scrollHeight <= teamLayout1366.innerHeight + 1,
      "1280×720": teamLayout1280.scrollHeight <= teamLayout1280.innerHeight + 1,
      "1440×705": teamLayout1440.scrollHeight <= teamLayout1440.innerHeight + 1,
      "1024×768": {
        scrollHeight: teamLayout1024.scrollHeight,
        innerHeight: teamLayout1024.innerHeight,
        minButtonWidth: teamLayout1024.minButtonWidth,
        minButtonHeight: teamLayout1024.minButtonHeight,
      },
      "375×812": {
        scrollWidth: teamLayout375.scrollWidth,
        innerWidth: teamLayout375.innerWidth,
        scrollHeight: teamLayout375.scrollHeight,
        minButtonWidth: teamLayout375.minButtonWidth,
        minButtonHeight: teamLayout375.minButtonHeight,
      },
    },
    print: teamPrint,
    exports: {
      jsonFile: teamJsonName,
      jsonBytes: teamJsonRaw.length,
      pngFile: teamPngName,
      pngBytes: teamPngBytes.length,
      pngWidth: teamPngBytes.readUInt32BE(16),
      pngHeight: teamPngBytes.readUInt32BE(20),
    },
  };

  const externalRequests = requests.filter((url) => {
    if (url.startsWith("data:") || url.startsWith("blob:")) return false;
    try {
      return new URL(url).origin !== origin;
    } catch {
      return false;
    }
  });
  assert.deepEqual(externalRequests, [], `出现外部网络请求：${externalRequests.join(", ")}`);
  assert.deepEqual(runtimeErrors, [], `运行时异常：${runtimeErrors.join(" | ")}`);
  assert.deepEqual(logErrors, [], `浏览器错误日志：${logErrors.join(" | ")}`);

  const elapsedMs = Date.now() - startedAt;
  assert.ok(elapsedMs < 10 * 60 * 1000, "自动化主流程超过 10 分钟");
  report = {
    ok: true,
    chrome: chromePath,
    origin,
    baseUrl,
    elapsedMs,
    model: {
      dimensions: DIMENSIONS.map((dimension) => ({ id: dimension.id, name: dimension.name })),
      itemCount: ITEMS.length,
      storageKey: STORAGE_KEY,
      legacyKey: LEGACY_KEY,
    },
    autoAdvance: {
      normalDelayMs: probeQ1.delayMs,
      midFeedback: probeQ1.midFeedback,
      reducedDelayMs: probeReduced.delayMs,
    },
    expectedScores: expectedResult.ranked.map((entry) => ({ id: entry.id, name: entry.name, score: entry.score })),
    downloads: {
      jsonFile,
      jsonBytes: exportedRaw.length,
      pngFile,
      pngBytes: pngBytes.length,
    },
    viewportChecks,
    mobile: {
      results: {
        width: mobileResults.innerWidth,
        height: mobileResults.innerHeight,
        scrollWidth: mobileResults.scrollWidth,
        scrollHeight: mobileResults.scrollHeight,
        scrollable: mobileResults.scrollable,
        footerReachable: mobileResults.footerReachable,
      },
      intro: {
        width: mobileIntro.vw,
        height: mobileIntro.vh,
        scrollWidth: mobileIntro.scrollWidth,
        scrollHeight: mobileIntro.scrollHeight,
        scrollable: mobileIntro.scrollable,
      },
      assessment: {
        width: mobileAssessment.vw,
        height: mobileAssessment.vh,
        scrollWidth: mobileAssessment.scrollWidth,
        pageHeight: mobileAssessment.pageHeight,
        nextHeight: mobileAssessment.nextHeight,
        footerReachable: mobileAssessment.footerReachable,
        autoAdvanceAnswers: mobileAdvance.answers,
      },
    },
    compatibility: {
      corruptFallback: corrupt.alertText,
      legacyFallback: legacy.alertText,
      clearPreservedUnrelatedKey: cleared.other,
    },
    teamRole: teamRoleSummary,
    network: {
      requestCount: requests.length,
      externalRequests,
    },
    screenshots,
    checks: [
      "intro metadata, five neutral dimensions, science boundary and zero external resources",
      "empty submission rejected and first radio focused",
      "last question never auto-submits; incomplete submit relocates to first unanswered",
      "mouse change auto-advance with visible ~300ms feedback, legend focus and saved progress",
      "keyboard Space change auto-advance",
      "manual previous cancels pending advance; rapid re-selection advances once",
      "editing an answered question still auto-advances and updates storage",
      "mid-flow reload restores draft, answers and current index",
      "1440×705 / 1440×900 / 1366×768 / 1280×720 / 1280×650: all 30 items and completion prompt fit one screen, controls within viewport and hit-testable",
      "desktop safe gutter: key elements and focus rings keep ≥20px from viewport edges, assessment container centered within 2px, no flush/clipped edges",
      "neutral five-dimension result page, radar SVG, full score table and required disclaimers",
      "JSON v2 and Canvas PNG downloads valid; print styles keep results",
      "retake/clear cancellation preserves data; confirmed clear removes only app keys",
      "corrupt v2 and legacy v1 localStorage fall back safely without migration",
      "375×812 mobile: no horizontal overflow, natural vertical scroll, ≥44px controls, auto-advance and reduced-motion delay",
      "team-role: 14 short original items across 7 themes ×2 rounds, 8 roles balanced per questionnaire, shuffled per-question role mapping, one-click 0–10 radio buttons replacing range sliders",
      "team-role: strict per-question integer sum=10 rejection (<10 and >10), focus relocation to first invalid question, semantic radiogroup state, visible checked/focus-ring states and keyboard selection",
      "team-role: v4 isolated storage, legacy 7-question v3 notice with retake guidance, isolated draft/result restore, history routing and typed 8×14 JSON/PNG export",
      "team-role: 1366×768 / 1280×720 / 1440×705 one-screen assessment fit, 1024×768 natural scroll, 375×812 no horizontal overflow, 44px targets, sticky first matrix column and print without clipped columns",
      "zero external network requests and zero runtime/log errors",
    ],
  };
  writeFileSync(join(outputDir, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  socket.close();
} catch (error) {
  console.error(error?.stack || String(error));
  chromeExit = 1;
} finally {
  cleanup();
}

process.exit(chromeExit ?? 0);
