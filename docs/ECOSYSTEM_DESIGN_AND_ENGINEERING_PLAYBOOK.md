# WaveCraft 工程与 UI/UX 设计经验手册（可迁移生态规范）

> **适用范围**：总结自 **WaveCraft `v4.0.0 → v4.0.41`** 的全栈开发、真实用户反馈、红队安全审计、外部权威基准校验与四目标跨平台发版实战。  
> **目标姐妹项目**：**MolForge**（交互式建模与量化工作台）、**Gromacs-GUI**（分子动力学 GPU 控制台）、**MolNova**（生物/材料大体系三维可视化平台）及其他同生态科研桌面/Web 应用。

---

## 一、核心架构与仓库纪律

### 1.1 推荐四层解耦架构

```text
┌───────────────────────────────────────────────────────────┐
│  薄壳启动器层 (PyPI pure-Python / npm Node.js / VBS / BAT)  │
│  职责：SHA-256 校验拉取原生二进制、缓存管理、--version/--self-test │
└────────────────────────────┬──────────────────────────────┘
                             ▼
┌───────────────────────────────────────────────────────────┐
│  本地安全 HTTP 网关层 (Axum / Rust, 仅监听 127.0.0.1)       │
│  职责：Host/Origin/Token 拦截、任务队列、流式二进制、原生弹窗 │
└────────────────────────────┬──────────────────────────────┘
                             ▼
┌───────────────────────────────────────────────────────────┐
│  纯计算与解析内核层 (*-core crate, 零 HTTP / 零 UI 依赖)     │
│  职责：文件早停解析、单位换算、网格/等值面、外部引擎适配与契约 │
└────────────────────────────┬──────────────────────────────┘
                             ▼
┌───────────────────────────────────────────────────────────┐
│  现代化前端工作台 (React + TypeScript + Vite + Three.js)   │
│  职责：可调节布局、实时 3D、出版级 2D/SVG 图表、状态持久化   │
└───────────────────────────────────────────────────────────┘
```

**关键经验**：
- **核心与服务彻底拆 crate**：将纯科学解析/计算放入 `*-core`，HTTP 路由按业务拆分为 `routes/*.rs`，单文件尽量不超过 800 行；**绝不把二进制直接打进 `py3-none-any.whl`**，改用轻量纯 Python/Node 启动器按平台从 GitHub Releases 拉取并强校验 `SHA256SUMS.txt`。
- **外部引擎隔离沙箱**：每次调用外部科学程序（Multiwfn / GROMACS / ORCA / Gaussian）都必须在独立临时 `run_dir` 内执行，显式覆盖环境变量（如 `Multiwfnpath`）并拷贝对应版本配置（如 `settings.ini`），防止本机双版本串扰与根目录散落 `fort.*` / `#*.1#` 垃圾文件。
- **RAII 资源回收守护**：任何登记在全局 `active_runs` / 进程表中的运行任务，必须使用 `Drop` Guard（如 `ActiveRunGuard`）保证无论正常返回、错误提前返回、超时还是任务取消，都不会留下僵尸记录或孤儿进程。
- **大文件早停与有界流式读取**：多 GB 文件（如 `p4-PM6` 5.63 GB `.fchk` 或数百万原子 `.gro`/`.xtc`）严禁 `read_to_string()` 全量读入内存；采用头部早停探测（128 KB）+ 分块流式读取（`float32`-LE 二进制端点）+ 内存余量护栏（预留 `max(2 GiB, 20% 可用内存)`）。

### 1.2 零硬编码与零死代码红线
- **禁止**在源码、配置、测试断言、README、CI 中硬编码任何本机盘符路径、用户名、私网 IP、模型名、SSH 主机或默认代理地址（如 `127.0.0.1:8045`）。
- 即使单元测试中的路径示例，也不要使用带盘符的字符串（改用无盘符相对示例 `dir/jobs/mol.fchk`），避免触发静态安全扫描误报。
- 所有默认参数必须来自**真实探测**：线程数 → `available_parallelism()`、SSH → `~/.ssh/config`、WSL → `wsl -l -q`、本地模型 → 探测 `/api/tags`、外部引擎 → `PATH` / 环境变量 / 配置向导；未配置时 **Fail-Closed** 返回 `400` 中文引导，绝不静默打向某个写死端口。

---

## 二、UI/UX 设计系统与可迁移 Design Tokens

