import assert from "node:assert/strict";
import test from "node:test";
import {
  STORAGE_KEY,
  clearAssessment,
  createMemoryStorage,
  createNewAssessment,
  loadAssessment,
  parseAssessment,
  saveAssessment,
  validateStoredAssessment,
} from "../js/storage.js";

const validDraft = () => ({
  version: 1,
  status: "draft",
  answers: { "pl-1": 4, "tw-4": 2 },
  currentIndex: 7,
  startedAt: "2026-12-21T08:00:00.000Z",
  updatedAt: "2026-12-21T08:03:00.000Z",
  completedAt: null,
});

test("新测评是合法版本 1 草稿", () => {
  const draft = createNewAssessment(new Date("2026-12-21T08:00:00.000Z"));
  assert.equal(validateStoredAssessment(draft).valid, true);
  assert.equal(loadAssessment(createMemoryStorage({ [STORAGE_KEY]: JSON.stringify(draft) })).issue, null);
});

test("合法草稿保存并恢复", () => {
  const storage = createMemoryStorage();
  const draft = validDraft();
  assert.deepEqual(saveAssessment(storage, draft), { ok: true, issue: null });
  const loaded = loadAssessment(storage);
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.data, draft);
});

test("损坏 JSON、旧版本与缺字段安全回退", () => {
  assert.deepEqual(parseAssessment("{broken"), { data: null, issue: "invalid-json" });
  assert.deepEqual(
    parseAssessment(JSON.stringify({ ...validDraft(), version: 0 })),
    { data: null, issue: "unsupported-version" },
  );
  const missing = { ...validDraft() };
  delete missing.startedAt;
  assert.deepEqual(parseAssessment(JSON.stringify(missing)), { data: null, issue: "invalid-data" });
});

test("未知题号、数组多选、越界位置与完成时间矛盾被拒绝", () => {
  const badValues = [
    { ...validDraft(), answers: { nope: 3 } },
    { ...validDraft(), answers: { "pl-1": [1, 2] } },
    { ...validDraft(), answers: { "pl-1": 6 } },
    { ...validDraft(), currentIndex: 45 },
    { ...validDraft(), status: "complete", completedAt: null },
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
});

test("清空只删除本应用键", () => {
  const storage = createMemoryStorage({
    [STORAGE_KEY]: JSON.stringify(validDraft()),
    "another-app": "keep",
  });
  assert.equal(clearAssessment(storage).ok, true);
  assert.deepEqual(storage.snapshot(), { "another-app": "keep" });
});

