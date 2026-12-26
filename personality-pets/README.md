# 植物系多宠物性格互动系统 · Plant Persona Studio

> 八只植物特色人型宠物 · 固定性格档案 · 五项状态 0–100 + 上下文记忆 · 显式规则判定引擎（零随机、可解释、可复现） · 真实 GLB 模型 3D 舞台（部件骨架 + 人脸上的表情层 + 面部实时放大）

## 1. 这是什么

一个可直接在本地运行的网页应用：你从八只植物人型宠物里选一只，对它做 **抚摸 / 呼唤 / 握手 / 梳理叶片 / 喂零食 / 逗玩** 六种互动（或让它 **休息片刻**），系统每次都用同一套显式规则引擎给出 **唯一命中规则** 与 **唯一反应**：反应类型、人型肢体姿态、面部表情（含真实可见的翻白眼）、植物器官表现、台词、五项状态增减，以及「为什么这样反应」的完整推导轨迹。

- **引擎与 UI 彻底分离**：`src/core/**` 是纯 TypeScript 规则 + 判定引擎（无 DOM、无随机、时间全部由参数传入），可单独在 Node / Vitest 中运行；`src/ui/**` 只负责渲染、3D 舞台和事件。
- **不是换皮文案**：每只宠物有固定的性格参数（6 项）、固定初始状态、固定主导反应与首要触发条件、独立规则表与专属记忆计量；同一动作在八只身上给出的是被规则推导出来的不同结果。
- **名字与植物种类按八个真实模型的实际物种设定**（不再沿用占位名）：`cactus / sunflower / clover / strawberry / bean / leaf3d / pine / mushroom` 一一绑定为 棘棘 / 葵葵 / 四叶 / 莓莓 / 芽芽 / 萝萝 / 松果 / 菇菇，原样加载、不重生成、不替换、不只实现 4 只；同时提供降级立绘与矢量面部特写，保证 3D 不可用时反应仍由规则照常驱动。
- **主舞台不只是整体平移**：在真实 GLB 之外叠加了 **部件骨架**——每个物种专属的植物器官（仙人掌尖刺与粉花、向日葵花瓣与花盘、四片心形叶、草莓发饰与绿叶、两片嫩芽叶、细藤与心形叶、松果与松针枝、伞盖与发光孢子）按反应与状态伸缩、开合、抖动、卷藤、蓬起孢子；脸部另有一层可动表情层覆盖在模型脸上，随反应切换眉眼与嘴形，翻白眼时真实上翻眼球、压下上眼睑并侧瞥；右侧「模型人脸 · 实时放大」画布把主舞台的面部区域实时裁切放大。

## 2. 启动方式

环境：Node.js ≥ 18（建议 20+）、npm；Windows 下 PowerShell / Git Bash 均可。

```bash
# 在 personality-pets 目录下
npm install          # 安装依赖（three / vite / typescript / vitest）
npm run dev          # 开发服务器 → http://127.0.0.1:5179/
npm test             # 自动化测试（Vitest，6 个文件 76 条）
npm run build        # 类型检查 + 生产构建到 dist/
npm run preview      # 预览生产构建 → http://127.0.0.1:5180/
```

**模型文件说明**：8 个 GLB（每个 45–52 MB，共约 384 MB）仍在原桌面工程的 `../public/models/`，本项目不复制、不重生成。`vite.config.ts` 里的 `externalModelPlugin` 把 `/models/*.glb` 请求直接流式映射到 `../public/models/`，所以 `npm run dev` 与 `npm run preview` 都能直接拿到真实模型。若要把本项目单独拷走运行，只需把主工程 `public/models/` 下 8 个 `.glb` 复制到本项目的 `public/models/`，无需改代码。

## 3. 操作方式

- **左侧**：八只宠物列表（棘棘 / 葵葵 / 四叶 / 莓莓 / 芽芽 / 萝萝 / 松果 / 菇菇，点击切换当前对象，切换只改「当前查看」，绝不重置任何一只）；下方是当前宠物的五项状态条（0–100，旁标本次增减 delta）与上下文记忆 chips。
- **中间**：真实 GLB 3D 舞台（拖动旋转 / 滚轮缩放 / 双击复位；模型按规则播放反应姿态与部件表演、待机呼吸摆动；左上角显示反应类型 + 规则编号 + 面部表情 / 植物器官的部件提示条 `#stage-rigbar`；气泡显示台词）。**右侧栏**是「模型人脸 · 实时放大」画布（主舞台取景实时裁切）与姿态 / 表情 / 植物器官文本。下方是六个互动按钮 + 休息按钮（也可按键盘 `1–6` 互动、`R` 休息、`Esc` 关闭弹窗）；再下方是「为什么这样反应？」面板。
- **右侧**：「同一动作看八宠」对照（可切「初始对照」或「当前状态实测」——后者用当前状态独立试算、不写入存档）与互动历史（每条含规则编号、台词、五项 delta）。
- **右上角**：`初始对照表`（8×6 初始矩阵 + 配额统计）、`规则总表`（全部 232 条规则，可按宠物 / 动作筛选，支持从「为什么」面板跳转定位并高亮）、`验收自检`（9 项运行时数据层自检 + 28 对差异表 + 规则分布）、`重置全部`（二次确认）。
- **持久化**：状态、记忆、当前对象、历史自动写入 `localStorage`（键 `plant-persona-studio.v1`），刷新后恢复；「重置全部」后刷新仍为干净初始态。

## 4. 八只角色 × 八个真实模型

| 宠物 | 植物 · 性格 | 绑定模型（原始文件名） | 植物器官表现 | 主导反应 | 标志动作（摘要） | 首要触发条件 | 最关键状态变量 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **棘棘** | 仙人掌 · 逆反傲娇型 · 带刺但吃软不吃硬 | `cactus.glb`（cactus.glb · 仙人掌宝宝） | 仙人掌尖刺、刺座与顶生粉花 | resist「反抗」 | 浑身仙人掌尖刺与刺座骤然后压绷紧，侧身抬臂挡开你的手，后退半步，扭头甩袖；傲娇默许时只让头顶粉花微张、软下来的刺尖轻扫你手背再迅速收回。 | 信任不足（<55）或命令 / 越界式互动 | 信任 |
| **葵葵** | 向日葵 · 热情顺从型 · 依恋回应 | `sunflower.glb`（sunflower.glb · 向日葵团子） | 向日葵花瓣与花盘 | comply「顺从」 | 头顶与脸侧的金色花瓣张开，主动靠近，把头偏进你手心，双手摊开，身体轻快地上下点动，向日葵花盘随动作轻颤。 | 常规互动默认主动配合 | 心情 |
| **四叶** | 四叶草 · 淡定佛系型 · 无动于衷 | `clover.glb`（clover.glb · 四叶草） | 四片心形叶（纹丝不动） | indifferent「无动于衷」 | 继续原地晒太阳，四片心形叶纹丝不动，缓慢眨眼，表情平静；顶多慢慢转一下叶尖或挪近半步。 | 耐心充足时默认不理会 | 耐心 |
| **莓莓** | 草莓 · 毒舌高冷型 · 翻白眼 | `strawberry.glb`（strawberry.glb · 小莓果） | 草莓发饰、草莓叶与果形裙饰 | eyeRoll「翻白眼」 | 脸上清晰可见地半眯眼、眼球上翻，随后侧瞥，嘴角下压，抬下巴扭头，同时抱起手臂；脸侧草莓发饰与绿叶轻轻一抖（叶片不遮眼）。 | 耐心不足（<40）或连续打扰（≥2 次） | 饱食 |
| **芽芽** | 豆芽 · 谨慎敏感型 · 安全优先 | `bean.glb`（bean.glb · 小豆芽） | 头顶两片会合拢的嫩芽叶 | avoid「警觉回避」 | 头顶两片嫩芽叶唰地迅速合拢，肩膀缩起，后退半步，躲到花盆后只露出半张脸和一只眼睛；确认安全后才慢慢重新探出叶尖。 | 信任不足或连续逼近 | 信任 |
| **萝萝** | 绿萝 · 黏人依赖型 · 焦虑讨好 | `leaf3d.glb`（leaf3d.glb · 绿萝叶灵） | 心形绿萝叶与腕部细藤 | anxious「焦虑讨好」 | 腕部细藤轻轻缠上你的衣角或手腕，跟在你脚边，反复抬头看你、拉一拉袖子，小声哼唧；被安抚后靠近贴贴。 | 被忽略计数累积（你关注了别的宠物） | 心情 |
| **松果** | 松树 · 务实吃货型 · 条件顺从 | `pine.glb`（pine.glb · 松树苗苗） | 头顶松果与松针枝叶 | conditional「条件顺从」 | 头顶松果和松针枝一下竖起，眼睛发亮，盯住零食，坐直并主动伸出双手；没吃的就打个哈欠、松针枝背过去、敷衍地抬一下手。 | 有零食且未饱腹 | 饱食 |
| **菇菇** | 发光蘑菇 · 顽皮挑衅型 · 游戏心态 | `mushroom.glb`（mushroom.glb · 发光蘑菇崽） | 红底白斑伞盖与发光孢子 | tease「游戏式挑衅」 | 一把抢走梳理用的小刷子或零食，轻点你的手背又跳开，躲到门后突然探头，假装没听见，顶起红底白斑伞盖、蓬起发光孢子围着你转圈。 | 高精力且高无聊度 | 精力 |

