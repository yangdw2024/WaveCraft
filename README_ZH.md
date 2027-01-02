<div align="center">

<svg width="78" height="78" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="WaveCraft Logo">
  <rect width="64" height="64" rx="16" fill="#0B1324"/>
  <rect x="1" y="1" width="62" height="62" rx="15" stroke="#38BDF8" stroke-opacity="0.38" stroke-width="2"/>
  <ellipse cx="32" cy="32" rx="20" ry="8.5" transform="rotate(-45 32 32)" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/>
  <ellipse cx="32" cy="32" rx="20" ry="8.5" transform="rotate(45 32 32)" stroke="#2DD4BF" stroke-width="3.2" stroke-linecap="round"/>
  <circle cx="32" cy="32" r="3.6" fill="#818CF8"/>
</svg>

# WaveCraft

**基于 WebGL + WebGPU 与原生 Rust 的零落盘 Multiwfn 3.8 / 2026.12 量子化学波函数工作台 — Three.js WebGL2 3D 渲染、可选 WebGPU WGSL 零落盘轨道加速（自动回退 Web Worker CPU）、4 平台离线轮子、`< 10⁻⁸ a.u.` GTO 精度。**

[![CI](https://github.com/yangdw2024/WaveCraft/actions/workflows/ci.yml/badge.svg)](https://github.com/yangdw2024/WaveCraft/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yangdw2024/WaveCraft?color=0ea5e9&label=Release)](https://github.com/yangdw2024/WaveCraft/releases)
[![PyPI](https://img.shields.io/pypi/v/wavecraft-gui?color=2563eb&label=PyPI)](https://pypi.org/project/wavecraft-gui/)
[![npm](https://img.shields.io/npm/v/@yangdw2024/wavecraft?color=dc2626&label=npm)](https://www.npmjs.com/package/@yangdw2024/wavecraft)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24931956.svg)](https://doi.org/10.5281/zenodo.24931956)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](./LICENSE)

<p>
  <a href="https://yangdw2024.github.io/WaveCraft/">官网主页</a> ·
  <a href="https://yangdw2024.github.io/WaveCraft/demo.html">在线 3D 体验</a> ·
  <a href="https://yangdw2024.github.io/WaveCraft/manual.html">交互手册</a> ·
  <a href="./docs/TUTORIAL.md">完整教程</a> ·
  <a href="./docs/VALIDATION.md">科学验证报告</a> ·
  <a href="./docs/OPV_ECOSYSTEM_BLUEPRINT.md">生态蓝图</a>
</p>

<p><a href="./README.md">English</a> · <strong>简体中文</strong></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-light.svg" />
  <img src="./docs/assets/hero-light.svg" width="900" alt="WaveCraft v4.1.11 双引擎架构图" />
</picture>

</div>

> **科学严谨性说明（`v4.1.11`）**：WaveCraft 封装并可视化 **Multiwfn**（`3.8` / `2026.12.28`），同时内置原生 Rust `f64` GTO/Cube/Marching Cubes 核心。WaveCraft **不内置**分发 Multiwfn 可执行文件。周期性解析（`.cif` / VASP / CP2K）、`AI 量子智能体` 与 `Linux 智算中心` 属**实验性 / 扩展维护态**；接口返回 `HTTP 200` 不替代收敛性与参考基准核验。详见 [`docs/VALIDATION.md`](./docs/VALIDATION.md)。

---

## 30 秒快速上手

### Python（`pip` 离线内置平台轮子）· Node.js（`npx`）· Homebrew

```bash
# 推荐：内置 4 平台原生二进制轮子，无需运行时连 GitHub
pip install -U --no-cache-dir wavecraft-gui
wavecraft

# 免安装命令行启动（严格 SHA-256 + HTTPS Fail-Closed）
npx @yangdw2024/wavecraft

# Homebrew（macOS arm64/Intel & Linux）
brew install --formula https://github.com/yangdw2024/WaveCraft/releases/latest/download/wavecraft.rb
```

> **PEP 668 提示（Debian 12 / Ubuntu 24.04 / Homebrew macOS）**：请改用 `pipx install wavecraft-gui`、`uv tool install wavecraft-gui` 或 `npx @yangdw2024/wavecraft`。
>
> **也可以直接让 AI 帮你装**：
> ```text
> 请安装 WaveCraft（pip install -U --no-cache-dir wavecraft-gui），运行 wavecraft-gui --version 确认版本，检查 PATH 或 Multiwfnpath 是否能探测到 Multiwfn，并确认 /api/health 正常响应。
> ```

### GitHub Releases 绿色便携包（`v4.1.11`）

| 系统平台 | 预编译包 | 启动方式 |
| :--- | :--- | :--- |
| **Windows (x64)** | [`wavecraft-v4.1.11-windows-x86_64.zip`](https://github.com/yangdw2024/WaveCraft/releases/latest) | 解压后双击 **`WaveCraft.bat`**（或 `wavecraft-app.exe`） |
| **Linux (x64, glibc ≤ 2.17)** | [`wavecraft-v4.1.11-linux-x86_64.tar.gz`](https://github.com/yangdw2024/WaveCraft/releases/latest) | `./start_wavecraft.sh` |
| **macOS (Apple Silicon)** | [`wavecraft-v4.1.11-macos-arm64.tar.gz`](https://github.com/yangdw2024/WaveCraft/releases/latest) | `./start_wavecraft.sh` *(自动清理隔离属性)* |
| **macOS (Intel)** | [`wavecraft-v4.1.11-macos-x86_64.tar.gz`](https://github.com/yangdw2024/WaveCraft/releases/latest) | `./start_wavecraft.sh` |
| **校验清单** | [`SHA256SUMS.txt`](https://github.com/yangdw2024/WaveCraft/releases/latest/download/SHA256SUMS.txt) | 字节级 SHA-256 完整性校验 |

默认地址：`http://127.0.0.1:18420`（支持 `--port <PORT>`、`--no-open`、`--self-test`、`--version`）。

---

## 科学验证与性能基准

<p align="center">
  <img src="./docs/assets/bench_overview.svg" width="900" alt="WaveCraft v4.1.11 科学验证与性能摘要" />
</p>

| 验证维度 | 权威基准 | 实测结果 |
| :--- | :--- | :--- |
| **Cube 逐点读数校验** | 独立 `f64` / NumPy（4 份 Cube，1,325,699 格点） | 最大绝对误差 **`0.00e+00`** |
| **Marching Cubes 表面积（`ρ=0.001`）** | Multiwfn Menu 12（`H2O` `43.15` / `CH3Cl` `80.87 Å²`） | **`43.29`**（**0.31%**）/ **`81.06 Å²`**（**0.24%**） |
| **Marching Cubes 包围体积（`ρ=0.001`）** | Multiwfn Menu 12（`H2O` `26.24` / `CH3Cl` `63.16 Å³`） | **`26.40`**（**0.60%**）/ **`63.49 Å³`**（**0.52%**） |
| **零落盘 GTO 轨道求值** | Multiwfn `2026.12.26`（8 体系，`5D/7F/9G` 壳层） | **`< 10⁻⁸ a.u.`** RMSE |
| **超大文件头流式扫描** | `p4-PM6`（5.63 GB，626 原子，128 KB 分块早停） | **`41.3 ms`**（较全量解析提速 **901×**） |
| **Linux 全功能矩阵** | 独立实测 Multiwfn `2026.12.28 noGUI`（ANSI 与导出修复后） | **`96 / 96`** 矩阵 · **`78 / 78`** 接口 |
| **Gaussian `.out`/`.log` 解析** | 7 份官方 `.out` + `ethanol_triplet.fch` | 精准 Fortran `5F10.5` 提取，无跨自旋负全局能隙 |

完整误差矩阵与复现脚本见 [`docs/VALIDATION.md`](./docs/VALIDATION.md) 与 [`tests/scientific_validation/`](./tests/scientific_validation/)。

---

## 真实渲染效果预览

| 暗色工作台（`深空蓝` · 波函数中心） | 明亮白底工作台（`科研纯白` · 投影/论文首选） |
| :---: | :---: |
| ![WaveCraft 暗色首页](docs/assets/wavecraft_home_dark.png) | ![WaveCraft 科研纯白首页](docs/assets/wavecraft_home_light.png) |

| 3D 前线分子轨道（`benzene.fch` HOMO #21 · 零落盘 WGSL） | ESP 静电势映射表面（`H2O.fch` · 双单位 BWR 色标） |
| :---: | :---: |
| ![HOMO 轨道等值面](docs/assets/wavecraft_orbital_homo.png) | ![ESP 双单位 BWR 映射表面](docs/assets/wavecraft_esp_bwr.png) |

| 弱相互作用分析（`C2H4_HF.wfn` IGMH · 79k 散点） | Gaussian 红外光谱与 Mode 11 联动（`NH3BF3_freq.out` · `1303 cm⁻¹`） |
| :---: | :---: |
| ![IGMH 弱相互作用](docs/assets/wavecraft_nci_rdg.png) | ![Gaussian IR 与 3D 振动联动](docs/assets/wavecraft_orca_vibration.png) |

| 多分子 HOMO/LUMO 对比图（`H2O` · `CH3Cl` · `benzene`） | 多分子 UV-Vis 叠加（`acetic_acid` · `Asn` · `indigo`） |
| :---: | :---: |
| ![多分子 HOMO LUMO 对比](docs/assets/wavecraft_multimol_homo_lumo.png) | ![多分子 UV-Vis 叠加](docs/assets/wavecraft_multimol_uvvis.png) |

| ESP 出版级套件 · 多分子并列对比（`H2O` vs `CH3Cl`） | ESP 通用工作流 · Multiwfn `12→9`（`H2O` BWR 面积直方图） |
| :---: | :---: |
| ![ESP 多分子并列对比](docs/assets/wavecraft_esp_suite_compare.png) | ![ESP BWR 面积直方图](docs/assets/wavecraft_esp_suite_viridis.png) |

---

## 核心能力矩阵（4 大分组 · 14 个工作台）

| 能力模块 | 状态 | 关键亮点 |
| :--- | :---: | :--- |
| **波函数中心与零拷贝读取** | `Production` | 128 KB 流式早停直读数 GB `.fchk`/`.molden`/`.wfn`/`.bmwfn`、原生文件弹窗、内置 Multiwfn 示例库 |
| **3D 结构与零落盘轨道** | `Production` | Three.js WebGL2 3D 视口 + 可选 WebGPU WGSL `4×4×4` 零落盘轨道计算（自动回退 Web Worker CPU）+ Multiwfn Cube、IRREP（`6→39`）、双电子积分（`200→17`）、`.glb` 与 2×–4× PNG |
| **实空间与通用 ESP 套件** | `Production` | 14 种场函数、双单位 BWR 色标、`12→0→9` 流式 `vtx.pdb` 重分箱、10 套调色板、25 项描述符三线表 |
| **原子电荷（23 种模型）** | `Production` | 含 `EEQBC`/`QEq`/`EQEq`/`HLY`/`MMFF94`/`AM1-BCC`/`ABCG2`（ANSI 兼容版本护栏），支持 `;` 多片段 `Δq` |
| **键级与轨道成分** | `Production` | Mayer / Wiberg / FBO / LBO / Mulliken / IBSI；可拖拽全屏能级阶梯（`±5..±20`）与多分子 HOMO/LUMO 图 |
| **DOS / 光谱 / 3D 振动联动** | `Production` | ORCA 4–7 & Gaussian IR/Raman/UV-Vis/ECD/VCD/NMR、3D 简正振动矢量、独立 `compare` 多分子叠加配置 |
| **弱相互作用与格式导出** | `Production` | NCI/IGM/IGMH/mIGM/IRI/DORI 四布局分片着色同步、`.47`/`.mwfn`/`.bmwfn` 导出、离线交互式 3D HTML |
| **高级量子工具与 CLI 菜单** | `Production` | QTAIM、芳香性、Fuzzy LI/DI、CDFT、片段偶极、MPP/SDP 平面性、`POD2L`/`DIPRO`、120+ 菜单模板与批量队列 |
| **AI 智能体与 Linux 超算** | `Extended` | Prompt 接力 / Ollama / 官方 CLI 桥接（SSRF 拦截），SSH/WSL2 SFTP、只读 Slurm/SGE/PBS 探空与远程 Cube 流 |
| **周期性体系（`.cif`/VASP/CP2K）** | `Preview` | 超胞扩展与 `ISPIN=2`/`.pdos` 解析（`|det| > 1e-8` 护栏）；外部固态基准持续完善中 |

---

## OPV / 量子化学开源生态协同

| 仓库 | 在全链路中的唯一职责 |
| :--- | :--- |
| **[`CalChem`](https://github.com/yangdw2024/CalChem)** | 纯 Rust + 动态 CUDA 量化计算核（SCF / TD-DFT / 梯度，输出 `.fchk` 与 `QCSchema`） |
| **[`MolForge`](https://github.com/yangdw2024/MolForge)** | 2D/3D 分子建模、构型前处理与多引擎调度中枢（`opv.molecule.v1`） |
| **`WaveCraft`（本仓库）** | Multiwfn 波函数分析、WebGL2 + WebGPU 零落盘轨道与 `ecofig.style.v1` 2D 出版图母版 |
| **[`MolNova`](https://github.com/yangdw2024/MolNova)** | 原生 Rust `wgpu` 600 DPI 光追 3D 渲染与大体系轨迹回放（`molnova.scene.v1`） |

---

## 常见排错与边界说明

- **不内置 Multiwfn**：请从 [Multiwfn 官网](http://sobereva.com/multiwfn/) 单独下载并加入 `PATH` 或设置 `Multiwfnpath` / `WAVECRAFT_MULTIWFN_PATH`。
- **缺波函数报 `HTTP 400`**：`.log`/`.out`/`.xyz`/`.pdb` 不含波函数系数，请先通过 `formchk` 或 `orca_2mkl job -molden` 转换。
- **旧版 `3.8` 拦截**：`HLY`/`MMFF94`/`AM1-BCC`/`ABCG2` 在旧版 `3.8` 下会静默退化到 Hirshfeld，因此主动 Fail-Closed 拦截。
- **WebGL 与 WebGPU 区别**：3D 分子结构、轨道等值面、ESP 表面与振动矢量统一由 **Three.js WebGL2** 渲染；**WebGPU** 仅作为零落盘 MO 格点求值的可选 WGSL 计算加速器（不支持 WebGPU 的浏览器/显卡自动无感回退至 **Web Worker CPU**）。
- **大网格抽稀**：`max dim > 160` 时 WebGL 实时等值面按步长 2 抽稀；定量指标请以 Multiwfn Menu 12 为准。
- **未验证边界**：独显 WebGPU 压测、FOX7/大型 OPV 原始文件对及导出 `.47`/`.mwfn` 的第三方回读仍未宣称全过。

## 引用规范与致谢

WaveCraft 调用了由 **卢天老师（Prof. Tian Lu / sobereva）** 开发的免费开源软件 **Multiwfn**。**使用 Multiwfn（无论命令行还是经由 WaveCraft）发表论文时，请务必引用以下两篇核心论文**：

1. Tian Lu, Feiwu Chen, *Multiwfn: A multifunctional wavefunction analyzer*, *J. Comput. Chem.* **2012**, *33*, 580–592. DOI: [`10.1002/jcc.22885`](https://doi.org/10.1002/jcc.22885)
2. Tian Lu, *A comprehensive electron wavefunction analysis toolbox for chemists, Multiwfn*, *J. Chem. Phys.* **2024**, *161*, 082503. DOI: [`10.1063/5.0216272`](https://doi.org/10.1063/5.0216272)

可选引用 WaveCraft（不替代上述 Multiwfn 必引文献）：
- **WaveCraft**：`yangdw2024/WaveCraft`，Zenodo Concept DOI: [`10.5281/zenodo.24931956`](https://doi.org/10.5281/zenodo.24931956)（[`CITATION.cff`](CITATION.cff)）

**社区致谢**：
- 衷心感谢 **[@Stardust0831](https://github.com/Stardust0831)（Jiacheng Xu）** 贡献 **PR #1–#4**（部分设计参考 [`janosh/matterviz`](https://github.com/janosh/matterviz)）。
- 感谢 **计算化学公社（`bbs.keinsci.com`）** 各位老师和同学的真实反馈与复测。
