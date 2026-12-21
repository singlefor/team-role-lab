# 团队角色实验室 v2.1 规格：答题页安全留白与自动验收补强

- 状态：已实现并部署（2026-12-22 线上验证通过）
- 日期：2026-12-22
- 替代关系：本规格补充 `2026-12-21-team-role-lab-v2-spec.md` 第 6 节响应式与一屏要求，并替代 `docs/planning/behavior-contract-v2.md` 的验收边界；v2 规格与 v2 契约保留为历史基线。
- 适用仓库：`singlefor/team-role-lab`

## 1. 事故与根因反例

用户截图（约 1440×705 CSS 视口，2880×1410 @2x）显示答题页左侧无安全留白：标题、题号导航、提交按钮贴住或被视口左缘裁切，主卡片从约 344px 处才开始且右边界贴到视口最右端。

修复前用真实 Chrome（1440×705）采集的几何证据：

| 测量项 | 修复前实测 | 期望 |
| --- | --- | --- |
| `.assessment-view` | left=0, right=1440, width=1440 | 居中且有左右安全留白 |
| `.assessment-aside` | left=0, right=310 | left ≥ 20px |
| `.question-panel` | left=344, right=1440 | 左右留白对称且 ≥ 20px |
| `#submit-assessment-primary` | left=0, right=310 | left ≥ 20px |
| 页面滚动条 | scrollHeight=705, scrollWidth=1440 | 仍保持一屏无滚动条 |

根因：桌面答题媒体查询中，`body[data-view="assessment"] main` 设为横向 flex 容器，而子项 `.assessment-view` 同时设置 `flex: 1 1 auto` 与 `width: min(1260px, calc(100% - 40px))`，但没有 `max-width`。flex-grow 将子项撑满 main 的整个宽度，`margin: 0 auto` 与宽度上限失效，左右 gutter 归零，同时 `width` 中的 `100% - 40px` 不再约束最终尺寸。

## 2. 布局修复契约

在 `@media (min-width: 960px) and (min-height: 600px)` 内：

- `main` 作为横向 flex 容器，必须提供左右全局安全 gutter（实现为 `padding-inline: 28px`，与答题态 header 的 28px 水平内边距协调），并允许一屏高度约束。
- `.assessment-view` 必须受 `max-width: 1260px` 限制并可收缩（`width: 100%`），`margin: 0 auto` 真正生效。
- 1440×705、1440×900、1366×768、1280×720、1280×650 下：
  - `scrollHeight <= innerHeight` 且 `scrollWidth <= innerWidth`；
  - 关键元素（header brand/site-nav、aside、panel、题号导航首尾、上一题/下一题/提交/暂存返回按钮、题干、选项、反馈提示）与左右视口边缘距离 ≥ 20px；
  - 主容器/主卡片左右留白对称（差值 ≤ 2px）；
  - 选中态焦点环（含 `outline` 与 `outline-offset`）不被视口或容器裁切；
  - 选项与关键按钮触控高度 ≥ 44px，全部可命中（hit test）。
- 375×812 手机与内高 < 600px 的极矮屏继续允许自然纵向滚动，无横向溢出、无内容裁切。
- 不得用 `overflow: hidden/clip` 掩盖溢出，不得遮挡按钮。

## 3. 自动验收与视觉证据

- `tests/e2e.mjs` 新增安全区/gutter 断言：桌面视口遍历 30 题与最后一题完成提示状态，测量 header、侧栏、主卡片、导航首尾、按钮、选项与焦点环到视口左右边缘的距离，要求 ≥ 20px 且对称差值 ≤ 2px，禁止贴边；保留 no-scroll、hit test、44px 与移动端断言。视口矩阵加入 1440×705。
- 修复后保存 1440×705、1440×900、1366×768、1280×720 真实截图到 `docs/evidence/2026-12-22-assessment-gutter/`，并肉眼检查 header 与内容对齐、侧栏与卡片间距、边缘与 focus ring 是否裁切。
- 记录修复前后像素对比与本轮验证命令、结果。

## 4. Skill 复盘与回填

本次漏检原因：