八只全部为 **植物特色人型宠物**：角色有人脸、眼睛、双手与人类衣着肢体；植物特征体现在头顶 / 发侧的叶片、花瓣、花苞、果实、藤蔓与伞盖孢子，以及各自动作里「尖刺后压、花瓣张开、心形叶合拢 / 不动、细藤伸卷、松果松针竖起、孢子蓬起」的器官表演。不套用猫耳、尾巴、爪子。

**固定性格参数（6 项，永不随互动改变）**：`autonomy 自主性`、`warmth 热情`、`stability 稳定`、`sensitivity 敏感`、`appetite 食欲`、`vitality 活力`。

| 宠物 | autonomy | warmth | stability | sensitivity | appetite | vitality | 初始信任 / 心情 / 耐心 / 精力 / 饱腹 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 棘棘 | 95 | 30 | 45 | 55 | 35 | 60 | 32 / 50 / 48 / 72 / 55 |
| 葵葵 | 15 | 96 | 70 | 40 | 55 | 82 | 70 / 78 / 80 / 78 / 60 |
| 四叶 | 55 | 40 | 96 | 25 | 45 | 38 | 48 / 62 / 92 / 66 / 58 |
| 莓莓 | 88 | 25 | 58 | 45 | 65 | 55 | 44 / 52 / 46 / 70 / 48 |
| 芽芽 | 30 | 45 | 35 | 96 | 40 | 42 | 28 / 46 / 54 / 60 / 52 |
| 萝萝 | 12 | 88 | 25 | 78 | 45 | 58 | 58 / 56 / 62 / 72 / 54 |
| 松果 | 35 | 40 | 70 | 20 | 98 | 60 | 50 / 60 / 70 / 74 / 38 |
| 菇菇 | 60 | 65 | 30 | 30 | 50 | 97 | 52 / 74 / 60 / 92 / 52 |

**性格摘要（固定档案 `summary`，与模型物种一一呼应）**

- **棘棘（仙人掌）**：自主性高，信任建立慢，吃软不吃硬，反感被命令。低信任时被摸、被使唤或连续越界会立刻竖起尖刺反抗；信任越过阈值且耐心充足后，只转为「傲娇默许」——尖刺服帖、刺尖轻扫手背、头顶粉花微张，口头绝不承认。
- **葵葵（向日葵）**：依恋强、服从性高，渴望关注和回应。被摸、被叫、握手、梳花瓣、逗玩都会主动配合；被冷落后会低头委屈靠近，一旦得到回应就迅速恢复。它从不反抗、翻白眼或冷处理。
- **四叶（四叶草）**：低唤醒、高耐受、低表达，不主动迎合。日常抚摸和呼唤默认不理会，继续原地晒太阳、四片心形叶纹丝不动、缓慢眨眼；给它零食并安静等待时会先抬眼观察，再缓慢伸出一片叶尖或挪近半步；只有连续越界把耐心磨到阈值以下才慢慢起身走开。
- **莓莓（草莓）**：高自尊、低服从，重边界和等价交换，情绪不外放。耐心低于 40 或连续抚摸达到 2 次时翻白眼；最近三次互动内喂过零食，或信任达到 70 时，才看心情勉强配合，但翻白眼条件仍优先。脸上清晰可见地半眯眼、眼球上翻、侧瞥、嘴角下压、抬下巴扭头，同时抱臂；不采用激烈肢体反抗。
- **芽芽（豆芽）**：高警觉、慢熟，容易受惊，安全感优先。信任低于 45，或连续逼近两次、遇到突然陌生动作用时，头顶两片嫩芽叶会唰地合拢，肩膀缩起躲到花盆后警觉回避；安全感达标（信任 ≥45）且环境安静（耐心 ≥40）时才探出叶尖试探靠近，信任 ≥70 且耐心、精力充足才安心配合。温柔规律的互动与安静等待能换到它慢慢靠近；它不会主动拍开或挑衅。
- **萝萝（绿萝）**：高依恋、低自我安抚，需要反复确认你在不在。被忽略时腕部细藤会先一步缠上你的衣角；得到安抚后心情很快回升。它的顺从是在求确认——你每关注别的宠物一次，它的「被忽略计数」就 +1，直到你回头理它才清零。
- **松果（松树）**：食物动机极高，无利不动，不懂矜持。见到零食时头顶松果和松针枝一下竖起、眼睛发亮、坐直伸出双手；没有零食或已经吃饱时打哈欠、松针枝背对你、敷衍地抬手。它没有面子和矜持包袱，也不会翻白眼。
- **菇菇（发光蘑菇）**：高精力、爱刺激，把互动当成游戏。抢走梳理小刷子或零食，轻点你的手又跳开，躲到门后突然探头，假装没听见，顶起红伞盖让发光孢子围着你转。它和棘棘不同：不是厌恶控制而退缩，而是主动挑事求玩。

## 5. 判定模型

### 5.1 一次互动的完整流程（`PetEngine.interact`）

1. **读取互动前快照**：五项状态（`trust` 信任 / `mood` 心情 / `patience` 耐心 / `energy` 精力 / `satiety` 饱腹，均 0–100）+ 上下文记忆（`recent` 最近 24 条记录、`streakAction / streakCount` 连续同一动作次数、`lastActionAt`、`totalActions`、`ruleFiredAt` 规则冷却表、萝萝专属 `companion` 被忽略计数、菇菇专属 `boredom` 无聊度 / `play` 玩耍满足度）。
2. **时间流逝结算**（`tick`）：按距上次结算的秒数做自然恢复 / 衰减（单次最多结算 1800 秒）。
3. **全局硬约束**（优先级最高，任何宠物任何动作先过）：`SYS-SLEEP-01`（精力 < 10，priority 10000，熟睡中不响应）与 `SYS-FULL-01`（喂零食且饱腹 ≥ 97，priority 9000，吃不下了）；命中则反应固定为「无动于衷」，delta 为空 `{}`，状态不变。
4. **取候选**：`RULES_BY_PET_ACTION[petId:action]`；每个「宠物 × 动作」都有 3–8 条专属规则，且恰有 1 条 `trigger: {}` 的无条件兜底（priority 60）。
5. **剔除冷却中规则**（`now < ruleFiredAt[ruleId] + cooldown`）。
6. **排序**：`priority` 降序；同优先级按全局规则表 `ALL_RULES` 的固定下标升序（tie-break），与输入顺序、对象实例无关。
7. **取第一条 trigger 全部条件 AND 为真的规则**，唯一命中并锁定。
8. **只结算一次**：`applied = clamp(满额 delta × 状态修正, 0..100)`，随后更新记忆（recent、连续计数、`ruleFiredAt`、萝萝 / 菇菇专属计量），写历史与存档。

**零随机**：核心判定路径（`src/core/**`）不含 `Math.random`、`crypto` 或任何环境隐式输入（有源码扫描断言测试）；相同状态 + 相同记忆 + 相同动作 + 同一时刻，输出逐字节一致。

### 5.2 规则字段（`Rule`，全部显式声明在 `src/core/rules/*.ts`）

