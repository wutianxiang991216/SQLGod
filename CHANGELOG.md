# 更新日志 (Changelog)

本文件记录 **SQLGod** 各正式版本的功能新增、体验优化与问题修复；语义化版本遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [1.3.0] - 2026-12-17

### ✨ 新增功能
- **混合式软件内自动更新（`electron-updater` + 浏览器下载回退）**
  - **Windows 安装版（NSIS）与 Linux AppImage**：支持在「软件更新」弹窗中点击「软件内下载更新」，实时展示下载百分比、已下载/总大小与下载速度，支持「取消下载」或「后台下载」（顶部角标同步切换为 `准备更新...` / `下载中 N%` / `重启更新 v...`）；下载完成后自动执行 SHA-512 完整性校验，并提供「稍后重启」与「立即重启并更新」一键静默安装并重启（安装前自动清理本地连接与内嵌服务资源，避免退出拦截）。
  - **其他安装形态平滑回退**：macOS（未签名）、Windows 便携版 / 轻量版、Linux `.deb` / `.rpm` 以及开发模式 / Web 版继续使用默认浏览器下载，并在弹窗中展示对应的原因说明；应用内下载发生异常时支持「重试应用内下载」或「改用浏览器下载」。
  - **发布产物补齐与元数据配置**：在 `package.json` 中配置 GitHub `publish` 源并设置 `build.win.verifyUpdateCodeSignature: false`（跳过未签名证书校验，保留 SHA-512 校验）；`.github/workflows/release.yml` 在发布时同步上传 Windows `*.blockmap` / `latest.yml` 与 Linux `latest-linux.yml`。
  - **首次升级提示**：由于 `v1.2.x` 及更早版本尚未内置 `electron-updater`，请先手动安装一次 `v1.3.0`（Windows `setup.exe` 或 Linux `AppImage`）；从 `v1.3.1+` 起即可全程在软件内完成下载、安装与重启更新。

---

## [1.2.1] - 2026-12-17

### 🐛 问题修复与体验优化
- **取消启动自动连接与打开首个数据库**：
  - 启动 SQLGod 后仅加载连接树列表，不再自动选中并打开第一个连接（包括默认 SQLite 示例库），首页展示「欢迎使用 SQLGod」引导页。
  - 打开任意数据库连接后仅拉取并展示数据库列表，不再自动展开首个数据库或提前加载其表/视图/函数/触发器元数据；改为由用户手动双击数据库、点击展开箭头或右键「打开 / 刷新数据库」后按需加载。
  - 关闭连接时同步清理对应数据库的展开状态与缓存摘要；在未选择或未打开具体数据库时，对象面板展示清晰的操作提示并禁用依赖具体库的工具栏按钮。

---

## [1.2.0] - 2026-12-17

### ✨ 新增功能
- **应用内更新检测与提示（方案 A，全平台通用）**
  - 启动 3 秒后静默检查 GitHub Releases 最新版本（之后每 6 小时定期检查），并在顶部「帮助 → 检查更新...」与 macOS 原生应用菜单提供手动检测入口，支持 5 分钟服务端缓存与 `?force=1` 强制刷新。
  - 新增「软件更新」弹窗，安全渲染中文 Markdown 更新日志，按当前系统与架构（Windows 安装版/便携版/轻量版、macOS Apple Silicon / Intel、Linux AppImage / `.deb` / `.rpm`）自动推荐并展开全部安装包，支持一键在默认浏览器下载、忽略指定版本、稍后提醒及开关自动检查；发现未忽略的新版本时在右上角显示提醒角标。
  - 为 Electron 主进程补充严格限制 `https:` 协议的 `shell:openExternal` 与外链窗口拦截，并在「帮助」菜单新增「关于 SQLGod」版本查看项。
- **统一三端安装包命名规范**：所有平台发行包统一采用 `SQLGod-<version>-<os>-<arch>[-<type>].<ext>` 规则（Windows：`windows-x64-setup.exe` / `windows-x64-portable.exe` / `windows-x64-lite.exe`；macOS：`macos-arm64` / `macos-x64` `.dmg`/`.zip`；Linux：`linux-x64` `.AppImage`/`.deb`/`.rpm`），便于在 Release 页面快速区分系统、架构与安装形态。

### 🐛 问题修复
- **修复桌面端重启后字体与界面偏好重置的问题**
  - 修复此前 Electron 每次启动使用随机端口 `0` 导致 `localStorage` 按源站（端口）隔离、重启后字体/主题/缩放等设置丢失的问题。
  - 新增磁盘持久化配置 `<appDataDir>/preferences.json`（与 `connections.json` 同目录）及 `/api/system/preferences` 接口，持久化字体、主题、缩放、侧栏/检查器宽度以及更新偏好，首次升级自动兼容迁移已有 `localStorage` 配置。
  - 将 Electron 内嵌服务首选端口固定为 `17381`（避免与轻量版/开发模式 `17380` 冲突，端口占用时自动回退随机端口），消除重启闪烁并同步保留编辑器分栏与折行偏好。

---

## [1.1.0] - 2026-12-17