### 2.1 三条「绝对不能违背」的布局铁律
1. **禁止顽固写死的死面板**：所有分栏、数据表、日志终端与浮窗都必须允许用户自由调节并持久化到 `localStorage`：
   - 水平分栏统一使用 **`ResizableSplitPane`**（拖拽分隔线 + 预设比例按钮如 `65:35 / 50:50 / 35:65`）；
   - 纵向面板统一使用 **`ResizablePanel`**（`flex flex-col` + 内容区 `flex-1 min-h-0`，**默认 `maxHeight = 4000` 严禁卡死在 1100px**，双击拖拽条复位默认高度，自带最大化按钮）；
   - 图表/视觉调参面板统一使用 **`FloatingPlotCard`**（标题栏拖动 + 右/下/右下角拉伸 + 视口边界钳制 + `localStorage` 记忆位置和尺寸 + **右键图表或点击按钮呼出**，绝不永久压埋主图）。
2. **首屏黄金平衡与警告默认折叠**：
   - 首屏英雄区必须一屏内对齐主入口卡片、核心 KPI 与实时 3D 预览，**严禁在 KPI 与 3D 视口之间强行插入高大展开的能力矩阵**；
   - 文件兼容性提示（`CapabilityNotice`）、引擎版本警告、详细矩阵默认折叠为**单行纤细状态条**，点击后再展开。
3. **浮窗与窄分栏内部响应式规范**：
   - 禁止在可缩放浮窗/窄分栏内写死 `grid-cols-4` 或 `minmax(122px, 1fr)`；
   - 表单网格统一用 `grid-cols-[repeat(auto-fit,minmax(160px,1fr))]` + `overflow-y-auto` + 底部留白；
   - 快捷按钮/预设芯片组统一用 `flex flex-wrap gap-1.5` + `whitespace-nowrap`，防止在 ~1025px 半屏或 38% 分栏下文字被裁切。

### 2.2 主题系统：Tailwind v4 运行时变量覆写（零组件重构换肤）

不要在每个组件里写繁琐的 `dark:` 分支！直接在 `index.css` 用 `html[data-theme='...']` 覆写 `--color-slate-*`、`--color-sky-*`、`--color-cyan-*` 及语义面板变量 `--wc-*`：

| 语义变量 | 默认深空蓝 (`deep-space`) | 科研纯白 (`light-pure`) | 用途 |
| :--- | :--- | :--- | :--- |
| `--wc-root-bg` | `#06090f` | `#f4f7fb` | 应用底板（叠加柔和 `32px` 科研网格） |
| `--wc-topbar-bg` | `#080c14` | `#ffffff` | 顶部栏 |
| `--wc-panel-a / b` | `#0f172a → #090e1a` | `#ffffff → #f9fbfd` | `glass-panel` 渐变底 |
| `--wc-card-bg` | `#0e1628` | `#ffffff` | 卡片底 |
| `--wc-border-panel` | `rgba(148,163,184,0.22)` | `rgba(15,23,42,0.12)` | 面板描边 |
| `--wc-hover-border` | `rgba(56,189,248,0.35)` | `rgba(2,132,199,0.45)` | 悬停高亮描边 |

**WaveCraft 已打磨完成的 9 套主题预设**（建议生态全线统一）：
- **暗色 6 套**：`深空蓝`（默认）、`翡翠极光`（中性炭底 + 翠绿点缀）、`午夜紫`、`日暮琥珀`（中性炭底 + 暖橙）、`曜石黑`（纯黑 OLED）、`北欧冰川`
- **浅色 3 套**：`科研纯白`（投影首选）、`暖纸护眼`（米白久读）、`清朗青白`
- **设计心得**：暗色主题千万不要把所有底色和文字都染成同一种高饱和色（会显得“廉价发脏”）；保持**中性炭灰底色 + 高对比白字 + 单色系强调色**（如 `翡翠极光`、`日暮琥珀`），质感立刻提升一个档次。

### 2.3 字体、抗锯齿与全局缩放规范
- **Windows ClearType 保真坑点**：在 Windows 上强制设置 `-webkit-font-smoothing: antialiased` 会导致中文小字明显发虚模糊！必须保持：
  ```css
  html, body {
    -webkit-font-smoothing: auto;
    -moz-osx-font-smoothing: auto;
    text-rendering: auto;
    font-family: var(--ui-font-family);
  }
  ```
- **8 套内置字体预设**（覆盖 `系统默认`、`微软雅黑/苹方`、`楷体`、`宋体`、`Times New Roman`、`Georgia`、`Arial/Helvetica`、`等宽编程字体` + 安全清洗后的自定义字体）。
- **全站字号无缝缩放 (`12–26px`，默认 `16px`)**：修改 `document.documentElement.style.fontSize` 联动所有 Tailwind `rem` 工具类，同时通过 `--ui-font-scale = fontSize / 16` 等比缩放任意像素字号（`.text-\[10px\]` 等）。