| 字段 | 含义 |
| --- | --- |
| `ruleId` | 唯一编号，如 `MOLAN-PET-01`、`NATIE-CALL-04`、`SYS-SLEEP-01` |
| `petId` / `personality` | 所属宠物与固定性格（由 `mk()` 写入，测试校验一致且无重复） |
| `action` | `pet / call / shake / brush / snack / play`，硬约束为 `*` |
| `priority` | 0–10000，越大越先判定（硬约束 9000 / 10000，常规规则 60–98） |
| `trigger` | 互动前状态 + 记忆条件，全部字段 AND；空对象 = 无条件兜底 |
| `reaction` | 14 种反应类型之一（见 5.3） |
| `pose` / `expression` / `plant` / `line` | 人型姿态 / 面部表情 / 植物器官表现 / 台词 |
| `delta` | 五项状态增减（可含菇菇的 `boredom` / `play` 记忆计量），单次 \|v\| ≤ 30 |
| `cooldown` | 可选，规则触发后的冷却秒数 |

**触发器字段**：`minStats / maxStats`（按状态阈值，如 `minStats:{ trust: 55 }`、`maxStats:{ patience: 24 }`）、`minStreak / maxStreak`（连续同一动作次数）、`recent:{ action, min, withinSec }`（最近 N 秒内某动作次数）、`recentCount:{ action, min, last }`（最近 last 次互动记录内某动作次数，如莓莓「最近三次互动内喂过零食」）、`either: Trigger[]`（满足任一子条件即可，仍与顶层其余字段为「且」）、`sinceLastActionMinSec`（距上次互动至少多久）、`minCompanion`（萝萝被忽略计数）、`minBoredom / maxBoredom / minPlay / maxPlay`（菇菇专属）、`system: asleep \| full`（全局硬约束）。

### 5.3 14 种反应类型

| 类别 | 反应类型（key） | 含义 |
| --- | --- | --- |
| 四类核心 | 反抗 `resist` / 顺从 `comply` / 无动于衷 `indifferent` / 翻白眼 `eyeRoll` | 每次互动必属其一；翻白眼在 3D 模型脸上（半眯眼、眼球上翻、侧瞥、嘴角下压）与矢量面部特写里都有可见表现 |
| 四种主导标签 | 警觉回避 `avoid`（芽芽）/ 焦虑讨好 `anxious`（萝萝）/ 条件顺从 `conditional`（松果）/ 游戏式挑衅 `tease`（菇菇） | 各自宠物的招牌主导反应 |
| 六种次要反应 | 傲娇默许 `tsundere`（棘棘）/ 疲惫顺从 `tiredComply`（葵葵、萝萝）/ 试探靠近 `tentative`（芽芽、四叶、葵葵、松果）/ 勉强配合 `reluctant`（莓莓、松果）/ 亲近顺从 `closeComply`（萝萝、葵葵）/ 尽兴配合 `fulfilled`（葵葵、菇菇） | 用于阈值切换、连续互动升级与回落，避免每只只有一种表情 |

每只宠物的 `allowedReactions` 首项为主导反应、至少 3 种可达反应且至少 2 种次要反应；规则表里出现的反应必须属于对应的 `allowedReactions`（`auditRuleTable()` 与测试校验）。

### 5.4 状态、记忆与长期一致性

- **有界**：五项状态与 `boredom / play` 始终 clamp 在 0–100；测试含全 0 极端、120 步模糊操作与越界存档归一化。
- **固定性格**：`PETS` 档案与 `params` 为常量；互动只改状态与记忆，测试校验互动前后 `JSON.stringify(PETS)` 不变。
- **重复动作升级**：`streakCount` 记录对同一动作的连续次数，多条规则用 `minStreak` 在 2–5 次时切到更强反应（四叶连呼 / 连摸 4 次 `NIANG-*-02` 起身回避、芽芽连摸 4 次 `XIAO-PET-08` 回避、萝萝连摸 5 次 `TENG-PET-02` 回避、棘棘连摸 3 次 `MOLAN-PET-03` 反抗）；切换动作即从 1 重新计数。
- **跨阈值切换与回落**：同一动作在状态越过阈值后命中不同规则：棘棘信任 <55 命中 `MOLAN-PET-01` 反抗，信任 ≥55 且耐心 ≥60、非连续时命中 `MOLAN-PET-04` 傲娇默许（被连续呼唤气到信任 <55 后退回反抗）；葵葵默认 `KUIKUI-PET-04` 顺从、连摸第 5 次切 `KUIKUI-PET-03`、隔 15 秒再摸切 `KUIKUI-PET-02` 亲近顺从，休息后回落；四叶耐心被磨穿（<25）后命中 `NIANG-*-01` 回避，休息清零连续计数、恢复耐心后回到无动于衷。
- **恢复机制**：`休息片刻`（`PetEngine.rest`，不经过规则判定）按稳定 / 活力参数恢复耐心（+14 + 8×stability/100）与精力（+10 + 8×vitality/100）、心情 +2、无聊度 −8，并清零连续动作计数；`tick` 时间流逝也会自然恢复精力与耐心（8 秒无互动后）、缓慢消耗饱腹，菇菇的无聊度随时间上涨。
- **喂零食饱和**：饱腹 ≥97 由 `SYS-FULL-01` 硬拦截；松果按饱腹阈值分段从条件顺从（<68，`YUANBAO-SNACK-04`）→ 勉强配合（≥68 `YUANBAO-SNACK-03`、≥60 且连续 ≥4 次 `YUANBAO-SNACK-02`）→ 无动于衷（≥85 `YUANBAO-SNACK-01`）；莓莓饱腹 ≥85 直接翻白眼（`NATIE-SNACK-02`）；芽芽、棘棘、菇菇各有自己的饱腹阈值规则（`XIAO-SNACK-03` ≥88、`MOLAN-SNACK-01` ≥85、`NAONAO-SNACK-01` ≥86）。测试验证松果「喂零食按饱腹阈值递减响应：条件顺从 → 勉强配合 → 无动于衷」。
- **负面可修复**：负向互动降低状态后，通过休息、喂零食、换喜欢的动作或时间自然恢复，可把状态拉回正向阈值，重新进入配合类规则（芽芽信任 28 / 40 → 回避、45 / 52 → 试探、72 → 顺从的梯度，以及「温和梳理 + 休息」把信任从 28 养到 45、「小心试探的喂零食」再养到 ≥70 的闭环均有测试覆盖；莓莓「最近三次互动喂过零食 / 信任 ≥70 → 勉强配合，耐心 <40 或连续 ≥2 → 翻白眼优先」与棘棘信任跌破 55 后回落同样有测试覆盖）。
- **专属记忆计量**：萝萝 `companion` 在别的宠物被互动时 +1、萝萝自己被互动时清零，驱动 `TENG-CALL-01 / 02`（≥3 / ≥1 → 焦虑讨好）与 `TENG-PET-03`（≥2）；莓莓用 `recentCount:{ action: "snack", min: 1, last: 3 }` 结合 `either`（或信任 ≥70）判断「最近三次互动内喂过零食或信任达标」，从而在抚摸 / 呼唤 / 握手 / 梳理 / 逗玩时给出 `NATIE-*-05` 勉强配合；菇菇用 `boredom / play` 驱动 `NAONAO-PLAY-02` 尽兴配合与 `NAONAO-PLAY-03` 游戏式挑衅。

## 6. 规则摘要

全表 **232 条** = 2 条全局硬约束 + 230 条宠物专属；条数分布：棘棘 29 · 葵葵 23 · 四叶 24 · 莓莓 36 · 芽芽 40 · 萝萝 30 · 松果 24 · 菇菇 24。每只 × 每个动作有 3–8 条规则（如芽芽抚摸 8 条、莓莓每个动作 6 条、四叶呼唤 3 条）。每条规则都含触发条件、优先级、姿态、表情、植物器官、台词与数值变化，完整内容见页面「规则总表」弹窗或 `src/core/rules/`。