1. `web-ui-ux-quality` 的 DoD 只写“360/768/1280 响应式无破版、无横滚”，未要求安全留白/居中/贴边检查，且把视觉质量整体划为“人工评审豁免”。
2. E2E 只断言元素 `rect.left >= -1 && rect.right <= vw+1` 与 `scrollWidth/scrollHeight`，`left=0` 或 `right=vw` 仍通过，无法拦截贴边。
3. 测试视口未覆盖带浏览器 UI 的实际笔记本内容高度（如 1440×705），也缺少“真实截图肉眼复核并存入仓库证据”的闭环。

回填规则：补强最接近的共享 skill `web-ui-ux-quality` 验收 DoD，并在 `web-pack` 前端路由条目中注明安全留白验收要求；规则包含多尺寸真实截图肉眼复核、关键容器与视口边缘安全留白且居中、选中态/focus ring 不被裁切、覆盖带浏览器高度的 1440×705 等尺寸、保存截图证据。同步在仓库行为契约与验收记录保留本次反例/触发样例。

## 5. 验证命令与回滚

- `node --test tests/*.test.mjs`
- `node tests/e2e.mjs`
- `E2E_URL=https://singlefor.github.io/team-role-lab/ node tests/e2e.mjs`
- `node "$HOME/.codex/skill-share/scripts/code_simplicity_gate.mjs" --stage test --changed --require-behavior-preservation`
- 回滚：`git revert` 本次布局修复提交即可回到 v2 线上版本；静态页面无服务端数据与账号状态，回滚不改动用户本机 localStorage。

## 6. 验证记录（2026-12-22）

- 行为保全基线：`ffe76bd`（新增本规格与 `behavior-contract-v3.md`，`.code-simplicity.json` 指向 v3）；运行时代码修复提交：`a16cee5bb1f2225178986207e0dc936305f3b675`（`css/styles.css` 安全留白、`js/app.js` 同步聚焦、`tests/e2e.mjs` 安全区断言、README/证据）。
- 单元与契约：`node --test tests/*.test.mjs` → 33 pass / 0 fail；`code_simplicity_gate.mjs --stage test --changed --require-behavior-preservation` → PASS。
- 本地 E2E（`E2E_SCREENSHOT_DIR=/tmp/trl-e2e-shots node tests/e2e.mjs`）→ exit 0（30.6s）：5 组桌面视口 × 30 题 + 最后一题提示全部通过；每组 62 次焦点环检查；1440×705 左右留白 90px、1440×900 为 90px、1366×768 为 53px、1280×720 为 28px、1280×650 为 28px；全部容器左右留白对称差 0px，关键元素最小安全边距 28px，选项最小高度 58px，按钮最小高度 44px。
- 线上部署：`git push origin HEAD:main` 后 GitHub Pages 构建 `status=built`、`commit=a16cee5bb1f2225178986207e0dc936305f3b675`、构建耗时 30.7s；`curl -sI https://singlefor.github.io/team-role-lab/` → `HTTP/2 200`。
- 线上 E2E（`E2E_URL=https://singlefor.github.io/team-role-lab/ node tests/e2e.mjs`）→ exit 0（45.5s）：自动跳题普通模式 307.7ms、减少动态效果 85.1ms，第 121ms 反馈采样仍停在第 1 题且“已记录，即将进入下一题…”可见；5 组视口 `minViewGutter=90/90/53/28/28`、`maxGutterSymmetryDiff=0`、`minElementSafeEdge=28`、`focusRingsChecked=62`、`maxScrollHeight=innerHeight`（705/900/768/720/650）；375×812 移动端 `scrollWidth=375`、结果页/介绍页/答题页自然滚动可达；外部请求 0、运行时/日志错误 0；PNG 282629 字节、JSON v2 有效。
- 截图证据：[docs/evidence/2026-12-22-assessment-gutter/](../../evidence/2026-12-22-assessment-gutter/README.md) 包含修复前后 1440×705/1440×900/1366×768/1280×720、1280×650、移动端、焦点环与线上截图；已逐张肉眼复核，无贴边、无裁切、无遮挡。
- 残留：E2E 仍只覆盖 Chrome 桌面与 375px 模拟视口；未做真实读屏软件与多浏览器视觉矩阵；安全留白常量（20px）与对称容差（2px）按本项目视觉语言设定，其他项目可调整但不可省略检查。
