# 更新日志 (Changelog)

本文件记录 **SQLGod** 各正式版本的功能新增、体验优化与问题修复；语义化版本遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [1.4.4] - 2026-12-28

### 🔧 MySQL 8+ `caching_sha2_password` 认证兼容与一键修复
- **新增 `allowPublicKeyRetrieval` 高级选项**：在 MySQL 家族引擎（MySQL / MariaDB / OceanBase / TiDB / PolarDB / Doris）连接配置的 **「高级」** 页签新增「允许非 SSL 连接获取服务端 RSA 公钥 (`allowPublicKeyRetrieval`)」复选框，解决未启用 SSL 的本地 / 内网 MySQL 8.0+ 连接因 `mysql2` 安全策略报错无法登录的问题；普通直连默认保持关闭，SSH 隧道连接在未显式指定时默认放行。
- **中文报错指引与一键重连**：捕获 `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` 错误并转换为清晰的中文排查提示；测试连接失败时在弹窗内直接提供 **「启用 SSL（免校验证书）并重试」** 与 **「允许获取公钥并重试」** 两个快捷按钮，点击即自动更新配置并重测。

## [1.4.3] - 2026-12-25

### 🎨 S09 轻盈叠色圆弧几何·斜金冠家族图标与文档截图焕新
- **全新 `S09` 轻盈叠色圆弧几何·斜金冠数据库图标**：采用深海蓝多层次半透明同心圆弧几何叠色（零高斯模糊）搭配左肩 `-20°` 一体无球暖金王冠与高对比纯白/冰蓝三层曲面数据库标志，与 **TermGod v0.1.4** 形成全新成对家族视觉形象；同步重制 `build/icon.png`、Windows 7 档分辨率 `build/icon.ico`、macOS `build/icon.icns` 与应用内 `public/favicon.png`。
- **文档与全套实机截图更新**：同步更新 `README.md` 与 7 章中文用户手册至 `v1.4.3`，并基于隔离数据目录重新采集 4 张 `1280×800` 高清实机 UI 展示截图。

## [1.4.2] - 2026-12-24

### 🎨 01-A 扁平 2D 皇冠家族图标与文档截图焕新
- **全新 01-A 极简扁平 2D 一体皇冠数据库图标**：回归经典纯粹扁平 2D 设计语言——Apple Squircle 深海蓝渐变圆角底搭配无缝一体化暖金皇冠（去除顶珠圆点，统一平滑闭合轮廓）与扁平化纯净白标 `SQL`；同步与 **TermGod v0.1.3** 形成对称姐妹图标，重制 `build/icon.png`、Windows 7 档分辨率 `build/icon.ico`、macOS `build/icon.icns` 与应用内 `public/favicon.png`。
- **文档与演示截图全面刷新**：更新 `README.md` 与 7 章中文操作手册至 `v1.4.2`，并基于隔离数据目录重新采集 `1280×800` 高清实机 UI 展示截图。

## [1.4.1] - 2026-12-24

### 🎨 品牌图标升级
- **全新 F1 茶杯头风格 2D 无脸戴冠数据库图标**：与 **TermGod v0.1.2** 采用成对家族设计语言——1930s 复古手绘墨线、深蓝宝石水粉背景搭配暖金背光晕染，光滑无五官的奶油-蔚蓝三层数据库圆柱配复古皇家金冠；同步重制 Apple Squircle 透明圆角 `build/icon.png`、Windows 7 档分辨率 `build/icon.ico`、macOS `build/icon.icns` 以及应用内 `public/favicon.png`。

## [1.4.0] - 2026-12-18

### ✨ 新增功能
- **端到端加密云同步（5 种云后端，零新增依赖）**
  - 支持 **WebDAV**（默认推荐，适配坚果云 / NAS / Alist）、**SSH / SFTP**（复用内置 `ssh2` 直连自有云服务器，支持密码与私钥+口令认证、`~/` 路径展开及原子重命名回退）、**Git 私有仓库**（Gitee / GitHub）、**S3 兼容对象存储**（阿里云 OSS / 腾讯云 COS / Cloudflare R2 / MinIO，AWS SigV4 签名）与 **同步盘文件夹**（OneDrive / iCloud / 百度网盘同步目录等，Electron 端内置原生目录选择器）。
  - 采用本地 `scrypt` + `AES-256-GCM` 端到端加密，云端仅保存密文快照；支持连接、文件夹、已保存查询、SQL 片段、筛选预设、历史记录、偏好设置、ER 模型、BI 图表与自动化作业共 **10 项范围**的三方智能合并，并支持跨机器 `secret.key` 自动重加密与 `includeSecrets` 开关（关闭时保留本机密码）。
  - 自动将内置示例 SQLite 路径令牌化（`__SQLGOD_DEMO__/...`）并在目标机器重映射；支持启动同步与定时自动同步、手动「立即同步 / 上传覆盖云端 / 下载覆盖本机」，并在同步覆盖前自动滚动保留 **5 份本地恢复点**支持一键还原。
  - 顶部状态栏新增「云同步」入口角标，实时反馈未启用 / 已启用 / 同步中 / 异常状态。

