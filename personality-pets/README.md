# 植物系多宠物性格互动系统 · Plant Persona Studio

> 八只植物特色人型宠物 · 固定性格档案 · 五项状态 0–100 + 上下文记忆 · 显式规则判定引擎（零随机、可解释、可复现） · 真实 GLB 模型 3D 舞台

## 1. 这是什么

一个可直接在本地运行的网页应用：你从八只植物人型宠物里选一只，对它做 **抚摸 / 呼唤 / 握手 / 梳理叶片 / 喂零食 / 逗玩** 六种互动（或让它 **休息片刻**），系统每次都用同一套显式规则引擎给出 **唯一命中规则** 与 **唯一反应**：反应类型、人型肢体姿态、面部表情（含可见的翻白眼）、植物器官表现、台词、五项状态增减，以及「为什么这样反应」的完整推导轨迹。

- **引擎与 UI 彻底分离**：`src/core/**` 是纯 TypeScript 规则 + 判定引擎（无 DOM、无随机、时间全部由参数传入），可单独在 Node / Vitest 中运行；`src/ui/**` 只负责渲染、3D 舞台和事件。
- **不是换皮文案**：每只宠物有固定的性格参数（6 项）、固定初始状态、固定主导反应与首要触发条件、独立规则表与专属记忆计量；同一动作在八只身上给出的是被规则推导出来的不同结果。
- **全部 8 个真实 GLB 模型**：`cactus / sunflower / clover / strawberry / bean / leaf3d / pine / mushroom` 一一绑定到八只角色，原样加载、不重生成、不替换、不只实现 4 只；同时提供降级立绘与矢量面部特写，保证 3D 不可用时反应仍由规则照常驱动。

## 2. 启动方式

环境：Node.js ≥ 18（建议 20+）、npm；Windows 下 PowerShell / Git Bash 均可。

```bash
# 在 personality-pets 目录下
npm install          # 安装依赖（three / vite / typescript / vitest）
npm run dev          # 开发服务器 → http://127.0.0.1:5179/
npm test             # 自动化测试（Vitest，66 条）
npm run build        # 类型检查 + 生产构建到 dist/
npm run preview      # 预览生产构建 → http://127.0.0.1:5180/
```

**模型文件说明**：8 个 GLB（每个 45–52 MB，共约 384 MB）仍在原桌面工程的 `../public/models/`，本项目不复制、不重生成。`vite.config.ts` 里的 `externalModelPlugin` 把 `/models/*.glb` 请求直接流式映射到 `../public/models/`，所以 `npm run dev` 与 `npm run preview` 都能直接拿到真实模型。若要把本项目单独拷走运行，只需把主工程 `public/models/` 下 8 个 `.glb` 复制到本项目的 `public/models/`，无需改代码。

## 3. 操作方式

- **左侧**：八只宠物列表（点击切换当前对象，切换只改「当前查看」，绝不重置任何一只）；下方是当前宠物的五项状态条（0–100，旁标本次增减 delta）与上下文记忆 chips。
- **中间**：真实 GLB 3D 舞台（拖动旋转 / 滚轮缩放 / 双击复位；模型按规则播放反应姿态、待机呼吸摆动；左上角显示反应类型 + 规则编号；气泡显示台词；右侧是矢量面部特写与姿态 / 表情 / 植物器官文本）；下方是六个互动按钮 + 休息按钮（也可按键盘 `1–6` 互动、`R` 休息、`Esc` 关闭弹窗）；再下方是「为什么这样反应？」面板。
- **右侧**：「同一动作看八宠」对照（可切「初始对照」或「当前状态实测」——后者用当前状态独立试算、不写入存档）与互动历史（每条含规则编号、台词、五项 delta）。
- **右上角**：`初始对照表`（8×6 初始矩阵 + 配额统计）、`规则总表`（全部 232 条规则，可按宠物 / 动作筛选，支持从「为什么」面板跳转定位并高亮）、`验收自检`（运行时数据层自检 + 28 对差异表 + 规则分布）、`重置全部`（二次确认）。
- **持久化**：状态、记忆、当前对象、历史自动写入 `localStorage`（键 `plant-persona-studio.v1`），刷新后恢复；「重置全部」后刷新仍为干净初始态。

## 4. 八只角色 × 八个真实模型

