# 答题页安全留白修复证据（2026-12-22）

对应规格：[docs/planning/2026-12-22-assessment-gutter-hotfix-spec.md](../../planning/2026-12-22-assessment-gutter-hotfix-spec.md) 与行为保全契约 v3。所有截图均由真实 Google Chrome（headless CDP）在本仓库本地静态服务上截取，`before-*` 为修改 CSS 前，`after-*` 为修复后。

## 根因

桌面一屏媒体查询（`min-width: 960px and min-height: 600px`）中，`body[data-view="assessment"] main` 是横向 flex 容器，`.assessment-view` 同时有 `flex: 1 1 auto` 与 `width: min(1260px, calc(100% - 40px))` 却没有 `max-width`。flex-grow 把子项撑到整个 main 宽度，`margin: 0 auto` 与宽度上限失效，左右安全留白归零。

修复：`main` 增加 `justify-content: center` 与 `padding-inline: 28px`；`.assessment-view` 改为 `width: 100%; max-width: 1260px; min-width: 0; margin: 0 auto`，同时保留 `100dvh` 一屏约束与 `padding: clamp(10px, 1.5vh, 18px) 0` 的上下呼吸空间。

## 修复前后留白像素对比

| 视口（CSS px） | 容器左右留白 前 → 后 | aside 左边界 前 → 后 | panel 右边距 前 → 后 | 提交按钮左边界 前 → 后 | 页面 scrollHeight / innerHeight |
| --- | --- | --- | --- | --- | --- |
| 1440×705 | 0 / 0 → 90 / 90 | 0 → 90 | 0 → 90 | 0 → 90 | 705 / 705 → 705 / 705 |
| 1440×900 | 0 / 0 → 90 / 90 | 0 → 90 | 0 → 90 | 0 → 90 | 900 / 900 → 900 / 900 |
| 1366×768 | 0 / 0 → 53 / 53 | 0 → 53 | 0 → 53 | 0 → 53 | 768 / 768 → 768 / 768 |
| 1280×720 | 0 / 0 → 28 / 28 | 0 → 28 | 0 → 28 | 0 → 28 | 720 / 720 → 720 / 720 |
| 1280×650 | 0 / 0 → 28 / 28（注） | 0 → 28 | 0 → 28 | 0 → 28 | 650 / 650 → 650 / 650 |

注：1280×650 的修复后数值来自 `tests/e2e.mjs` 的 `minViewGutter=28`、`maxGutterSymmetryDiff=0`、`minElementSafeEdge=28`；修复前未单独留存该视口截图，根因与 1280×720 相同（旧 `.assessment-view` 铺满 viewport）。

原始几何数据：[before-metrics.json](before-metrics.json)、[after-metrics.json](after-metrics.json)。修复后中位数/最小值（E2E，1440×705 → 1280×650 五组视口，逐题 30 题 + 最后一题提示）：

- 容器左右留白：90 / 90 / 53 / 28 / 28 px，对称差全部 0px；
- 关键元素最小安全边距：全部 28px（≥ 20px 常量，来源为 header brand/site-nav 的 28px 内边距）；
- 焦点环：每组视口检查 62 次（最后一题首尾 + 30 题首尾选项），全部 `focus-visible`、外扩 `outline-width 3px + outline-offset 3px` 后仍在主卡片内且距视口边缘 ≥ 28px；
- 选项最小高度 58px（1280×650），按钮最小高度 44px，全部在视口内且 hit test 通过；
- 修复后 1440×705 选中态焦点环：选项 label 为 `left=467, right=629`，加上 6px 外扩后为 `461..635`（面板 `434..1350`），无裁切。

## 真实截图与肉眼复核

