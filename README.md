<p align="center">
  <img src="build/icon.png" width="96" height="96" alt="SQLGod" />
</p>

<h1 align="center">SQLGod</h1>

<p align="center">
  <strong>轻量级、跨平台、Apple macOS Sequoia 风格多引擎数据库管理工具</strong><br />
  开箱直连 18 种主流与国产数据库 · 端到端加密云同步 · 全套专业数据研发与运维工作流
</p>

<p align="center">
  <a href="https://github.com/wutianxiang991216/SQLGod/releases"><img src="https://img.shields.io/badge/Release-v1.4.0-007AFF?style=flat-square&logo=github" alt="Release v1.4.0" /></a>
  <a href="https://github.com/wutianxiang991216/SQLGod/actions"><img src="https://img.shields.io/badge/GitHub%20Actions-Release-2088FF?style=flat-square&logo=githubactions&logoColor=white" alt="GitHub Actions Release" /></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4B5563?style=flat-square" alt="Platform: Windows | macOS | Linux" /></a>
  <a href="#engines"><img src="https://img.shields.io/badge/Engines-18%20(%E5%90%AB%209%20%E7%A7%8D%E5%9B%BD%E4%BA%A7%E5%BA%93)-10B981?style=flat-square" alt="Engines: 18 (含 9 种国产库)" /></a>
  <a href="#development"><img src="https://img.shields.io/badge/Electron%20%2B%20React%20%2B%20TypeScript-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron + React + TypeScript" /></a>
</p>

<p align="center">
  <a href="#download">立即下载</a> ·
  <a href="#screenshots">界面预览</a> ·
  <a href="docs/README.md">操作手册</a> ·
  <a href="docs/cloud-sync.md">云同步指南</a> ·
  <a href="docs/shortcuts-and-faq.md">快捷键与 FAQ</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

---

<a id="screenshots"></a>

## ✨ 界面预览（Screenshots）

<p align="center">
  <img src="docs/images/hero-light.png" alt="SQLGod 浅色主工作区" width="100%" />
  <br />
  <sub><b>浅色主工作区（Apple macOS Sequoia 风格）</b>：顶部悬停切换菜单栏、精简 9 项核心工具栏、连接分组着色与右侧检查器</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/sql-editor-dark.png" alt="深色模式 SQL 查询编辑器" width="100%" />
      <br />
      <sub><b>深色模式 SQL 查询编辑器</b>：Monaco 智能补全、中文多级右键菜单与结果集即时筛选</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/connections-engines.png" alt="18 种数据库引擎连接向导" width="100%" />
      <br />
      <sub><b>18 种数据库引擎连接配置</b>：常用与国产数据库分组、Squircle 渐变图标与默认端口提示</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/images/cloud-sync.png" alt="端到端加密云同步" width="68%" />
      <br />
      <sub><b>端到端加密云同步</b>：5 种零依赖云后端配置、10 项范围三方智能合并与本地恢复点管理</sub>
    </td>
  </tr>
</table>

---

## 🚀 核心特性

- **🗄️ 18 种数据库引擎开箱即用（含 9 种国产纯 JS 驱动）**
  - 覆盖 MySQL、MariaDB、PostgreSQL、SQLite（内置电商示例库）、SQL Server、Oracle（内置纯 JS Thin 模式，免装 Instant Client）、MongoDB、Redis 与 Elasticsearch / OpenSearch；同时支持达梦 DM8、人大金仓 KingbaseES、openGauss、GaussDB、OceanBase（MySQL / Oracle 租户）、TiDB、PolarDB 与 Apache Doris。
  - 全部采用纯 JS 驱动或原生线协议，**免原生 C++ 编译环境**；支持 SSH 隧道、TLS/SSL、API Key / Bearer Token、多级嵌套连接文件夹、连接颜色标记与可选环境微章（`生产 / 预发 / 测试 / 本地` 或仅显示色柱）。
- **🎨 Apple HIG 视觉与交互体系**
  - 依据 macOS Sequoia 与 SF Symbols 规范重绘全部 18 款引擎 `21×21` 连贯圆角矩形（Squircle）渐变徽标与光学线宽校准图标，克制单色工具栏收拢为 9 项高频核心操作 + 外部锚点「更多」菜单。
  - 内置队列式原生感 `AlertDialog`（危险操作默认聚焦「取消」）、macOS 菜单栏悬停切换、Spotlight 全局快速搜索（`Ctrl/⌘+K`）与完整键盘导航、浅/深色双主题、`75%–150%` 缩放及 UI / 编辑器 / 网格独立字体偏好。