### 2.4 状态可见性与长任务反馈
- 任何耗时 >300ms 的后台计算必须显示**明确阶段 + 已运行秒数 + 进度百分比**（或心跳提示），绝不让用户以为程序卡死。
- 计算结果为空或无支持能力时给出**可操作的下一步**（例如“当前 `.log` 不含波函数，请先运行 `formchk job.chk job.fchk`”），禁止无声返回空表。
- 严格区分两个易混淆概念：
  - **回滚（Rollback）**：撤销磁盘写入 / 恢复覆盖前自动备份；
  - **复用（Reuse）**：扫描已有目录中的 `.json / .csv / .cub` 结果并直接载入前端恢复图表和 3D 着色，**零重复计算**。

### 2.5 侧边栏与高亮入口
- 按使用频率分 **4 大可折叠分组**（例如：`数据与 3D 视口` / `核心分析与光谱` / `高级与导出工具` / `智能体与超算`）；
- 给“兜底万能入口”（如 WaveCraft 的 `全功能菜单 CLI`、Gromacs-GUI 的 `gmx 命令台`、MolForge 的 `脚本控制台`）做醒目视觉强调，给高阶用户最大自由度。

---

## 三、出版级科研绘图规范（2D + 3D 统一标准）

### 3.1 2D 出版图默认标准（`chartTheme.ts`）
- **出图主题与 UI 主题彻底解耦**：即使界面是深空暗色，默认导出图也必须是**纯白底（或透明底）+ 粗体大字号 + 高对比配色**！
- **4 套核心预设**：
  1. `ACS 粗体`（默认）：`#ffffff` 底 · Arial 粗体（`700`, `1.18×`）· 四面黑框；
  2. `Nature 极简`：`#ffffff` 底 · Helvetica 半粗（`600`, `1.12×`）· 无网格；
  3. `透明黑字`：Alpha 透明底 · 粗体黑字，可直接拖入 PPT / Illustrator；
  4. `暗色汇报`：深色背景配亮色曲线，适配组会暗色模板。
- **6 套色盲友好配色**：经典蓝/红、Okabe-Ito Nature 蓝/橙 (`#0072B2 / #D55E00 / #009E73`)、青/紫、Origin 墨黑/深红、绿/玫红、靛蓝/琥珀金。
- **学科轴向默认习惯**：
  - **IR 光谱**：默认 **X/Y 双反轴**（高波数 → 低波数 `cm⁻¹` + 向下透射峰）；
  - **VCD / NMR**：默认 **X 反轴、Y 正轴**；
  - **Raman / UV-Vis / ECD / DOS / 能量图**：常规正轴；
  - 凡是支持反轴的图表，**X 轴与 Y 轴反轴开关都要成对提供**。
- **单一数据源开关原则**：严禁两个不联动的复选框共同控制同一图层（如同时存在 `style.showGrid` 与 `settings.showGrid`），避免用户点开却不生效。
- **SVG 响应式防裁切与坐标防翻转**：给 `<svg>` 保留真实数值 `width`、`height` 与 `viewBox`（保证高 DPI 导出精确），外层包裹 `w-full max-w-full overflow-auto`（宽矩阵热图与多原子柱状图必须保留滚动条，用 `style={{ minWidth: w }}` 而**不要强加 `w-full`** 压扁字体！），常规曲线图使用 `className="w-full h-auto block"`；含固定能量窗口的能带/DOS 图必须在 `eMin >= eMax` 时回退真实极值并添加 `<clipPath>` 防曲线溢出框外；负值柱顶标签需避让底部 X 轴标签防文字重叠。
- **有符号观测量前后端契约一致**：凡含正负双极性的物理量（`ECD`、`VCD`、`ROA`、`Δf`、`NICS`、电荷差），后端解析出负值后，前端 `isSignedChiral` / `autoYMin` 必须同步放开负半轴，严禁按 `Y = 0` 硬裁切丢失负峰。
- **科学符号排版禁忌**：**严禁对物理/数学符号应用 Tailwind `uppercase`**（它会把 `sign(λ₂)ρ` 变成错误的 `SIGN(Λ₂)P`！）。
- **宽矩阵导出与多格式**：每个数据表和图表统一复用 `ExportToolbar`（CSV / Word 三线表 / LaTeX / JSON / 原始文本 + 2×–4× SVG/PNG）。