- 修复前：`before-assessment-1440x705.png`（标题/题号导航/提交按钮左边界 0、主卡片右边界贴到 1440）、`before-focus-selected-1440x705.png`。
- 修复后：`after-assessment-1440x705.png`、`after-assessment-1440x900.png`、`after-assessment-1366x768.png`、`after-assessment-1280x720.png`、`after-focus-selected-1440x705.png`（最后一题提示 + 选中态焦点环）。
- 逐张肉眼复核结论：
  - 1440×705：左右各 90px，主卡片与侧栏完整居中，标题、题号导航、提交/暂存按钮、选中态 focus ring 无贴边或裁切；顶部距 header 10.6px，底部留白 10.6px。
  - 1440×900：左右各 90px，侧栏底部按钮与主卡片底部对齐，无横向滚动条。
  - 1366×768：左右各 53px，header brand 与内容左缘节奏协调，最长题干完整显示。
  - 1280×720：左右各 28px，与答题态 header 的 28px 水平内边距一致；五个选项、导航首尾与底部按钮均在视口内。
  - 对比修复前截图：原先左侧 0px 裁切与主卡片右侧贴边消失，页面高度仍等于视口高度，未引入纵向滚动条。

## 验证命令与结果

- `node --test tests/*.test.mjs` → 33 pass / 0 fail（2026-12-22 本地运行）。
- `E2E_SCREENSHOT_DIR=/tmp/trl-e2e-shots node tests/e2e.mjs` → exit 0，耗时约 30.6s；5 组桌面视口全部通过；自动跳题普通模式 303ms、减少动态效果 83.1ms；每组视口检查 62 次焦点环；新增安全区/gutter 断言并保留 no-scroll、hit test、44px、移动端自然滚动断言。
- `node "$HOME/.codex/skill-share/scripts/code_simplicity_gate.mjs" --stage test --changed --require-behavior-preservation` → PASS。
- 线上验证与 Pages 构建状态以规格第 6 节/提交说明为准；截图可由 `E2E_SCREENSHOT_DIR=docs/evidence/2026-12-22-assessment-gutter node tests/e2e.mjs` 重新生成。

## 线上验证（2026-12-22）

- 部署提交：`a16cee5bb1f2225178986207e0dc936305f3b675`；GitHub Pages 最新构建：`status=built`、`commit=a16cee5...`、耗时 30.7s；`curl -sI https://singlefor.github.io/team-role-lab/` → `HTTP/2 200`。
- `E2E_URL=https://singlefor.github.io/team-role-lab/ E2E_SCREENSHOT_DIR=/tmp/trl-online-shots node tests/e2e.mjs` → exit 0（45.5s）。
- 线上 5 组桌面视口（1440×705/1440×900/1366×768/1280×720/1280×650）：`minViewGutter=90/90/53/28/28`、`maxGutterSymmetryDiff=0`、`minElementSafeEdge=28`、`focusRingsChecked=62/组`、`maxScrollHeight` 分别为 705/900/768/720/650（等于 innerHeight）、选项最小高度 58px、按钮最小高度 44px。
- 线上自动跳题：普通模式 307.7ms、reduced-motion 85.1ms；第 121ms 反馈采样仍在第 1 题且提示可见；最后一题不自动提交。
- 线上移动端：375×812 结果页 `scrollWidth=375`、pageHeight 7575 / intro 5610 / assessment 1752，均自然纵向滚动且页脚可达；未出现横向溢出。
- 线上网络与错误：外部请求 0、运行时错误 0、日志错误 0；PNG 282629 字节，JSON `team-role-lab-result/v2` 有效。
- 线上截图：[online-assessment-1440x705.png](online-assessment-1440x705.png)、[online-assessment-1440x705-focus.png](online-assessment-1440x705-focus.png)，与本地修复后截图一致：左右 90px 留白、选中态焦点环完整、最后一题提示与按钮均在视口内。

## 相关 Skill 回填

- `web-ui-ux-quality` 升版至 `2.1.0`：DoD 新增安全留白/居中、focus ring 外扩边界、1440×705/1280×650 实际内容高度、真实截图存证与肉眼复核；记录本次 flex-grow 撑满导致贴边的反例与触发条件。
- `web-pack` 升版至 `1.0.1`：`SKILL.md` 路由规则与 `references/frontend.md` 的 `web-ui-ux-quality` 条目注明上述验收要求。
- `skill-governance.mjs record-change` 与 `record-lesson` 已写入账本；`skill_fingerprint.py --check` 对 web-pack 不再报 F1（剩余 F1 为无关的 code-pack/exchange-data-integrity/ops-pack 既有漂移）。