| 宠物 | 植物 · 性格 | 绑定模型（原始文件名） | 植物器官表现 | 主导反应 | 标志动作（摘要） | 首要触发条件 | 最关键状态变量 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **墨兰** | 墨色兰花 · 逆反傲娇 · 吃软不吃硬 | `cactus.glb`（cactus.glb · 仙人掌宝宝） | 墨绿尖刺与顶生兰花苞 | resist「反抗」 | 浑身墨绿尖刺骤然后压绷紧，侧身抬臂挡开你的手，根状步足后撤半步，扭头甩袖离场；傲娇默许时只让墨兰花苞微张、叶尖轻扫你手背再迅速收回。 | 信任不足（<55）或命令 / 越界式互动 | 信任 |
| **葵葵** | 向日葵 · 热情顺从 · 依恋回应 | `sunflower.glb`（sunflower.glb · 向日葵团子） | 向日葵花盘与脸侧花瓣 | comply「顺从」 | 脸侧花瓣张开，主动靠近，把头偏进你手心，双手摊开，身体轻快地上下点动，花盘随动作轻颤。 | 常规互动默认主动配合 | 心情 |
| **年糕** | 白玉多肉 · 淡定佛系 · 无动于衷 | `clover.glb`（clover.glb · 四叶草） | 四片叶盘（纹丝不动） | indifferent「无动于衷」 | 继续原地晒太阳，四片叶盘纹丝不动，缓慢眨眼，表情平静；顶多慢慢转一下叶尖或挪近半步。 | 耐心充足时默认不理会 | 耐心 |
| **拿铁** | 蓝雪花 · 毒舌高冷 · 翻白眼 | `strawberry.glb`（strawberry.glb · 小莓果） | 草莓果与脸侧小白花（蓝雪花） | eyeRoll「翻白眼」 | 脸上清晰可见地半眯眼、眼球上翻，随后侧瞥，嘴角下压，抬下巴扭头，同时抱起手臂，脸侧小白花轻轻一抖（叶片不遮眼）。 | 耐心不足（<40）或连续打扰（≥2 次） | 饱食 |
| **小谨** | 含羞草 · 谨慎敏感 · 安全优先 | `bean.glb`（bean.glb · 小豆芽） | 两片会合拢的嫩芽叶 | avoid「警觉回避」 | 头顶两片嫩芽叶唰地迅速合拢，肩膀缩起，后退半步，躲到花盆后只露出半张脸和一只眼睛；确认安全后才慢慢重新探出叶尖。 | 信任不足或连续逼近 | 信任 |
| **藤藤** | 常春藤 · 黏人依赖 · 焦虑讨好 | `leaf3d.glb`（leaf3d.glb · 绿萝叶灵） | 心形常春藤叶与腕部细藤 | anxious「焦虑讨好」 | 腕部细藤轻轻缠上你的衣角或手腕，跟在你脚边，反复抬头看你、拉一拉袖子，小声哼唧；被安抚后靠近贴贴。 | 被忽略计数累积（你关注了别的宠物） | 心情 |
| **元宝** | 金桔 · 务实吃货 · 条件顺从 | `pine.glb`（pine.glb · 松树苗苗） | 金桔果与松针状枝叶 | conditional「条件顺从」 | 头顶金桔果和枝叶一下竖起，眼睛发亮，盯住零食，坐直并主动伸出双手；没吃的就打个哈欠、枝叶背过去、敷衍地抬一下手。 | 有零食且未饱腹 | 饱食 |
| **闹闹** | 蒲公英 · 顽皮挑衅 · 游戏心态 | `mushroom.glb`（mushroom.glb · 发光蘑菇崽） | 蒲公英绒球与飞絮（模型伞盖/孢子） | tease「游戏式挑衅」 | 一把抢走梳理用的小刷子或零食，轻点你的手背又跳开，躲到门后突然探头，假装没听见，蓬起蒲公英绒球让飞絮围着你转圈。 | 高精力且高无聊度 | 精力 |

八只全部为 **植物特色人型宠物**：角色有人脸、眼睛、双手与人类衣着肢体；植物特征体现在头顶 / 发侧的叶片、花瓣、花苞、果实、藤蔓与伞盖绒球，以及各自动作里「叶片合拢、花瓣张开、藤蔓缠腕、果蒂竖起、绒球蓬起」的器官表演。不套用猫耳、尾巴、爪子。

**固定性格参数（6 项，永不随互动改变）**：`autonomy 自主性`、`warmth 热情`、`stability 稳定`、`sensitivity 敏感`、`appetite 食欲`、`vitality 活力`。

| 宠物 | autonomy | warmth | stability | sensitivity | appetite | vitality | 初始信任 / 心情 / 耐心 / 精力 / 饱腹 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 墨兰 | 95 | 30 | 45 | 55 | 35 | 60 | 32 / 50 / 48 / 72 / 55 |
| 葵葵 | 15 | 96 | 70 | 40 | 55 | 82 | 70 / 78 / 80 / 78 / 60 |
| 年糕 | 55 | 40 | 96 | 25 | 45 | 38 | 48 / 62 / 92 / 66 / 58 |
| 拿铁 | 88 | 25 | 58 | 45 | 65 | 55 | 44 / 52 / 46 / 70 / 48 |
| 小谨 | 30 | 45 | 35 | 96 | 40 | 42 | 28 / 46 / 54 / 60 / 52 |
| 藤藤 | 12 | 88 | 25 | 78 | 45 | 58 | 58 / 56 / 62 / 72 / 54 |
| 元宝 | 35 | 40 | 70 | 20 | 98 | 60 | 50 / 60 / 70 / 74 / 38 |
| 闹闹 | 60 | 65 | 30 | 30 | 50 | 97 | 52 / 74 / 60 / 92 / 52 |

## 5. 判定模型

### 5.1 一次互动的完整流程（`PetEngine.interact`）

1. **读取互动前快照**：五项状态（`trust` 信任 / `mood` 心情 / `patience` 耐心 / `energy` 精力 / `satiety` 饱腹，均 0–100）+ 上下文记忆（`recent` 最近 24 条记录、`streakAction / streakCount` 连续同一动作次数、`lastActionAt`、`totalActions`、`ruleFiredAt` 规则冷却表、藤藤专属 `companion` 被忽略计数、闹闹专属 `boredom` 无聊度 / `play` 玩耍满足度）。
2. **时间流逝结算**（`tick`）：按距上次结算的秒数做自然恢复 / 衰减（单次最多结算 1800 秒）。
3. **全局硬约束**（优先级最高，任何宠物任何动作先过）：`SYS-SLEEP-01`（精力 < 10，priority 10000，熟睡中不响应）与 `SYS-FULL-01`（喂零食且饱腹 ≥ 97，priority 9000，吃不下了）；命中则反应固定为「无动于衷」，delta 为空 `{}`，状态不变。
4. **取候选**：`RULES_BY_PET_ACTION[petId:action]`；每个「宠物 × 动作」都有 3–8 条专属规则，且恰有 1 条 `trigger: {}` 的无条件兜底（priority 60）。
5. **剔除冷却中规则**（`now < ruleFiredAt[ruleId] + cooldown`）。
6. **排序**：`priority` 降序；同优先级按全局规则表 `ALL_RULES` 的固定下标升序（tie-break），与输入顺序、对象实例无关。
7. **取第一条 trigger 全部条件 AND 为真的规则**，唯一命中并锁定。
8. **只结算一次**：`applied = clamp(满额 delta × 状态修正, 0..100)`，随后更新记忆（recent、连续计数、`ruleFiredAt`、藤藤 / 闹闹专属计量），写历史与存档。