### 🎨 视觉与交互优化
- **Apple HIG（macOS Sequoia / SF Symbols）全套应用内图标重构**
  - 为全部 **18 款数据库引擎**（9 款常用 + 9 款国产）重绘统一的 `21×21` 连贯圆角矩形（Squircle）徽标，搭配上下双色渐变、顶部高光内描边与 `useId()` 独立渐变 ID，消除同屏重复渲染时的 SVG ID 冲突；保留此前选定的 1A 极简双色扁平 2D 桌面应用图标。
  - 在全局 `@layer base` 中为 Lucide 默认 `stroke-width="2"` 图标按尺寸梯度校准 SF Symbols 光学线宽（`9–12px: 1.75px`、常规 `1.6px`、`17–19px: 1.55px`、`20–24px: 1.45px`），同时保留显式自定义线宽；定义浅/深色自适应 `--nv-icon-*` 系统语义色令牌。
  - 顶部工具栏去除高饱和彩虹色，改为克制的单色层级（仅主操作「连接」及激活态使用系统强调色），并同步替换新建查询、结构同步、数据传输、备份、运行 SQL 与设计表等图标；对象网格视图升级为 `40×40` 圆角语义染色图块，侧栏文件夹增加 Finder 风格半透明填充并修复深色模式在线状态点外环。
- **Apple HIG 交互逻辑全面升级**
  - 新增队列式原生感 `AlertDialog`（`confirmDialog` / `promptDialog`），全面替换源码中全部 **10 处**阻塞式 `window.confirm` / `window.prompt`；破坏性操作遵循「左取消、右红色危险按钮」规范并默认聚焦取消，支持输入行内校验、`Enter` 提交与 `Esc` 取消。
  - 精简顶部工具栏为 **3 组共 9 项高频核心操作**（`1280×800` 下完整展示、零裁切），其余 9 项工具收拢至外部独立锚点的 **「更多」** 弹出菜单（「数据与脚本」/「高级工具」）；顶部菜单栏支持 macOS 风格悬停滑移切换与 `Esc` 关闭。
  - 补全全局快捷键与手势：IME 输入法组合态保护、忙碌弹窗（`data-modal-busy`）与 `Esc` 分层防误关、未保存标签页关闭二次确认、`Cmd/Ctrl+Shift+T` 恢复最近关闭标签（最多 10 条）、`Cmd/Ctrl+1~9` 与 `Ctrl+Tab` 切标签、`Cmd/Ctrl+Shift+B` 切换右侧检查器、双击标签栏空白区新建查询，以及 Spotlight `QuickSearchModal` 与 `ContextMenu` 完整方向键/子菜单键盘导航、侧栏与对象筛选一键清空。

### ⚡ 性能与轻量化
- **首屏分包与渲染降耗**：将 `TableDataView`、`ConnectionModal`、`QuickSearchModal`、`NewDatabaseModal` 转为 `React.lazy` 按需加载并设置 Vite `build.target: 'es2022'`，首屏主入口包由 `489.02 kB` 降至约 `399 kB`（`-18.4%`）；布局与高频视图改用 Zustand `useShallow` 精准订阅并配合 `React.memo`，侧栏/检查器拖拽采用 `requestAnimationFrame` 节流，Toast 队列上限 5 条。
- **软件渲染与系统偏好适配**：Windows / Linux 非硬件加速环境下自动启用 `nv-lite-effects` 禁用重 CPU `backdrop-filter` / `backdrop-blur`（macOS 保留原生毛玻璃），并适配 `prefers-reduced-motion` 与 `prefers-reduced-transparency`。
- **Electron 零闪烁启动与安全内存防护**：启动前预读已保存主题背景色并采用 `show: false` + `ready-to-show` 显现（含超时兜底），通过多显示器工作区校验持久化还原窗口尺寸与位置（`window-state.json`），启用 `backgroundThrottling: true`；为 `dialog:openFile` 新增 `includeContent` 参数（选择 SQLite 文件跳过整库读取）与 `64 MB` 超限保护，避免大文件 base64 读取导致 OOM。
- **后端零空转与按需加载**：自动化调度器改为仅在存在启用定时任务时运行 `.unref()` 定时器，无启用任务时自动清除；`sshTunnel` 改为动态按需加载 `ssh2`（服务端空闲 RSS 约 `61 MB`，无重型驱动常驻缓存）。

---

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
