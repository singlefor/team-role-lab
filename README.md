# 团队角色实验室 Team Role Lab

一个隐私优先、零运行时依赖的静态自评 Web 应用：用 30 道通用原创中文陈述，从 5 个中性、连续的维度帮你看清自己的协作倾向，而不是把你归入某一种人格或角色标签。

线上地址：<https://singlefor.github.io/team-role-lab/>

> 受大五人格维度研究启发，非官方测评，未经本土心理测量学验证，仅供自我反思与协作对话，不用于招聘、绩效或人事决策。

## 项目定位与重构原因

初版（v1）曾借鉴 Belbin 团队角色理论，用 45 道题给出九种团队角色排序。用户反馈与第二轮调研都指向三个问题：

- **不应用单一标签定义一个人**：把“智多星”等角色名作为结果身份，会强化类型化、巴纳姆效应和刻板印象；MBTI 二分类型、九型人格与 Belbin 九角色的独立心理测量证据均存在明显争议。
- **题目必须跨行业、跨人群通用**：学生、家庭照护者、自由职业者与任何行业都应能自然作答；题面不出现职业名词、岗位术语、行业黑话或“有工作/带团队”的预设。
- **结果应可解释、可质疑、可修正**：连续维度的分数条、雷达图、逐维行为解读与协作建议，比“你属于哪一种”更适合反思。

完整调研见 [docs/research/README.md](docs/research/README.md)（3 轮调研、33 个可核查链接，其中 25 篇 DOI 文献与 8 个官方/机构页面）；候选方案对比见 [docs/research/03-feedback-ethics-and-decision.md](docs/research/03-feedback-ethics-and-decision.md)；原站分析与设计取舍见 [docs/analysis.md](docs/analysis.md)。

## 测评模型

v2 采用 **5 个中性连续维度 × 每维 6 题 = 30 道原创通用陈述**，每题 5 点 Likert（非常不同意 → 非常同意），每维含 2 道反向题，预计 5–7 分钟完成：

| 维度 ID | 中性维度名 | 观察焦点 |
| --- | --- | --- |
| `curiosity` | 好奇探索 | 对新信息、新联系与多种可能的开放程度 |
| `order` | 条理执行 | 计划、安排、持续推进与收尾的倾向 |
| `connection` | 协作联结 | 倾听、顾及他人与让合作顺畅的倾向 |
| `stability` | 情绪稳定 | 面对变化、压力与小挫折时的平衡与恢复 |
| `reliability` | 审慎可靠 | 对承诺、事实、他人利益与修正错误的关注 |

题库要求（由 `tests/behavior-contract.test.mjs` 与 `tests/scoring.test.mjs` 防回归）：

- 全部陈述为原创，不复刻原站、Belbin、BFI-2、HEXACO 或其他受许可约束的题项；
- 情境覆盖学习、生活、社交、兴趣探索、日常协作与志愿活动；不出现 `程序员、产品经理、运营、设计、销售、教师、医生、律师、财务` 等职业名词，也不使用岗位术语、行业黑话、绝对化措辞或“工作/同事/领导/带团队”预设；
- 采用可观察行为陈述，降低社会赞许式自夸；初中以上可读；
- 维度名朴素中性，运行时不出现旧角色名或 `PL/CO` 等角色代码。

计分规则完全公开：正向题保留 1–5 原值，反向题按 `6 - 原值` 转换；每维 6 题原始分 6–30，归一化为 `Math.round((rawScore - 6) / 24 × 100)`，得到 0–100。全选中立（3）时为 50 分；结果按分数降序排列，同分按固定维度顺序稳定输出，不引入随机性。

## 结果页

- 中性标题 **“你的协作风格画像”**，不使用任何单一角色、类型或人格代码作为身份。
- 五维雷达图（内联 SVG，无第三方库）、全量分数表（`<meter>` + 数字）与五个维度卡片。
- 每个维度都给出：本次得分、典型贡献、可能的盲点、协作建议、适合的环境，以及得分较低时的补充说明与“如何与不同倾向的人协作”。
- 固定声明：这是本次自评的倾向，不是能力、人格定论或诊断；未经本土心理测量学验证；不用于招聘、绩效或人事决策。
- 可在本机生成 1200×1500 PNG 结果卡片、导出 `team-role-lab-result/v2` JSON，并提供打印样式（隐藏操作区、保留结果与声明）。

