<div align="center">

# WaveCraft

**基于 Rust + WebGL 的高性能 Multiwfn 3.8 / 2026.12 量子化学波函数可视化分析工作台**

[![CI](https://github.com/yangdw2024/WaveCraft/actions/workflows/ci.yml/badge.svg)](https://github.com/yangdw2024/WaveCraft/actions/workflows/ci.yml)
[![PyPI](https://img.shields.io/pypi/v/wavecraft-gui.svg)](https://pypi.org/project/wavecraft-gui/)
[![npm](https://img.shields.io/npm/v/@yangdw2024/wavecraft.svg)](https://www.npmjs.com/package/@yangdw2024/wavecraft)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24931956.svg)](https://doi.org/10.5281/zenodo.24931956)

[English](README.md) | 简体中文 | [**在线 3D 体验沙盒（免安装）**](https://yangdw2024.github.io/WaveCraft/demo.html) | [完整实战教程](docs/TUTORIAL.md) | [科学验证报告](docs/VALIDATION.md)

> **`v4.1.x LTS` 稳定维护承诺**：`v4.1.6` 已完成 v4.1 全线架构重构、Multiwfn `2026.12.26` 特性收口与真机浏览器 3D 交互回归防线，后续进入双周/月度稳态维护节奏，专注真实用户问题修复、Multiwfn 版本契约稳定与跨平台分发。

</div>

---

WaveCraft 采用原生 **Rust** 计算与解析核心（Tokio 异步隔离 Multiwfn 进程池、128 KB 零拷贝早停流式解析器、双精度 `f64` Gaussian Cube 与 Marching Cubes 引擎）与 **React 19 + TypeScript + Three.js (WebGL)** 科研工作台相结合，支持 **6 套精致暗色 + 3 套明亮白底主题**、**全局字体切换**（系统默认、微软雅黑、楷体、宋体、`Times New Roman`、`Georgia`、`Arial`、等宽及自定义字体，字号 `12–26 px`）与 **4 大可折叠侧边栏分组**，将 Multiwfn 升级为直观、可复现、支持顶刊级出图的分析平台。

## 真实渲染效果预览

| 暗色工作台（`深空蓝` · 波函数中心） | 明亮白底工作台（`科研纯白` · 投影/论文首选） |
| :---: | :---: |
| ![WaveCraft 暗色首页](docs/assets/wavecraft_home_dark.png) | ![WaveCraft 科研纯白首页](docs/assets/wavecraft_home_light.png) |

| 3D 前线分子轨道（`benzene.fch` HOMO · 36k 三角面） | ESP 静电势映射表面（`H2O.fch` · 双单位 BWR 色标） |
| :---: | :---: |
| ![HOMO 轨道等值面](docs/assets/wavecraft_orbital_homo.png) | ![ESP 双单位 BWR 映射表面](docs/assets/wavecraft_esp_bwr.png) |

| 弱相互作用分析（`C2H4_HF.wfn` IGMH · 79k 散点） | ORCA 红外光谱与 3D 振动位移矢量（`CH4.out`） |
| :---: | :---: |
| ![IGMH 弱相互作用](docs/assets/wavecraft_nci_rdg.png) | ![ORCA 3D 振动矢量](docs/assets/wavecraft_orca_vibration.png) |

| 多分子 HOMO/LUMO 能级对比图 | 多分子 UV-Vis 光谱叠加（0–1 归一化） |
| :---: | :---: |
| ![多分子 HOMO LUMO 对比](docs/assets/wavecraft_multimol_homo_lumo.png) | ![多分子 UV-Vis 叠加](docs/assets/wavecraft_multimol_uvvis.png) |

| ESP 出版级套件 · 多分子并列对比与 25 项描述符 | ESP 通用工作流 · Multiwfn `12→9`（`Viridis` 调色板） |
| :---: | :---: |
| ![ESP 多分子并列对比](docs/assets/wavecraft_esp_suite_compare.png) | ![ESP Viridis 调色板直方图](docs/assets/wavecraft_esp_suite_viridis.png) |

---

## 模块全景导览（侧边栏 4 大分组 · 14 个工作台）

### ① 数据与 3D 视口
| 工作台 | 核心能力与亮点 |
| :--- | :--- |
| **波函数中心** | 系统原生文件弹窗零拷贝直读（支持数 GB 大文件，128 KB 早停解析 189.4 MB OPV 二聚体仅 **20.5 ms**）；内置 Multiwfn `examples/` 示例库检索、最近文件记录、引擎路径与线程配置。 |
| **3D 结构与轨道** | **WebGPU WGSL 零落盘轨道实时预览 + Multiwfn Cube 双引擎**（内存直读 `.fchk`/`.molden`/`.wfn`/`.wfx` 及桥接 `.bmwfn`/`.mwfn` GTO 球谐/笛卡尔基组并经 WGSL 计算着色器极速求值，相对 Multiwfn `2026.12.26` 精度 `< 1e-8 a.u.`，免 `.cub` 落盘、阈值滑块零延迟重提等值面）；内置 **轨道与电子态不可约表示及纯度分解 (`Menu 6→39`)** 与 **OpenMP 双电子库仑/交换积分 (`Menu 200→17`, `ΔE_ST ≈ 2K`)**；球棍 / CPK / 线框 / 甘草棒渲染、键长/键角/二面角测量、二进制 `.glb` 模型与 2×–4× 透明/白底出版级出图。 |
| **实空间分析** | 14 种实空间函数 2D 切面热图与 3D 体渲染；**ESP 映射表面**（双单位 BWR 色标）；有界 `float32`-LE 流式读取与内存护栏；内置 **通用 ESP 出版级套件**（一键 Multiwfn `12→0→9` 自定义区间数与可选 Cube 导出、已有目录零重算复用、粘贴终端文本解析、流式 `vtx.pdb` 重分箱、10 套科学调色板 + 4 套期刊配色、25 项描述符多分子三线表导出、可配置相对路径 VMD `.tcl` 生成）。 |

### ② 电子结构与光谱
| 工作台 | 核心能力与亮点 |
| :--- | :--- |
| **原子电荷** | 支持 **23 种电荷方案**（含 Multiwfn `2026.12.24+` 新增 `EEQBC` / `QEq` / `EQEq` 及 `HLY` / `MMFF94` / `AM1-BCC` / `ABCG2`，旧版 `3.8` 自动 Fail-Closed 拦截；并对纯几何结构 `.xyz`/`.pdb`/`.cif`/`.mol2` 零波函数直算解锁），支持 3D 电荷映射着色与多模型横向对比导出三线表。 |
| **键级分析** | Mayer、Wiberg、Fuzzy (FBO)、Laplacian (LBO)、Mulliken、IBSI 等键级分析，交互式表格 + 柱状图 + CSV/Word 三线表/LaTeX 导出。 |
| **轨道成分** | **单分子轨道成分与能级阶梯** + **多分子 HOMO/LUMO 能级对比图**（空心柱 / 实心柱 / 能级线、自适应列宽、可选透明背景轨道缩略图、参考能级线、`FloatingPlotCard` 浮窗调参）。顶部切换分子时自动保留对比列表！ |
| **DOS 态密度** | Gaussian/Lorentzian 展宽 TDOS、HOMO/LUMO 标记与带隙标注；支持 `ACS 粗体` / `Nature 极简` 等期刊预设及 7 种格式导出。 |
| **光谱分析** | **ORCA 4–7 & Gaussian** IR / Raman / UV-Vis / ECD / VCD / NMR 解析（自动兼容 UTF-16LE/UTF-8/GBK）；IR 默认 X/Y 双反轴；**点击振动峰表格同步触发 GaussView 式 3D 简正振动动画与位移矢量箭头**；内置 **多分子光谱叠加对比**（默认 0–1 归一化）。 |
| **弱相互作用** | NCI(RDG) / IGM / IGMH / mIGM / IRI / DORI 全套分析；BFS 共价键连通分子检测防误切；`sign(λ₂)ρ` 规范排版与双色标同步；实时预览 + 100% 原始全量二进制散点流（70 万+ 点级）。 |

### ③ 高级与导出工具
| 工作台 | 核心能力与亮点 |
| :--- | :--- |
| **高级量子工具** | QTAIM 临界点、芳香性（HOMA/Bird/PDI/FLU/MCI/Shannon）、Fuzzy LI/DI 矩阵、概念 DFT（OW-Fukui）、**片段偶极矩**（BFS 自动分片 + 每片段独立样式/显隐）、MPP/SDP 平面性与 3D $d_s$ BWR 着色、ESP 定量描述符、**异步多分子批量队列**（最高 500 分子、断点续跑）。 |
| **全功能菜单 (`CLI`)** | 30 类 / 120+ 官方菜单模板 + 嵌入式**实时交互 Multiwfn 终端** + 原始命令逃生舱 + 自定义模板 JSON 导入导出 + Linux `.sh` / Windows `.bat` 脚本生成。 |
| **导出与归档** | 自定义导出目录与报告选项；完整 **归档历史记录、覆盖前自动备份与一键回滚**；分析产物扫描复用（避免重复跑 Multiwfn）；RFC 5987 中文文件名无乱码下载。 |

### ④ 智能体与超算
| 工作台 | 核心能力与亮点 |
| :--- | :--- |
| **AI 量子智能体** | **Prompt 接力（默认零 Key、零风控）**、本地 **Ollama** 离线模型、白名单官方 CLI 桥接（`codex` / `gemini` 等）与自定义 OpenAI 兼容端点（严格防 SSRF 与防服务端 Key 外泄）；Markdown + KaTeX 渲染全程经 `DOMPurify` 净化。 |
| **Linux 智算中心** | 自动扫描本机 `~/.ssh/config` 与 WSL2 发行版；SFTP 文件浏览/编辑/同步、远程交互终端、远程 Multiwfn 卸载、100% 只读节点探空（Slurm/SGE/PBS）与安全作业脚本生成；配置落盘自动剥离密码与私钥。 |

---

## 科学验证摘要

WaveCraft 建立了公开、可复现的 [**Scientific Validation Suite**](tests/scientific_validation/)（包含 16 个自包含标准测试集与 15 个真实 Multiwfn 交叉验证体系）。完整误差矩阵请参见 [**`docs/VALIDATION.md`**](docs/VALIDATION.md)。

| 验证维度 | 权威外部基准 | 实测结果 |
| :--- | :--- | :--- |
| Gaussian Cube 逐点数值解析（53 万格点） | 独立 `f64` 参考解析器 | 最大逐点误差 **`0.000e+00`**（门槛 `< 1e-6`） |
| Marching Cubes 表面积（`H2O` / `CH3Cl`，$\rho=0.001$） | Multiwfn Menu 12（`43.15` / `80.87 Å²`） | **`43.29`**（**0.31%**）/ **`81.06 Å²`**（**0.24%**） |
| Marching Cubes 包围体积（`H2O` / `CH3Cl`） | Multiwfn Menu 12（`26.24` / `63.16 Å³`） | **`26.40`**（**0.60%**）/ **`63.49 Å³`**（**0.52%**） |
| 前线轨道能隙（闭壳层 / 开壳层 UKS / ECP Pt·Au） | 真实 Multiwfn（9 个 `.fch/.fchk` 体系） | 全部 **`0.0000 eV`** 偏差 |
| OPV 四聚体与受体（`Y6`/`BTP-4Br`/`NFA-B`/`p4-D18`/`p4-PM6`）+ `G16`/`CalChem`/`REST` | 真实 Multiwfn `2026.12.11`（9 个交叉实测） | 全部 **`0.00e+00 Ha`** 总能量零误差；**`p4-PM6` 5.63 GB（626 原子）** 秒开仅 **`41.3 ms`**（提速 **`901×`**） |
| 真实 OPV ESP 套件（`NFA-A` / `NFA-B`，`11.4万–13万` 顶点） | Multiwfn Menu `12→0→9` 实测产物 | **`19.8–37.0 ms`** 流式重分箱与 25 项描述符解析 |

---

## 快速开始

### 方式一：GitHub Releases 绿色便携包（首选推荐，免安装、无需 Python / Node.js）

前往 [GitHub Releases（最新版）](https://github.com/yangdw2024/WaveCraft/releases/latest) 下载对应系统的预编译压缩包，解压即可直接运行：

| 系统平台 | 预编译包文件名 | 启动方式 |
| :--- | :--- | :--- |
| **Windows (x64)** | `wavecraft-v*-windows-x86_64.zip` | 解压后直接双击 **`WaveCraft.bat`**（或 `wavecraft-app.exe`），自动打开浏览器 |
| **Linux (x64)** | `wavecraft-v*-linux-x86_64.tar.gz` | 解压后运行 `./start_wavecraft.sh`（或 `./wavecraft-app`） |
| **macOS (Apple Silicon)** | `wavecraft-v*-macos-arm64.tar.gz` | 解压后运行 `./start_wavecraft.sh`（自动处理 Gatekeeper 隔离属性） |
| **macOS (Intel)** | `wavecraft-v*-macos-x86_64.tar.gz` | 解压后运行 `./start_wavecraft.sh`（或先执行 `xattr -d com.apple.quarantine ./wavecraft-app`） |

- 所有预编译包均附带 `SHA256SUMS.txt` 校验文件；若 WaveCraft 已在运行，再次双击会直接复用现有服务并打开浏览器窗口。
- **国内网络加速分流**：如直连 GitHub Releases 下载较慢，可复制对应压缩包链接并通过 GitHub Release 加速镜像下载（例如在资产 URL 前加上 `https://ghfast.top/`），或使用下方 `pip` / `npx` 命令行备选方式。

### 方式二：npm / npx（开发者 / 命令行备选）
```bash
npx @yangdw2024/wavecraft
```
> 自动从 GitHub Releases 拉取对应平台的原生预编译二进制并按 `SHA256SUMS.txt` 严格校验，**无视系统 Python / PEP 668 限制**。

### 方式三：PyPI 安装（开发者 / 命令行备选）
```bash
pip install -U wavecraft-gui
wavecraft
```
*(同样支持 4 平台预编译二进制 SHA-256 自动拉取；Debian 12 / Ubuntu 24.04 / Homebrew macOS 请使用 `pipx install wavecraft-gui` 或 `uv tool install wavecraft-gui`)*

### 方式四：Homebrew 安装（macOS Apple Silicon / Intel 与 Linux）
```bash
brew install --formula https://github.com/yangdw2024/WaveCraft/releases/latest/download/wavecraft.rb
wavecraft
```
*(每次发版自动生成注入真实 `SHA256SUMS.txt` 摘要的 `wavecraft.rb` 发行资产，亦支持 `--HEAD` 源码构建。)*

### 方式五：Conda / Mamba / Pixi（`conda-forge` `rattler-build` v1 标准配方）
```bash
# 使用 CEP-13 / rattler-build 构建 noarch Python 启动器包或全原生二进制包：
rattler-build build --recipe packaging/conda-forge/recipe.yaml
rattler-build build --recipe packaging/conda-forge/native-recipe.yaml
```

### 方式六：从源码构建（Windows / Linux / macOS）
```bash
cd frontend && pnpm install --frozen-lockfile && pnpm run build && cd ..
export Multiwfnpath=/path/to/Multiwfn_2026.12.11_bin_Linux_noGUI   # Linux / macOS
cargo run --release --bin wavecraft-app -- --port 18420
```

默认监听 `http://127.0.0.1:18420`，支持 `--port <PORT>`、`--no-open`、`--self-test`、`--version`。

---

## 常见错误与排错速查

| 现象 / 报错 | 原因与解决方法 |
| :--- | :--- |
| 运行 ESP / 电荷 / 键级 / AIM / IGMH 报 `400` | 当前加载的是纯坐标或日志（`.log`/`.out`/`.xyz`/`.pdb`），不含波函数。请用 `formchk job.chk job.fchk` 或 `orca_2mkl job -molden` 生成 `.fchk`/`.molden.input`/`.wfn` 后打开。 |
| 选 `HLY` / `MMFF94` / `AM1-BCC` / `ABCG2` 被拦截 | 这 4 种方法为 **Multiwfn `2026.12.11+` 新增（Menu 7 `27..30`）**；旧版 `3.8 (2026-Jan-7)` 会静默退化到 Hirshfeld，因此 WaveCraft 主动拦截。请升级至最新 Multiwfn。 |
| Linux 下 `AM1-BCC` / `ABCG2` 偶有 SCF 偏差 | 官方 `Multiwfn_noGUI 2026.12.11` Linux 构建在 `CH3Cl.fchk` 上存在上游 NDDO SCF 数值差异（BCC 位移一致），详见 [docs/VALIDATION.md](docs/VALIDATION.md)。 |
| ORCA 输出 `.out` 在 Windows 下无法识别光谱 | Windows PowerShell `orca job.inp > job.out` 默认输出 UTF-16LE；WaveCraft 已内置自动解码，若仍无光谱请确认输入包含 `FREQ` / `TDDFT` 且未截断。 |
| 加载 `.gbw` / `.chk` 自动转码失败 | 跨版本 ORCA `.gbw` 或跨平台 `.chk` 二进制不兼容；请在原计算环境导出 `.molden.input` 或 `.fchk`。 |
| IGMH 分子间等值面为空或提示切断共价键 | 未分片段时 Multiwfn 仅计算分子内 `δg_intra`；请点击「一键自动填入片段」（例如 `1-6; c`，`c` 为其余原子互补集）。 |
| Linux/macOS 执行 `pip install` 报 `externally-managed-environment` | 系统触发 PEP 668 保护；请使用 `npx @yangdw2024/wavecraft`、`pipx install wavecraft-gui` 或 `uv tool install wavecraft-gui`。 |
| 自定义指令报 `forrtl 59` / `forrtl 24` | `59` 为输入参数类型错误（例如偶极参考点 `-10` 需两行：坐标 + 单位 `1/2`）；`24` 为指令提前结束或缺退出符 `q`。 |
| 导出图片会不会混入界面背景色或白底？ | 不会。切换深色/亮白主题、字体与字号只作用于 UI 壳层，3D 视口与图表「出版出图」始终使用独立的透明底或纯白底。 |

---

## 已知边界与局限

- **Multiwfn 菜单版本契约**：自动化指令流基于 **Multiwfn `2026.12.11`**（并兼容 `3.8 / 2026-Jan-7`）校准；旧版 3.7 请使用「全功能菜单」原始指令流。
- **超大网格降采样**：当 Cube 任一维 > 160 时，WebGL 实时等值面按步长 2 抽稀；定量表面指标请始终以 Multiwfn Menu 12 为准。
- **周期性体系（实验性）**：`crates/wavecraft-core/src/pbc.rs` 提供的 `.cif`、VASP `POSCAR`/`DOSCAR`/`EIGENVAL`、CP2K `.pdos` 解析及超胞扩展仍属 **Experimental / 尚未纳入外部基准验证**。
- **外部引擎依赖**：WaveCraft 不内置分发 Multiwfn 本体，请从 [Multiwfn 官网](http://sobereva.com/multiwfn/) 下载。

## 模块分层：核心主线 vs 扩展维护态

- **核心主线**：波函数中心、3D 结构与轨道、实空间分析与通用 ESP 出版级套件、原子电荷、键级、轨道成分与多分子 HOMO/LUMO、DOS、光谱与 3D 振动联动、弱相互作用（NCI/IGM/IGMH/IRI/DORI）、出版出图与离线交互式 3D HTML 导出。
- **扩展/维护态**：`AI 量子智能体`、`Linux 智算中心`（含远程 Cube 流式切片）、以及实验性周期性体系解析（`.cif` / VASP / CP2K）。

## 引用规范与致谢

WaveCraft 的量子化学计算核心调用了由 **卢天老师（Prof. Tian Lu / sobereva）** 开发的免费开源软件 **Multiwfn**。**使用 Multiwfn（无论命令行还是经由 WaveCraft）发表论文时，请务必按官方要求在正文中引用以下两篇核心论文**（若使用了 MPI、IGMH、ESP 等专题分析，请一并引用对应方法文献）：

1. Tian Lu, Feiwu Chen, *Multiwfn: A multifunctional wavefunction analyzer*, *J. Comput. Chem.* **2012**, *33*, 580–592. DOI: [`10.1002/jcc.22885`](https://doi.org/10.1002/jcc.22885)
2. Tian Lu, *A comprehensive electron wavefunction analysis toolbox for chemists, Multiwfn*, *J. Chem. Phys.* **2024**, *161*, 082503. DOI: [`10.1063/5.0216272`](https://doi.org/10.1063/5.0216272)

如果 WaveCraft 的工作台、ESP 套件或出版级出图流程对你的研究有所助益，也欢迎在支撑材料或致谢/参考文献中可选引用 WaveCraft 的 **Zenodo 永久概念 DOI**（自动指向最新版本，**不替代**上述 Multiwfn 必引论文）：

- **WaveCraft**：`yangdw2024/WaveCraft`，Zenodo Concept DOI: [`10.5281/zenodo.24931956`](https://doi.org/10.5281/zenodo.24931956)（见 [`CITATION.cff`](CITATION.cff)）

**社区与上游致谢**：
- 衷心感谢 **[@Stardust0831](https://github.com/Stardust0831)（Jiacheng Xu）** 连续贡献 **PR #1**（ESP 切片极性与 BGR 色标一致性）、**PR #2**（Marching Cubes 索引去重、`WCISO001` 二进制流传输、ESP 重着色解耦与 `InstancedMesh` 批处理）、**PR #3**（gzip 压缩离线交互式 3D HTML 导出）以及 **PR #4**（SSH/WSL 远程 HPC Cube 流式切片与等值面预览）。
- PR #2/#3/#4 中的多项核心优化与协议设计参考/改编自开源项目 **[`janosh/matterviz`](https://github.com/janosh/matterviz)**（滚动边缓存 Marching Cubes、离线压缩 HTML 导出与远程体数据流协议）。
- 感谢 **计算化学公社（`bbs.keinsci.com`）** 各位老师和同学的真实测试与问题反馈。

## 发布地址

- **GitHub**: https://github.com/yangdw2024/WaveCraft
- **PyPI**: https://pypi.org/project/wavecraft-gui/
- **npm**: https://www.npmjs.com/package/@yangdw2024/wavecraft
- **完整实战教程**: [docs/TUTORIAL.md](docs/TUTORIAL.md)
- **科学验证报告**: [docs/VALIDATION.md](docs/VALIDATION.md)
