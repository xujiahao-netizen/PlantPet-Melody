# 植语 · PlantPet Melody

**PlantPet Melody is a cozy desktop pet and healing instrumental music player for Windows 10/11 (x64).** A living plant companion that breathes, blinks and dances to your music, paired with a curated library of warm, low-stimulation instrumental tracks scored by on-device AI audio analysis.

**植语**是一款面向 Windows 的治愈系桌面宠物与纯音乐播放器：桌面上有会呼吸、会眨眼、随音乐律动的植物小生命，曲库中的温馨纯音乐由本地 AI 音频特征分析自动打分分档。全程离线分析，无需任何 API Key。

[Download](../../releases) · [功能 Features](#what-can-i-play) · [快捷键 Shortcuts](#keyboard-shortcuts) · [常见问题 FAQ](#frequently-asked-questions) · [Build from source](#build-from-source)

> Keywords: desktop pet, healing music, instrumental, ambient, cozy, stress relief, focus music, sleep music, local audio feature analysis, Electron app, 桌面宠物, 治愈音乐, 助眠纯音乐, 学习专注背景音乐

---

## How do I get a cozy pet and calming music on my Windows desktop?

1. Download `PlantPet-Melody-*-portable-x64.exe` (no install) or `*-setup-x64.exe` (NSIS installer) from [Releases](../../releases). Both work without administrator rights.
2. Run it. A plant pet appears in the bottom-right corner; the main window opens for music.
3. In **发现音乐 / Discover**, search a mood or instrument (`sleep piano`, `music box`, `rain ambience`). Downloads are auto-scored into **治愈推荐 / Featured** (≥8) or **备选 / Backup**.
4. Press play. The pet sways to the BPM, smiles on high-valence tracks, and floats music notes when the healing score is high.

Click the pet for heart-and-petal particles, drag to toss it, or right-click to switch among four plant friends and four seasonal skins.

## What can I play?

Four Canvas2D pet companions—**Leaf Sprite (绿萝叶灵)**, **Flower Bud (向日葵团子)**, **Sapling Buddy (松树苗苗)**, **Mushroom Pet (发光蘑菇崽)**—breathe, blink and sway with spring-damper physics. The **AudioLinker** maps BPM to sway frequency, energy to bounce, valence to expression and glow, and a healing score ≥8 to closed-eye smiles and floating notes. A curated library targets **warm, cozy, gentle, peaceful, healing** moods for **sleep, reading, study, office background and meditation**, while filtering out aggressive, dark or anxious content. See [治愈度评分公式](#三治愈度评分公式).

### Keyboard shortcuts

| Shortcut | Action |
|---|---|
| Click pet | Happy bounce, hearts and petals |
| Double-click pet | Open the player panel |
| Drag pet | Inertial toss with elastic landing |
| Right-click pet | Switch pet / skin, feed water, click-through, hide |
| Tray icon | Show main window, toggle pet, play/pause, quit |

<a id="frequently-asked-questions"></a>
### Frequently asked questions

**Does it work offline? Where is my data stored?**
Yes. Analysis, scoring and playback are fully local. Music and the SQLite cache live in `app-data/` next to the executable. No account, no network after download.

**Why is a track in Backup instead of Featured?**
It scored 5–8 rather than ≥8: BPM outside 50–90, higher energy, more percussion, or a darker tonality. Hover a track to see the score breakdown.

**Do I need Python installed?**
Only for acoustic analysis: `pip install -r python/requirements.txt -i https://mirrors.aliyun.com/pypi/simple/`. Without it the app falls back to metadata scoring—music still plays.

**Can the pet stop blocking my desktop clicks?**
Click-through is on by default; the window captures the mouse only over the pet's body. Toggle it in the right-click menu.

---

技术栈：Electron 33 + Vue 3 + Vite 6 + TypeScript + Pinia + sql.js（WASM 版 SQLite，零原生编译），音频分析用 Python + Librosa（纯本地，无需任何 API Key）。

> 关于数据库选型：原生模块 `better-sqlite3` 需要 Visual Studio 编译工具链，会让没有 VS 的机器装不上。因此改用 `sql.js`——它同样是 SQLite 引擎，但编译成 WASM 纯 JS 运行，跨平台开箱即用，数据落盘为 `app-data/library.db`。

---

## 一、系统架构

```
┌─────────────────────────── Electron 主进程 ───────────────────────────┐
│                                                                       │
│  main.ts ── 主窗口 / 透明宠物窗 / 托盘 / plantmusic:// 本地流协议        │
│     │                                                                 │
│     ├── ipc.ts ─────── 业务中枢（搜索→下载→分析→入库→联动）             │
│     │       ├── sources/         Wikimedia / Internet Archive 检索     │
│     │       ├── downloader.ts    Range 断点续传 / 重试 / 文件名清洗     │
│     │       ├── featureAnalyzer  Python 子进程调用 + 缓存              │
│     │       ├── healingScorer    元数据打分 + 声学特征二次评分          │
│     │       └── db.ts            SQLite 曲库 + 特征缓存                │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
            │ contextBridge (preload.ts, 白名单 API)
┌───────────┴────────────── 渲染进程 ────────────────────────────────────┐
│  主窗口 App.vue                          宠物窗 pet.ts                  │
│   ├── PlayerBar / Playlist / SearchPanel   ├── PetStateMachine 状态机   │
│   ├── stores/player (Pinia)                ├── PetPhysics 弹簧物理      │
│   └── core/audioManager (Web Audio 淡入)   ├── PetParticles 粒子池      │
│                                            ├── PetRenderer Canvas 绘制  │
│       音乐特征 ──── AudioLinkState ───────► └── AudioLinker 律动映射     │
└───────────────────────────────────────────────────────────────────────┘
```

**数据分叉点**（严格按规格）：

1. 搜索/抓取阶段：只用标题、描述、标签、时长做元数据初筛（healingScorer.scoreTrack）。
2. 下载到本地后：Python + Librosa 提取真实音频特征，二次评分生成"温馨舒适度评分"（rescoreWithFeatures）。
3. ≥8 分进主推荐（featured），5–8 分进备选库（backup），<5 或命中硬排除词淘汰（excluded）。
4. 特征 JSON 缓存进 SQLite，同一文件不重复分析。

### 视觉特效（以 AI Tower 为品质标杆，只比特效）

参考对象 AI Tower 走的是**平面毛玻璃 + 微动效**路线（backdrop-filter blur、多层光晕阴影、渐变、9 组关键帧、错峰入场）。本应用在其基础上叠加它做不到的**实时生命感动效**：

- **桌面小花园**（`src/pet/`）：透明宠物窗 1240×360，住着 **20 只立体感小生命**——4 只大号（绿萝叶灵 / 向日葵团子 / 松树苗苗 / 发光蘑菇崽）+ 16 只小号（8 个物种 × 各自色相变体，含小豆芽 / 小莓果 / 四叶草 / 仙人掌宝宝）。纯 Canvas2D 程序化绘制：球面受光渐变 + 顶部高光 + 底部草地反光 + 双脚接触阴影/环境遮蔽，水润双高光大眼、腮红、"ω" 小猫嘴，随呼吸轻摆、随机眨眼、视线跟随鼠标。**点击任意一只会蹦跳并响起它专属的五声音阶风铃/八音盒短句**（Web Audio 实时合成），双击唤起主窗口，拖拽可拎起整座花园；播放音乐时按 BPM 踩点轮流蹦跶、高治愈曲目间歇陶醉眯眼并飘出音符；闲置 38 秒后闭眼打瞌睡。粒子引擎 v2 支持 11 种粒子 / 6 种运动模式、固定对象池零 GC。
- **内置治愈曲单**：随应用预装 **36 首原创程序化编曲纯音乐**（钢琴 / 八音盒 / 钢琴华尔兹 / 吉他 / 古筝 / 笛子 / 小提琴 / 二胡 / 环境氛围，均由 `scripts/gen_music.py` 以 numpy 合成并用 lameenc 编码，原创免版税）。首次启动自动复制进 `app-data/music/` 并写入曲库，全部 ≥8 分进入"治愈推荐"，离线可用。
- **主窗口**（`src/styles/effects.css` + `BackgroundFx.vue`）：三团缓慢游走的流光光斑、漂浮音符层、毛玻璃卡片、列表错峰入场、封面呼吸光晕、进度条流光、播放键脉冲、均衡器跳动。
- 所有动效尊重 `prefers-reduced-motion`，低打扰。

---

## 二、目录结构

```
180/
├── package.json / vite.config.ts / tsconfig.json
├── index.html              主窗口入口
├── pet.html                透明宠物窗入口
├── shared/types.ts         两端共享类型 + IPC 通道常量
├── electron/
│   ├── main.ts             主进程入口、窗口/托盘/协议
│   ├── preload.ts          安全桥接（contextBridge）
│   ├── ipc.ts              IPC 业务中枢、右键菜单
│   ├── petWindow.ts        透明宠物窗、鼠标穿透
│   ├── healingScorer.ts    ★ 治愈度评分器（权重公式）
│   ├── downloader.ts       ★ 断点续传下载器
│   ├── featureAnalyzer.ts  ★ Python 分析桥接 + 二次评分
│   ├── db.ts               ★ SQLite 曲库 + 特征缓存
│   └── sources/index.ts    ★ 合规音源检索
├── python/
│   ├── analyze.py          ★ Librosa 特征提取 + 启发式代理值
│   └── requirements.txt
├── src/
│   ├── App.vue / main.ts / env.d.ts
│   ├── styles/main.css
│   ├── core/audioManager.ts
│   ├── stores/player.ts
│   ├── components/         PlayerBar / Playlist / SearchPanel / ResultCard
│   ├── pet.ts              宠物窗主循环
│   └── pet/                PetStateMachine / PetPhysics / PetParticles /
│                           PetRenderer / AudioLinker
├── pets/PetConfig.json     宠物配置（8 物种 / 皮肤 / 粒子池参数）
├── public/pets/            运行时加载的配置副本
├── seed/                   内置曲单源：manifest.json + music/*.mp3（打包进 resources/builtin-music）
├── scripts/                pack.mjs 打包脚本 / gen_music.py 内置曲单合成器
├── release/                [生成] 安装包输出
└── app-data/               [运行生成] music/ 曲库 + library.db 缓存
```

★ 标记为核心可运行模块。

---

## 三、治愈度评分公式

### 元数据初筛（scoreTrack，满分 10）

| 维度 | 权重 | 规则 |
|---|---|---|
| 核心情绪词 | 0–2.5 | warm/cozy/comforting/gentle/peaceful/tender/healing 等，每个 +0.7 |
| 场景适配 | 0–1.5 | 睡前/阅读/雨天/冥想等，每个 +0.5 |
| 乐器偏好 | 0–2 | 识别乐器 +0.6/个；含钢琴/八音盒/吉他/古筝额外 +0.4 |
| 纯音乐度 | 0–1.5 | 标注 instrumental +1.2；含 vocal/lyrics -1.0 |
| 柔和音色/大调 | 0–1.5 | soft/acoustic +0.8；bright/major +0.7 |
| 时长结构 | 0–1 | 2–5 分钟 +1.0，接近区间 +0.5 |
| 自然白噪音 | 0–0.3 | 雨声/鸟鸣/篝火 +0.3 |
| 授权清晰 | +0.2 | CC0/PD/CC BY |
| 硬排除 | 一票否决 | sad/anxious/aggressive/dark/epic/depressing 等直接 excluded |

### 本地特征二次评分（rescoreWithFeatures）

Python `analyze.py` 用 Librosa 提取：`bpm`、`energy`(RMS)、`spectral_centroid`、`zcr`、`harmonic/percussive_ratio`、`major_ratio`，并计算启发式代理值：

- `valence_proxy = 0.65 × 大调占比 + 0.35 × (1 − 频谱平坦度)`
- `acousticness_proxy = 0.5 × 谐波占比 + 0.3 × (1 − 平坦度) + 0.2 × (1 − 质心/6000)`
- `instrumentalness_proxy = 0.5 × (1 − 人声频段占比) + 0.3 × 谐波占比 + 0.2 × (1 − zcr)`

二次修正加分（叠加到初筛分，上限 10）：energy≤0.5 +0.5；valence≥0.5 +0.5；acousticness≥0.6 +0.5；instrumentalness≥0.8 +0.5；speechiness≤0.1 +0.3；BPM 落在 50–90 +0.5。

### AudioLinker 映射

BPM → 摇摆/点头频率；energy → 跳动幅度；valence → 表情与发光；治愈度≥8 且 valence≥0.6 → 闭眼微笑 + 飘音符粒子。

---

## 四、启动说明

### 1. 安装依赖

```bash
cd ~/Desktop/180
npm install
# 本地音频分析依赖（完全离线，无需 API Key）
# 国内用户用阿里云镜像；清华镜像元数据不同步会报"找不到 librosa"
python -m pip install -r python/requirements.txt -i https://mirrors.aliyun.com/pypi/simple/
```

### 2. 开发模式

```bash
npm run dev
```

Vite 启动 5173 端口并自动拉起 Electron。主窗口用于播放/搜索，屏幕底部中央会出现一块透明小花园（4 只大号 + 16 只小号宠物），单击有风铃音、双击唤起主窗口、右键换肤/换一批小家伙。

### 3. 打包到桌面 180（已实测可用）

工程 `.npmrc` 已固化 Electron 与 electron-builder 双镜像，配置里也做了两处适配，因此**普通权限、国内网络即可完整打包**：

- `build.electronDist = node_modules/electron/dist`：复用本地已下载的 Electron，避免联网重下 zip 时的 `Bad Gateway`。
- `build.win.signAndEditExecutable = false` + 打包时设 `CSC_IDENTITY_AUTO_DISCOVERY=false`：跳过代码签名（winCodeSign 含 macOS 符号链接，普通账户无权创建）。

```bash
# 完整打包：NSIS 安装版 + portable 便携版，一次全出
CSC_IDENTITY_AUTO_DISCOVERY=false npm run build
```

产物输出到 `180/release/`（三个均为 92MB 级独立文件）：

- `PlantPet-Melody-1.0.0-setup-x64.exe` —— NSIS 安装版，可自定义安装目录、创建桌面快捷方式
- `PlantPet-Melody-1.0.0-portable-x64.exe` —— 免安装便携版，双击即用
- `win-unpacked/` —— 绿色目录，内含 `PlantPet Melody.exe`，双击即用

`python/`、`sql-wasm.wasm` 与 `builtin-music/`（`seed/` 中的 manifest + 36 首内置 MP3）作为 extraResources 一并带入 `resources/`。曲库和缓存在首次运行时生成到 exe 同级的 `app-data/`，内置曲单在首次启动时自动导入（`meta` 表记录版本号，用户删除的曲目不会被重新塞回）。若只需快速验证、不装 NSIS，可单独跑 `npx electron-builder --dir` 只出绿色目录。

---

## 五、常见问题

| 现象 | 原因与处理 |
|---|---|
| 宠物透明区域挡住桌面点击 | 默认开启鼠标穿透；右键菜单可切换。命中测试仅身体半径接收事件 |
| 搜索返回 403 | Wikimedia 要求 User-Agent，代码已内置；如仍失败检查网络代理 |
| 下载进度卡住 | 支持 Range 断点续传，失败自动重试 3 次（1s/2s/4s 退避） |
| "本地分析跳过"提示 | 未装 Python 依赖；执行 `pip install -r python/requirements.txt`。未分析时用元数据分兜底，不影响播放 |
| 宠物不跟手 | 拖拽用屏幕位移增量，窗口由主进程 setPosition 驱动，属正常 |
| 曲库为空 | 内置 36 首治愈曲单会在首次启动自动导入；也可点击"导入本地文件夹"，或去"发现音乐"搜索合规曲目 |
| 多开异常 | 已加单实例锁，重复启动会自动聚焦已有窗口 |

---

## 六、扩展接口

- **新增植物宠物**：在 `pets/PetConfig.json` 的 `pets` 数组追加一项（`id`/`name`/`species`/`palette`），并在 `src/pet/PetRenderer.ts` 的 `drawPet()` switch 中加对应 `species` 绘制方法。八个内置物种（leaf / flower / sapling / mushroom / sprout / berry / clover / cactus）可作为模板；多只同物种个体通过色相旋转自动生成不同配色变体。
- **新增乐器分类**：在 `shared/types.ts` 的 `Instrument` 联合类型和 `INSTRUMENT_LABELS` 加项，`guessInstrument()` 加关键词规则。
- **新增音源**：在 `electron/sources/` 下实现返回 `SearchResult[]` 的函数，并在 `searchAll()` 里并入。
- **提升评分精度**：实现 `AudioFeatureProvider` 接口（如接入 Essentia 更精细的特征），传给评分器即可，无需改动调用方。
- **换肤**：`PetConfig.json` 的 `skins` 数组追加皮肤，右键菜单同步加项。

---

## 七、合规说明

音源仅来自 Wikimedia Commons 与 Internet Archive 的 CC/公有领域授权内容，检索结果保留 `sourceUrl` 与 `license`，UI 提供署名跳转。`analyze.py` 与全部评分逻辑完全本地运行，不调用 Spotify 或任何需 Key 的服务。