**零随机**：核心判定路径（`src/core/**`）不含 `Math.random`、`crypto` 或任何环境隐式输入（有源码扫描断言测试）；相同状态 + 相同记忆 + 相同动作 + 同一时刻，输出逐字节一致。

### 5.2 规则字段（`Rule`，全部显式声明在 `src/core/rules/*.ts`）

| 字段 | 含义 |
| --- | --- |
| `ruleId` | 唯一编号，如 `MOLAN-PET-01`、`NATIE-CALL-04`、`SYS-SLEEP-01` |
| `petId` / `personality` | 所属宠物与固定性格（由 `mk()` 写入，测试校验一致且无重复） |
| `action` | `pet / call / shake / brush / snack / play`，硬约束为 `*` |
| `priority` | 0–10000，越大越先判定（硬约束 9000 / 10000，常规规则 60–97） |
| `trigger` | 互动前状态 + 记忆条件，全部字段 AND；空对象 = 无条件兜底 |
| `reaction` | 14 种反应类型之一（见 5.3） |
| `pose` / `expression` / `plant` / `line` | 人型姿态 / 面部表情 / 植物器官表现 / 台词 |
| `delta` | 五项状态增减（可含闹闹的 `boredom` / `play` 记忆计量），单次 \|v\| ≤ 30 |
| `cooldown` | 可选，规则触发后的冷却秒数 |

**触发器字段**：`minStats / maxStats`（按状态阈值，如 `minStats:{ trust: 55 }`、`maxStats:{ patience: 24 }`）、`minStreak / maxStreak`（连续同一动作次数）、`recent:{ action, min, withinSec }`（最近 N 秒内某动作次数）、`sinceLastActionMinSec`（距上次互动至少多久）、`minCompanion`（藤藤被忽略计数）、`minBoredom / maxBoredom / minPlay / maxPlay`（闹闹专属）、`system: asleep \| full`（全局硬约束）。

### 5.3 14 种反应类型

| 类别 | 反应类型（key） | 含义 |
| --- | --- | --- |
| 四类核心 | 反抗 `resist` / 顺从 `comply` / 无动于衷 `indifferent` / 翻白眼 `eyeRoll` | 每次互动必属其一；翻白眼在面部特写与 3D 姿态里都有可见表现（半眯眼、眼球上翻、侧瞥、嘴角下压、抱臂） |
| 四种主导标签 | 警觉回避 `avoid`（小谨）/ 焦虑讨好 `anxious`（藤藤）/ 条件顺从 `conditional`（元宝）/ 游戏式挑衅 `tease`（闹闹） | 各自宠物的招牌主导反应 |
| 六种次要反应 | 傲娇默许 `tsundere`（墨兰）/ 疲惫顺从 `tiredComply` / 试探靠近 `tentative`（小谨、年糕、葵葵）/ 勉强配合 `reluctant`（拿铁、元宝）/ 亲近顺从 `closeComply`（藤藤、葵葵）/ 尽兴配合 `fulfilled`（葵葵、闹闹） | 用于阈值切换、连续互动升级与回落，避免每只只有一种表情 |

每只宠物的 `allowedReactions` 首项为主导反应、至少 3 种可达反应且至少 2 种次要反应；规则表里出现的反应必须属于对应的 `allowedReactions`（`auditRuleTable()` 与测试校验）。

### 5.4 状态、记忆与长期一致性

- **有界**：五项状态与 `boredom / play` 始终 clamp 在 0–100；测试含全 0 极端、120 步模糊操作与越界存档归一化。
- **固定性格**：`PETS` 档案与 `params` 为常量；互动只改状态与记忆，测试校验互动前后 `JSON.stringify(PETS)` 不变。
- **重复动作升级**：`streakCount` 记录对同一动作的连续次数，多条规则用 `minStreak` 在 2–5 次时切到更强反应（年糕连呼 4 次起身回避、小谨连摸 4 次 `XIAO-PET-08` 回避、藤藤连摸 5 次 `TENG-PET-02` 回避、墨兰连摸 3 次 `MOLAN-PET-03` 反抗）；切换动作即从 1 重新计数。
- **跨阈值切换与回落**：同一动作在状态越过阈值后命中不同规则：墨兰信任 <55 反抗，信任 ≥55 且耐心 ≥60、非连续时 `MOLAN-PET-04` 傲娇默许（被连续呼唤气到信任 <55 后退回反抗）；葵葵默认 `KUIKUI-PET-04` 顺从、连摸第 5 次切 `KUIKUI-PET-03`、隔 15 秒再摸切 `KUIKUI-PET-02` 亲近顺从，休息后回落；年糕耐心被磨穿后回避，休息清零连续计数、恢复耐心后回到无动于衷。
- **恢复机制**：`休息片刻`（`PetEngine.rest`，不经过规则判定）按稳定 / 活力参数恢复耐心（+14 + 8×stability/100）与精力（+10 + 8×vitality/100）、心情 +2、无聊度 −8，并清零连续动作计数；`tick` 时间流逝也会自然恢复精力与耐心（8 秒无互动后）、缓慢消耗饱腹。
- **喂零食饱和**：饱腹 ≥97 由 `SYS-FULL-01` 硬拦截；元宝按饱腹 18 / 60 / 68 / 85 分段从条件顺从 → 勉强配合 → 无动于衷；拿铁饱腹 ≥85 直接翻白眼；小谨、墨兰、闹闹各有自己的饱腹阈值规则。测试验证元宝「首次 snack 的 applied.satiety > 0，第 6 次为 0」，越饱响应越弱。
- **负面可修复**：负向互动降低状态后，通过休息、喂零食、换喜欢的动作或时间自然恢复，可把状态拉回正向阈值，重新进入配合类规则（小谨信任 28→43→53 的梯度、墨兰信任跌破 55 后回落均有测试覆盖）。
- **专属记忆计量**：藤藤 `companion` 在别的宠物被互动时 +1、藤藤自己被互动时清零，驱动 `TENG-CALL-01 / 02`（≥3 / ≥1 → 焦虑讨好）与 `TENG-PET-03`；拿铁用 `recent:{ action: "snack", withinSec: 40 }` 判断「刚被喂过」，从而在抚摸 / 握手 / 梳理 / 逗玩时给出 `NATIE-*-05` 勉强配合；闹闹用 `boredom / play` 驱动 `NAONAO-PLAY-02` 尽兴配合与 `NAONAO-PLAY-03` 游戏式挑衅。

