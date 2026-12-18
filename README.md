# SQLGod

现代化多引擎桌面数据库连接与管理工作台（基于 Electron + Express + React + TypeScript + Tailwind CSS v4 构建），融合 Apple macOS Sequoia HIG 视觉风格与高效数据库管理工作流。

---

## 支持的数据库引擎（18 种，含 9 种国产数据库）

### 常用数据库（9 种）
- **MySQL** / **MariaDB**
- **PostgreSQL**
- **SQLite**（内置示例电商库，开箱即用）
- **SQL Server (MSSQL)**
- **Oracle**（内置纯 JS Thin 模式，无需安装 Oracle Instant Client）
- **MongoDB**
- **Redis**（Keyspace 浏览器、类型编辑与 CLI 终端）
- **Elasticsearch / OpenSearch**（内置无额外依赖 HTTP/HTTPS 驱动，支持 REST Dev Tools、`/_sql`、索引/Mapping 管理与节点监控）

### 国产数据库（9 种，全部采用纯 JS 驱动、免原生编译）
- **达梦 (DM8)**（官方纯 JS 驱动 `dmdb`，默认端口 `5236`）
- **人大金仓 (KingbaseES)**（PostgreSQL 兼容协议，默认端口 `54321`）
- **openGauss**（PostgreSQL 协议，默认端口 `5432`）
- **GaussDB**（openGauss / PG 协议，默认端口 `8000`）
- **OceanBase（MySQL 租户模式）**（MySQL 协议，默认端口 `2881`）
- **OceanBase（Oracle 租户模式）**（Oracle Thin 协议，默认端口 `2881`）
- **TiDB**（MySQL 协议，默认端口 `4000`）
- **PolarDB**（MySQL 协议，默认端口 `3306`）
- **Apache Doris**（MySQL FE 查询协议，默认端口 `9030`）

---

## 核心功能亮点

- **连接管理与安全存储**
  - 连接树多级嵌套文件夹分类、拖拽整理、快速搜索过滤（`Ctrl+K`）
  - 支持 SSH 隧道（密码/私钥）、TLS/SSL 证书配置及 API Key / Bearer Token 认证
  - 连接凭证采用 **AES-256-GCM** 加密存储于本机用户目录，不写入代码仓库
- **连接颜色标识与可选环境标签**
  - 左侧连接树整行着色、4px 粗色条、状态圆点及展开子树竖向引导线，右键实时设色不断开已连会话
  - 支持自定义拾色器，以及标签栏「彩色竖柱 + 可选环境微章」（预设 `生产 / 预发 / 测试 / 本地` 等标签，也可自定义文本或一键切换「仅显示色柱」）
- **SQL 查询编辑器（Monaco Editor）**
  - Schema 表名 / 字段名智能补全、多引擎方言高亮与美化
  - 全中文多级右键菜单：运行选中 / 运行全部 / 运行当前语句 / 执行计划 / 美化与压缩 SQL / 注释切换 / 关键字大写 / 转为 `IN (...)` 列表 / 复制为 Java 字符串或 JS 模板字符串 / 移除注释 / 代码片段
  - 高危 SQL（无 `WHERE` 的 `UPDATE` / `DELETE`、`DROP`、`TRUNCATE`）拦截弹窗与连接级**只读保护锁**
- **数据浏览与结果网格**
  - 虚拟滚动大表查看与内联编辑、可视化筛选器向导与排序、外键跳转、时间戳识别与列统计
  - 结果网格右键多格式导出与复制（TSV 含表头/纯数据、`INSERT` / `UPDATE` SQL、JSON、Markdown 表格、CSV、本列为 `IN (...)`）
- **全套专业数据库工具**
  - **数据同步 & 结构同步**：表数据/表结构差异比对与一键生成/执行同步脚本
  - **跨库数据传输 & 智能测试数据生成**
  - **ER 模型设计器**：逆向表结构生成可缩放拖拽 ER 图、导出 SVG / DDL
  - **可视化查询构建器** & **BI 图表仪表板**（ECharts）
  - **服务器实时监控**、**备份管理器**、**自动化批处理作业**、**用户与权限管理**
  - **数据字典 HTML 导出**、**多语言实体代码生成**、**CSV / JSON / XLSX / SQL 导入导出与转储**
- **端到端加密云同步（5 种后端，零新增依赖）**：支持 WebDAV（推荐：坚果云/NAS/Alist）、SSH / SFTP（直连自有云服务器，支持密码与私钥）、Git 私有仓库（Gitee/GitHub）、S3 兼容对象存储（OSS/COS/R2/MinIO）及本地同步盘目录（OneDrive/iCloud 等）；基于 `scrypt` + `AES-256-GCM` 端到端加密与 10 项范围三方合并，支持跨机器凭据重加密与 5 份同步前本地恢复点。
- **桌面体验与轻量模式**
  - Apple HIG（macOS Sequoia / SF Symbols）视觉与交互体系：18 款引擎统一连贯圆角矩形（Squircle）图标、SF Symbols 光学线宽、精简核心工具栏与「更多」菜单、原生感 `AlertDialog`、macOS 菜单栏悬停切换、Spotlight 键盘导航、零闪烁启动、窗口位置多屏记忆及 Windows/Linux 轻量渲染降耗。
  - 浅色 / 深色双主题、全局缩放（`75%–150%`）、可拖拽分栏与窄窗口自适应折叠
  - 应用内外观与字体偏好设置（`Ctrl+,`，支持 UI / 编辑器 / 数据网格独立调字体与字号）
  - 支持免安装轻量托盘启动器（`SQLGod-<version>-windows-x64-lite.exe`）共享系统浏览器内核
