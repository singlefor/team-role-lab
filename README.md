# 团队角色实验室 Team Role Lab

一个隐私优先、零运行时依赖的静态自评 Web 应用，支持两套相互隔离的原创测评：默认用 30 道通用陈述给出五维协作画像；也可显式切换到 14 题团队角色测评，直接点选 0–10 数字给分，查看 8 个角色 × 14 道题的分配矩阵。

线上地址：<https://singlefor.github.io/team-role-lab/>

> 五维画像受大五维度研究启发；团队角色受公共团队角色理论启发。两者均为非官方自评，未经本土心理测量学验证，仅供自我反思与协作对话，不用于招聘、绩效或人事决策。

## 多类型测评

| type | 入口 | 题目与结果 | 本地存储 |
| --- | --- | --- | --- |
| `profile`（默认） | `#profile/intro` | 30 题五维中性连续画像、雷达图与解释 | `team-role-lab:v2` |
| `team-role` | `#team-role/intro` | 14 道短情境题、0–10 数字点选、8×14 分数矩阵与 Top 3 解读 | `team-role-lab:v4:team-role` |

- 页头使用原生分段按钮，在介绍、答题、结果页都可切换；当前类型同时写入 `#<type>/<view>`，刷新、前进后退和分享链接可还原。无 hash 或旧的 `#intro`、`#assessment`、`#results`、`#privacy` 按 `profile` 兼容；未知 type/view 安全回到 `profile/intro`。
- 切入类型时优先显示该类型已完成的结果，其次恢复未完成草稿，否则进入该类型介绍；直接打开尚无数据的答题/结果 hash 会回到介绍。切换会取消五维版尚未触发的自动跳题定时器。
- 两套题目、草稿、结果、重测、清空与导出使用独立命名空间和 schema。切换类型不会覆盖或删除另一类型数据；已答类型的上次结果会原样恢复。
- 原 `team-role-lab:v1` 不会被套用为任何现题目答案；`team-role-lab:v2` 继续只作为 `profile` 数据识别。旧团队角色键 `team-role-lab:v3:team-role`（7 题滑块版）识别为 `legacy-questionnaire`，提示重新测评且不混入新题；成功保存新草稿或显式清空时才会清理旧团队角色键。损坏 JSON、错误版本、未知字段/题号/角色或非法答案都安全回退，不伪造默认答案。

## 项目定位与重构原因

初版（v1）曾借鉴 Belbin 团队角色理论，用 45 道题给出九种团队角色排序。用户反馈与第二轮调研都指向三个问题：

- **不应用单一标签定义一个人**：把“智多星”等角色名作为结果身份，会强化类型化、巴纳姆效应和刻板印象；MBTI 二分类型、九型人格与 Belbin 九角色的独立心理测量证据均存在明显争议。
- **题目必须跨行业、跨人群通用**：学生、家庭照护者、自由职业者与任何行业都应能自然作答；题面不出现职业名词、岗位术语、行业黑话或“有工作/带团队”的预设。
- **结果应可解释、可质疑、可修正**：连续维度的分数条、雷达图、逐维行为解读与协作建议，比“你属于哪一种”更适合反思。

完整调研见 [docs/research/README.md](docs/research/README.md)（3 轮调研、33 个可核查链接，其中 25 篇 DOI 文献与 8 个官方/机构页面）；候选方案对比见 [docs/research/03-feedback-ethics-and-decision.md](docs/research/03-feedback-ethics-and-decision.md)；原站分析与设计取舍见 [docs/analysis.md](docs/analysis.md)。

## 五维协作画像（默认）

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

## 团队角色（显式切换）

团队角色固定使用 8 个公共角色结构并保留截图中的代码与中性中文名：`PL 智多星`、`SH 推进者`、`RI 外交家`、`CW 实干家`、`ME 监督员`、`TW 凝聚者`、`CO 协调员`、`FI 完美主义者`。

