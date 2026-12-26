# 团队角色数字单选与 14 题扩充验证证据（2026-12-27）

本目录记录 `team-role` 从 7 题滑块版升级为 14 题、0–10 数字单选按钮版的本地与线上真实浏览器证据。截图由最终源码经 Chrome CDP E2E 生成，未经过手工拼接或图像修改。

- 行为保全契约 v5 基线：`ced3eaf`（源码写入前独立提交）
- 实现与测试提交：`4900a44`
- 首轮文档/证据提交与 Pages 部署：`3c95afc`（顺带推送此前遗留的 `fed54ab` 多类型线上证据文档）
- 当前产品规格：[`docs/planning/2026-12-27-team-role-lab-numeric-choice-spec.md`](../../planning/2026-12-27-team-role-lab-numeric-choice-spec.md)
- 行为保全契约：[`docs/planning/behavior-contract-v5.md`](../../planning/behavior-contract-v5.md)

## 复现命令

```bash
node --test tests/*.test.mjs
E2E_SCREENSHOT_DIR=/tmp/trl-numeric-choice-repro node tests/e2e.mjs
node "${CODEX_HOME:-$HOME/.codex}/skill-share/scripts/code_simplicity_gate.mjs" \
  --stage test --changed --require-behavior-preservation
```

## 题库结构与设计理由

- 题量：14 题，7 个主题各两轮：`contribution` 可贡献、`weakness` 可能弱点、`collaboration` 与他人共事、`team-traits` 团队特征、`satisfaction` 满足感、`challenge` 突发困难任务、`friction` 协作问题（Q1–Q7 第一轮，Q8–Q14 第二轮）。
- 每题 8 条陈述，共 112 条且互不重复；每条 10–15 个汉字（规格上限 22），一句话、无职业名词/岗位黑话/绝对化措辞。
- 每题 `roleOrder` 是 8 个角色的独立排列，14 题共 14 种不同排列；每个角色在题库中恰好出现 14 次。
- 扩充理由：7 题时单一情境容易放大某角色的相对分配；双轮 7 主题让总分更稳，同时单题保持 8 行短陈述，不增加答题页高度。
- 分值仍为 0–10 整数：保留 0 才可表达“不适用/0 分”；若最低为 1，8 条最低和为 8，无法表示全部不适用。每题 8 条之和必须恰好等于 10。

## 本地结果摘要

- 单元与行为保全契约：**45 / 45 通过**（`node --test tests/*.test.mjs`）。覆盖 14 题题量、主题两轮、陈述长度与去职业词、14 种不同映射、每角色 14 次、0–10 整数与每题恰好 10、分不足/超出/非整数/缺失拒绝并定位、Q1–Q14 题序、稳定排序、v4 命名空间与旧 v3 键提示、损坏回退、hash 路由、team-role JSON schema，以及 HTML/CSS/JS 不出现 range 控件。
- 本地 Chrome CDP E2E：**通过**，耗时 206.590 秒；共 135 个同源资源请求，**外部请求 0**、**运行时错误 0**、**浏览器错误日志 0**。完整机器报告见 [`local-e2e-report.json`](./local-e2e-report.json)。
- 共享行为保全门：`code-simplicity` 以 `--stage test --changed --require-behavior-preservation` 检查 **PASS**。
- 团队角色交互：真实鼠标点击 0–10 数字按钮立即计分；Q1 点 10 与 1 得 11 分被拒并定位第 1 题，点回 0 合格；方向键与空格可切换并更新当前值/总分；Q2 只分 9 分被拒并定位第 2 题，按 3+1+2+4=10 补满；Q3–Q14 逐题点选，每角色总分、8×14 矩阵、降序与同分稳定顺序均与独立计分结果完全一致。
- 布局：1366×768、1280×720、1440×705 的已答状态 `scrollHeight <= innerHeight + 1` 且无横向溢出；1024×768 与 375×812 自然纵向滚动、无页面横向溢出；所有 88 个数字按钮可见标签 ≥ 44×44px，行不重叠、文字不溢出、进度条标签两端对齐。
- 权威阻断/回退：旧 `team-role-lab:v3:team-role`（7 题）记录只显示“检测到旧版 7 题团队角色记录”提示并阻止混用；保存新草稿后清理旧键；切到 `profile` 后五维草稿/结果/自动跳题正常，再切回 `team-role` 结果仍在，历史前进后退可还原。
- 导出：团队角色 JSON 含 `type: "team-role"`、14 题逐角色分数、14 格矩阵、总分、排名与声明；PNG 为 1200×1700，展示 8×14 完整矩阵与 Top 3 解读。
- 打印：打印媒体下结果页展开、矩阵滚动容器 `overflow-x: visible`、表头不再 sticky，16 列完整展开不裁列。

