import assert from "node:assert/strict";
import test from "node:test";
import { ITEMS } from "../js/dimensions.js";
import {
  LEGACY_STORAGE_KEYS,
  STORAGE_KEY,
  STORAGE_VERSION,
  clearAssessment,
  createMemoryStorage,
  createNewAssessment,
  loadAssessment,
  parseAssessment,
  saveAssessment,
  validateStoredAssessment,
} from "../js/storage.js";

const LEGACY_KEY = "team-role-lab:v1";
const allAnswers = (value = 3) => Object.fromEntries(ITEMS.map((item) => [item.id, value]));

const validDraft = () => ({
  version: STORAGE_VERSION,
  status: "draft",
  answers: { "curiosity-1": 4, "connection-4": 2 },
  currentIndex: 5,
  startedAt: "2026-12-21T08:00:00.000Z",
  updatedAt: "2026-12-21T08:03:00.000Z",
  completedAt: null,
});

const validComplete = () => ({
  ...validDraft(),
  status: "complete",
  answers: allAnswers(4),
  currentIndex: 29,
  completedAt: "2026-12-21T08:05:00.000Z",
});

test("新测评是合法版本 2 草稿，当前键与旧键分离", () => {
  assert.equal(STORAGE_KEY, "team-role-lab:v2");
  assert.equal(STORAGE_VERSION, 2);
  assert.deepEqual(LEGACY_STORAGE_KEYS, [LEGACY_KEY]);
  const draft = createNewAssessment(new Date("2026-12-21T08:00:00.000Z"));
  assert.equal(validateStoredAssessment(draft).valid, true);
  const loaded = loadAssessment(createMemoryStorage({ [STORAGE_KEY]: JSON.stringify(draft) }));
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.data, draft);
});

test("合法 v2 草稿保存并恢复，并清理旧版键而不碰其他应用键", () => {
  const storage = createMemoryStorage({ [LEGACY_KEY]: "{\"version\":1}", "another-app": "keep" });
  const draft = validDraft();
  assert.deepEqual(saveAssessment(storage, draft), { ok: true, issue: null });
  assert.equal(storage.getItem(LEGACY_KEY), null);
  assert.equal(storage.getItem("another-app"), "keep");
  const loaded = loadAssessment(storage);
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.data, draft);
});

test("完整状态必须包含全部 30 道合法答案与完成时间", () => {
  assert.equal(validateStoredAssessment(validComplete()).valid, true);
  const missingOne = validComplete();
  delete missingOne.answers["reliability-6"];
  assert.deepEqual(validateStoredAssessment(missingOne), { valid: false, reason: "invalid-data" });
  const missingTime = validComplete();
  missingTime.completedAt = null;
  assert.deepEqual(validateStoredAssessment(missingTime), { valid: false, reason: "invalid-data" });
});

test("损坏 JSON、版本不符与缺字段安全回退", () => {
  assert.deepEqual(parseAssessment("{broken"), { data: null, issue: "invalid-json" });
  assert.deepEqual(
    parseAssessment(JSON.stringify({ ...validDraft(), version: 1 })),
    { data: null, issue: "unsupported-version" },
  );
  const missing = { ...validDraft() };
  delete missing.startedAt;
  assert.deepEqual(parseAssessment(JSON.stringify(missing)), { data: null, issue: "invalid-data" });
  assert.deepEqual(parseAssessment(""), { data: null, issue: null });
});

test("旧版 v1 键触发重新测评提示而不映射为 v2 数据", () => {
  const loaded = loadAssessment(createMemoryStorage({
    [LEGACY_KEY]: JSON.stringify({
      version: 1,
      status: "draft",
      answers: { "pl-1": 5 },
      currentIndex: 0,
      startedAt: "2026-12-21T08:00:00.000Z",
      updatedAt: "2026-12-21T08:00:00.000Z",
      completedAt: null,
    }),
  }));
  assert.deepEqual(loaded, { data: null, issue: "legacy-version" });

  const both = createMemoryStorage({
    [LEGACY_KEY]: "{legacy",
    [STORAGE_KEY]: JSON.stringify(validDraft()),
  });
  assert.equal(loadAssessment(both).issue, null);
  assert.equal(loadAssessment(both).data.currentIndex, 5);
});

test("未知题号、数组多选、越界值、位置越界与状态矛盾被拒绝", () => {
  const badValues = [
    { ...validDraft(), answers: { nope: 3 } },
    { ...validDraft(), answers: { "curiosity-1": [1, 2] } },
    { ...validDraft(), answers: { "curiosity-1": 6 } },
    { ...validDraft(), currentIndex: 30 },
    { ...validDraft(), status: "complete" },
    { ...validDraft(), completedAt: "2026-12-21T08:05:00.000Z" },
    { ...validDraft(), startedAt: "yesterday" },
    { ...validDraft(), status: "archived" },
  ];
  for (const value of badValues) {
    assert.equal(validateStoredAssessment(value).valid, false);
  }
});

test("存储异常降级且不伪报成功", () => {
  const broken = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
    removeItem() {
      throw new Error("denied");
    },
  };
  assert.equal(loadAssessment(broken).issue, "storage-unavailable");
  assert.equal(saveAssessment(broken, validDraft()).ok, false);
  assert.equal(clearAssessment(broken).ok, false);
  assert.equal(saveAssessment(createMemoryStorage(), { version: 99 }).ok, false);
});

test("清空删除 v2 与旧版键，只保留其他应用数据", () => {
  const storage = createMemoryStorage({
    [STORAGE_KEY]: JSON.stringify(validDraft()),
    [LEGACY_KEY]: "legacy",
    "another-app": "keep",
  });
  assert.equal(clearAssessment(storage).ok, true);
  assert.deepEqual(storage.snapshot(), { "another-app": "keep" });
});