### ✨ 新增功能
- **新增 9 种国产数据库支持（总计支持 18 种数据库引擎，全部纯 JS 驱动、免本机 C++ 编译）**
  - **达梦 (DM8)**（`dm`，默认端口 `5236`）：集成达梦官方纯 JS `dmdb` 驱动，支持 Schema 列表、表/视图/函数/触发器浏览、结构设计、数据增删改查、SQL 执行与执行计划、`CLOB` 字段自动读取及独立连接串行调度。
  - **人大金仓 (KingbaseES)**（`kingbase`，默认端口 `54321`）、**openGauss**（`opengauss`，默认端口 `5432`）、**GaussDB**（`gaussdb`，默认端口 `8000`）：基于 PostgreSQL 线协议扩展 `PostgresDriver`，自动过滤内置系统 Schema 并补充兼容模式与认证排障提示。
  - **OceanBase MySQL 租户模式**（`oceanbase`，`2881`）、**TiDB**（`tidb`，`4000`）、**PolarDB**（`polardb`，`3306`）、**Apache Doris**（`doris`，`9030`）：基于 `MysqlDriver` 适配连接与方言。
  - **OceanBase Oracle 租户模式**（`oceanbase_oracle`，`2881`）：基于纯 JS `oracledb` Thin 模式适配。
  - **连接入口与建模联动**：顶部「连接」下拉菜单与「新建连接」弹窗改为「常用 / 国产」分组展示，配备 9 套专属引擎 SVG 图标、默认端口/用户名/库名占位提示与兼容性提示卡片；ER 模型正向生成 DDL 目标同步纳入国产数据库。
- **Linux 桌面端适配与自动发版**
  - 新增 `AppImage`（通用便携版）、`.deb`（Ubuntu / Debian / 统信 UOS / 银河麒麟桌面版）、`.rpm`（Fedora / CentOS / openEuler / Rocky Linux）三种打包格式配置。
  - 在 Linux Electron 主进程中隐藏默认英文菜单栏并绑定 `sqlgod.desktop` / `StartupWMClass`，匹配桌面启动器图标。
  - GitHub Actions 新增 `build-linux` 任务，实现 Windows + macOS + Linux 三端并行构建与统一发布。
- **标准化的详细版本发布说明**
  - 新增 `CHANGELOG.md` 与 `scripts/extract-release-notes.mjs`，发版时自动提取当期更新日志并生成涵盖三端安装包清单与首次运行指引的中文 Release 说明。

### 🎨 视觉与交互优化
- **全新设计 SQLGod 品牌图标与多端高清资源**：采用极简纯平面 2D 风格（黑曜石深蓝底搭配哑光银白三层数据库与纯平香槟金三尖皇冠），同步生成 `1024×1024` `build/icon.png`、7 档分辨率 `build/icon.ico`（16–256 px）、macOS `build/icon.icns`（128–1024 px）及 `public/favicon.png`，并应用到桌面窗口、应用左上角 Logo 与浏览器标签页。
- **表数据可视化筛选向导（`FilterWizard`）易用性改进**：加宽首列 `WHERE` 与 `AND`/`OR` 逻辑标签避免字符拥挤；将原先容易产生困惑的小圆点 `·` 按钮替换为可辨识的淡色虚线左/右括号 `(` / `)` 按钮（点击开启分组优先级后高亮），并补充详尽的中文悬浮说明与 macOS `⌘R` 快捷键提示。

### 🐛 问题修复
- **修复 Windows `.exe` 图标未生效的问题**：将 `package.json` 中的 `signAndEditExecutable: false` 修正为 `signExecutable: false`，恢复 `resedit` 向 `SQLGod.exe` 及安装包写入新图标与产品元数据，同时为 NSIS 安装/卸载向导显式指定 `build/icon.ico`。
- **修复 macOS 云端无证书签名报错**：修复未配置 Apple Secrets 时空字符串 `CSC_LINK=""` 被 `electron-builder` 误当成文件路径解析为仓库目录并报 `not a file` 的问题；在 ad-hoc 签名分支补充 `timestamp: 'none'` 以跳过时间戳请求。
- **增强国产兼容数据库元数据容错**：`MysqlDriver` 对 `VIEWS`、`ROUTINES`、`TRIGGERS`、`STATISTICS` 与 `REFERENTIAL_CONSTRAINTS` 系统视图查询增加容错捕获，并去掉 Apache Doris 不支持的 `CREATE DATABASE ... CHARACTER SET` 子句。

---

## [1.0.0] - 2026-12-17

### ✨ 初始版本亮点
- **9 种常用数据库引擎**：内置 MySQL、MariaDB、PostgreSQL、SQLite（附带示例电商库）、SQL Server (MSSQL)、Oracle（纯 JS Thin 模式）、MongoDB、Redis 及 Elasticsearch / OpenSearch。
- **Apple macOS Sequoia 视觉与效率体验**：浅色/深色主题、全局界面缩放（`75%–150%`）、UI/编辑器/网格独立字体配置、多级连接文件夹、连接颜色标记与「竖柱 + 可选环境标签」样式、AES-256-GCM 本地凭据加密。
- **专业工作流全集**：Monaco SQL 编辑器（全中文多级右键菜单、高危 SQL 拦截、只读保护锁）、可视化筛选器、数据同步 & 结构同步、跨库数据传输、测试数据生成、ER 模型设计器、可视化查询构建器、BI 图表、服务器实时监控、备份还原、自动化作业、用户权限管理、数据字典及实体代码生成。
- **跨平台桌面架构与发布基础**：支持 Windows 安装版/便携版/轻量托盘启动器及 macOS `hiddenInset` 交通灯标题栏与原生应用菜单，配备 `.github/workflows/release.yml` 自动化构建。