| 宠物 | 性格与判定骨架（摘要） |
| --- | --- |
| 棘棘 | 逆反傲娇，吃软不吃硬。抚摸信任 <55 命中 `MOLAN-PET-01` 反抗（信任 −4 / 心情 −5 / 耐心 −10）；呼唤信任 <45 命中 `MOLAN-CALL-03` 反抗、握手信任 <60 命中 `MOLAN-SHAKE-01`、梳理信任 <55 命中 `MOLAN-BRUSH-01`（均优先于其他条件）。只有信任够高（抚摸 / 梳理 ≥55、握手 ≥60、逗玩 ≥65）、耐心 ≥50~60 且连续同动作不越界时，才命中 `MOLAN-PET-04 / CALL-04 / SHAKE-03 / BRUSH-04 / PLAY-04` **傲娇默许**（冷却 3–4 秒）。耐心 <32~26（`MOLAN-*-02/03`）或连续 2–3 次一律反抗。喂零食永远「别过脸却收下」：兜底 `MOLAN-SNACK-05` 傲娇默许，信任 ≥60 `MOLAN-SNACK-04`；饱食 ≥85、连续 ≥3 次或耐心 <26 转为 `MOLAN-SNACK-01/02/03` 无动于衷。 |
| 葵葵 | 热情顺从，依恋回应。默认 `KUIKUI-PET-04 / CALL-04 / SHAKE-04 / BRUSH-04` **顺从**（如抚摸：信任 +3 / 心情 +5 / 耐心 −2 / 精力 −1）；梳理心情 ≥70 `KUIKUI-BRUSH-03` 亲近顺从、握手信任 ≥80 且心情 ≥75 `KUIKUI-SHAKE-03` 亲近顺从、喂零食兜底 `KUIKUI-SNACK-03` 亲近顺从；逗玩精力 ≥55 且心情 ≥70 `KUIKUI-PLAY-03` 尽兴配合；隔 15 秒再互动 `KUIKUI-PET-02 / CALL-02` 亲近顺从 / 试探靠近；连续 4–5 次回到 `KUIKUI-*-02/03` 顺从（更黏人的台词）；精力 <20（逗玩 <22）`KUIKUI-*-01` 疲惫顺从；饱食 ≥92 喂零食 `KUIKUI-SNACK-01` 顺从。 |
| 四叶 | 淡定佛系，无动于衷是常态。`NIANG-PET-04 / CALL-03 / SHAKE-04 / BRUSH-04 / SNACK-03 / PLAY-04` 默认 **无动于衷**（`patience −2`，心情不变）；耐心 <25 → `NIANG-*-01` 警觉回避（冷却 3 秒），连续 4 次 → `NIANG-*-02` 警觉回避；信任 ≥72 且耐心 ≥50 时抚摸 / 梳理 `NIANG-PET-03 / BRUSH-03` 顺从、握手信任 ≥76 `NIANG-SHAKE-03` 顺从、逗玩信任 ≥76 且耐心 ≥55 且连续 ≤2 次 `NIANG-PLAY-03` 顺从。喂零食：饱食 ≥55 `NIANG-SNACK-03` 无动于衷、饱食 <35 `NIANG-SNACK-04` 顺从、中间区间 `NIANG-SNACK-05` 试探靠近。 |
| 莓莓 | 毒舌高冷，等价交换。耐心 <22 → `NATIE-*-01` 警觉回避（p98）；耐心 <40 → `NATIE-*-02`、连续 ≥2 次 → `NATIE-*-03`、兜底 `NATIE-*-06` 一律 **翻白眼**（如 `NATIE-CALL-04`：信任 −1 / 心情 −2 / 耐心 −5）；低信任（抚摸 / 呼唤 / 喂零食 <50，梳理 / 逗玩 <55）`NATIE-*-04` 也是翻白眼，但优先级 80 低于勉强配合。只有耐心 ≥40、连续 ≤1 次，且 `either` 满足「最近三次互动内喂过零食（`recentCount` last=3）」或「信任 ≥70」时，才命中 `NATIE-*-05` **勉强配合**（冷却 3 秒）；耐心 <40 或连续 ≥2 次的翻白眼规则优先级更高，始终优先。喂零食：饱食 ≥85 `NATIE-SNACK-02` 翻白眼、连续 ≥3 次 `NATIE-SNACK-03` 翻白眼、信任 <50 `NATIE-SNACK-04` 翻白眼、信任 ≥50 且饱食 <85 `NATIE-SNACK-05` 勉强收下（饱食 +10，冷却 2 秒）、兜底 `NATIE-SNACK-06` 翻白眼。 |
| 芽芽 | 谨慎敏感，安全优先，**信任梯度**最明显。**信任 <45** → 抚摸 / 呼唤 / 握手 / 逗玩 `XIAO-*-01`、梳理 `XIAO-BRUSH-04`、喂零食 `XIAO-SNACK-02` 警觉回避；连续 ≥2 次 `XIAO-*-02`、耐心 <36 `XIAO-*-03`、精力 <30 `XIAO-*-04`、连摸 4 次 `XIAO-PET-08`（p97）同样回避；**信任 ≥45 且耐心 ≥40**（安全感达标、环境安静）且非连续 → `XIAO-PET-06 / CALL-05 / SHAKE-05 / BRUSH-06 / PLAY-06`、喂零食 `XIAO-SNACK-05` **试探靠近**；信任 ≥70、耐心 ≥45、精力 ≥30、非连续 → `XIAO-PET-05 / CALL-04 / SHAKE-04 / BRUSH-05 / PLAY-05`、喂零食 `XIAO-SNACK-04`（信任 ≥70、耐心 ≥45）**顺从**。信任 ≥45 但环境不安静（耐心 <40）或兜底 → `XIAO-*-06/07` **无动于衷**（僵在原地观望）。喂零食另有：耐心 <30 `XIAO-SNACK-01` 回避、饱食 ≥88 `XIAO-SNACK-03` 无动于衷。 |
| 萝萝 | 黏人依赖，焦虑讨好。`companion` = 你关注了别的宠物几次。呼唤：`companion ≥3` → `TENG-CALL-01` 焦虑讨好（冷却 3 秒）、`≥1` → `TENG-CALL-02`、连续 ≥4 次 `TENG-CALL-03`、精力 <20 `TENG-CALL-04` 疲惫顺从、兜底 `TENG-CALL-05` 焦虑讨好。抚摸：`companion ≥2` → `TENG-PET-03` 焦虑讨好、耐心 <24 `TENG-PET-01` 回避、连续 5 次 `TENG-PET-02` 回避、精力 <20 `TENG-PET-04` 疲惫顺从、兜底 `TENG-PET-05` 亲近顺从。握手 / 梳理 / 逗玩：耐心 <24 `*-01`、连续 4–5 次 `*-02`、`companion ≥1`（握手 `TENG-SHAKE-03`）/ `≥2`（梳理 `TENG-BRUSH-03`、逗玩 `TENG-PLAY-03`）焦虑讨好、精力 <20 `*-04`、兜底 `*-05` 亲近顺从。喂零食：耐心 <24 `TENG-SNACK-01`、`companion ≥2` `TENG-SNACK-02` 焦虑讨好、精力 <20 `TENG-SNACK-03` 疲惫顺从、信任 ≥70 `TENG-SNACK-04` 亲近顺从、兜底 `TENG-SNACK-05` 焦虑讨好。 |
| 松果 | 务实吃货，条件顺从。抚摸 / 呼唤 / 握手 / 梳理 / 逗玩：饱食 <25（呼唤 / 逗玩 <22）→ `YUANBAO-*-01` 试探靠近（凑近嗅你的手找吃的）；连续 ≥3 次（握手 ≥2）`YUANBAO-*-02`、饱食 ≥80（握手 / 梳理）`YUANBAO-*-03`、精力 <30（呼唤 / 逗玩）`YUANBAO-*-03` 以及兜底 `YUANBAO-*-04` 一律无动于衷。喂零食：饱食 <68 → `YUANBAO-SNACK-04` **条件顺从**（信任 +3 / 心情 +8 / 耐心 +2 / 精力 +2 / 饱食 +14）；饱食 ≥68 → `YUANBAO-SNACK-03` 勉强配合（饱食 +8）；饱食 ≥60 且连续 ≥4 次 → `YUANBAO-SNACK-02` 勉强配合（饱食 +4，冷却 8 秒）；饱食 ≥85 → `YUANBAO-SNACK-01` 无动于衷（阈值在 85 而非 97，所以会先于全局硬约束生效）。 |
| 菇菇 | 顽皮挑衅，游戏心态。兜底 `NAONAO-*-04` **游戏式挑衅**（逗玩 `NAONAO-PLAY-04`：信任 +2 / 心情 +8 / 耐心 −1 / 精力 −10 / 饱食 −1 / 无聊 −22 / 玩耍 +26）；连续越界：抚摸 / 呼唤 / 握手 / 喂零食 ≥3 次 `NAONAO-*-03`、梳理 / 握手 ≥2 次（冷却 3–4 秒）更闹；玩耍满足度达标时逗玩 / 抚摸 / 握手 `play ≥68`、梳理 `play ≥65` 命中 `NAONAO-PLAY-02 / PET-01 / SHAKE-01 / BRUSH-01` **尽兴配合**；精力不足（逗玩 <28 命中 `NAONAO-PLAY-01`，其他 <26~30）转为 `NAONAO-*-01/02` 顺从安静休息；无聊度 ≥80 逗玩 `NAONAO-PLAY-03` 游戏式挑衅；饱食 ≥86 喂零食 `NAONAO-SNACK-01` 无动于衷。 |