- 支持应用内自动检查更新与混合式升级：Windows NSIS 安装版与 Linux AppImage 可在软件内下载、校验并一键重启更新（支持后台下载与取消）；macOS（未签名）、Windows 便携版 / 轻量版与 Linux `.deb` / `.rpm` 自动回退至浏览器下载

---

## 本地开发与测试

```bash
# 1. 安装依赖
npm install

# 2. 启动 Web 开发模式（分别开启后端 Express 与前端 Vite）
npm run dev:server
npm run dev:web

# 3. 启动 Electron 桌面开发窗口
npm run dev:electron

# 4. 类型检查、单元测试与构建
npm run typecheck
npm test
npm run build
```

---

## 打包与发布（Windows / macOS / Linux）

### Windows 本地打包

```bash
# 生成独立安装版 (SQLGod-1.4.0-windows-x64-setup.exe) 与便携版 (SQLGod-1.4.0-windows-x64-portable.exe)
npm run package:win

# 编译轻量托盘启动器 (SQLGod-1.4.0-windows-x64-lite.exe，需搭配本机 Node.js 与构建后的源码目录使用)
npm run package:lite
```

### macOS 本地打包（需在 macOS 环境执行）

```bash
# 生成 Apple Silicon (arm64) 与 Intel (x64) 的 .dmg 与 .zip 包
npm run package:mac
```

- 无 Apple 开发者证书时可通过 GitHub Actions 自动进行 ad-hoc 签名打包；首次打开若系统提示“无法验证开发者”或“已损坏”，请在将 `SQLGod.app` 拖入「应用程序」后运行 `xattr -cr /Applications/SQLGod.app` 再打开，或在「系统设置 → 隐私与安全性」中点击「仍要打开」。
- 如需正式签名与公证，可在 GitHub 仓库 `Settings -> Secrets and variables -> Actions` 中配置 `CSC_LINK`、`CSC_KEY_PASSWORD` 及 `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID`（或 `APPLE_API_KEY`、`APPLE_API_KEY_ID`、`APPLE_API_ISSUER`）。

### Linux 本地打包（需在 Linux 环境执行）

```bash
# 生成通用便携版 .AppImage，以及 .deb（Ubuntu/Debian/统信 UOS/银河麒麟）和 .rpm（Fedora/openEuler/CentOS）
npm run package:linux
```

- 在 Debian / Ubuntu 上生成 `.rpm` 需先安装打包工具：`sudo apt-get install -y rpm xz-utils`。
- 使用 `AppImage` 时需先执行 `chmod +x SQLGod-*.AppImage`；若在 Ubuntu 24.04 等限制非特权用户命名空间的发行版遇到沙盒报错，请追加 `--no-sandbox` 启动（推荐直接安装 `.deb` 或 `.rpm`）。

### GitHub Actions 自动构建与 Release 发布

仓库已配置 [`.github/workflows/release.yml`](.github/workflows/release.yml)，并在 [`CHANGELOG.md`](CHANGELOG.md) 中维护各版本详细更新说明，支持两条触发路径：
1. **推送版本标签自动发布**：执行 `git tag v1.4.0` 并 `git push origin v1.4.0` 后，云端会并行构建 Windows（x64 `.exe` 及 `.blockmap` / `latest.yml`）、macOS（`arm64` / `x64` `.dmg` 与 `.zip`）以及 Linux（x64 `.AppImage` / `.deb` / `.rpm` 及 `latest-linux.yml`），所有包统一采用 `SQLGod-<version>-<os>-<arch>[-<type>].<ext>` 命名规范，并由 [`scripts/extract-release-notes.mjs`](scripts/extract-release-notes.mjs) 自动从 `CHANGELOG.md` 提取当期详细更新说明、安装包清单与首次启动提示一并发布。
2. **手动试构建**：在 GitHub 仓库的 **Actions → Release → Run workflow** 点击触发，可在不发布 Release 的情况下先验证三端跨平台构建并下载测试产物。

> **提示**：由于打包后的 `.exe` / `.dmg` / `.AppImage` / `.deb` / `.rpm` 文件体积较大，`.gitignore` 已默认排除 `release/`、`release-latest/`、`release-*/`、`*.exe`、`*.dmg`、`*.pkg`、`*.AppImage`、`*.deb`、`*.rpm`、`release-notes.md` 与 `node_modules/`，请通过 **GitHub Releases** 或 Actions 产物下载安装包。

---

## 技术栈与数据存储

- **前端**：React 19、TypeScript、Vite、Tailwind CSS v4、Zustand、Monaco Editor、ECharts、TanStack Virtual、Lucide Icons
- **桌面与后端**：Electron、Node.js + Express 5、各数据库官方驱动 + 原生 `http`/`https` & `ssh2`
- **测试**：Vitest
- **本地数据存储**：连接配置、加密密码、查询历史与代码片段均保存于系统用户应用数据目录（与源码目录完全隔离，不会提交到 Git 仓库）