### 3.2 3D WebGL（Three.js）硬核渲染经验
1. **Three.js r152+ 顶点色色彩空间坑点（极易踩！）**：开启 `ColorManagement` 后，Three.js 要求 `attribute vec3 color` 为 **linear RGB**；如果后端传出的是 sRGB `[0..1]`，直接塞进去会让蓝-白-红 / 蓝-绿-红等值面**发白发黄严重失真**！必须在 `buildMeshGeometry()` 与原子着色函数里显式做 **sRGB → linear 转换**（或使用 `THREE.SRGBColorSpace`）。
2. **默认实心不穿透渲染**：等值面默认 `isoOpacity = 1.0`、`depthWrite: true`、`side: THREE.FrontSide` + `antiClip` 锁；半透明模式下采用 **2-Pass 深度预写**（先 `colorWrite: false, depthWrite: true` 锁最近外表面，再绘制彩色面），彻底杜绝双层条纹与背面穿模。
3. **原子标签与数值角标可读性**：
   - 原子数值/序号 Sprite 必须设置 `depthTest: false, depthWrite: false` + 高 `renderOrder`，避免被大半径原子球（如 `Cl`, `S`, `Br`, `Au`）裁切一半；
   - **“着色”与“数值文字”必须独立开关**，默认只着色不铺满文字（顶刊标准干净画风）；
   - `makeTextBadgeSprite(text, bgHex, fgHex?)` 必须根据背景色亮度（`0.299R + 0.587G + 0.114B`）自动选择深墨字 `#0b1220` 或白字 `#ffffff`（杜绝黄底白字看不清）。
4. **模型风格与测绘完整度**：统一提供 `球棍` / `空间填充 (CPK)` / `线框` / **`甘草棒 (Licorice, 0.16 Å 等半径)`** 四种风格 + 标准 `正视 / 侧视 / 顶视 / 复位`；标签作用范围（`全部 / 非氢 / 仅选中`）**绝不能因原子数 >150 就静默覆盖用户选择**。
5. **交互动画零重建原则**：简正振动动画或 MD 轨迹播放必须在 `requestAnimationFrame` 内直接更新实例变换矩阵，**零几何体 rebuild、零相机视角重置**。
6. **高频滑块二进制流与请求竞态防线**：拖拽等值面阈值 / 轨迹帧滑块时，JSON 大数组会引发明显 GC 卡顿与乱序闪回；采用**小端二进制帧协议**（如魔数 `WCISO001` + 4 字节对齐头 + `Float32Array`/`Uint32Array` 零拷贝视图直传 WebGL）配合前端防抖（~80 ms）+ **`AbortController` 取消在途旧请求**。
7. **离线交互式 3D HTML 分享导出规范**：导出供审稿人/合作者免装软件旋转查看的单文件 `.html` 时，必须做到：**0 条 `http(s)://` 外链**（全内联 WebGL2 + `CompressionStream('gzip')` Base64 载荷）、携带严格 CSP（`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'`）、且所有分子标题/文件名/色标刻度仅通过 `textContent` 写入（杜绝恶意文件名 DOM XSS）。

---

## 四、多分子对比与跨视图状态管理

- **跨文件对比列表不丢失**：绝不能在托管多分子对比图的工作区外层写 `key={inspection?.file_path}`（切换分子会直接销毁整棵组件树清空列表！）。正确做法是保持组件挂载，在 `useEffect([inspection?.file_path])` 里**只重置单分子临时结果**。
- **切换分子时的状态清零检查表**：只要是当前分子专属的可视化叠加层或输入路径（如 `detectedRings`、`nicsValues`、`exportedInfo`、`espRes`、`isosurface`、激发态 `.out` 路径），切换分子时必须**全部显式清空**，防止上一个分子的残留画在新分子上！
- **多片段自动划分优先用拓扑**：分子间作用（IGMH/片段偶极/电荷转移）的“自动分片”优先基于共价键做 **BFS 连通分量识别**（如 `C2H4_HF` 自动分成 `1-6; 7-8`），单连通分子才退化为对半拆分；并在用户手动划分时校验是否切断共价键（弹出可忽略警告）。

---

## 五、跨平台踩坑与避雷清单（实测血泪史）