> 上表为便于阅读的摘要；精确阈值、优先级、冷却、台词与 delta 一律以 `src/core/rules/*.ts` 与页面「规则总表」为准。

## 7. 初始反应对照表（八只 × 六动作）

固定时刻 `at = 1_700_000_000_000`，每格由独立初始引擎计算，互不影响；格式为「反应类型 · 规则编号」。

| 宠物 | 抚摸 | 呼唤 | 握手 | 梳理叶片 | 喂零食 | 逗玩 |
| --- | --- | --- | --- | --- | --- | --- |
| **棘棘** | 反抗 `MOLAN-PET-01` | 反抗 `MOLAN-CALL-03` | 反抗 `MOLAN-SHAKE-01` | 反抗 `MOLAN-BRUSH-01` | 傲娇默许 `MOLAN-SNACK-05` | 反抗 `MOLAN-PLAY-01` |
| **葵葵** | 顺从 `KUIKUI-PET-04` | 顺从 `KUIKUI-CALL-04` | 顺从 `KUIKUI-SHAKE-04` | 亲近顺从 `KUIKUI-BRUSH-03` | 亲近顺从 `KUIKUI-SNACK-03` | 尽兴配合 `KUIKUI-PLAY-03` |
| **四叶** | 无动于衷 `NIANG-PET-04` | 无动于衷 `NIANG-CALL-03` | 无动于衷 `NIANG-SHAKE-04` | 无动于衷 `NIANG-BRUSH-04` | 无动于衷 `NIANG-SNACK-03` | 无动于衷 `NIANG-PLAY-04` |
| **莓莓** | 翻白眼 `NATIE-PET-04` | 翻白眼 `NATIE-CALL-04` | 翻白眼 `NATIE-SHAKE-04` | 翻白眼 `NATIE-BRUSH-04` | 翻白眼 `NATIE-SNACK-04` | 翻白眼 `NATIE-PLAY-04` |
| **芽芽** | 警觉回避 `XIAO-PET-01` | 警觉回避 `XIAO-CALL-01` | 警觉回避 `XIAO-SHAKE-01` | 警觉回避 `XIAO-BRUSH-04` | 警觉回避 `XIAO-SNACK-02` | 警觉回避 `XIAO-PLAY-01` |
| **萝萝** | 亲近顺从 `TENG-PET-05` | 焦虑讨好 `TENG-CALL-05` | 亲近顺从 `TENG-SHAKE-05` | 亲近顺从 `TENG-BRUSH-05` | 焦虑讨好 `TENG-SNACK-05` | 亲近顺从 `TENG-PLAY-05` |
| **松果** | 无动于衷 `YUANBAO-PET-04` | 无动于衷 `YUANBAO-CALL-04` | 无动于衷 `YUANBAO-SHAKE-04` | 无动于衷 `YUANBAO-BRUSH-04` | 条件顺从 `YUANBAO-SNACK-04` | 无动于衷 `YUANBAO-PLAY-04` |
| **菇菇** | 游戏式挑衅 `NAONAO-PET-04` | 游戏式挑衅 `NAONAO-CALL-04` | 游戏式挑衅 `NAONAO-SHAKE-04` | 游戏式挑衅 `NAONAO-BRUSH-04` | 游戏式挑衅 `NAONAO-SNACK-04` | 游戏式挑衅 `NAONAO-PLAY-04` |

**同动作差异配额**（以「反应类型 + 标志动作」为组合键，统计相同组合的最大共用只数）：

| 动作 | 不同反应类型数 | 出现的反应类型 | 最大相同组合只数 |
| --- | --- | --- | --- |
| 抚摸 | 7 | 反抗、顺从、无动于衷、翻白眼、警觉回避、亲近顺从、游戏式挑衅 | 1 |
| 呼唤 | 7 | 反抗、顺从、无动于衷、翻白眼、警觉回避、焦虑讨好、游戏式挑衅 | 1 |
| 握手 | 7 | 反抗、顺从、无动于衷、翻白眼、警觉回避、亲近顺从、游戏式挑衅 | 1 |
| 梳理叶片 | 6 | 反抗、亲近顺从、无动于衷、翻白眼、警觉回避、游戏式挑衅 | 1 |
| 喂零食 | 8 | 傲娇默许、亲近顺从、无动于衷、翻白眼、试探靠近、焦虑讨好、条件顺从、游戏式挑衅 | 1 |
| 逗玩 | 7 | 反抗、尽兴配合、无动于衷、翻白眼、警觉回避、亲近顺从、游戏式挑衅 | 1 |

每个动作都至少出现 6 种不同反应类型（6–8 种，含 2 种以上核心反应），四类核心反应（反抗 / 顺从 / 无动于衷 / 翻白眼）在全表中全部出现；任意动作下没有两只宠物共享完全相同的「反应类型 + 标志动作」组合（最大共用 1 只，满足 ≤2 只的上限）。

## 8. 两两差异依据（28 对）

四项对比维度：**主导反应 / 标志动作 / 首要触发条件 / 最关键状态变量**，由 `pairwiseDiffs()` 从固定档案实时计算，并在页面「验收自检」弹窗逐对展示。**28/28 对均为 4/4 项不同**。下表列出每对在四项上的实际取值（每行四项均两两不同）：

