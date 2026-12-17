# SQLGod

现代化多引擎桌面数据库连接与管理工作台（基于 Electron + Express + React + TypeScript + Tailwind CSS v4 构建），融合 Apple macOS Sequoia HIG 视觉风格与高效数据库管理工作流。

---

## 支持的数据库引擎（9 种）

- **MySQL**
- **MariaDB**
- **PostgreSQL**
- **SQLite**（内置示例电商库，开箱即用）
- **SQL Server (MSSQL)**
- **Oracle**
- **MongoDB**
- **Redis**（Keyspace 浏览器、类型编辑与 CLI 终端）
- **Elasticsearch / OpenSearch**（内置无额外依赖 HTTP/HTTPS 驱动，支持 REST Dev Tools、`/_sql`、索引/Mapping 管理与节点监控）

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
- **桌面体验与轻量模式**
  - 浅色 / 深色双主题、全局缩放（`75%–150%`）、可拖拽分栏与窄窗口自适应折叠
  - 应用内外观与字体偏好设置（`Ctrl+,`，支持 UI / 编辑器 / 数据网格独立调字体与字号）
  - 支持免安装轻量托盘启动器（`SQLGod-Lite.exe`）共享系统浏览器内核

---

## 本地开发与测试

```bash
# 1. 安装依赖
npm install

# 2. 启动 Web 开发模式（前端 Vite + 后端 Express）
npm run dev

# 3. 启动 Electron 桌面开发窗口
npm run dev:electron

# 4. 类型检查、单元测试与构建
npm run typecheck
npm test
npm run build
```

---

## Windows 打包

```bash
# 生成桌面安装版 (SQLGod-Setup-1.0.0.exe) 与便携版 (SQLGod-1.0.0-Portable.exe)
npm run package:win

# 编译轻量启动器 (SQLGod-Lite.exe)
npm run package:lite
```

> **提示**：由于打包后的 `.exe` 超过 100 MB（超出 GitHub 单文件上传限制），`.gitignore` 已默认排除 `release/`、`release-latest/`、`*.exe` 与 `node_modules/`；推荐将代码推送到 GitHub 后，通过 **GitHub Releases** 上传分发 `.exe` 安装包。

---

## 技术栈与数据存储

- **前端**：React 19、TypeScript、Vite、Tailwind CSS v4、Zustand、Monaco Editor、ECharts、TanStack Virtual、Lucide Icons
- **桌面与后端**：Electron、Node.js + Express 5、各数据库官方驱动 + 原生 `http`/`https` & `ssh2`
- **测试**：Vitest
- **本地数据存储**：连接配置、加密密码、查询历史与代码片段均保存于系统用户应用数据目录（与源码目录完全隔离，不会提交到 Git 仓库）