## 6. 规则摘要

全表 **232 条** = 2 条全局硬约束 + 230 条宠物专属；条数分布：墨兰 29 · 葵葵 23 · 年糕 24 · 拿铁 36 · 小谨 40 · 藤藤 30 · 元宝 24 · 闹闹 24。每条规则都含触发条件、优先级、姿态、表情、植物器官、台词与数值变化，完整内容见页面「规则总表」弹窗或 `src/core/rules/`。

| 宠物 | 性格与判定骨架（摘要） |
| --- | --- |
| 墨兰 | 逆反傲娇，吃软不吃硬。信任 <55 时抚摸 / 呼唤 / 握手 / 梳理 / 逗玩默认 **反抗**（`MOLAN-PET-01` 等，`trust −4 / mood −5 / patience −10`）；信任 ≥55 且耐心 ≥60、非连续时 `MOLAN-PET-04` **傲娇默许**。喂零食永远「别过脸却收下」：兜底 `MOLAN-SNACK-05` 傲娇默许，连续 ≥3 次 `MOLAN-SNACK-02` 无动于衷。连续抚摸第 3 次切 97 分 `MOLAN-PET-03` 反抗，连续呼唤 / 握手 / 梳理 / 逗玩同样有升级规则。 |
| 葵葵 | 热情顺从，依恋回应。默认 `KUIKUI-PET-04` **顺从**（`trust +3 / mood +5 / patience −2 / energy −1`）；隔 15 秒再摸 `KUIKUI-PET-02` 亲近顺从，连摸第 5 次 `KUIKUI-PET-03`，连续呼唤 / 握手第 4 次、梳理第 5 次换更黏人的台词；梳理兜底 `KUIKUI-BRUSH-04/03`，逗玩可达 `KUIKUI-PLAY-03` **尽兴配合**，喂零食兜底 `KUIKUI-SNACK-03` **亲近顺从**。 |
| 年糕 | 淡定佛系，无动于衷是常态。`NIANG-PET-04 / CALL-03 / SHAKE-04 / BRUSH-04 / PLAY-04` 默认 **无动于衷**（`patience −2`，心情不变）；连续 4 次同一动作触发 `NIANG-*-02` **起身回避**；信任 ≥72 且耐心 ≥50 等条件满足时才会 `NIANG-*-03` 顺从；喂零食默认 `NIANG-SNACK-05` 试探靠近（+satiety 9），越饱越冷淡、`NIANG-SNACK-03` 无动于衷，饱腹低时 `NIANG-SNACK-04` 顺从。 |
| 拿铁 | 毒舌高冷，等价交换。耐心 <40（`NATIE-*-02`）、连续 ≥2 次（`NATIE-*-03`）、信任 ≤50（`NATIE-PET-04`）以及所有动作的兜底 `NATIE-*-06` / 喂零食兜底 `NATIE-SNACK-04` 一律 **翻白眼**（如 `NATIE-CALL-04`：`trust −1 / mood −2 / patience −5`）；只有高信任、耐心足够、不超连续次数、且最近 40 秒内被喂过零食时，`NATIE-PET-05` 等才会 **勉强配合**（`reluctant`）；喂零食本身：饱腹 ≥85 `NATIE-SNACK-02` 翻白眼、信任 ≥50 且未饱 `NATIE-SNACK-05` 勉强收下（+satiety 10）。 |
| 小谨 | 谨慎敏感，安全优先，**信任梯度**最明显。信任 <36 → 抚摸 / 呼唤 / 握手 / 逗玩 `XIAO-*-01` **警觉回避**；信任 36–49 → 兜底 `XIAO-*-06/07` **无动于衷**（僵住观望）；信任 ≥50 且非连续 → `XIAO-PET-06` **试探靠近**；信任 ≥70、耐心 ≥45、精力 ≥30、非连续 → `XIAO-PET-05` **顺从**。另有耐心 <36、精力 <30、连续 ≥2 次、连摸 4 次 `XIAO-PET-08` 等回避规则；梳理叶片从 `XIAO-BRUSH-04`（合叶偷看）→ `06`（试探）→ `05`（顺从）；喂零食：耐心 <30 或信任 <28 回避、饱腹 ≥88 `XIAO-SNACK-03` 无动于衷、信任 ≥28 `XIAO-SNACK-05` 试探靠近、信任 ≥70 `XIAO-SNACK-04` 顺从。 |
| 藤藤 | 黏人依赖，焦虑讨好。`companion` = 你关注了别的宠物几次：≥3 时叫它 → `TENG-CALL-01` 焦虑讨好（「被忽略计数 3 ≥ 3」）；≥1 → `TENG-CALL-02`；只有 `companion = 0` 才可能 `TENG-CALL-05` 亲近顺从。被冷落后抚摸也是 `TENG-PET-03` 焦虑讨好，安抚后 `TENG-PET-05` 亲近顺从；耐心 <24 `TENG-PET-01` 短暂回避，连续 5 次 `TENG-PET-02`，精力 <20 `TENG-PET-04` 疲惫顺从；握手 / 梳理被冷落同样 `TENG-*-03` 焦虑，兜底 `TENG-*-05` 亲近顺从；喂零食兜底 `TENG-SNACK-05` 焦虑讨好，信任 ≥70 `TENG-SNACK-04` 亲近顺从。 |
| 元宝 | 务实吃货，条件顺从。抚摸 / 呼唤 / 握手 / 梳理 / 逗玩全是 **无动于衷**（兜底 `*-04` 及连续 ≥2–3 次 `*-02`），有零食才动：饱腹 <68 → `YUANBAO-SNACK-04` **条件顺从**（`trust +2 / mood +6 / patience −1 / satiety +14`）；饱腹 ≥68 `YUANBAO-SNACK-03` 勉强配合（+8）；连续 ≥4 次且饱腹 ≥60 `YUANBAO-SNACK-02` 勉强配合（+4）；饱腹 ≥85 `YUANBAO-SNACK-01` **无动于衷**（阈值在 85 而非 97，所以会先于全局硬约束生效）。 |
| 闹闹 | 顽皮挑衅，游戏心态。兜底 `NAONAO-*-04` **游戏式挑衅**（逗玩：`trust +2 / mood +8 / patience −1 / energy −10 / play +26 / boredom −22 / satiety −1`）；连续 ≥2–3 次 `NAONAO-*-02/03` 更闹；`play ≥ 68` 时逗玩 `NAONAO-PLAY-02` **尽兴配合**、抚摸 / 握手 `NAONAO-*-01` 尽兴配合、呼唤 `NAONAO-CALL-01` 顺从；无聊度 ≥80 `NAONAO-PLAY-03` 游戏式挑衅；精力 ≤28 逗玩 `NAONAO-PLAY-01` 顺从（安静下来休息）；饱腹 ≥86 喂零食 `NAONAO-SNACK-01` 无动于衷。 |