## 交互、无障碍与响应式

- **选择后自动跳下一题**：由原生 `change` 事件驱动（鼠标、触屏、键盘选中均生效），不监听 `keydown`，避免方向键切换焦点时误跳。
- **可见反馈与单定时器守卫**：选中后先更新进度、题号和本地保存，显示约 300ms 的“已记录，即将进入下一题…”反馈再跳转；`prefers-reduced-motion: reduce` 时缩短为约 80ms。新的选择、题号导航、上一题/下一题、返回首页与提交都会取消旧定时器，防止重复跳题或与手动导航竞争。
- **焦点与播报**：自动进入下一题后在渲染时同步聚焦新题干 `legend`（不依赖后台会被暂停的 `requestAnimationFrame`），同步更新进度与 `aria-live` 状态；保留题号导航、上一题/下一题按钮；回改已答题也遵循同一规则。
- **最后一题不自动提交**：停留在第 30 题，提示“全部 30 题已答完，请点击‘检查并查看结果’提交”并突出提交按钮；若仍有缺答，提示缺答数量，点击提交会拒答并定位、聚焦题库顺序中的第一道未答/非法题。
- **笔记本一屏答题与安全留白**：在 `min-width: 960px` 且 `min-height: 600px` 时使用 `100dvh` 弹性布局 + `clamp()` + 小高度媒体查询压缩间距；`main` 提供左右 28px 全局安全内边距，`.assessment-view` 以 `max-width: 1260px` + `margin: 0 auto` 居中。在 1440×705、1440×900、1366×768、1280×720 与保守的 1280×650 下，遍历全部 30 题及最后一题提示状态都满足 `scrollHeight <= innerHeight`、`scrollWidth <= innerWidth`；关键元素与视口左右边缘距离 ≥ 20px、主容器左右留白对称（差值 ≤ 2px）、选中态焦点环外扩后不被裁切；题干、五个选项、进度、导航与操作按钮都在视口内且可命中，选项与关键按钮高度 ≥ 44px；不使用 `overflow: hidden` 裁切内容。
- **小屏与超矮窗口**：宽度 < 960px 或内高 < 600px 时恢复自然纵向滚动；375×812 移动端无横向溢出，内容完整可达。
- 介绍页与结果页在内容超出视口时允许自然滚动，不隐藏或裁切正文与声明。
- 原生 `fieldset`/`legend`/单选组、跳转主内容链接、可见焦点样式与 `prefers-reduced-motion` 支持。

## 隐私与本地数据

- 纯静态站点，无后端、无账号、无 Cookie、无统计/追踪、无外部字体、CDN、远程脚本或图片；运行时网络请求为 0。
- 严格 CSP：`default-src 'self'`、`script-src 'self'`、`style-src 'self'`、`img-src 'self' data: blob:`、`connect-src 'none'`、`font-src 'self'`；全部资源使用相对路径，适配 `/team-role-lab/` 子路径。
- 当前唯一存储键：`team-role-lab:v2`（`version: 2`）。草稿在每次选择、跳题时自动保存，刷新或重新打开可从原位置续答；完成后结果可随时打开、重新计算与导出。
- 旧版键 `team-role-lab:v1` 不会被迁移或套用到新题目：页面会提示“上一版九角色测评记录…请重新测评”，安全回退为空白状态。
- 损坏 JSON、版本不符、未知题号、非法答案、越界位置或存储异常均安全降级，不伪造默认答案；存储被禁用时降级为仅当前页面状态并明确提示。
- “重新测评”和“清空本地数据”均需原生确认；取消不改变数据；确认清空会删除 v2 与旧版 v1 键，但不触碰其他应用键。

## 本地运行

