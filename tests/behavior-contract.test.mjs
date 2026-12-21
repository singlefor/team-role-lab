// 行为契约基线测试：应用尚不存在时只校验契约；源码加入后自动执行真实成功与拒绝路径。
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const contractPath = join(root, "docs/planning/behavior-contract-v1.md");
const appExists = existsSync(join(root, "index.html"));

test("B0 行为契约在源码写入前存在且声明成功与真实拒绝路径", () => {
  const contract = readFileSync(contractPath, "utf8");
  assert.match(contract, /## 成功路径/);
  assert.match(contract, /## 真实拒绝路径/);
});

if (!appExists) {
  test("B0 应用源码尚未进入仓库，契约基线冻结", () => {
    assert.equal(existsSync(join(root, "js/scoring.js")), false);
  });
} else {
  const { ITEMS, ROLES } = await import("../js/roles.js");
  const {
    findFirstInvalidItemId,
    scoreAssessment,
    validateAnswers,
  } = await import("../js/scoring.js");
  const {
    STORAGE_KEY,
    clearAssessment,
    createMemoryStorage,
    loadAssessment,
    saveAssessment,
  } = await import("../js/storage.js");

  const neutralAnswers = Object.fromEntries(ITEMS.map((item) => [item.id, 3]));
  const maximumAnswersFor = (roleId) => {
    const answers = { ...neutralAnswers };
    for (const item of ITEMS.filter((candidate) => candidate.roleId === roleId)) {
      answers[item.id] = item.reverse ? 1 : 5;
    }
    return answers;
  };

  test("B1 每个角色都存在合法满分路径", () => {
    for (const role of ROLES) {
      const answers = maximumAnswersFor(role.id);
      assert.equal(validateAnswers(answers).valid, true);
      const result = scoreAssessment(answers);
      assert.equal(result.byRole[role.id].score, 100);
    }
  });

  test("B1 全中立为 50 分且同分排序稳定", () => {
    const result = scoreAssessment(neutralAnswers);
    assert.deepEqual(result.ranked.map((entry) => entry.score), Array(9).fill(50));
    assert.deepEqual(result.ranked.map((entry) => entry.id), ROLES.map((role) => role.id));
  });

  test("B1 合法草稿保存后可无损恢复", () => {
    const storage = createMemoryStorage();
    const saved = saveAssessment(storage, {
      version: 1,
      status: "draft",
      answers: { [ITEMS[0].id]: 5 },
      currentIndex: 3,
      startedAt: "2026-12-21T00:00:00.000Z",
      updatedAt: "2026-12-21T00:01:00.000Z",
      completedAt: null,
    });
    assert.equal(saved.ok, true);
    const loaded = loadAssessment(storage);
    assert.equal(loaded.issue, null);
    assert.deepEqual(loaded.data.answers, { [ITEMS[0].id]: 5 });
    assert.equal(loaded.data.currentIndex, 3);
  });

  test("B1 清空删除持久化键", () => {
    const storage = createMemoryStorage({ [STORAGE_KEY]: "{}" });
    assert.equal(clearAssessment(storage).ok, true);
    assert.equal(storage.getItem(STORAGE_KEY), null);
  });

  test("B2 缺答、多选和越界均被拒绝并定位首题", () => {
    const missing = { ...neutralAnswers };
    delete missing[ITEMS[4].id];
    const missingValidation = validateAnswers(missing);
    assert.equal(missingValidation.valid, false);
    assert.equal(findFirstInvalidItemId(missing), ITEMS[4].id);

    const multi = { ...neutralAnswers, [ITEMS[0].id]: [1, 2] };
    const multiValidation = validateAnswers(multi);
    assert.equal(multiValidation.valid, false);
    assert.equal(findFirstInvalidItemId(multi), ITEMS[0].id);

    const outOfRange = { ...neutralAnswers, [ITEMS[1].id]: 6 };
    assert.equal(validateAnswers(outOfRange).valid, false);
  });

  test("B2 损坏、旧版和未知字段存储安全回退", () => {
    for (const raw of [
      "{broken",
      JSON.stringify({ version: 0, status: "draft", answers: {} }),
      JSON.stringify({
        version: 1,
        status: "draft",
        answers: { unknown: 3 },
        currentIndex: 0,
        startedAt: "2026-12-21T00:00:00.000Z",
        updatedAt: "2026-12-21T00:00:00.000Z",
        completedAt: null,
      }),
    ]) {
      const loaded = loadAssessment(createMemoryStorage({ [STORAGE_KEY]: raw }));
      assert.equal(loaded.data, null);
      assert.match(loaded.issue, /^(invalid-json|unsupported-version|invalid-data)$/);
    }
  });

  test("B2 存储抛错时降级为内存且不伪报成功", () => {
    const throwing = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
      removeItem() {
        throw new Error("blocked");
      },
    };
    assert.equal(loadAssessment(throwing).issue, "storage-unavailable");
    assert.equal(saveAssessment(throwing, {
      version: 1,
      status: "draft",
      answers: {},
      currentIndex: 0,
      startedAt: "2026-12-21T00:00:00.000Z",
      updatedAt: "2026-12-21T00:00:00.000Z",
      completedAt: null,
    }).ok, false);
    assert.equal(clearAssessment(throwing).ok, false);
  });

  test("B3 运行时代码不存在远程资源标签与网络 API", () => {
    const html = readFileSync(join(root, "index.html"), "utf8");
    const jsFiles = [
      "js/app.js",
      "js/export.js",
      "js/navigation.js",
      "js/scoring.js",
      "js/storage.js",
      "js/roles.js",
    ];
    const css = readFileSync(join(root, "css/styles.css"), "utf8");
    assert.doesNotMatch(html, /<script[^>]+src=["']https?:/i);
    assert.doesNotMatch(
      html,
      /<link[^>]+rel=["'](?:stylesheet|preload|modulepreload|prefetch|icon)["'][^>]+href=["']https?:/i,
    );
    assert.doesNotMatch(html, /<(?:img|source|iframe)[^>]+src=["']https?:/i);
    assert.doesNotMatch(css, /(?:url\(|@import\s+)["']?https?:/i);
    for (const file of jsFiles) {
      const source = readFileSync(join(root, file), "utf8");
      assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/);
    }
  });
}