> 上表为便于阅读的摘要；精确阈值、优先级、冷却、台词与 delta 一律以 `src/core/rules/*.ts` 与页面「规则总表」为准。

## 7. 初始反应对照表（八只 × 六动作）

固定时刻 `at = 1_700_000_000_000`，每格由独立初始引擎计算，互不影响；格式为「反应类型 · 规则编号」。

| 宠物 | 抚摸 | 呼唤 | 握手 | 梳理叶片 | 喂零食 | 逗玩 |
| --- | --- | --- | --- | --- | --- | --- |
| **墨兰** | 反抗 `MOLAN-PET-01` | 反抗 `MOLAN-CALL-03` | 反抗 `MOLAN-SHAKE-01` | 反抗 `MOLAN-BRUSH-01` | 傲娇默许 `MOLAN-SNACK-05` | 反抗 `MOLAN-PLAY-01` |
| **葵葵** | 顺从 `KUIKUI-PET-04` | 顺从 `KUIKUI-CALL-04` | 顺从 `KUIKUI-SHAKE-04` | 亲近顺从 `KUIKUI-BRUSH-03` | 亲近顺从 `KUIKUI-SNACK-03` | 尽兴配合 `KUIKUI-PLAY-03` |
| **年糕** | 无动于衷 `NIANG-PET-04` | 无动于衷 `NIANG-CALL-03` | 无动于衷 `NIANG-SHAKE-04` | 无动于衷 `NIANG-BRUSH-04` | 无动于衷 `NIANG-SNACK-03` | 无动于衷 `NIANG-PLAY-04` |
| **拿铁** | 翻白眼 `NATIE-PET-04` | 翻白眼 `NATIE-CALL-04` | 翻白眼 `NATIE-SHAKE-04` | 翻白眼 `NATIE-BRUSH-04` | 翻白眼 `NATIE-SNACK-04` | 翻白眼 `NATIE-PLAY-04` |
| **小谨** | 警觉回避 `XIAO-PET-01` | 警觉回避 `XIAO-CALL-01` | 警觉回避 `XIAO-SHAKE-01` | 警觉回避 `XIAO-BRUSH-04` | 试探靠近 `XIAO-SNACK-05` | 警觉回避 `XIAO-PLAY-01` |
| **藤藤** | 亲近顺从 `TENG-PET-05` | 焦虑讨好 `TENG-CALL-05` | 亲近顺从 `TENG-SHAKE-05` | 亲近顺从 `TENG-BRUSH-05` | 焦虑讨好 `TENG-SNACK-05` | 亲近顺从 `TENG-PLAY-05` |
| **元宝** | 无动于衷 `YUANBAO-PET-04` | 无动于衷 `YUANBAO-CALL-04` | 无动于衷 `YUANBAO-SHAKE-04` | 无动于衷 `YUANBAO-BRUSH-04` | 条件顺从 `YUANBAO-SNACK-04` | 无动于衷 `YUANBAO-PLAY-04` |
| **闹闹** | 游戏式挑衅 `NAONAO-PET-04` | 游戏式挑衅 `NAONAO-CALL-04` | 游戏式挑衅 `NAONAO-SHAKE-04` | 游戏式挑衅 `NAONAO-BRUSH-04` | 游戏式挑衅 `NAONAO-SNACK-04` | 游戏式挑衅 `NAONAO-PLAY-04` |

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
| 1 | 墨兰 × 葵葵 | 反抗 / 顺从 | 不同 | low-trust-or-command / default-comply | trust / mood | **4/4** |
| 2 | 墨兰 × 年糕 | 反抗 / 无动于衷 | 不同 | low-trust-or-command / high-patience-baseline | trust / patience | **4/4** |
| 3 | 墨兰 × 拿铁 | 反抗 / 翻白眼 | 不同 | low-trust-or-command / patience-or-repeat | trust / satiety | **4/4** |
| 4 | 墨兰 × 小谨 | 反抗 / 警觉回避 | 不同 | low-trust-or-command / trust-or-closeness | trust / trust | **4/4** |
| 5 | 墨兰 × 藤藤 | 反抗 / 焦虑讨好 | 不同 | low-trust-or-command / companion-count | trust / mood | **4/4** |
| 6 | 墨兰 × 元宝 | 反抗 / 条件顺从 | 不同 | low-trust-or-command / food-and-hunger | trust / satiety | **4/4** |
| 7 | 墨兰 × 闹闹 | 反抗 / 游戏式挑衅 | 不同 | low-trust-or-command / boredom-and-energy | trust / energy | **4/4** |
| 8 | 葵葵 × 年糕 | 顺从 / 无动于衷 | 不同 | default-comply / high-patience-baseline | mood / patience | **4/4** |
| 9 | 葵葵 × 拿铁 | 顺从 / 翻白眼 | 不同 | default-comply / patience-or-repeat | mood / satiety | **4/4** |
| 10 | 葵葵 × 小谨 | 顺从 / 警觉回避 | 不同 | default-comply / trust-or-closeness | mood / trust | **4/4** |
| 11 | 葵葵 × 藤藤 | 顺从 / 焦虑讨好 | 不同 | default-comply / companion-count | mood / mood | **4/4** |
| 12 | 葵葵 × 元宝 | 顺从 / 条件顺从 | 不同 | default-comply / food-and-hunger | mood / satiety | **4/4** |
| 13 | 葵葵 × 闹闹 | 顺从 / 游戏式挑衅 | 不同 | default-comply / boredom-and-energy | mood / energy | **4/4** |
| 14 | 年糕 × 拿铁 | 无动于衷 / 翻白眼 | 不同 | high-patience-baseline / patience-or-repeat | patience / satiety | **4/4** |
| 15 | 年糕 × 小谨 | 无动于衷 / 警觉回避 | 不同 | high-patience-baseline / trust-or-closeness | patience / trust | **4/4** |
| 16 | 年糕 × 藤藤 | 无动于衷 / 焦虑讨好 | 不同 | high-patience-baseline / companion-count | patience / mood | **4/4** |
| 17 | 年糕 × 元宝 | 无动于衷 / 条件顺从 | 不同 | high-patience-baseline / food-and-hunger | patience / satiety | **4/4** |
| 18 | 年糕 × 闹闹 | 无动于衷 / 游戏式挑衅 | 不同 | high-patience-baseline / boredom-and-energy | patience / energy | **4/4** |
| 19 | 拿铁 × 小谨 | 翻白眼 / 警觉回避 | 不同 | patience-or-repeat / trust-or-closeness | satiety / trust | **4/4** |
| 20 | 拿铁 × 藤藤 | 翻白眼 / 焦虑讨好 | 不同 | patience-or-repeat / companion-count | satiety / mood | **4/4** |
| 21 | 拿铁 × 元宝 | 翻白眼 / 条件顺从 | 不同 | patience-or-repeat / food-and-hunger | satiety / satiety | **4/4** |
| 22 | 拿铁 × 闹闹 | 翻白眼 / 游戏式挑衅 | 不同 | patience-or-repeat / boredom-and-energy | satiety / energy | **4/4** |
| 23 | 小谨 × 藤藤 | 警觉回避 / 焦虑讨好 | 不同 | trust-or-closeness / companion-count | trust / mood | **4/4** |
| 24 | 小谨 × 元宝 | 警觉回避 / 条件顺从 | 不同 | trust-or-closeness / food-and-hunger | trust / satiety | **4/4** |
| 25 | 小谨 × 闹闹 | 警觉回避 / 游戏式挑衅 | 不同 | trust-or-closeness / boredom-and-energy | trust / energy | **4/4** |
| 26 | 藤藤 × 元宝 | 焦虑讨好 / 条件顺从 | 不同 | companion-count / food-and-hunger | mood / satiety | **4/4** |
| 27 | 藤藤 × 闹闹 | 焦虑讨好 / 游戏式挑衅 | 不同 | companion-count / boredom-and-energy | mood / energy | **4/4** |
| 28 | 元宝 × 闹闹 | 条件顺从 / 游戏式挑衅 | 不同 | food-and-hunger / boredom-and-energy | satiety / energy | **4/4** |