| 平台/组件 | 踩过的真实坑 | 根治方案 |
| :--- | :--- | :--- |
| **Windows `.bat`** | LF 换行 + `chcp 65001` + UTF-8 中文 `echo` 会让 `cmd.exe` 字节偏移错位，报 `'<DRIVE>:\...\"' 不是内部或外部命令` 与乱码 | `.bat` 必须 **纯 ASCII + CRLF (`\r\n`)**；无参双击直接委托 `start_*.vbs` 静默无黑框启动 |
| **Windows 日志终端** | `tracing_subscriber` 默认输出 ANSI 颜色码，在旧控制台变 `←[2m` 乱码 | 初始化日志时加 `.with_ansi(!cfg!(windows))` |
| **Windows 原生弹窗** | 用 PowerShell/Python 弹文件框会闪黑框或躲在浏览器后面 | 用纯 Win32 `GetOpenFileNameW` / `SHBrowseForFolderW`，并绑定 `GetForegroundWindow()` 为父句柄 |
| **Windows 文本编码** | PowerShell 重定向 `orca job.inp > job.out` 会生成 **UTF-16LE BOM**，中文环境日志常见 **GBK** | 统一走 `decode_text_bytes()`：依次识别 `UTF-16LE/BE BOM → UTF-8 BOM → UTF-8 → GBK` |
| **WSL2 / SSH 桥接** | `wsl -d Ubuntu -- bash -c "..."` 会提前把 `$cand` 展开为空；未加引号的 `export PATH=...:$PATH` 会因 Windows `Program Files (x86)` 括号报语法错；`find` 扫进 `miniconda3`/`.cache` 必超时；超时可能留僵尸进程 | 无 stdin 数据时改用 **`bash -s` 通过 stdin 传脚本**；脚本内永远双引号包裹 `"$PATH"`；裁剪大目录；所有 `subprocess` 捕获 `TimeoutExpired` 后必须 `kill() + communicate()` 清理 |
| **WSL2 Rust 编译** | Windows `CARGO_HOME`/`RUSTUP_HOME` 会经 `WSLENV` 泄漏到 WSL2，在仓库里制造 `C:Users...` 幽灵目录 | 用 LF 编码 `.sh` 脚本显式覆写 `RUSTUP_HOME="$HOME/.rustup"`、`CARGO_HOME="$HOME/.cargo"`、`CARGO_TARGET_DIR=/tmp/...` |
| **Linux 零 OpenSSL** | 默认 `reqwest` 依赖系统 `libssl-dev`，普通 Linux/WSL2 用户编译报错 | 固定 `default-features = false, features = ["json", "rustls-tls", "charset", "http2"]` |
| **Rust 跨平台 Clippy** | 拆分模块后 Windows 专用 import 在 Linux/macOS 触发 `-D warnings` 失败 | 平台专用导入必加 `#[cfg(windows)]` / `#[cfg(unix)]`；`macro_rules!` 内用全限定路径 `::std::sync::OnceLock`；生产代码保持 **`0 .unwrap()`** |
| **macOS 预编译** | GitHub 共享 `macos-15` 队列偶发满 15 分钟超时；未签名二进制会被 Gatekeeper 拦截 | `release.yml` 用 `macos-15` 构建 `arm64`（原生冒烟）+ 交叉编译 `x86_64`（校 Mach-O 头 `0xFEEDFACF` / `0x01000007`）；文档明确提示 `xattr -d com.apple.quarantine` |
| **PEP 668（Debian/macOS）** | 系统 Python 禁止直接 `pip install` | `npm` 启动器与 README 检测 PEP 668 后引导 `pipx` / `uv tool` |

### 外部科学软件集成避坑范式（极易复现于 MolForge / Gromacs-GUI）
1. **永远不要假设新版与旧版菜单编号/输出表头完全一致**：
   - 案例 1：Multiwfn `2026.12.11` 改了版本横幅格式并在 Menu 7 新增 `27–30`，若不按版本门禁拦截，旧版 `3.8` 会把 `27` 吞掉并静默执行 `7->1`（把 Hirshfeld 当成 HLY 返回给用户！）。
   - 案例 2：Multiwfn 宽矩阵（>5 原子）每 5 列折行输出，解析器不能按“一行=矩阵一行”写死，必须按列头块重组到 `BTreeMap`。
   - 案例 3：**CP2K 2026.2 `.pdos`** 表头从 `Eigenvalue` 改为 `MO Energy[a.u.] Occupation Total s p d`（且 `&PDOS` 迁入 `&DOS` 节下），简单求和会把 `Total` 与 `s+p+d` 重复翻倍为 `2.0`。
   - **通用解法**：在 `*-core` 建立**版本/格式能力契约层** + 用真实版本输出片段做单元测试 + 在缺少前置资源（如 `atmrad/` 目录、`.fchk` 波函数）时 Fail-Closed 报错并给出修复命令。