项目没有安装步骤和运行时依赖。仓库根目录启动任一静态文件服务器即可：

```bash
python3 -m http.server 4173
```

打开 <http://127.0.0.1:4173/>。请通过 HTTP 服务访问，不要直接双击 `index.html`，因为浏览器通常会阻止 `file://` 下的 ES Modules。

## 测试与验证

需要 Node.js 22+ 与本地 Google Chrome，无需 `npm install`：

```bash
# 单元测试 + 行为保全契约（共 33 项）
node --test tests/*.test.mjs

# 仅纯函数与持久化测试
npm run test:unit

# 仅行为保全契约
npm run test:contract

# 真实 Chrome CDP 端到端流程（本地静态服务器）
npm run test:e2e

# 对已部署站点执行同一套真实浏览器流程
E2E_URL=https://singlefor.github.io/team-role-lab/ node tests/e2e.mjs
```

测试覆盖：

- 每维 100 分路径、反向计分、全中立 50 分、稳定排序与输入顺序无关；缺答、越界、字符串、小数、多选与未知键拒绝，首题定位正确。
- 合法 v2 草稿往返、损坏 JSON、版本不符、旧版 v1 键隔离、存储异常降级、取消/确认清空边界。
- 题库通用性防回归：职业/岗位词表、岗位预设均不得进入题面与维度解释；运行时代码不得出现旧角色名、角色代码、远程资源标签或网络 API。
- 自动跳题纯函数与状态守卫：300ms/80ms 延迟、最后一题停留、非法题号拒绝、手动导航取消旧定时器、连续改选不重复跳转。
- 真实 Chrome：介绍页 → 空提交定位 → 缺答时最后一题提交定位 → 鼠标与键盘选中自动跳题及焦点/进度/存储验证 → 取消竞争与连续改选 → 回改已答题 → 中途刷新恢复 → 最后一题不自动提交 → 一屏遍历 30 题与完成提示 → 提交进入五维结果页 → JSON/PNG 下载与打印 → 取消/确认清空 → 损坏与旧版存储回退 → 375px 移动端与减少动态效果 → 外部请求 0。
- 一屏视口断言：1440×705、1440×900、1366×768、1280×720、1280×650 下 `scrollHeight <= innerHeight`、`scrollWidth <= innerWidth`、关键控件在视口内、命中测试通过且高度 ≥ 44px；安全区断言要求关键元素左右距视口边缘 ≥ 20px、容器左右留白对称差值 ≤ 2px、每道题首尾选项的 focus ring 外扩边界均不裁切。
- 视觉证据：修复前后真实 Chrome 截图与几何数据保存在 [docs/evidence/2026-12-22-assessment-gutter/](docs/evidence/2026-12-22-assessment-gutter/)；可用 `E2E_SCREENSHOT_DIR=docs/evidence/2026-12-22-assessment-gutter node tests/e2e.mjs` 重新生成 E2E 截图。

任何可运行源码变更都必须先通过共享行为保全门。仓库 `.code-simplicity.json` 已绑定 `docs/planning/behavior-contract-v3.md`（在本次布局修复源码写入前单独提交为 Git 基线；v2 契约保留为历史）：

```bash
node "${CODEX_HOME:-$HOME/.codex}/skill-share/scripts/code_simplicity_gate.mjs" \
  --stage test --changed --require-behavior-preservation
```

## 目录结构