> 说明：`keyStat` 比较的是「最关键状态变量（含判定口径 `why`）」。墨兰×小谨、葵葵×藤藤、拿铁×元宝三对状态变量同名但判定口径不同；即便按最严格口径只数不同的变量名，它们也已在主导反应、标志动作、首要触发三项上全部不同，仍满足「四项至少三项不同」。

标志动作（`signatureMove`）八只互不相同：墨兰「抬臂挡开、侧身撤步」、葵葵「张开花瓣、偏头凑进手心」、年糕「原地晒太阳、四片叶盘纹丝不动」、拿铁「抱臂抬下巴、侧瞥挑眉」、小谨「合拢嫩芽叶、缩肩躲到花盆后」、藤藤「细藤缠腕、跟脚边仰头看你」、元宝「果蒂竖起、坐直伸手盯零食」、闹闹「抢走小刷子、跳开探头躲门后」；首要触发条件 id 也八只互不相同（`low-trust-or-command` / `default-comply` / `high-patience-baseline` / `patience-or-repeat` / `trust-or-closeness` / `companion-count` / `food-and-hunger` / `boredom-and-energy`）。

## 9. 验收结果

自动化测试：`npm test` → **5 个测试文件、66 条用例全部通过**（`profiles` 11 + `engine` 23 + `dynamics` 17 + `store` 8 + `consistency` 7）；`npm run build` 通过（`tsc --noEmit` 严格模式零错误）。页面右上角「验收自检」用同一套 `src/core` 逻辑实时展示下表与 28 对差异表。

