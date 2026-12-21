#!/usr/bin/env node
// 零依赖 Chrome CDP 端到端验证：本地起静态站点，不访问任何外部服务。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";

const root = resolve(process.cwd());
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
const chrome = spawn(chromePath, [
  "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-sync",
  "--disable-extensions",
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

  const waitUntil = async (expression, timeoutMs = 8000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(60);
    }
    throw new Error(`等待页面条件超时：${expression}`);
  };

  const reload = async () => {
    const loaded = new Promise((resolveLoaded) => {
      const off = cdp.on("Page.loadEventFired", (event) => {
        if (event) {
          off();
          resolveLoaded();
        }
      });
    });
    await cdp.send("Page.reload", { ignoreCache: true });
    await loaded;
    await waitUntil("document.readyState === 'complete'");
  };

  const screenshot = async (filename, fullPage = false) => {
    await sleep(500);
    const params = { format: "png", captureBeyondViewport: fullPage };
    if (fullPage) {
      const metrics = await cdp.send("Page.getLayoutMetrics");
      const size = metrics.cssContentSize;
      params.clip = { x: 0, y: 0, width: size.width, height: size.height, scale: 1 };
    }
    const result = await cdp.send("Page.captureScreenshot", params);
    const path = join(outputDir, filename);
    writeFileSync(path, Buffer.from(result.data, "base64"));
    return path;
  };

  const startedAt = Date.now();
  await cdp.send("Page.navigate", { url: baseUrl });
  await waitUntil("document.readyState === 'complete' && document.querySelectorAll('#roles-grid .role-card').length === 9");

  const introSnapshot = await evaluate(`({
    title: document.title,
    lang: document.documentElement.lang,
    roles: document.querySelectorAll('#roles-grid .role-card').length,
    disclaimer: document.body.innerText.includes('受 Belbin 团队角色理论启发，非官方测评，未经心理测量学验证，仅供团队协作反思，不用于招聘、绩效或人事决策。'),
    privacy: document.body.innerText.includes('运行时网络请求'),
    resources: performance.getEntriesByType('resource').map((entry) => entry.name)
  })`);
  assert.match(introSnapshot.title, /团队角色实验室/);
  assert.equal(introSnapshot.lang, "zh-CN");
  assert.equal(introSnapshot.roles, 9);
  assert.equal(introSnapshot.disclaimer, true);
  assert.equal(introSnapshot.privacy, true);
  assert.ok(introSnapshot.resources.every((url) => new URL(url).origin === origin));
  const introScreenshot = await screenshot("intro-desktop.png", true);

  await evaluate("document.getElementById('primary-action').click()");
  await waitUntil("!document.getElementById('view-assessment').hidden && document.querySelectorAll('#question-nav button').length === 45");
  assert.equal(await evaluate("document.getElementById('answer-fieldset').tagName"), "FIELDSET");
  assert.equal(await evaluate("document.getElementById('question-legend').tagName"), "LEGEND");
  assert.equal(await evaluate("document.querySelectorAll('input[name=answer]').length"), 5);

  await evaluate("document.getElementById('submit-assessment-primary').click()");
  await waitUntil("!document.getElementById('form-error').hidden");
  assert.match(await evaluate("document.getElementById('form-error').textContent"), /还有 45 道题/);
  await waitUntil("document.activeElement?.getAttribute('type') === 'radio'");
  assert.equal(await evaluate("document.activeElement?.getAttribute('type')"), "radio");
  assert.equal(await evaluate("document.activeElement?.closest('label')?.textContent.includes('非常不同意')"), true);

  const answerPlan = [
    5, 5, 5, 1, 5,
    2, 5, 4, 1, 2,
    3, 3, 3, 3, 3,
    4, 2, 1, 5, 4,
    5, 4, 4, 1, 5,
    5, 5, 4, 1, 5,
    4, 5, 4, 1, 3,
    3, 3, 4, 3, 4,
    2, 2, 3, 2, 3,
  ];
  assert.equal(answerPlan.length, 45);

  for (let index = 0; index < 45; index += 1) {
    await waitUntil(`document.getElementById('question-position').textContent.includes('第 ${index + 1} / 45 题')`);
    await evaluate(`document.querySelector('input[name="answer"][value="${answerPlan[index]}"]').click()`);
    await waitUntil(`document.getElementById('answered-count').textContent.startsWith('${index + 1} / 45')`);

    if (index === 9) {
      await evaluate("document.getElementById('next-question').click()");
      await waitUntil("document.getElementById('question-position').textContent.includes('第 11 / 45 题')");
      await reload();
      await waitUntil("!document.getElementById('view-assessment').hidden && document.getElementById('question-position').textContent.includes('第 11 / 45 题')");
      assert.equal(await evaluate("document.getElementById('answered-count').textContent.startsWith('10 / 45')"), true);
      continue;
    }

    await evaluate("document.getElementById('next-question').click()");
    if (index < 44) {
      await waitUntil(`document.getElementById('question-position').textContent.includes('第 ${index + 2} / 45 题')`);
    }
  }

  await waitUntil("!document.getElementById('view-results').hidden && document.querySelectorAll('#top-three .top-role-card').length === 3");
  const resultsSnapshot = await evaluate(`({
    topThree: [...document.querySelectorAll('#top-three .top-role-card h3')].map((node) => node.textContent),
    rows: document.querySelectorAll('#score-table tbody tr').length,
    firstRow: document.querySelector('#score-table tbody tr')?.innerText.replace(/\\s+/g, ' ').trim(),
    radar: Boolean(document.querySelector('#radar-chart svg[role="img"]')),
    meterValues: [...document.querySelectorAll('#score-table meter')].map((node) => Number(node.value)),
    summary: document.getElementById('result-summary').textContent,
    scoreNote: document.body.innerText.includes('分数仅供参考，侧重偏好而非能力。')
  })`);
  assert.deepEqual(resultsSnapshot.topThree, ["智多星", "凝聚者", "监督员"]);
  assert.equal(resultsSnapshot.rows, 9);
  assert.match(resultsSnapshot.firstRow, /PL/);
  assert.equal(resultsSnapshot.radar, true);
  assert.deepEqual(resultsSnapshot.meterValues, [100, 95, 90, 80, 65, 60, 50, 45, 35]);
  assert.equal(resultsSnapshot.scoreNote, true);
  const resultsScreenshot = await screenshot("results-desktop.png", true);

  await evaluate("document.getElementById('download-json').click()");
  await evaluate("document.getElementById('download-png').click()");
  const downloadDeadline = Date.now() + 12000;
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
  const exported = JSON.parse(readFileSync(join(downloadDir, jsonFile), "utf8"));
  assert.equal(exported.schema, "team-role-lab-result/v1");
  assert.equal(exported.scores.length, 9);
  assert.equal(Object.keys(exported.answers).length, 45);
  const pngBytes = readFileSync(join(downloadDir, pngFile));
  assert.deepEqual([...pngBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(pngBytes.length > 10000);

  await cdp.send("Emulation.setEmulatedMedia", { media: "print" });
  const printSnapshot = await evaluate(`({
    actionsHidden: getComputedStyle(document.querySelector('.results-actions.no-print')).display === 'none',
    resultsVisible: getComputedStyle(document.getElementById('view-results')).display !== 'none'
  })`);
  assert.deepEqual(printSnapshot, { actionsHidden: true, resultsVisible: true });
  await cdp.send("Emulation.setEmulatedMedia", { media: "screen" });

  const retakeCancel = await evaluate(`(() => {
    window.confirm = () => false;
    document.getElementById('retake-assessment').click();
    return { resultsVisible: !document.getElementById('view-results').hidden, stored: Boolean(localStorage.getItem('team-role-lab:v1')) };
  })()`);
  assert.deepEqual(retakeCancel, { resultsVisible: true, stored: true });
  const clearCancel = await evaluate(`(() => {
    window.confirm = () => false;
    document.getElementById('clear-from-results').click();
    return { resultsVisible: !document.getElementById('view-results').hidden, stored: Boolean(localStorage.getItem('team-role-lab:v1')) };
  })()`);
  assert.deepEqual(clearCancel, { resultsVisible: true, stored: true });

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 812,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await reload();
  await waitUntil("!document.getElementById('view-results').hidden");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), true);
  const resultsMobileScreenshot = await screenshot("results-mobile.png", true);

  await evaluate(`(() => {
    window.confirm = () => true;
    document.getElementById('clear-from-results').click();
  })()`);
  await waitUntil("!document.getElementById('view-intro').hidden && localStorage.getItem('team-role-lab:v1') === null");
  assert.match(await evaluate("document.getElementById('storage-alert-text').textContent"), /本地数据已清空/);

  await evaluate("localStorage.setItem('team-role-lab:v1', '{broken')");
  await reload();
  await waitUntil("!document.getElementById('view-intro').hidden && !document.getElementById('storage-alert').hidden");
  const corruptSnapshot = await evaluate(`({
    alert: document.getElementById('storage-alert-text').textContent,
    primary: document.getElementById('primary-action').textContent,
    summary: document.getElementById('local-state-title').textContent
  })`);
  assert.match(corruptSnapshot.alert, /损坏的旧草稿/);
  assert.equal(corruptSnapshot.primary, "开始测评");
  assert.match(corruptSnapshot.summary, /无法读取/);
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), true);
  const introMobileScreenshot = await screenshot("intro-mobile.png", true);

  await evaluate("document.getElementById('primary-action').click()");
  await waitUntil("!document.getElementById('view-assessment').hidden");
  await waitUntil("document.getElementById('storage-alert').hidden");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), true);
  const assessmentMobileScreenshot = await screenshot("assessment-mobile.png", true);

  const externalRequests = requests.filter((url) => {
    if (url.startsWith("data:") || url.startsWith("blob:")) return false;
    try {
      return new URL(url).origin !== origin;
    } catch {
      return false;
    }
  });
  assert.deepEqual(externalRequests, []);
  assert.deepEqual(runtimeErrors, []);
  assert.deepEqual(logErrors, []);

  const elapsedMs = Date.now() - startedAt;
  assert.ok(elapsedMs < 10 * 60 * 1000, "自动化主流程超过 10 分钟");
  report = {
    ok: true,
    chrome: chromePath,
    origin,
    baseUrl,
    elapsedMs,
    questionsAnswered: 45,
    scores: resultsSnapshot.meterValues,
    topThree: resultsSnapshot.topThree,
    downloads: { jsonFile, pngBytes: pngBytes.length },
    network: {
      requestCount: requests.length,
      externalRequests,
    },
    screenshots: [
      introScreenshot,
      resultsScreenshot,
      resultsMobileScreenshot,
      introMobileScreenshot,
      assessmentMobileScreenshot,
    ],
    checks: [
      "desktop intro metadata and zero external resources",
      "incomplete submission rejected and focused on first radio",
      "45-question completion with mid-flow reload recovery",
      "top three, radar SVG, nine-row scores and stable tie order",
      "JSON and Canvas PNG downloads",
      "print media hides controls and keeps results",
      "retake and clear cancellation preserve saved data",
      "375px intro/assessment/results without horizontal overflow",
      "corrupt localStorage warning and blank fallback",
      "clear confirmation removes local storage",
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