## 截图索引

### 团队角色主流程

| 文件 | 复核内容 |
| --- | --- |
| [`team-legacy-notice-1366x768.png`](./team-legacy-notice-1366x768.png) | 旧版 7 题记录提示重新测评、不显示结果、不混用 |
| [`team-intro-1366x768.png`](./team-intro-1366x768.png) | 14 题短情境、7 主题两轮、数字点选与非官方边界入口 |
| [`team-intro-375x812.png`](./team-intro-375x812.png) | 移动端入口、类型切换与旧版提示 |
| [`team-assessment-1366x768.png`](./team-assessment-1366x768.png) | 1366×768 单屏：8 行短陈述 + 0–10 单选数字按钮、实时 `已分配 10 / 10 · 恰好 10 分`、选中态填充/粗边/✓ |
| [`team-assessment-1366x768-focus.png`](./team-assessment-1366x768-focus.png) | 数字按钮键盘焦点环完整可见、不被裁切 |
| [`team-assessment-1280x720.png`](./team-assessment-1280x720.png) | 1280×720 保守笔记本视口仍单屏、无裁切 |
| [`team-assessment-1440x705.png`](./team-assessment-1440x705.png) | 1440×705 单屏与安全留白 |
| [`team-assessment-1024x768.png`](./team-assessment-1024x768.png) | 1024×768 自然纵向滚动，按钮 ≥44px、无横向溢出 |
| [`team-assessment-375x812.png`](./team-assessment-375x812.png) | 375×812 移动端进度两端对齐、数字按钮 6+5 换行、≥44px |
| [`team-questions-375x812.png`](./team-questions-375x812.png) | 移动端题干、陈述与按钮选中态可辨 |
| [`team-results-1366x768.png`](./team-results-1366x768.png) | 结果页类型标识、导出、跨类型入口与 8×14 矩阵入口 |
| [`team-matrix-1366x768.png`](./team-matrix-1366x768.png) | 8 行降序、Q1–Q14 表头、每格对应题序、行和等于总分 |
| [`team-results-1440x705.png`](./team-results-1440x705.png) | 1440×705 结果页安全留白与自然滚动 |
| [`team-results-375x812.png`](./team-results-375x812.png) | 375×812 结果操作区与无横向溢出 |
| [`team-matrix-375x812.png`](./team-matrix-375x812.png) | 移动端矩阵在容器内横向滚动，首列角色固定 |
| [`team-matrix-375x812-scrolled.png`](./team-matrix-375x812-scrolled.png) | 滚动到 Q12–Q14 时首列角色仍可见，页面本身不横滚 |
| [`team-interpretation-1366x768.png`](./team-interpretation-1366x768.png) | Top 3 贡献/盲点/协作建议、计分方法与声明 |
| [`team-interpretation-375x812.png`](./team-interpretation-375x812.png) | 移动端解读与边界声明可读 |
| [`team-export-card.png`](./team-export-card.png) | 1200×1700 PNG 结果卡：8×14 完整矩阵 + Top 3 解读 + 声明，无裁列 |
| [`team-export.json`](./team-export.json) | 团队角色 JSON 导出实例（14 题、矩阵、总分、排序与声明） |

