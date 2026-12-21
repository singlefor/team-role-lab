# 团队角色实验室 Team Role Lab

一个隐私优先、零运行时依赖的团队角色自评静态站点。它受 Belbin 团队角色理论启发，用 45 道原创中文陈述帮助使用者反思自己的协作偏好、可能贡献与盲点。

线上地址：<https://singlefor.github.io/team-role-lab/>

> 受 Belbin 团队角色理论启发，非官方测评，未经心理测量学验证，仅供团队协作反思，不用于招聘、绩效或人事决策。

## 为什么做这个项目

原站 [newset/see-me](https://github.com/newset/see-me) 用“给八句话分配 10 分”的方式让团队角色自评变得直观，但页面存在题目缺少开放许可、提交校验与说明不一致、数据损坏无回退、无角色解释与导出能力等问题。本项目管理的是同类需求，不复用其代码、题目文字或品牌。

团队角色实验室做了这些取舍：

- **45 题 Likert 自评**：九个角色各 5 题，每个角色含 1 道反向题，避免强制分配造成的虚假精确。
- **结果可解释**：给出 0–100 归一化分数、稳定排序、Top 3 的贡献/盲点/协作建议、内联 SVG 雷达图和全量分数表。
- **隐私由架构保证**：无后端、无账号、无追踪、无外部字体或脚本；运行时零网络请求，数据只写入当前浏览器的 `localStorage`。
- **完整的本地生命周期**：自动保存、刷新续答、损坏/旧版数据安全回退、确认后清空、重新测评、重新计算。
- **可带走的结果**：Canvas 本地生成 PNG 卡片，导出可复算 JSON，提供打印样式。
- **无障碍与移动优先**：原生 `fieldset`/`legend`、单选组、焦点管理、`aria-live`、减少动态效果与 375px 响应式布局。

## 功能

- 介绍页：测评是什么/不是什么、科学边界、九角色一览、计分说明、隐私事实。
- 答题页：单题视图、45 题号导航、已答进度、上一题/下一题、可跳过补答、自动保存。
- 提交校验：完整检查 45 个 1–5 整数答案；未答、越界、小数、多选或未知字段均被拒绝。
- 错误恢复：缺答提交时汇总缺失数量，定位并聚焦到题库顺序中的第一道未答题。
- 结果页：Top 3 角色卡片、九角色雷达图、全量分数表、时间信息与科学声明。
- 数据操作：修改答案、确认后重新测评、确认后清空本地数据。
- 导出：本地生成 1200×1600 PNG 卡片与 `team-role-lab-result/v1` JSON。
- 本地存储：键为 `team-role-lab:v1`；损坏 JSON、旧版本、未知题号、非法值和存储异常均安全降级。

## 科学边界

本工具不是官方 Belbin 测评，也没有经过心理测量学检验：

- 不提供常模、信度、效度、岗位适配度或能力判断。
- 分数只描述本次自陈答案中的相对偏好，不代表真实能力或固定人格。
- 自评会受当时状态、自我认知和社会期许影响。
- 结果只适合个人反思或团队对话，不得用于招聘、晋升、绩效、淘汰或任何人事决策。
- 如需正式团队诊断，应使用经过授权、验证并具备专业解释支持的工具与流程。

计分规则完全公开：正向题保留 1–5 原值，反向题按 `6 - 原值` 转换；每个角色的 5 题转换值求和后，按 `(原始分 - 5) / 20 × 100` 换算为 0–100。全中立为 50 分；同分按页面固定角色顺序稳定排列。

## 本地运行

项目没有安装步骤和第三方运行时依赖。仓库根目录启动任一静态文件服务器即可：

```bash
python3 -m http.server 4173
```

然后打开 <http://127.0.0.1:4173/>。请通过 HTTP 服务访问，不要直接双击 `index.html`，因为浏览器通常会阻止 `file://` 下的 ES Modules。

## 测试与验证

要求 Node.js 22+ 与本地 Google Chrome。无需 `npm install`。

```bash
# 单元测试 + 行为保全契约
node --test tests/*.test.mjs

# 仅纯函数与持久化测试
npm run test:unit

# 仅行为保全契约
npm run test:contract

# 真实 Chrome CDP 端到端流程（自动寻找 macOS/Linux Chrome，也可设置 CHROME_PATH）
npm run test:e2e

# 对已部署站点执行同一套真实浏览器主流程
E2E_URL=https://singlefor.github.io/team-role-lab/ npm run test:e2e
```

测试覆盖：

- 九角色 100 分路径、反向计分、全中立 50 分、非法/缺答/多选拒绝。
- 同分稳定排序与输入顺序无关性。
- 合法草稿往返、损坏 JSON、旧版本、未知字段、数组多选、时间与位置越界。
- 本地存储读写异常时降级为内存，不假报保存成功。
- 真实 Chrome：首页 → 45 题 → 中途刷新恢复 → 结果 → JSON/PNG 下载 → 打印样式 → 取消/确认清空 → 375px 检查。
- 运行时网络审计：所有资源同源，外部请求为 0。

任何可运行源码变更都必须先通过共享行为保全门。仓库已用 `.code-simplicity.json` 绑定 `docs/planning/behavior-contract-v1.md`，该契约在应用源码写入前单独提交，后续源码差异不得修改它：

```bash
node "${CODEX_HOME:-$HOME/.codex}/skill-share/scripts/code_simplicity_gate.mjs" \
  --stage test --changed --require-behavior-preservation
```

## 目录结构

```text
.
├── index.html                     # 静态入口、SEO、CSP 与语义结构
├── assets/                        # 本地 Logo、favicon、Open Graph SVG
├── css/styles.css                 # 响应式、减少动态效果与打印样式
├── js/
│   ├── roles.js                   # 九角色元数据与 45 道原创题目
│   ├── scoring.js                 # 纯函数校验、反向计分与稳定排序
│   ├── storage.js                 # 版本化 schema、安全读写与内存降级
│   ├── export.js                  # JSON 数据和本地 Canvas PNG
│   └── app.js                     # 页面状态、焦点、交互与导出编排
├── tests/
│   ├── scoring.test.mjs
│   ├── storage.test.mjs
│   ├── behavior-contract.test.mjs
│   └── e2e.mjs                    # 零依赖 Chrome CDP 自动化
├── docs/
│   ├── analysis.md                # 原站分析、证据与设计取舍
│   └── planning/                  # 当前规格与冻结行为契约
├── .nojekyll                      # GitHub Pages 原样发布
├── .code-simplicity.json          # 行为保全门配置
├── package.json                   # 仅含脚本，无 dependencies
└── LICENSE                        # MIT
```

## 部署

站点由 `main` 分支根目录直接发布到 GitHub Pages，不需要构建：

1. 仓库 Settings → Pages 的 Source 选择 `Deploy from a branch`。
2. Branch 选择 `main`，目录选择 `/ (root)`。
3. `.nojekyll` 阻止资源被 Jekyll 处理；所有 URL 均为相对路径，适配 `/team-role-lab/` 子路径。
4. 推送后等待 Pages 构建，再核验：

```bash
curl -sI https://singlefor.github.io/team-role-lab/
curl -fsSL https://singlefor.github.io/team-role-lab/ | rg '团队角色实验室'
```

GitHub REST API 创建 Pages 的配置等价于：

```json
{"source":{"branch":"main","path":"/"}}
```

### 回滚

发布只影响静态站点。代码回滚使用 `git revert <提交>` 后重新推送 `main`；若需立即下线，可在仓库 Settings → Pages 中取消发布。服务端不保存用户答案，回滚不会影响已由用户主动下载到本机的文件。

## 已知局限

- 未经心理测量学验证，不是官方测评，也不提供常模或诊断。
- 每个角色仅 5 题，适合探索性反思，不适合高利害或精细测量。
- 结构性自评只能反映当前自我认知，无法消除社会期许偏差。
- 本地数据与当前浏览器、站点来源绑定；清理浏览器数据或更换设备后不会同步。
- 极旧浏览器若不支持 `:has()`、`<meter>` 或 ES Modules，部分视觉样式或功能会退化。
- 社交平台通常更偏好 PNG/JPEG Open Graph 图片；本仓库从零依赖出发提供本地 SVG，不合适时平台会回退到文字卡片。

## 文档与许可

- 原站分析与设计取舍：[docs/analysis.md](docs/analysis.md)
- 当前产品规格：[docs/planning/2026-12-21-team-role-lab-spec.md](docs/planning/2026-12-21-team-role-lab-spec.md)
- 行为保全契约：[docs/planning/behavior-contract-v1.md](docs/planning/behavior-contract-v1.md)

本项目以 [MIT License](LICENSE) 发布。Belbin 是相关权利人的名称；本项目不使用其作为产品名，也不代表获得认可或授权。