2. **「Silent Wrong Answer（静默错解）」四条科研红线**：
   - **禁跨物理量静默回退**：绝不可因缺少目标数据块而拿其他物理量充数（如 IR 充当 Raman/VCD 或伪造 `1.0`/`0.0` 强度），也绝不可把 `peaks: []` 伪装成 `HTTP 200` 成功——缺失即明确 `HTTP 400`。
   - **自然轨道 / 分数占据防假零能隙**：UNO / CCSD / MP2 自然轨道 `.wfn` 常带占位全零轨道能与连续分数占据数，严禁按 `occ > 0.01` 报出误导性的 `HOMO-LUMO Gap = 0.0 eV`，必须置 `None` 显示 `N/A`。
   - **自旋极化双通道完整性**：UHF/UKS 开壳层与 VASP `ISPIN=2` 5 列 `EIGENVAL` 必须同时保留 α/β 或 `bands_up` / `bands_down` 及双通道占据数，严禁丢弃自旋向下能带导致带隙漏算。
   - **拓扑环检测防带弦伪环**：基于分子图的 5/6 元环自动识别（如 NICS 虚原子布点）必须校验无弦条件（环上非相邻顶点无直接键连），避免对并合四元环或桥环误报外围大环。

---

## 六、Fail-Closed 本地 HTTP 安全基线（红队必检）

哪怕只是“跑在本机的科研桌面软件”，也必须默认防御**浏览器跨站攻击、DNS Rebinding、路径穿越、命令注入和恶意输入 OOM**：

1. **Host 头强匹配**：只允许 `127.0.0.1:<exact_port>`、`localhost:<exact_port>`、`[::1]:<exact_port>`（**必须校验端口号**；开发端口 `5173` 仅限 `#[cfg(debug_assertions)]` 放行）。
2. **Origin 头强匹配**：严禁放行 `Origin: null`（`file://` 页面）或任何非本机源；无 Token / 错 Token 的敏感写接口必须 `401/403`（使用常时间比较 `constant_time_eq`）。
3. **文件上传与可执行白名单隔离**：
   - `/api/upload` 必须校验扩展名白名单（拒绝 `.exe` / `.bat` / `.ps1` / `.sh`）；
   - 配置外部引擎可执行路径时，既要校验文件名白名单（如仅允许 `gmx`/`gmx.exe`/`Multiwfn`），又要**禁止指向工作目录/上传目录内文件**（防止“上传恶意同名 exe → 修改配置执行”RCE 链）。
4. **下载沙箱与防存在性 Oracle**：
   - `/api/download` 仅允许读取 `work_dir_root` 内的受控文件；**凡越界路径，无论文件在磁盘上是否存在，统一返回 `403`**（禁止存在返回 `403`、不存在返回 `404` 泄露文件探测结果）；
   - 中文文件名下载必须按 **RFC 5987** 输出：`attachment; filename="<ascii_fallback>"; filename*=UTF-8''<percent_encoded>`，并剥离双引号与全部 ASCII 控制字符（防 CRLF 头注入与浏览器乱码）。
5. **外部参数与解析器边界防护**：
   - 所有传入外部引擎 CLI 的路径/字符串先拒 `\0 / \r / \n`；所有数值范围（原子号、片段数、激发态序号）必须在启动子进程前完成 `max_atoms` / 上限校验；
   - 解析器强制防 OOM / 整数溢出上限（如 `checked_mul`、`is_finite()`、`NEDOS <= 200_000`、`kpts * bands <= 2_000_000`）；
   - 任何 `/api/pbc` 等只读解析接口均拒绝 `..` 路径穿越段并校验扩展名白名单。
6. **AI 智能体与 LLM 接口**：默认零 Key `Prompt 接力`；服务端 Key 绝不下发前端；自定义 OpenAI 端点防 SSRF 与 `30x` 重定向到内网 IP；Markdown/KaTeX 渲染全程经 `DOMPurify` 净化。
7. **端口独占与 SPA 防缓存**：Windows 下严禁端口静默双绑（如 Python `allow_reuse_address = True`），绑定冲突应输出友好提示并**非零退出**；同时对 SPA `index.html` 与 `/api/session` 响应强制下发 `Cache-Control: no-store`，防止版本升级后浏览器加载旧入口导致前端白屏。

---

## 七、科学验证与「红队猛攻」测试金字塔

> **黄金信条**：`unit tests pass ≠ scientific correctness`。