- 14 道短情境覆盖 7 个主题各两轮：可贡献、可能弱点、与他人共事、团队特征、满足感、突发困难任务与协作摩擦；每题 8 条原创中文短陈述显示为 A–H，10–22 个汉字、一句话，不出现职业名词或岗位黑话，学生与非职场人士也能代入。
- 每题 A–H 到 8 个角色的映射两两不同（14 题共 14 种独立排列），每个角色在全题库出现 14 次；答案按角色记录，而不是按字母位置计分。
- 每条陈述用一排 **0–10 单选数字按钮**一次点击给分，默认 0；保留 0 分以表达“不适用”（若最低为 1，8 条最低和 8 分将无法表达 0）。不使用拖动滑块、加减步进、下拉框或数字输入框。每题 8 条的整数和必须恰好等于 10，界面实时显示“已分配 x / 10 · 还差/超出 y 分 / 恰好 10 分”（`aria-live="polite"`）。
- 每条陈述是语义化单选组（`role="radiogroup"` + 原生 `input[type="radio"]`/`<label>`），选中态同时用填充、2px 粗边和“✓”提示，不依赖单一颜色；键盘方向键与空格可操作，按钮可见标签均 ≥ 44×44px，focus ring 不被裁切。
- 提交时按 Q1–Q14 检查不足、超出、非整数与缺失；出现问题时拒绝生成结果，滚动并聚焦第一道不合格题的题干，明确报出“还差/超出多少分”。存储恢复同样执行严格校验。
- 结果矩阵固定 8 行，每行有角色代码与名称、总分以及按 Q1–Q14 顺序排列的 14 个单题得分；总分降序，同分按固定角色顺序稳定排序。代码在结果渲染前再次核对“每行 14 格之和 = 总分”。窄屏仅矩阵容器内部横向滚动并保持首列角色粘性，页面本身不横向溢出；打印样式展开全部列，不裁列。
- 结果附 Top 3 角色的贡献、可能盲点与协作建议，并持续展示计分方法、非官方、非诊断和“不用于招聘、绩效或人事决策”声明。
- 团队角色 JSON 使用 `team-role-lab-result/team-role-v1` schema，包含 `type: "team-role"`、14 题逐角色分值、14 格矩阵、总分、排名与声明；JSON/PNG 文件名都标明 `team-role`，PNG 结果卡展示 8×14 完整矩阵与 Top 3 解读。五维 JSON 仍使用 `team-role-lab-result/v2`，文件名标明 `profile`。

## 五维结果页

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

团队角色版继续使用 `fieldset/legend`，每条陈述是带 `aria-labelledby` 的单选组，数字按钮选中态由原生 `checked` 表达，当前值、已分配总分与校验错误通过 `aria-live` 宣布。桌面采用单列 8 行紧凑布局（左侧字母与短陈述、右侧 0–10 数字按钮），1366×768、1280×720 与 1440×705 的已答状态保持单屏且无裁切；1024 与 375px 允许自然纵向滚动，控件均 ≥ 44px、键盘焦点环完整可见、页面无横向溢出。

## 隐私与本地数据

- 纯静态站点，无后端、无账号、无 Cookie、无统计/追踪、无外部字体、CDN、远程脚本或图片；运行时网络请求为 0。
- 严格 CSP：`default-src 'self'`、`script-src 'self'`、`style-src 'self'`、`img-src 'self' data: blob:`、`connect-src 'none'`、`font-src 'self'`；全部资源使用相对路径，适配 `/team-role-lab/` 子路径。
- 五维版存储键：`team-role-lab:v2`（`version: 2`）。草稿在每次选择、跳题时自动保存，刷新或重新打开可从原位置续答；完成后结果可随时打开、重新计算与导出。
- 团队角色存储键：`team-role-lab:v4:team-role`（`version: 2`，`type: "team-role"`），保存 14 题 × 8 角色的草稿、当前位置、状态与时间。两个命名空间的读写、校验、重测和清空互不串用。
- 旧版键 `team-role-lab:v3:team-role`（7 题滑块版）不会被迁移或套用到 14 题：页面提示“检测到旧版 7 题团队角色记录…请重新测评”，安全回退为空白状态；新草稿保存成功或清空时清理旧键。更旧的 `team-role-lab:v1` 同样不会迁移，提示“上一版九角色测评记录…请重新测评”。
- 损坏 JSON、版本不符、未知题号、非法答案、越界位置或存储异常均安全降级，不伪造默认答案；存储被禁用时降级为仅当前页面状态并明确提示。
- “重新测评”和“清空本地数据”均需原生确认；取消不改变数据。五维版清空只处理 profile 的 v2 与旧版 v1 键；团队角色版只处理自己的 v4 与旧 v3 键，均不触碰另一类型或其他应用键。

## 本地运行

项目没有安装步骤和运行时依赖。仓库根目录启动任一静态文件服务器即可：

```bash
python3 -m http.server 4173
```

打开 <http://127.0.0.1:4173/>。请通过 HTTP 服务访问，不要直接双击 `index.html`，因为浏览器通常会阻止 `file://` 下的 ES Modules。

## 测试与验证

需要 Node.js 22+ 与本地 Google Chrome，无需 `npm install`：