- **⚡ 轻量化与低内存设计**
  - **首屏 `-18.4%`**：核心重型视图与弹窗采用 `React.lazy` 按需加载，首屏主入口包由 `489.02 kB` 降至约 `399 kB`；结合 Zustand `useShallow` 精准订阅与 `React.memo` 减少无效重绘。
  - **零空转与按需加载**：自动化调度器仅在存在启用定时任务时运行 `.unref()` 定时器，SSH 隧道按需动态加载 `ssh2`（后端空闲常驻内存约 `61 MB`）。
  - **零闪烁与软件渲染降耗**：启动前预读主题背景色并记忆多屏窗口状态；Windows / Linux 非硬件加速环境下自动启用 `nv-lite-effects` 轻量模式降低 CPU 模糊开销（macOS 保留原生毛玻璃）。
- **☁️ 5 种云后端端到端加密云同步（零新增依赖）**
  - 支持 **WebDAV**（推荐坚果云 / NAS / Alist）、**SSH / SFTP**（自有云服务器，支持密码与私钥）、**Git 私有仓库**（Gitee / GitHub）、**S3 兼容对象存储**（OSS / COS / R2 / MinIO）与 **同步盘文件夹**（OneDrive / iCloud Drive / 百度网盘同步目录等）。
  - 本地 `scrypt` + `AES-256-GCM` 端到端加密，云端仅存密文快照；支持 10 项范围三方智能合并、跨机器凭据重加密，并在覆盖前滚动保留 **5 份本地恢复点**。
- **🧰 全套专业数据库工具链**
  - **研发与日常查询**：Monaco SQL 编辑器（Schema 补全、全中文多级右键菜单、`EXPLAIN` 执行计划、高危 SQL 拦截与只读保护锁）、虚拟滚动大表网格与内联编辑、可视化筛选向导（支持 `(` / `)` 分组）与排序器、表结构设计器、Redis Keyspace / CLI 与 ES Dev Tools。
  - **同步、建模与运维**：数据同步、结构同步、跨库数据传输、智能测试数据生成、ER 模型设计器（导出 SVG / DDL）、可视化查询构建器、BI 图表仪表板（ECharts）、服务器实时监控、备份与还原、自动化批处理作业、用户权限管理、数据字典 HTML 报告及多语言实体代码生成（TypeScript / Java / Go / Python / Prisma）。
- **🔄 混合式应用内自动更新**
  - 自动定期检测 GitHub Releases 新版本；**Windows 安装版（NSIS）** 与 **Linux AppImage** 支持在软件内下载、SHA-512 校验并一键重启安装；macOS、Windows 便携版 / 轻量版与 Linux `.deb` / `.rpm` 自动回退至默认浏览器下载。

---

<a id="download"></a>

## 📥 快速下载与安装（30 秒上手）

前往 GitHub Releases 获取最新正式版本 **v1.4.0**：