1. **自包含夹具测试（CI 必跑）**：针对关键算法（Marching Cubes 面积/体积/法向、Cube 解析、折行矩阵、UTF-16LE 光谱、色标对称性）用解析解与真实片段回归，确保 0 网络即可在 3 个 OS 上跑完。
2. **真实外部权威基准交叉验证**：定期与原生软件（Multiwfn / Gaussian / ORCA / CP2K / GROMACS）逐项对照，**把真实误差边界与已知差异诚实写进 `docs/VALIDATION.md`**（例如 Linux 与 Windows 某上游版本微差、哪些功能仍是 `Experimental`、哪些需要外部软件生成输入而非伪计算）。
3. **无头浏览器 UI 冒烟（CI 必跑）**：在 `1920×1080` 与 `1280×720`（及窄半屏）检查：横向溢出 `docOverflow === 0`、全主题实底按钮对比度 `>= 2.2:1`、无 `NaN` 坐标/标签、Console/PageError/HTTP>=400 为 `0`、多轮切页 `<canvas>` 有界无 WebGL 泄漏。若环境无 Playwright，可直接用 **Node 24+ 内置 `WebSocket` 直连 Chrome `--headless=new --remote-debugging-port` + SwiftShader WebGL**（操作 `localStorage` 前须先 `Page.navigate` 离开 `about:blank`）。
4. **独立外审 / 红队猛攻**：每次大版本发布前，以攻击者视角逐接口轰炸（伪造 Host/Origin、缺/错 Token、越界路径与 NTFS 联接、上传+配置链式绕过、命令注入、空/损坏/超大文件），**严禁将 `422` Schema 校验报错伪装成安全拦截 PASS**（必须发完整合法请求体真实命中应用层守卫），并核查**真实 UI 截图**（视觉检查经常抓出代码测试抓不到的截断、低对比度角标与面板高度溢出）。

---

## 八、四目标全链路发版流水线（防半吊子发布）

每次正式发版严格按以下 6 步闭环执行：

1. **全链路 SemVer 同步（8 处一致）**：`Cargo.toml`、`crates/*-app/Cargo.toml`、`Cargo.lock`、`frontend/package.json`、`npm/package.json`、`pyproject.toml`、`*_gui/__init__.py`、`CITATION.cff` + `CHANGELOG.md`。
2. **本地红线与全套构建检查**：
   - `pnpm run typecheck && pnpm test && pnpm run build`
   - `cargo test --workspace --locked && cargo clippy --workspace --all-targets --locked -- -D warnings && cargo build --release --locked`
   - `python -m unittest discover -s tests/scientific_validation -p "test_*.py" -v`
   - `repo_redlines_audit.py .` → **`ERRORS=0 | WARNS=0`**
3. **推送 `main` 并打 annotated tag `vX.Y.Z`**，盯到 GitHub Actions `CI` 与 `Release Prebuilt Binaries` 四目标（`windows-x86_64`、`linux-x86_64`、`macos-arm64`、`macos-x86_64` + `SHA256SUMS.txt`）完成（若某公共 macOS runner 排队超时，如实说明并单独重跑失败 job）。
4. **发布前包体检**：
   - **npm**：`npm pack --dry-run`（确认仅含纯 JS/TS/MD/LICENSE，无测试文件、无二进制、`bin` 路径无 `./` 前缀）；
   - **PyPI**：`python -m build --outdir <temp>` + `twine check`（确认无本机残留与旧资产）。
5. **上传 PyPI & npm**（注意两者已发布版本号均**不可覆盖**，如需补丁哪怕只加一个平台目标也必须 bump PATCH 版本）。
6. **仓库目录外洁净安装验证与清理**：
   - 等 15–60s CDN 同步后，在系统 `%TEMP%` 独立 venv 安装 `==X.Y.Z`，跑 `--version` 与 `--self-test` 验证 SHA-256 自动下载；
   - 在独立 npm prefix 安装 `@scope/pkg@X.Y.Z`，跑 `--version`；
   - 彻底删除全部临时打包/冒烟目录，确认残留进程数为 `0`、`git status` 干净。

---

## 九、逐项目迁移改造清单（直接落地指南）

### 9.1 迁移到 **MolForge**（交互式建模与量化工作台）
- **优先复用 UI**：直接移植 `appearance.ts` + `index.css` 运行时变量主题（9 套主题 + ClearType + 字号缩放）、`FloatingPlotCard`（建模参数/力场/SCF 调参）、`ResizableSplitPane` / `ResizablePanel`。
- **3D 体验对齐**：统一球棍 / CPK / 线框 / `Licorice (0.16 Å)` 四风格、`depthTest: false` 原子标签、`makeTextBadgeSprite` 自动黑白字对比度、框选/套索 + 撤销重做。
- **科学/文件规范**：复用 `decode_text_bytes()` 兼容 UTF-16LE/GBK 的 Gaussian/ORCA/REST 输入输出；参考 `utils/nics.ts` 增加一键环检测 + 虚原子 `Bq` / 输入模板导出；把 `CalChem` / `REST` 引擎调用放进独立隔离 `run_dir` 与 `ActiveRunGuard`。
- **安全与发布**：补齐 Host(含端口)/Origin/Token、上传白名单、RFC 5987 导出头，以及 4 目标轻启动器发版矩阵。