```bash
# 单元测试 + 行为保全契约（共 45 项）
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
- 团队角色纯函数：14 题 7 主题各两轮、112 条短陈述长度与去职业词、14 种互不相同的角色映射、每角色出现 14 次、0–10 整数按钮与恰好 10 分校验、不足/超出/非整数/缺失拒绝并定位、逐角色总分、Q1–Q14 单元格与题序、稳定排序、v4 命名空间/旧 v3 键提示/损坏回退、hash 路由与 team-role JSON schema。
- 团队角色真实 Chrome：显式切换与旧版 7 题提示 → 第 1 题点 10 与 1 超出被拒并聚焦 → 点回 0 合格 → 方向键/空格与 focus ring → 第 2 题 9 分不足被拒并聚焦 → 3+1+2+4 补满 → 第 3–14 题逐题点选 → 8×14 矩阵、行和与降序核对 → 刷新恢复 → 五维草稿与自动跳题 → 切回团队角色结果仍在 → 历史前进后退 → JSON/PNG 导出 → 零外部请求、零运行时错误、无横向溢出；1366×768、1280×720、1440×705 单屏、1024×768 自然滚动、375px 无横向溢出、44px 按钮、选中态/焦点环、矩阵首列粘性与打印不裁列、导出 PNG 均有断言。
- 视觉证据：本次数字单选与 14 题证据保存在 [docs/evidence/2026-12-27-numeric-choice/](docs/evidence/2026-12-27-numeric-choice/)；多类型版证据保留在 [docs/evidence/2026-12-27-multi-type/](docs/evidence/2026-12-27-multi-type/)；五维留白历史证据保留在 [docs/evidence/2026-12-22-assessment-gutter/](docs/evidence/2026-12-22-assessment-gutter/)；可用 `E2E_SCREENSHOT_DIR=docs/evidence/2026-12-27-numeric-choice node tests/e2e.mjs` 重新生成。

任何可运行源码变更都必须先通过共享行为保全门。仓库 `.code-simplicity.json` 已绑定 `docs/planning/behavior-contract-v5.md`（在本次数字单选与扩充源码写入前单独提交为 Git 基线；v4 及更旧契约保留为历史）：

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
│   ├── types.js                   # 双 type 模型、hash 路由与兼容解析
│   ├── team-role.js               # 8 角色、14 道原创短情境题、题序与逐题字母映射
│   ├── team-role-scoring.js       # 严格分配校验、矩阵与稳定排序
│   ├── team-role-storage.js       # team-role 命名空间与安全恢复
│   ├── export.js                  # 两类 JSON 与本地 Canvas PNG
│   ├── app.js                     # 五维状态、type 切换、焦点与提示编排
│   └── team-role-app.js           # 团队角色状态、题号、校验、结果与导出编排
├── tests/
│   ├── scoring.test.mjs
│   ├── storage.test.mjs
│   ├── navigation.test.mjs
│   ├── team-role.test.mjs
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
- 团队角色版沿用公共的八角色概念与代码作为反思框架，但与任何官方评估、授权或常模无关；它不是 Belbin 官方测评，也不代表相关权利人认可。
- 团队角色的 14 道情境与 0–10 整数点选分配规则尚未经过本土心理测量学验证；原创题库只经过产品、可读性、通用性与程序计分检查，尚未完成独立专家审定或跨群体认知访谈。
- 旧版 `team-role-lab:v3:team-role`（7 题滑块版）草稿/结果不会迁移到 14 题新题库，只提示重新测评；学生在非职场情境可代入性仍建议通过真实用户访谈复核。
- 每题固定分配 10 分会放大相对取舍，结果容易受当下团队情境影响；总分只表示本次注意分配，不是能力、人格或团队地位。
- 自评会受当下状态、社会赞许、自我认知与情境影响；重复测评有变化是正常的。
- 五个维度并非互斥类型，但分数呈现仍可能被误读为“越高越好”；页面已反复说明高/低都不等于能力高低，用户仍需自行保留这一边界。
- 调研结论基于公开文献与官方材料（2026-12-21 记录），没有进行独立人工复核或本土认知访谈。
- 本地数据与浏览器及站点来源绑定；清理浏览器数据或更换设备后不会同步。两套当前 type 互不同步，旧版 v1 记录不会迁移到新题。
- `:has()`、`<meter>`、`color-mix()`、`100dvh` 等现代 CSS/HTML 特性在很旧的浏览器上可能退化；ES Modules 需要经 HTTP 访问。
- Open Graph 图片使用本地 SVG；部分社交平台更偏好 PNG/JPEG，可能退回文字卡片。

## 文档与许可

- 原站分析与 v1/v2 设计取舍：[docs/analysis.md](docs/analysis.md)
- 调研索引与结论：[docs/research/README.md](docs/research/README.md)
- 当前产品规格：[docs/planning/2026-12-27-team-role-lab-numeric-choice-spec.md](docs/planning/2026-12-27-team-role-lab-numeric-choice-spec.md)（替代并叠加在多类型规格之上）
- 当前行为保全契约：[docs/planning/behavior-contract-v5.md](docs/planning/behavior-contract-v5.md)
- 历史规格与契约：[docs/planning/2026-12-27-team-role-lab-multi-type-spec.md](docs/planning/2026-12-27-team-role-lab-multi-type-spec.md)、[docs/planning/2026-12-21-team-role-lab-v2-spec.md](docs/planning/2026-12-21-team-role-lab-v2-spec.md)、[docs/planning/2026-12-22-assessment-gutter-hotfix-spec.md](docs/planning/2026-12-22-assessment-gutter-hotfix-spec.md)、[docs/planning/behavior-contract-v4.md](docs/planning/behavior-contract-v4.md)、[docs/planning/behavior-contract-v2.md](docs/planning/behavior-contract-v2.md)、[docs/planning/behavior-contract-v3.md](docs/planning/behavior-contract-v3.md)

本项目以 [MIT License](LICENSE) 发布。Belbin 是相关权利人的名称，仅出现在调研与历史分析中；本项目不使用其作为产品名，也不代表获得认可或授权。