```text
.
├── index.html                     # 入口、SEO、CSP 与语义结构
├── assets/                        # 本地 Logo、favicon、OG SVG
├── css/styles.css                 # 五维视觉、响应式、一屏答题、减少动态效果与打印
├── js/
│   ├── dimensions.js              # 五个中性维度与 30 道原创题（内容唯一事实源）
│   ├── scoring.js                 # 纯函数校验、反向计分与稳定排序
│   ├── navigation.js              # 自动跳题延迟与最后一题边界（纯函数）
│   ├── storage.js                 # v2 schema、旧版回退、内存降级与清空
│   ├── export.js                  # JSON 数据与本地 Canvas PNG
│   └── app.js                     # 状态、焦点、交互、提示与导出编排
├── tests/
│   ├── scoring.test.mjs
│   ├── storage.test.mjs
│   ├── navigation.test.mjs
│   ├── behavior-contract.test.mjs
│   └── e2e.mjs                    # 零依赖 Chrome CDP 自动化
├── docs/
│   ├── analysis.md                # 原站分析、证据与 v1/v2 设计取舍
│   ├── research/                  # 3 轮调研来源、结论与候选对比
│   └── planning/                  # 规格、历史规格与冻结行为契约
├── .nojekyll                      # GitHub Pages 原样发布
├── .code-simplicity.json          # 行为保全门配置
├── package.json                   # 仅含脚本，无 dependencies
└── LICENSE                        # MIT
```

## 部署

站点由 `main` 分支根目录直接发布到 GitHub Pages，不需要构建：

1. 仓库 Settings → Pages 的 Source 选择 `Deploy from a branch`；
2. Branch 选择 `main`，目录选择 `/ (root)`；
3. `.nojekyll` 阻止 Jekyll 处理，所有 URL 使用相对路径，适配 `/team-role-lab/` 子路径。

可通过 GitHub REST API 创建或更新 Pages 配置（等价 JSON）：

```json
{"source":{"branch":"main","path":"/"}}
```

推送后等待 Pages 构建，再核验：

```bash
curl -sI https://singlefor.github.io/team-role-lab/
curl -fsSL https://singlefor.github.io/team-role-lab/ | rg '团队角色实验室'
E2E_URL=https://singlefor.github.io/team-role-lab/ node tests/e2e.mjs
```

回滚：代码回滚使用 `git revert <提交>` 后重新推送 `main`；若需立即下线，可在仓库 Settings → Pages 中取消发布。回滚只影响静态站点，服务端没有用户答案，也不影响用户已下载到本机的 PNG/JSON 文件。

## 已知局限

- 未经本土心理测量学验证：没有中文常模、重测信度、内部一致性、结构效度或测量不变性证据，也不提供诊断或能力判断。
- 30 题短量表只适合粗略的相对倾向与自我反思，不能用于招聘、晋升、淘汰、绩效考核或任何高利害决策。
- 自评会受当下状态、社会赞许、自我认知与情境影响；重复测评有变化是正常的。
- 五个维度并非互斥类型，但分数呈现仍可能被误读为“越高越好”；页面已反复说明高/低都不等于能力高低，用户仍需自行保留这一边界。
- 调研结论基于公开文献与官方材料（2026-12-21 记录），没有进行独立人工复核或本土认知访谈。
- 本地数据与浏览器及站点来源绑定；清理浏览器数据或更换设备后不会同步。旧版 v1 记录不会迁移到 v2。
- `:has()`、`<meter>`、`color-mix()`、`100dvh` 等现代 CSS/HTML 特性在很旧的浏览器上可能退化；ES Modules 需要经 HTTP 访问。
- Open Graph 图片使用本地 SVG；部分社交平台更偏好 PNG/JPEG，可能退回文字卡片。

## 文档与许可

- 原站分析与 v1/v2 设计取舍：[docs/analysis.md](docs/analysis.md)
- 调研索引与结论：[docs/research/README.md](docs/research/README.md)
- 当前产品规格：[docs/planning/2026-12-21-team-role-lab-v2-spec.md](docs/planning/2026-12-21-team-role-lab-v2-spec.md)
- 当前行为保全契约：[docs/planning/behavior-contract-v2.md](docs/planning/behavior-contract-v2.md)
- 历史 v1 规格与契约：[docs/planning/2026-12-21-team-role-lab-spec.md](docs/planning/2026-12-21-team-role-lab-spec.md)、[docs/planning/behavior-contract-v1.md](docs/planning/behavior-contract-v1.md)

本项目以 [MIT License](LICENSE) 发布。Belbin 是相关权利人的名称，仅出现在调研与历史分析中；本项目不使用其作为产品名，也不代表获得认可或授权。