| # | 验收项 | 实际检查结果 | 对应测试 |
| --- | --- | --- | --- |
| 1 | 八只植物人型宠物 + 八个真实模型全部使用，各有唯一持久性格 | 8 只分别绑定 `cactus.glb / sunflower.glb / clover.glb / strawberry.glb / bean.glb / leaf3d.glb / pine.glb / mushroom.glb`（文件存在、页面经中间件真实加载并在 3D 舞台渲染）；档案字段完整，互动前后 `PETS` 不变 | `profiles.test.ts`（第 1 组）、`engine.test.ts` |
| 2 | 两两不撞型：28 对四项至少三项不同 | 28/28 对为 4/4 项不同 | `profiles.test.ts`、`audit.ts::pairwiseDiffs` |
| 3 | 同动作差异：每动作 ≥4 种「反应类型 + 标志动作」组合，完全相同组合 ≤2 只 | 抚摸 7 种、呼唤 7 种、握手 7 种、梳理 6 种、喂零食 8 种、逗玩 7 种；最大相同组合均为 1 只 | `profiles.test.ts`（第 3 组） |
| 4 | 同状态同动作连续测试两次结果完全一致（确定性、零随机） | 两独立引擎同输入逐字节一致；120 步含休息的随机脚本两次运行完全一致；核心源码无 `Math.random` / `crypto` | `engine.test.ts`、`dynamics.test.ts` 模糊测试 |
| 5 | 跨阈值切换并可回落 | 墨兰信任 55 / 54 在傲娇默许 ↔ 反抗 间切换；小谨信任 28 / 40 / 52 / 72 命中四种不同规则；葵葵连摸第 5 次换规则、休息后回落；墨兰被连续唤呼气回反抗 | `dynamics.test.ts` |
| 6 | 连续 3–5 次同互动渐进升级，休息后回落、无性格相反突变 | 八只连续 5 次同动作均出现 ≥2 种规则 / 台词且反应都在 `allowedReactions` 内；年糕第 4 次回避 → 休息后回到无动于衷；藤藤连摸 5 次回避；休息恢复耐心 / 精力并清零连续计数 | `dynamics.test.ts` |
| 7 | 切换宠物隔离 + 刷新持久化 + 重置全部 | 切换只改当前查看、不改任何状态；互动 / 休息自动写 localStorage 并可跨实例恢复；重置后刷新仍为初始（如墨兰信任 32），仅保留 1 条重置日志；损坏或越界存档安全回退 / 归一化 | `store.test.ts`、`engine.test.ts` |
| 8 | 完整规则表 + 初始矩阵 + 自动化测试覆盖（差异 / 确定性 / 阈值 / 升级恢复 / 隔离 / 持久化重置） | 232 条规则通过 `auditRuleTable`（无重复 id、性格一致、每宠每动作有且仅有 1 条无条件兜底、反应在 `allowedReactions` 内、delta 合法）；初始矩阵 48 格与规则表一致；66 条测试全绿 | 全部 5 个测试文件 |

**页面实测记录**（无头 Chrome + WebGL 真实渲染，见 `screenshots/`）：

- 首页 3D 舞台真实渲染 `cactus.glb`；八只模型全部经中间件从 `../public/models` 载入，整个流程 **0 个 JS 错误**（仅有软渲染器性能提示）。
- 墨兰 抚摸 → `MOLAN-PET-01` 反抗（信任 −4 / 心情 −5 / 耐心 −10）；葵葵 抚摸 → `KUIKUI-PET-04` 顺从；年糕 呼唤 → `NIANG-CALL-03` 无动于衷；拿铁 呼唤 → `NATIE-CALL-04` 翻白眼；小谨 抚摸 → `XIAO-PET-01` 警觉回避；藤藤 呼唤 → `TENG-CALL-01` 焦虑讨好；元宝 喂零食 → `YUANBAO-SNACK-04` 条件顺从；闹闹 逗玩 → `NAONAO-PLAY-04` 游戏式挑衅。
- 休息 → 显示恢复明细（耐心 +17.6、精力 +14.8、连续计数清零）；「规则总表」默认筛选当前宠物 31 条、切「全部八只 + 抚摸」40 条；刷新后历史 11 条与当前对象恢复；「重置全部」后回到墨兰（信任 32）且刷新后保持。

**第二轮交互 QA（本轮补充，均已实测）**：

- **键盘**：`1` 触发抚摸（墨兰 → `MOLAN-PET-01`）、`R` 触发休息（恢复明细）、`Esc` 关闭弹窗；在 `select` 聚焦时不会误触发数字快捷键。
- **「在规则总表中查看」跳转**：点击后弹窗切到「全部八只 + 全部动作」（232 条），自动滚动到目标规则（`MOLAN-SHAKE-01` 居中可见）并高亮闪烁；顺带修掉了两处问题——原筛选值会被 `openModal` 覆盖、原 `scrollIntoView` 在弹窗内不滚动。
- **「当前状态实测」对照**：切换后 8 行由当前状态独立试算（不写存档），摘要随状态变化（如 7 种反应类型 / 4/4 核心覆盖）。
- **重置取消路径**：打开「重置全部」确认框后点「取消」，历史条数与当前对象保持不变、弹窗关闭。
- **3D 不可用降级**：注入脚本屏蔽 WebGL 后页面自动切到「立绘演示」（`cactus.png` 512×512 加载成功、加载遮罩移除、角标显示「3D 舞台不可用 · 反应动作由规则照常驱动」），点击抚摸仍命中 `MOLAN-PET-01` 并按反应切换立绘动画（`data-reaction="resist"`）。
- **响应式**：1280×900 三列收窄、920×1000 自动折叠为「列表 + 状态 / 舞台 / 对照 / 历史」两列，均无横向溢出。
- **3D 反应动画关键帧**：墨兰 `resist`、拿铁 `eyeRoll`、闹闹 `tease` 在点击后约 0.45s 的中段截帧可见模型后撤 / 侧头拧身 / 跳跃偏移，约 2s 后回到待机呼吸。
- **新增 `tests/consistency.test.ts`（7 条）**：冷却 48 条规则在期内被剔除并在 `cooldownSkipped` / `process` 中解释、到期后重新命中且冷却期不产生状态泄漏；48 个初始格的解释轨迹自洽（跳过项必有未满足原因、可用数 = 候选 − 冷却、applied 等于 after − before、硬约束 applied 为空）；**反雷同文案**——全部 232 条规则中跨宠物的 `line / expression / plant / pose` 零重复（顺手改掉了 2 条跨宠重复：年糕 `NIANG-SNACK-01` 台词、藤藤 / 闹闹的表情各改为独立表述），48 个初始格台词全不同且同动作「反应类型 + 标志动作 + 台词」八只唯一。