### 五维画像回归（默认 type 未改动）

| 文件 | 复核内容 |
| --- | --- |
| [`intro-desktop.png`](./intro-desktop.png) | 五维仍为默认入口，类型切换按钮可见 |
| [`assessment-1366x768.png`](./assessment-1366x768.png) | 1366×768 单屏 Likert 答题 |
| [`assessment-1280x720.png`](./assessment-1280x720.png) | 1280×720 单屏答题 |
| [`assessment-1440x705.png`](./assessment-1440x705.png) / [`assessment-1440x705-focus.png`](./assessment-1440x705-focus.png) | 1440×705 单屏与焦点环 |
| [`assessment-1440x900.png`](./assessment-1440x900.png) / [`assessment-1280x650.png`](./assessment-1280x650.png) | 其他笔记本视口一屏与安全留白 |
| [`assessment-mobile.png`](./assessment-mobile.png) | 375px 移动端答题 |
| [`results-desktop.png`](./results-desktop.png) / [`results-mobile.png`](./results-mobile.png) | 五维雷达、分数与声明未回归 |

## 人工视觉复核

- 1366×768、1280×720、1440×705：数字按钮清晰可辨、彼此不挤压；未选按钮为白底细边、选中按钮为深青填充 + 2px 粗边 + “✓”，非仅颜色区分；D 行焦点环（3px 深色 + 白色间隔）完整落在面板内。
- 1024×768：进入纵向自然滚动，按钮按 11 列满宽展开，无横向滚动条；左右安全留白 ≥20px。
- 375×812：顶部进度文案与百分比分居两端，进度条满宽；每题 0–10 按钮按 6+5 两行排列，最小 46.7×44px，可点；页面无横向滚动。矩阵容器内横向滚动后首列角色保持可见。
- 结果页与导出 PNG：16 列（角色 + 总分 + Q1–Q14）完整展示，无截断；同分 PL/ME 按固定角色顺序稳定排序；非官方/非诊断/不用于招聘绩效声明可见。

## GitHub Pages 线上复核

- 推送 `3c95afc` 后轮询 <https://singlefor.github.io/team-role-lab/>，确认首页从旧版（含“滑块/7 题”）更新为“14 道短情境题 / 7 个主题各两轮 / 数字点选”。
- 在 <https://singlefor.github.io/team-role-lab/> 运行同一套 Chrome CDP E2E：**通过**，耗时 217.019 秒；136 个请求均属站点同源，**外部请求 0**、**运行时错误 0**、**浏览器错误日志 0**。完整机器报告见 [`online-e2e-report.json`](./online-e2e-report.json)。
- 线上复核覆盖五维完整回归、旧版 7 题提示、0–10 数字单选与键盘/焦点环、不足/超出 10 分拒绝并定位、8×14 矩阵与行和/降序、刷新恢复、跨 type 隔离、历史前进后退、JSON/PNG 下载、打印展开、1366×768/1280×720/1440×705 单屏与 1024×768/375×812 自然滚动。
- 本目录截图与 `team-export.json` 已替换为线上复测生成的最新文件，人工复核线上 1366×768 答题与矩阵、375×812 移动端截图，结果与本地一致。

## 已知局限

- 沿用公共的八角色团队角色概念与代码，非任何官方评估或认证，也未获得相关权利人认可。
- 未做本土心理测量学信度、效度、常模或测量不变性验证；14 题原创题库未经独立专家审定或跨群体认知访谈，仅供自我反思与协作对话，不用于招聘、绩效或人事决策。
- 旧版 `team-role-lab:v3:team-role`（7 题滑块版）草稿/结果不迁移，只提示重新测评。
- 1024×768 等较窄桌面与 375px 移动端允许自然纵向滚动；1366×768、1280×720、1440×705 为一屏目标。