> 👉 **[立即下载 SQLGod v1.4.0（GitHub Releases Latest）](https://github.com/wutianxiang991216/SQLGod/releases/latest)**

| 平台 | 架构 / 适用系统 | 安装包文件名（v1.4.0） | 软件内自动更新 | 说明 |
| :--- | :--- | :--- | :---: | :--- |
| **Windows** | x64（安装版，推荐） | `SQLGod-1.4.0-windows-x64-setup.exe` | ✅ 支持 | 标准 NSIS 安装向导，支持自定义安装路径与桌面快捷方式 |
| **Windows** | x64（便携版） | `SQLGod-1.4.0-windows-x64-portable.exe` | 浏览器下载 | 单文件免安装，适合 U 盘或临时环境解压即用 |
| **Windows** | x64（轻量启动器） | `SQLGod-1.4.0-windows-x64-lite.exe` | 浏览器下载 | 轻量系统托盘启动器，需搭配本机 Node.js 与构建后的源码目录使用 |
| **macOS** | Apple Silicon (M 系列) | `SQLGod-1.4.0-macos-arm64.dmg` / `.zip` | 浏览器下载 | 推荐 M1 / M2 / M3 / M4 芯片 Mac 使用 |
| **macOS** | Intel | `SQLGod-1.4.0-macos-x64.dmg` / `.zip` | 浏览器下载 | 适用 Intel 处理器 Mac |
| **Linux** | x86_64 通用 | `SQLGod-1.4.0-linux-x64.AppImage` | ✅ 支持 | 免安装单文件便携镜像，赋权后直接运行 |
| **Linux** | Ubuntu / Debian / 统信 UOS / 银河麒麟 | `SQLGod-1.4.0-linux-x64.deb` | 浏览器下载 | 执行 `sudo apt install ./SQLGod-1.4.0-linux-x64.deb` 安装 |
| **Linux** | Fedora / RHEL / openEuler / Rocky | `SQLGod-1.4.0-linux-x64.rpm` | 浏览器下载 | 执行 `sudo dnf install ./SQLGod-1.4.0-linux-x64.rpm` 安装 |

<details>
<summary>首次运行安全提示（Windows / macOS / Linux）</summary>

- **Windows**：由于安装包暂未购买商业代码签名证书，若 Microsoft Defender SmartScreen 提示“Windows 已保护你的电脑”，点击「更多信息」→「仍要运行」即可。若从旧版目录覆盖后资源管理器仍显示旧图标，按 `F5` 刷新或更换目录即可清除系统图标缓存。
- **macOS**（未配置 Apple 开发者签名证书时默认使用 ad-hoc 签名）：将 `SQLGod.app` 拖入「应用程序」后，若提示“无法验证开发者”或“已损坏”，请在终端运行以下命令后再打开，或在「系统设置 → 隐私与安全性」点击「仍要打开」：
  ```bash
  xattr -cr /Applications/SQLGod.app
  ```
- **Linux**：
  - 推荐优先安装 `.deb` 或 `.rpm` 包，可自动注册桌面图标与启动器菜单（`sqlgod.desktop`）。
  - 使用 `AppImage` 时需先赋予执行权限：`chmod +x SQLGod-1.4.0-linux-x64.AppImage`；若在 Ubuntu 24.04 等限制非特权用户命名空间的发行版遇到沙盒报错，请追加 `--no-sandbox` 参数启动。

</details>

---

## 📚 完整操作手册（Documentation）

我们为你准备了按场景拆分的简体中文离线与在线用户手册，建议从 [操作手册总览](docs/README.md) 开始阅读：

| 手册章节 | 内容概要 | 适合读者 |
| :--- | :--- | :--- |
| [📖 文档中心总览](docs/README.md) | 章节索引、推荐阅读路线（5 分钟上手 / 日常研发 / 多设备同步） | 所有用户 |
| [🚀 快速入门与界面导览](docs/getting-started.md) | 安装选型、自动更新机制、主界面布局导览与内置 SQLite 示例库 3 分钟教程 | 新手入门 |
| [🔌 数据库连接与引擎指南](docs/connections.md) | 18 种引擎连接配置与端口参数、多级文件夹、连接着色标识、SSL/SSH 与只读锁 | 所有用户 |
| [📝 SQL 查询与表数据管理](docs/query-and-data.md) | Monaco 编辑器、高危 SQL 拦截、内联编辑网格、筛选/排序向导、表设计与 Redis / ES 控制台 | 日常开发 / DBA |
| [🛠️ 高级工具与研发提效](docs/advanced-tools.md) | 数据/结构同步、跨库传输、ER 建模、BI 图表、监控/备份/自动化、数据字典与代码生成 | 进阶 / 架构 / 运维 |
| [☁️ 端到端加密云同步指南](docs/cloud-sync.md) | 零知识加密架构、WebDAV / SFTP / Git / S3 / 同步盘 5 端配置与 5 份本地恢复点还原 | 多设备办公 |
| [⌨️ 快捷键大全与常见 FAQ](docs/shortcuts-and-faq.md) | Windows / macOS 全量快捷键对照、个性化性能设置、数据目录与排障解答 | 效率提升 / 排障 |

---

<a id="engines"></a>

## 🗄️ 支持的数据库引擎（18 种）

### 常用数据库（9 种）

| 引擎 | 默认端口 | 核心亮点 |
| :--- | :---: | :--- |
| **MySQL** | `3306` | 完整结构设计、数据编辑、执行计划、导入导出、同步与备份 |
| **MariaDB** | `3306` | 兼容 MySQL 全套工作流与监控视图 |
| **PostgreSQL** | `5432` | 支持多 Schema 浏览、外键跳转、只读保护与结构同步 |
| **SQLite** | 本地文件 | 内置电商示例库开箱即用，文件选择跳过整库读取避免大库占内存 |
| **SQL Server (MSSQL)** | `1433` | 支持加密连接选项（`encrypt` / `trustServerCertificate`）与完整表操作 |
| **Oracle** | `1521` | 内置纯 JS Thin 模式（支持 Service Name / SID），无需安装 Oracle Instant Client |
| **MongoDB** | `27017` | 支持标准连接与 URI 直连、集合文档浏览与认证源（`authSource`）配置 |
| **Redis** | `6379` | 专享 Keyspace 浏览器、类型/TTL 在线编辑与交互式 CLI 终端 |
| **Elasticsearch / OpenSearch** | `9200` | 无额外依赖 HTTP/HTTPS 驱动，支持 API Key / Bearer Token、REST Dev Tools、`/_sql` 与节点监控 |

### 国产数据库（9 种，全部采用纯 JS 驱动、免原生编译）

| 引擎 | 默认端口 | 协议 / 驱动说明 |
| :--- | :---: | :--- |
| **达梦 (DM8)** | `5236` | 集成达梦官方纯 JS `dmdb` 驱动，支持 Schema、表/视图/函数/触发器、`CLOB` 自动读取与执行计划 |
| **人大金仓 (KingbaseES)** | `54321` | 基于 PostgreSQL 线协议直连，请在库侧启用 PG 兼容模式 |
| **openGauss** | `5432` | 基于 PostgreSQL 协议直连（认证报错可检查服务器 `password_encryption_type = 1` / `md5`） |
| **GaussDB** | `8000` | 基于 openGauss / PG 协议直连，自动过滤系统内置 Schema |
| **OceanBase（MySQL 租户）** | `2881` | MySQL 协议直连，支持 `用户名@租户名#集群名`（如 `root@sys`）格式 |
| **OceanBase（Oracle 租户）** | `2881` | 基于纯 JS Oracle Thin 模式直连，支持带租户后缀用户名（如 `SYS@oracle`） |
| **TiDB** | `4000` | 兼容 MySQL 5.7 / 8.0 协议，支持建模正向生成 DDL |
| **PolarDB** | `3306` | 阿里云 PolarDB MySQL 版直连，完整适配元数据查询容错 |
| **Apache Doris** | `9030` | 连接 Doris FE 查询端口，已适配方言建库与查询语句差异 |

---

## ⌨️ 常用快捷键速查

| 功能 | Windows / Linux | macOS | 说明 |
| :--- | :---: | :---: | :--- |
| 打开 / 关闭快速搜索（Spotlight） | `Ctrl + K` | `⌘K` | 快速检索已加载数据表与内置工作区工具 |
| 新建数据库连接 | `Ctrl + N` | `⌘N` | 打开连接配置弹窗 |
| 新建 SQL 查询标签页 | `Ctrl + Q` | `⌃Q` | macOS 上使用 `Control + Q` 避免与退出冲突 |
| 运行 SQL / 应用或刷新数据 | `Ctrl + R` | `⌘R` | SQL 编辑器中 `Ctrl/⌘ + Shift + R` 运行选中文本 |
| 关闭当前标签页 | `Ctrl + W` | `⌘W` | 未保存修改时弹出原生感确认弹窗 |
| 重新打开关闭的标签页 | `Ctrl + Shift + T` | `⌘⇧T` | 最多可恢复最近关闭的 10 个标签页 |
| 显示 / 隐藏左侧边栏 | `Ctrl + B` | `⌘B` | 展开或收起连接树面板 |
| 显示 / 隐藏右侧信息检查器 | `Ctrl + Shift + B` | `⌘⇧B` | 也支持 `Ctrl/⌘ + Alt/⌥ + B` |
| 打开外观与字体设置 | `Ctrl + ,` | `⌘,` | 调整浅/深主题及 UI / 编辑器 / 网格字体 |
| 缩放 / 重置界面比例 | `Ctrl + = / - / 0` | `⌘ = / - / 0` | 全局 `75%–150%` 缩放，亦支持 `Ctrl/⌘ + 滚轮` |

> 更多编辑器右键菜单、标签页切换与键盘导航快捷键，请查看 [快捷键大全与常见 FAQ](docs/shortcuts-and-faq.md)。

---

<a id="development"></a>

## 🛠️ 本地开发与源码打包

**技术栈**：React 19 · TypeScript · Vite · Tailwind CSS v4 · Zustand · Monaco Editor · ECharts · TanStack Virtual · Electron · Node.js + Express 5 · Vitest

```bash
# 1. 安装依赖
npm install

# 2. 启动 Web 开发模式（自动并行开启 Express 后端与 Vite 前端）
npm run dev

# 3. 或启动 Electron 桌面开发窗口
npm run dev:electron

# 4. 类型检查、单元测试与全量构建
npm run typecheck
npm test
npm run build
```

<details>
<summary>跨平台本地打包与 GitHub Actions 自动发布说明</summary>

### 本地打包命令

```bash
# Windows：生成安装版 (SQLGod-1.4.0-windows-x64-setup.exe) 与便携版 (SQLGod-1.4.0-windows-x64-portable.exe)
npm run package:win

# Windows：编译轻量托盘启动器 (SQLGod-1.4.0-windows-x64-lite.exe)
npm run package:lite

# macOS（需在 macOS 环境运行）：生成 arm64 与 x64 的 .dmg 与 .zip
npm run package:mac

# Linux（需在 Linux 环境运行）：生成 .AppImage、.deb 与 .rpm（Debian/Ubuntu 需先安装 rpm 与 xz-utils）
npm run package:linux
```

### GitHub Actions 自动化发布

仓库通过 [`.github/workflows/release.yml`](.github/workflows/release.yml) 与 [`scripts/extract-release-notes.mjs`](scripts/extract-release-notes.mjs) 实现三端并行构建与发布：

1. **标签推送自动发版**：推送 `v*` 标签（例如 `git tag v1.4.0` 后执行 `git push origin v1.4.0`），云端会自动构建 Windows / macOS / Linux 全套安装包及 `*.blockmap` / `latest.yml` / `latest-linux.yml`，并从 [`CHANGELOG.md`](CHANGELOG.md) 提取当期中文更新说明发布到 GitHub Releases。
2. **手动试构建**：在仓库 **Actions → Release → Run workflow** 可直接触发全平台构建验证产物。
3. **代码签名（可选）**：未配置 Apple Secrets 时自动使用 ad-hoc 签名；如需正式公证可在仓库 Secrets 中配置 `CSC_LINK`、`CSC_KEY_PASSWORD` 及 Apple 公证凭据。`.gitignore` 已默认排除 `release/` 与各类安装包产物。

</details>

---

## 🔒 安全与数据隐私

- **本地凭证隔离与加密**：连接密码、API Key 与 SSH 密钥口令均使用 **AES-256-GCM**（密钥 `secret.key` 仅存于本地系统应用数据目录）加密保存，与源码目录完全隔离，绝不提交到代码仓库。
- **可选零知识端到端加密云同步**：启用云同步后，所有数据在本地通过 `scrypt` 密钥派生与 `AES-256-GCM` 加密后再上传至你自选的云端后端，服务端无法解密任何连接信息或 SQL 内容。
- **操作防误删护栏**：支持连接级**只读保护模式**、无 `WHERE` 的 `UPDATE` / `DELETE` 与 `DROP` / `TRUNCATE` 高危 SQL 二次确认拦截，以及危险操作默认聚焦「取消」的原生感 `AlertDialog`。

---

## 💬 问题反馈与支持

- 🐞 **提交 Bug 或功能建议**：欢迎前往 [GitHub Issues](https://github.com/wutianxiang991216/SQLGod/issues) 使用 Bug 反馈 / 功能需求模板提交详细信息。
- 📋 **查看历史版本记录**：[CHANGELOG.md](CHANGELOG.md)
- ⭐ 如果 **SQLGod** 提升了你的数据库研发与运维效率，欢迎在仓库右上角点亮一颗 **Star** 支持项目持续迭代！
