# 多 type 测评本地验证证据（2026-12-27）

本目录记录 `profile` 五维协作画像与 `team-role` 团队角色双类型版本的本地真实浏览器证据。截图由最终源码通过 Chrome CDP E2E 生成，未经过手工拼接或图像修改。

- 行为契约基线：`e6eb088`（源码写入前独立提交）
- 实现提交：`1adf9cd`
- 首轮文档/证据提交与 Pages 部署：`04f0ffc`

## 复现命令

```bash
node --test tests/*.test.mjs
E2E_SCREENSHOT_DIR=/tmp/trl-e2e-types-repro node tests/e2e.mjs
node "${CODEX_HOME:-$HOME/.codex}/skill-share/scripts/code_simplicity_gate.mjs" \
  --stage test --changed --require-behavior-preservation
```

## 结果摘要

- 单元与行为保全契约：**45 / 45 通过**。覆盖角色映射、0–10 整数与每题恰好 10 分、不足/超出/非整数/缺失拒绝、矩阵题序、稳定排序、命名空间与旧 key 兼容、损坏回退、hash 路由和 team-role JSON schema。
- 本地 Chrome CDP E2E：**通过**，耗时 38.394 秒；共发起 120 个同源资源请求，**外部请求 0**，**运行时错误 0**，**浏览器错误日志 0**。完整机器报告见 [`local-e2e-report.json`](./local-e2e-report.json)。
- 共享行为保全门：`code-simplicity` 以 `--changed --require-behavior-preservation` 检查 **PASS**。
- 五维回归：原有鼠标/键盘自动跳题、约 300ms 与减少动态效果约 80ms 延迟、最后一题不自动提交、五类笔记本视口一屏、安全留白、损坏恢复、导出与 375px 移动端断言全部继续通过。
- 团队角色：故意提交超过 10 分与不足 10 分时均拒绝并聚焦第一道不合格题；7 题各分配 10 分后生成 8×7 矩阵；刷新恢复、历史前进后退、JSON/PNG 导出及与五维草稿的隔离均通过。
- 团队角色布局：1366×768 与 1280×720 的已答状态 `scrollHeight <= innerHeight + 1`，无横向溢出；375×812 无横向溢出，滑块与加减按钮高度均不小于 44px；滑块键盘焦点环外扩后仍完整位于题目面板内。

## 截图索引

### 五维画像回归

| 文件 | 复核内容 |
| --- | --- |
| [`intro-desktop.png`](./intro-desktop.png) | 五维仍为默认入口，类型切换可见，原有介绍结构保留 |
| [`assessment-1366x768.png`](./assessment-1366x768.png) | 1366×768 单屏答题与安全留白 |
| [`assessment-1440x705-focus.png`](./assessment-1440x705-focus.png) | 1440×705 单屏与选项焦点环 |
| [`assessment-mobile.png`](./assessment-mobile.png) | 375px 自然纵向滚动与可达控件 |
| [`results-desktop.png`](./results-desktop.png) | 五维雷达、连续分数与边界声明 |
| [`results-mobile.png`](./results-mobile.png) | 五维移动端结果 |

### 团队角色主流程

| 文件 | 复核内容 |
| --- | --- |
| [`team-intro-1366x768.png`](./team-intro-1366x768.png) | 显式入口、10 分分配规则与非官方边界 |
| [`team-intro-375x812.png`](./team-intro-375x812.png) | 移动端入口与清晰类型选择 |
| [`team-assessment-1366x768.png`](./team-assessment-1366x768.png) | 8 条两列陈述、实时 `10 / 10`、导航与单屏布局 |
| [`team-assessment-1280x720.png`](./team-assessment-1280x720.png) | 保守笔记本视口保持单屏、无裁切 |
| [`team-assessment-1366x768-focus.png`](./team-assessment-1366x768-focus.png) | 范围滑块的可见焦点环 |
| [`team-assessment-375x812.png`](./team-assessment-375x812.png) | 移动端进度、题号与固定提示 |
| [`team-questions-375x812.png`](./team-questions-375x812.png) | 移动端陈述、滑块、加减按钮与当前值 |
| [`team-results-1366x768.png`](./team-results-1366x768.png) | 类型标识、矩阵入口、导出与跨类型入口 |
| [`team-results-1440x705.png`](./team-results-1440x705.png) | 1440×705 结果页自然滚动与安全留白 |
| [`team-results-375x812.png`](./team-results-375x812.png) | 移动端结果操作区 |
| [`team-matrix-1366x768.png`](./team-matrix-1366x768.png) | 角色代码/名称、总分、Q1–Q7 表头与降序矩阵 |
| [`team-matrix-375x812.png`](./team-matrix-375x812.png) | 移动端矩阵无横向溢出 |
| [`team-interpretation-1366x768.png`](./team-interpretation-1366x768.png) | Top 3 贡献/盲点/建议、计分方法与非官方声明 |
| [`team-interpretation-375x812.png`](./team-interpretation-375x812.png) | 移动端可读解读与边界声明 |

## 人工视觉复核

- 已逐张查看桌面、移动端入口、答题、焦点、矩阵与 Top 3 截图，确认类型标签、矩阵列头、行总分和边界声明清晰可读。
- 首轮复核发现团队角色答题区继承了浏览器默认 `fieldset` 边框，并且入口大标题末尾出现孤字换行；两者已在最终截图中修正。
- 移动端矩阵保留 Q1–Q7 七列并按页面自然纵向滚动，不裁切或隐藏得分；页面总宽始终等于视口宽。

## GitHub Pages 线上复核

- 部署后轮询到线上标题与双 type DOM（含 `data-type-switch="team-role"`）更新，确认 Pages 已发布新版本。
- 在 <https://singlefor.github.io/team-role-lab/> 运行同一套 Chrome CDP E2E：**通过**，耗时 42.754 秒；121 个请求均属站点同源，**外部请求 0**，**运行时错误 0**，**浏览器错误日志 0**。
- 线上复核覆盖五维完整回归、团队角色严格 10 分拒绝/定位、8×7 矩阵、刷新恢复、跨 type 隔离、历史前进后退、JSON/PNG 下载、1366×768/1280×720 单屏和 375×812 移动端。完整机器报告见 [`online-e2e-report.json`](./online-e2e-report.json)。