### 9.2 迁移到 **Gromacs-GUI**（分子动力学 GPU 控制台）
- **优先复用 UI**：统一 9 套深浅色主题与 `CapabilityNotice` 折叠提示（如 `.mdp` 潜在高频同步警告如 `tau_p`、`nstcomm` 默认折叠可展开）；把轨迹分析曲线（RMSD/RMSF/Rg/H-bond/RDF）统一接入 `chartTheme.ts`（`ACS 粗体` / `Nature 极简` / `透明黑字`）+ `FloatingPlotCard` 右键调参 + 多体系叠加对比柱状/曲线图。
- **长任务与归档**：直接复用 WaveCraft 的 **“实时进度/阶段/秒数 + `ActiveRunGuard` Drop 守护 + 断点续跑批量队列 + 覆盖前备份回滚 vs 已有产物免重算复用”** 模型（对动辄跑几小时的 MD 尤其关键！）。
- **WSL2 / 超算桥接**：直接移植 `scripts/linux_bridge.py` 的 `bash -s` stdin 脚本传参、大目录裁剪、`TimeoutExpired` 杀进程树以及只读集群探针设计；严禁把 CUDA / `gmx` 可执行路径写死在配置里，并禁止将上传目录文件设为 `gmx_path`。
- **发版与卫生**：纯 ASCII + CRLF `.bat` + 静默 `.vbs` 无黑框启动、`.with_ansi(!cfg!(windows))` 除乱码、4 目标预编译与 `SHA256SUMS.txt` 校验。

### 9.3 迁移到 **MolNova**（大体系三维可视化平台）
- **3D 渲染硬核升级**：直接复用 Three.js r152+ **sRGB → linear 顶点色修正**、2-Pass 半透明深度预写（防膜/溶剂/口袋等值面条纹穿透）、`InstancedMesh` 批处理 + `requestAnimationFrame` 零重建动画、标签范围（`全部 / 非氢 / 仅选中`）不静默降级。
- **大体系性能护栏**：引入 128 KB 头部早停解析、有界二进制流端点、OS 可用内存余量检查与 `|det(lattice)| > 1e-8` 晶胞奇异性保护；`.gro / .pdb / .cif / .xtc` 导出路径全部经 `sanitize` 与 RFC 5987 中文头保护。
- **出版级出图与脚本**：移植 **2×–4× 透明/白底 PNG 导出（与 UI 主题解耦）**、`FloatingPlotCard` 材质/光影/色标调参、以及**相对路径** `.vmd` / `.pml` 脚本导出（严禁在导出脚本中写死开发者本机路径）。
- **CI 护栏**：加入无头浏览器 WebGL 泄漏与对比度冒烟测试（确保大体系反复切换文件时 GPU 显存和 Geometry/Texture 正常 `dispose`）。

---

## 十、跨仓库 PR / 发版前通用 DoD 自检清单

```markdown
- [ ] UI：无死面板（水平/纵向/浮窗均可拖拽调节并记忆）；默认警告单行折叠；Windows 无模糊灰度抗锯齿
- [ ] 图表：默认白底粗体（与暗色 UI 解耦）；支持透明底与 SVG/PNG 导出；无 uppercase 破坏数学符号；无双开关冲突
- [ ] 3D：顶点色 sRGB→linear 转换正确；标签 depthTest:false 不裁切；角标文字亮度自适应；切换分子无残留叠加层
- [ ] 跨平台：.bat 为纯 ASCII + CRLF；Windows 关 ANSI；UTF-16LE/UTF-8/GBK 解码；WSL2 bash -s + 超时杀进程树
- [ ] 安全：Host(含端口)+Origin(禁 null)+Token 强校验；上传白名单；引擎禁落上传/工作目录；下载越界统一 403；RFC 5987 头清洗控制字符
- [ ] 科学：外部引擎独立 run_dir + 版本门禁；参数与数组防 OOM 溢出；误差边界与盲区诚实写进 VALIDATION.md
- [ ] 测试：Rust clippy -D warnings + test；前端 typecheck + vitest + build；无头浏览器 0 报错；红队注入/穿越全拦截
- [ ] 发版：8 处 SemVer + Cargo.lock 同步；4 目标 Release + SHA256SUMS.txt；PyPI/npm 预检 + 仓库外洁净安装实测；临时目录与残留进程清零
```

---

*本文档基于 WaveCraft `v4.0.41` 真实代码与实测记录整理，相关参考实现可在仓库内直接查阅：`frontend/src/utils/appearance.ts`、`frontend/src/utils/chartTheme.ts`、`frontend/src/index.css`、`frontend/src/components/FloatingPlotCard.tsx`、`frontend/src/components/ResizablePanel.tsx`、`crates/wavecraft-app/src/security.rs`、`crates/wavecraft-app/src/dialogs.rs`、`scripts/linux_bridge.py` 与 `.github/workflows/release.yml`。*