| # | 宠物组合 | 主导反应 | 标志动作 | 首要触发（id） | 关键变量 | 结果 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 棘棘 × 葵葵 | 反抗 / 顺从 | 不同 | `low-trust-or-command` / `default-comply` | 信任 / 心情 | **4/4** |
| 2 | 棘棘 × 四叶 | 反抗 / 无动于衷 | 不同 | `low-trust-or-command` / `high-patience-baseline` | 信任 / 耐心 | **4/4** |
| 3 | 棘棘 × 莓莓 | 反抗 / 翻白眼 | 不同 | `low-trust-or-command` / `patience-or-repeat` | 信任 / 饱食 | **4/4** |
| 4 | 棘棘 × 芽芽 | 反抗 / 警觉回避 | 不同 | `low-trust-or-command` / `trust-or-closeness` | 信任 / 信任 | **4/4** |
| 5 | 棘棘 × 萝萝 | 反抗 / 焦虑讨好 | 不同 | `low-trust-or-command` / `companion-count` | 信任 / 心情 | **4/4** |
| 6 | 棘棘 × 松果 | 反抗 / 条件顺从 | 不同 | `low-trust-or-command` / `food-and-hunger` | 信任 / 饱食 | **4/4** |
| 7 | 棘棘 × 菇菇 | 反抗 / 游戏式挑衅 | 不同 | `low-trust-or-command` / `boredom-and-energy` | 信任 / 精力 | **4/4** |
| 8 | 葵葵 × 四叶 | 顺从 / 无动于衷 | 不同 | `default-comply` / `high-patience-baseline` | 心情 / 耐心 | **4/4** |
| 9 | 葵葵 × 莓莓 | 顺从 / 翻白眼 | 不同 | `default-comply` / `patience-or-repeat` | 心情 / 饱食 | **4/4** |
| 10 | 葵葵 × 芽芽 | 顺从 / 警觉回避 | 不同 | `default-comply` / `trust-or-closeness` | 心情 / 信任 | **4/4** |
| 11 | 葵葵 × 萝萝 | 顺从 / 焦虑讨好 | 不同 | `default-comply` / `companion-count` | 心情 / 心情 | **4/4** |
| 12 | 葵葵 × 松果 | 顺从 / 条件顺从 | 不同 | `default-comply` / `food-and-hunger` | 心情 / 饱食 | **4/4** |
| 13 | 葵葵 × 菇菇 | 顺从 / 游戏式挑衅 | 不同 | `default-comply` / `boredom-and-energy` | 心情 / 精力 | **4/4** |
| 14 | 四叶 × 莓莓 | 无动于衷 / 翻白眼 | 不同 | `high-patience-baseline` / `patience-or-repeat` | 耐心 / 饱食 | **4/4** |
| 15 | 四叶 × 芽芽 | 无动于衷 / 警觉回避 | 不同 | `high-patience-baseline` / `trust-or-closeness` | 耐心 / 信任 | **4/4** |
| 16 | 四叶 × 萝萝 | 无动于衷 / 焦虑讨好 | 不同 | `high-patience-baseline` / `companion-count` | 耐心 / 心情 | **4/4** |
| 17 | 四叶 × 松果 | 无动于衷 / 条件顺从 | 不同 | `high-patience-baseline` / `food-and-hunger` | 耐心 / 饱食 | **4/4** |
| 18 | 四叶 × 菇菇 | 无动于衷 / 游戏式挑衅 | 不同 | `high-patience-baseline` / `boredom-and-energy` | 耐心 / 精力 | **4/4** |
| 19 | 莓莓 × 芽芽 | 翻白眼 / 警觉回避 | 不同 | `patience-or-repeat` / `trust-or-closeness` | 饱食 / 信任 | **4/4** |
| 20 | 莓莓 × 萝萝 | 翻白眼 / 焦虑讨好 | 不同 | `patience-or-repeat` / `companion-count` | 饱食 / 心情 | **4/4** |
| 21 | 莓莓 × 松果 | 翻白眼 / 条件顺从 | 不同 | `patience-or-repeat` / `food-and-hunger` | 饱食 / 饱食 | **4/4** |
| 22 | 莓莓 × 菇菇 | 翻白眼 / 游戏式挑衅 | 不同 | `patience-or-repeat` / `boredom-and-energy` | 饱食 / 精力 | **4/4** |
| 23 | 芽芽 × 萝萝 | 警觉回避 / 焦虑讨好 | 不同 | `trust-or-closeness` / `companion-count` | 信任 / 心情 | **4/4** |
| 24 | 芽芽 × 松果 | 警觉回避 / 条件顺从 | 不同 | `trust-or-closeness` / `food-and-hunger` | 信任 / 饱食 | **4/4** |
| 25 | 芽芽 × 菇菇 | 警觉回避 / 游戏式挑衅 | 不同 | `trust-or-closeness` / `boredom-and-energy` | 信任 / 精力 | **4/4** |
| 26 | 萝萝 × 松果 | 焦虑讨好 / 条件顺从 | 不同 | `companion-count` / `food-and-hunger` | 心情 / 饱食 | **4/4** |
| 27 | 萝萝 × 菇菇 | 焦虑讨好 / 游戏式挑衅 | 不同 | `companion-count` / `boredom-and-energy` | 心情 / 精力 | **4/4** |
| 28 | 松果 × 菇菇 | 条件顺从 / 游戏式挑衅 | 不同 | `food-and-hunger` / `boredom-and-energy` | 饱食 / 精力 | **4/4** |

> 说明：`keyStat` 比较的是「最关键状态变量（含判定口径 `why`）」。棘棘 × 芽芽、葵葵 × 萝萝、莓莓 × 松果三对状态变量同名（信任 / 心情 / 饱食）但判定口径 `why` 不同；即便按最严格口径只数不同的变量名，它们也已在主导反应、标志动作、首要触发三项上全部不同，仍满足「四项至少三项不同」。

标志动作（`signatureMove`）八只互不相同：棘棘「尖刺后压抬臂挡开、侧身撤步」、葵葵「花瓣张开、偏头把手交给你」、四叶「原地晒太阳、四片心形叶纹丝不动」、莓莓「半眯眼抱臂、抬下巴侧瞥」、芽芽「嫩芽叶合拢、缩肩躲到花盆后」、萝萝「细藤缠衣角、跟脚边仰头求确认」、松果「松果松针竖起、坐直盯零食伸双手」、菇菇「抢走小刷子 / 零食、跳开躲门后探头」；首要触发条件 id 也八只互不相同（`low-trust-or-command` / `default-comply` / `high-patience-baseline` / `patience-or-repeat` / `trust-or-closeness` / `companion-count` / `food-and-hunger` / `boredom-and-energy`）。

## 9. 3D 主舞台部件表演与人脸实时放大

真实 GLB 只有 1 个节点、1 个网格、1 个 `MeshPhysicalMaterial`，无骨骼无动画；为了让 14 种反应在模型身上「看得见」，在 `src/ui/` 用叠加式部件骨架实现，全部挂在归一化模型坐标内（脚底 y=0、高约 1、x 居中），随模型一起旋转缩放，不改动原模型几何与贴图。

### 9.1 角色规格 `rigModel.ts`（纯数据 + 纯函数，可单测）

- `RIG_SPECS[petId]`：`organ` 物种器官类型（`cactus / sunflower / clover / strawberry / sprout / ivy / pine / mushroom`，与 8 个模型一一对应）、表情层锚点 `face:{x,y,z,scale}`（由各 GLB 顶点计算的真实脸面深度）、植物器官挂点 `organAnchor`（头顶附近）、配色 `colors`。
- `FACE_LAYERS[14]`：每种反应一套眼型（`open / half / closed / wink / roll / wide / squeeze / sleepy …`）、眉型（`flat / angry / worried / raised / sly / soft`）、嘴型与附加符号（汗滴、泪滴、星星、怒气、笑弧、腮红等）；`IDLE_FACE` 为待机表情；`faceRigCanvas.ts` 把它们画到 512×384 画布上。
- `ORGAN_LABELS[species][reaction]` 与 `ORGAN_NAMES`：每种器官在 14 种反应与待机下的可读标签（`organLabelFor(petId, reaction)`），同时用于舞台左上「部件提示条」。
- `computeOrganPose(petId, reaction, progress, time, stats)`：确定性纯函数（同一输入必得同一姿态），输出 `open`（张开 / 蓬起）、`droop`（下垂）、`lift`（抬臂 / 抬头）、`shake`（抖动）、`vine`（藤蔓伸出）、`spores`（孢子蓬起）、`glow`（发光）、`pulse`、`active`（是否真的在表演）与 `label`；无反应时由 `baselineOrgan(stats, time)` 按当前状态给出待机姿态（心情 / 精力高时舒展、低落时下垂、精力影响孢子、心情影响光泽）。

### 9.2 舞台装配 `stageRig.ts`

- **植物器官**（`MeshBasicMaterial` / `Points`，`toneMapped:false` 保持原色，`renderOrder` 8–11）：
  - 棘棘 `cactus`：五瓣粉花 + 花芯 + 12 根尖刺；
  - 葵葵 `sunflower`：12 片花瓣 + 两层花盘；
  - 四叶 `clover`：4 片心形叶；
  - 莓莓 `strawberry`：草莓果 + 5 片绿叶萼（按头围缩放到 0.72）；
  - 芽芽 `sprout`：两片会合拢的嫩芽叶 + 茎；
  - 萝萝 `ivy`：头顶 3 片心形叶 + 腕部 `TubeGeometry` 细藤（伸出时随 `vine` 参数延长）；
  - 松果 `pine`：松果球 + 三束松针；
  - 菇菇 `mushroom`：30 粒 `Points` 孢子 + 加法光晕。
- **脸部表情层**：`CanvasTexture` 平面按 `FACE_SPEC` 校准出的脸面位置与深度贴在模型脸上（宽 0.25×scale、高 0.1875×scale，4:3；`depthTest:false`，`renderOrder 60`），每帧按反应与进度重绘（约 30fps 节流，换反应立即重绘）；仅正面显示——`faceVisible = cos(yaw) > 0.12`，转到背面时隐藏遮盖层，露出模型原本的五官。
- 14 种反应有各自的姿态目标（`TARGETS`）：如反抗时器官后压、尖刺聚拢，顺从时张开上抬，疲惫时下垂，焦虑时卷藤，挑衅时孢子蓬起；`indifferent` 时 `active=false`、抖动幅度约为基线的 0.1 倍，不抢核心反应；包络为 `sin(π·p)`：0 起步、中段峰值、1 回到基线。
- **翻白眼不是台词**：`eyeRoll` 的表情规格为 `eye: 'roll'` + 上眼睑压下（`lidY` 下移）+ 虹膜沿 `irisY` 真实上翻至眼睑边缘 + 侧瞥偏移，并配合压眉、下撇嘴、腮红；`FACE_LAYERS.eyeRoll` 为 `roll / roll:true / frown / glance`（单测断言）。

### 9.3 主舞台 `stage3d.ts`