## 10. 目录结构

```
personality-pets/
├─ index.html                 中文入口页
├─ vite.config.ts             Vite + Vitest 配置；externalModelPlugin 映射 ../public/models/*.glb
├─ src/
│  ├─ main.ts                 入口：挂载 mountApp，异常兜底
│  ├─ core/                   纯逻辑层（无 DOM、无随机）
│  │  ├─ types.ts             StatKey / ReactionKind / Trigger / Rule / PetProfile / Memory / PetState / Decision
│  │  ├─ reactions.ts         14 种反应类型（名称、颜色、描述、顺序）
│  │  ├─ pets.ts              八只固定档案（性格、参数、初始状态、模型、外观、成长路径）
│  │  ├─ engine.ts            PetEngine：tick / interact / rest / resetAll / evaluateTrigger / auditRuleTable
│  │  ├─ audit.ts             initialMatrix / actionComboReport / pairwiseDiffs / formatDelta / ruleStats
│  │  ├─ store.ts             PetStore：localStorage 持久化、日志、重置、存档校验与归一化
│  │  └─ rules/               显式规则表：shared（硬约束）+ 八只宠物各一文件 + index（合并与索引）
│  ├─ ui/
│  │  ├─ app.ts               界面外壳、渲染、事件、弹窗、自检、时钟
│  │  ├─ stage3d.ts           three.js GLB 舞台：加载 / 归一化 / 待机 / 反应姿态 / 拖拽缩放 / 降级
│  │  ├─ face.ts              矢量面部特写 SVG（含翻白眼：半眯眼 + 眼球上翻 + 侧瞥 + 嘴角下压）
│  │  └─ icons.ts             线性图标
│  └─ styles/main.css         全部样式与动画
├─ tests/                     Vitest：profiles / engine / dynamics / store / consistency 共 66 条
├─ screenshots/               实际运行截图
└─ README.md
```

**扩展一只新宠物**：在 `types.ts` 的 `PetId` 增加 id → `pets.ts` 增加固定档案 → `rules/` 新建规则文件（用 `mk()` 声明，每组动作留一条 `priority 60`、`{}` 兜底的规则）并加入 `rules/index.ts` 的 `ALL_RULES` → 把预览立绘放进 `public/assets/pets/`。若数量变化，同步更新 `profiles.test.ts` 的 `EXPECTED` 与两两差异检查。

## 11. 实拍截图

| 文件 | 内容 |
| --- | --- |
| `screenshots/01_home.png` | 首页：八只宠物列表、3D 舞台、六互动 + 休息、初始对照、历史 |
| `screenshots/02_molan_resist.png` | 墨兰 · 抚摸 → 反抗 `MOLAN-PET-01` |
| `screenshots/03_kuikui_comply.png` | 葵葵 · 抚摸 → 顺从 `KUIKUI-PET-04` |
| `screenshots/04_niangao_indifferent.png` | 年糕 · 呼唤 → 无动于衷 `NIANG-CALL-03` |
| `screenshots/05_natie_eyeroll.png` | 拿铁 · 呼唤 → 翻白眼 `NATIE-CALL-04` |
| `screenshots/face_roll_zoom.png` | 翻白眼面部特写放大：半眯眼、眼球上翻、侧瞥、嘴角下压、「啧」 |
| `screenshots/06_xiaojin_avoid.png` | 小谨 · 抚摸 → 警觉回避 `XIAO-PET-01` |
| `screenshots/07_tengteng_anxious.png` | 藤藤 · 呼唤 → 焦虑讨好 `TENG-CALL-01` |
| `screenshots/08_yuanbao_conditional.png` | 元宝 · 喂零食 → 条件顺从 `YUANBAO-SNACK-04` |
| `screenshots/09_naonao_tease.png` | 闹闹 · 逗玩 → 游戏式挑衅 `NAONAO-PLAY-04` |
| `screenshots/10_rest.png` | 休息片刻：恢复明细与连续计数清零 |
| `screenshots/11_matrix.png` | 初始反应对照表弹窗（8×6 + 配额） |
| `screenshots/12_audit.png` | 验收自检弹窗（运行时自检 + 28 对差异表） |
| `screenshots/13_full_page.png` | 整页长图（含「为什么这样反应」、记忆 chips、历史） |
| `screenshots/14_compare_live.png` | 「当前状态实测」对照模式（独立试算、不写存档） |
| `screenshots/15_fallback.png` | WebGL 不可用时的立绘降级演示（规则照常驱动） |
| `screenshots/16_rule_jump.png` | 从「为什么这样反应」跳转规则总表并居中高亮目标规则 |
| `screenshots/17_narrow_920.png` | 920px 窄屏两列布局 |