- 相机 `DEFAULT_CAM_DIST=5.4`（`MIN 3.8 / MAX 6.9`），`lookAt(0,0.06,0)`；`ACESFilmicToneMapping`、`exposure 0.98`；环境光 1.45 / 主光 0.9 / 补光 0.34；模型 `holder.scale=2.1`、`holder.position.y=-1.0`。
- 每帧：整体姿态（按反应做位移 / 旋转 / 缩放并叠加拖拽 yaw/pitch）、部件姿态（`computeOrganPose`）、表情层可见性与重绘、右侧「模型人脸 · 实时放大」`paintFaceZoom`（节流 42ms，从主画布裁切脸部区域到 `#face-zoom` 640×480 画布）。
- **贴图解码修正**：`createGltfLoader()` 在构造 `GLTFLoader` 前把 `window.createImageBitmap` 置为 `undefined`，让 GLTFLoader 走 `TextureLoader`（HTMLImageElement）而不是 ImageBitmap 解码路径（无头 / 软件渲染环境下 4K 内嵌 PNG 的 `createImageBitmap` 会批量失败，GLTFLoader 静默退化成无 `map` 材质，模型在灯光下发灰发白）；`normalizeModel → shrinkTexture` 再把 4096×4096 贴图缩到最长边 1024 并 `img.close()` 释放原位图，避免连续切换八只时 8×3 张贴图常驻内存。
- **加载竞态与去重**：`pendingUrl` 复用在途加载；命中缓存时 `token++` 并清 `pendingUrl`；`startLoad` 发现 `sceneHasBaseMap` 为 false 时清理重建并在 600 / 1000ms 后重试（最多 2 次）。
- **降级**：WebGL 不可用或加载失败时切换到立绘演示（`public/assets/pets/*.png`），规则照常驱动 `data-reaction` 动画。
- **调试钩子**（供自动化验收）：`window.__plantStage = { getState, setRigVisible, project, holdReaction, materials }`。`getState()` 返回 `{petId, modelUrl, reaction, progress, faceVisible, pending, organ}`；`holdReaction(kind, p)` 把某反应定格在指定进度（仍走同一姿态 / 表情计算，用于截取中段帧）；`setRigVisible(false)` 可关闭覆盖层对照原模型；`project(x,y,z)` 把归一化坐标投到屏幕；`materials()` 返回当前模型材质与贴图状态（`hasMap/imgW/imgH/mapVersion`）。

## 10. 验收结果

自动化测试：`npm test` → **6 个测试文件、76 条用例全部通过**（`profiles` 12 + `rigModel` 9 + `engine` 23 + `dynamics` 17 + `store` 8 + `consistency` 7）；`npm run build` 通过（`tsc --noEmit` 严格模式零错误）。页面右上角「验收自检」用同一套 `src/core` 逻辑实时展示下表、28 对差异表与规则分布。

| # | 验收项 | 实际检查结果 | 对应测试 |
| --- | --- | --- | --- |
| 1 | 八只植物人型宠物 + 八个真实模型全部使用，名字与植物种类按实际模型物种替换，各有唯一持久性格 | 8 只分别绑定 `cactus.glb / sunflower.glb / clover.glb / strawberry.glb / bean.glb / leaf3d.glb / pine.glb / mushroom.glb`（文件存在、页面经中间件真实加载并在 3D 舞台渲染）；名字为 棘棘 / 葵葵 / 四叶 / 莓莓 / 芽芽 / 萝萝 / 松果 / 菇菇，物种 仙人掌 / 向日葵 / 四叶草 / 草莓 / 豆芽 / 绿萝 / 松树 / 发光蘑菇，`PETS` 字段完整，互动前后 `PETS` 不变 | `profiles.test.ts`（第 1、2、4 组）、`engine.test.ts` |
| 2 | 两两不撞型：28 对四项至少三项不同 | 28/28 对为 4/4 项不同 | `profiles.test.ts`（第 5 组）、`audit.ts::pairwiseDiffs` |
| 3 | 同动作差异：每动作 ≥4 种「反应类型 + 标志动作」组合，完全相同组合 ≤2 只 | 抚摸 7 种、呼唤 7 种、握手 7 种、梳理 6 种、喂零食 8 种、逗玩 7 种；最大相同组合均为 1 只；四类核心反应全表出现 | `profiles.test.ts`（第 6、7 组） |
| 4 | 同状态同动作连续测试两次结果完全一致（确定性、零随机） | 两独立引擎同输入逐字节一致；120 步含休息的随机脚本两次运行完全一致；核心源码无 `Math.random` / `crypto` | `engine.test.ts`、`dynamics.test.ts` 模糊测试、`profiles.test.ts`（第 8 组） |
| 5 | 跨阈值切换并可回落 | 棘棘信任 55 / 54 在傲娇默许 ↔ 反抗 间切换；芽芽信任 28 / 40（<45）→ 回避、45 / 52 → 试探靠近、72 → 顺从，耐心 38 时退回无动于衷；莓莓「零食挤出最近三次互动窗口」与「信任 ≥70 免零食勉强配合」、耐心 <40 / 连续 ≥2 翻白眼优先；葵葵连摸第 5 次换规则、休息后回落；棘棘被连续呼唤气回反抗 | `dynamics.test.ts` |
| 6 | 连续 3–5 次同互动渐进升级，休息后回落、无性格相反突变 | 八只连续 5 次同动作均出现 ≥2 种规则 / 台词且反应都在 `allowedReactions` 内；四叶第 4 次起身回避 → 休息后回到无动于衷；萝萝连摸 5 次回避；休息恢复耐心 / 精力并清零连续计数 | `dynamics.test.ts` |
| 7 | 3D 主舞台部件表演：模型人脸上的表情层 + 物种专属器官真实挂载并运动 | 8 套器官与 8 个物种一一对应；`FACE_LAYERS` / `ORGAN_LABELS` 覆盖全部 14 种反应且物种内互异；翻白眼为真实上翻眼球 + 侧瞥 + 下压嘴的规格；反应峰值姿态分化、无动于衷近乎静止、状态驱动待机外观、确定性、包络 0→1→0 回基线、骨架定位有界；页面运行时自检 `rigOk`（当前模型表情层可见、器官标签非空）在「验收自检」第 7 项显示通过 | `rigModel.test.ts`（9 条）、`app.ts` 自检 |
| 8 | 状态有界 + 完整规则表 + 初始矩阵 + 自动化覆盖 | 232 条规则通过 `auditRuleTable`（无重复 id、性格一致、每宠每动作有且仅有 1 条无条件兜底、反应在 `allowedReactions` 内、delta 合法）；48 个初始格与规则表一致；冷却 48 条规则在期内剔除并到期恢复，48 格解释轨迹自洽；全表跨宠物 `line / expression / plant / pose` 零重复，48 格台词全不同 | `profiles.test.ts`、`engine.test.ts`、`consistency.test.ts` |
| 9 | 切换宠物隔离 + 刷新持久化 + 重置全部 | 切换只改当前查看、不改任何状态；互动 / 休息自动写 localStorage 并可跨实例恢复；重置后刷新仍为初始（如棘棘信任 32），仅保留 1 条重置日志；损坏或越界存档安全回退 / 归一化；写入抛错时仍可继续互动 | `store.test.ts`（8 条） |

**页面实测记录**（无头 Chrome + SwiftShader WebGL 真实渲染，见 `screenshots/`）：

- 首页 3D 舞台真实渲染 `cactus.glb`（棘棘，仙人掌少女，贴图正常带色），右侧「模型人脸 · 实时放大」画布可见，左上部件提示条显示面部表情与器官；八只模型全部经中间件从 `../public/models` 载入，逐一顺序切换验证 `__plantStage.materials()`：8 只 `node_0` 的 `MeshPhysicalMaterial` 均有 baseColor `map`（1024×1024）。
- 中段帧（`holdReaction` 定格于 `p≈0.45`）与规则对照：棘棘 抚摸 → `MOLAN-PET-01` 反抗（`open 0.046, lift −0.54, active true`，皱眉怒目、尖刺后压粉花合拢）；葵葵 抚摸 → `KUIKUI-PET-04` 顺从（`open 0.917, lift 0.444`，张嘴笑）；四叶 呼唤 → `NIANG-CALL-03` 无动于衷（`active false`，jitter≈0，半睁眼平嘴，四叶不动）；莓莓 呼唤 → `NATIE-CALL-04` 翻白眼（`face:eyeRoll, active true`，眼白大片露出、虹膜上翻侧瞥）；芽芽 抚摸 → `XIAO-PET-01` 警觉回避（`open 0.006, droop 0.743, lift −0.839`，圆睁眼 + 汗滴）；萝萝 呼唤（被忽略后）→ `TENG-CALL-01` 焦虑讨好（`vine≈0.8`，细藤伸出缠腕、泪滴）；松果 喂零食 → `YUANBAO-SNACK-04` 条件顺从（`open 0.995, lift 0.938`，闭眼大笑 + 星星，松果松针竖起）；菇菇 逗玩 → `NAONAO-PLAY-04` 游戏式挑衅（`spores≈0.996`，单眼 wink 坏笑，孢子蓬起）。
- 待机帧（`stage_idle_*.png` / `stage_idle_sheet.png`）：八只模型各自待机，部件提示条为「待机表情 + 器官名 + 待机」，姿态随各只初始状态（心情 / 精力 / 饱腹）不同。
- 「验收自检」弹窗：9 项全部显示「数据层自检通过」（含第 7 项 3D 部件表演）；「初始对照表」8×6 与上表一致；「规则总表」默认显示当前宠物，可切「全部八只」232 条；键盘 `1`–`6` / `R` / `Esc`、规则跳转高亮、重置取消路径、920px 窄屏两列布局、WebGL 不可用降级立绘均已在前轮 QA 实测通过。

## 11. 目录结构

```
personality-pets/
├─ index.html                 中文入口页
├─ vite.config.ts             Vite + Vitest 配置；externalModelPlugin 映射 ../public/models/*.glb
├─ src/
│  ├─ main.ts                 入口：挂载 mountApp，异常兜底
│  ├─ core/                   纯逻辑层（无 DOM、无随机）
│  │  ├─ types.ts             StatKey / ReactionKind / Trigger / Rule / PetProfile / Memory / PetState / Decision
│  │  ├─ reactions.ts         14 种反应类型（名称、颜色、描述、顺序）
│  │  ├─ pets.ts              八只固定档案（新名字 / 物种 / 性格、参数、初始状态、模型、外观、成长路径）
│  │  ├─ engine.ts            PetEngine：tick / interact / rest / resetAll / evaluateTrigger / auditRuleTable
│  │  ├─ audit.ts             initialMatrix / actionComboReport / pairwiseDiffs / formatDelta / ruleStats
│  │  ├─ store.ts             PetStore：localStorage 持久化、日志、重置、存档校验与归一化
│  │  └─ rules/               显式规则表：shared（硬约束）+ 八只宠物各一文件 + index（合并与索引）
│  └─ ui/
│     ├─ app.ts               界面外壳、渲染、事件、弹窗、自检、窗口调试钩子 __plantStage
│     ├─ stage3d.ts           three.js GLB 舞台：加载 / 去重重试 / 归一化 / 贴图缩图 / 待机 / 反应姿态 / 拖拽缩放 / 降级 / 人脸放大
│     ├─ rigModel.ts          部件骨架规格：RIG_SPECS、FACE_LAYERS、ORGAN_LABELS、TARGETS、computeOrganPose、baselineOrgan
│     ├─ faceRigCanvas.ts     512×384 表情层绘制：14 种反应眉眼嘴型、翻白眼虹膜上翻、眨眼
│     ├─ stageRig.ts          8 套物种专属器官建模（花 / 花瓣 / 心形叶 / 草莓 / 嫩芽 / 藤 / 松果松针 / 孢子）与表情层贴片
│     ├─ face.ts              矢量面部特写 SVG（侧栏 2D 特写与降级展示）
│     └─ icons.ts             线性图标
│  └─ styles/main.css         全部样式与动画
├─ tests/                     Vitest：profiles(12) / rigModel(9) / engine(23) / dynamics(17) / store(8) / consistency(7) = 76 条
├─ public/assets/pets/        降级立绘（8 个物种预览图）
├─ screenshots/               实际运行截图
└─ README.md
```

**扩展一只新宠物**：在 `types.ts` 的 `PetId` 增加 id → `pets.ts` 增加固定档案 → `rules/` 新建规则文件（用 `mk()` 声明，每组动作留一条 `priority 60`、`{}` 兜底的规则）并加入 `rules/index.ts` 的 `ALL_RULES` → 在 `rigModel.ts` 的 `RIG_SPECS` 加器官与表情锚点（否则 `computeOrganPose` 取不到规格）→ 把预览立绘放进 `public/assets/pets/`。若数量变化，同步更新 `profiles.test.ts` 的 `EXPECTED` 与两两差异检查。

## 12. 实拍截图

| 文件 | 内容 |
| --- | --- |
| `screenshots/01_home.png` | 首页：八只列表（新名 + 物种）、3D 舞台（棘棘·仙人掌，粉花尖刺 + 表情层）、部件提示条、「模型人脸 · 实时放大」、六互动 + 休息、初始对照、历史 |
| `screenshots/13_full_page.png` | 同 01 的整页长图 |
| `screenshots/02_molan_resist.png` | 棘棘 · 抚摸 → 反抗 `MOLAN-PET-01`（皱眉怒目，尖刺后压、顶生粉花合拢） |
| `screenshots/03_kuikui_comply.png` | 葵葵 · 抚摸 → 顺从 `KUIKUI-PET-04`（张嘴笑，花瓣张开） |
| `screenshots/04_niangao_indifferent.png` | 四叶 · 呼唤 → 无动于衷 `NIANG-CALL-03`（半睁眼平嘴，四片心形叶纹丝不动） |
| `screenshots/05_natie_eyeroll.png` | 莓莓 · 呼唤 → 翻白眼 `NATIE-CALL-04`（半眯眼、眼球上翻侧瞥、嘴角下压） |
| `screenshots/06_xiaojin_avoid.png` | 芽芽 · 抚摸 → 警觉回避 `XIAO-PET-01`（圆睁眼 + 汗滴，嫩芽叶合拢） |
| `screenshots/07_tengteng_anxious.png` | 萝萝 · 被忽略后呼唤 → 焦虑讨好 `TENG-CALL-01`（泪滴，腕部细藤伸出） |
| `screenshots/08_yuanbao_conditional.png` | 松果 · 喂零食 → 条件顺从 `YUANBAO-SNACK-04`（闭眼大笑 + 星星，松果松针竖起） |
| `screenshots/09_naonao_tease.png` | 菇菇 · 逗玩 → 游戏式挑衅 `NAONAO-PLAY-04`（单眼 wink 坏笑，孢子蓬起） |
| `screenshots/face_roll_zoom.png` | 莓莓翻白眼时「模型人脸 · 实时放大」放大：眼白露出、虹膜上翻、侧瞥、嘴角下压 |
| `screenshots/facecam_natie_roll.png` | 莓莓翻白眼整屏（含放大画布与部件提示条） |
| `screenshots/11_matrix.png` | 初始反应对照表弹窗（8×6 + 配额，新名与新规则） |
| `screenshots/12_audit.png` | 验收自检弹窗（9 项运行时自检全绿 + 28 对差异表） |
| `screenshots/18_rules.png` | 规则总表弹窗（新名 / 新植物器官文案） |
| `screenshots/stage_idle_{molan,kuikui,niangao,natie,xiaojin,tengteng,yuanbao,naonao}.png` | 八只各自的待机 3D 舞台单图（对应 棘棘 / 葵葵 / 四叶 / 莓莓 / 芽芽 / 萝萝 / 松果 / 菇菇） |
| `screenshots/stage_idle_sheet.png` | 八只待机 4×2 拼图（一次看全八套器官与表情层） |

### 已知说明

- 截图均在**无头 Chrome + SwiftShader 软件 WebGL** 下生成；在此环境下 GLTFLoader 的 `createImageBitmap` 贴图路径不可用（已在 9.3 修正为 Image 路径并把 4K 贴图缩至 1024），正常桌面 GPU 浏览器同样走该路径。
- 当前 OpenGL 驱动的最高亮度 / 色彩与有头浏览器可能有细微差异；可调亮度滑块在主工程桌面宠物应用（`C:\Users\31742\Desktop\180`）中，不在本网页版内。
- 表情层是叠加在真实模型脸上的平面贴片（`CanvasTexture`），转到背面即隐藏并露出模型原五官；翻白眼等表情在正面 ±83° 范围内可见。
