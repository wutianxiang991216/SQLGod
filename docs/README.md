[← 返回项目首页](../README.md) · [更新日志](../CHANGELOG.md)

<p align="center">
  <img src="../build/icon.png" width="72" height="72" alt="SQLGod" />
</p>

# SQLGod v1.4.3 中文用户手册

欢迎使用 **SQLGod**！SQLGod 是一款基于 Electron + React + TypeScript 构建的现代化、轻量化跨平台多引擎数据库桌面管理工作台，融合 Apple macOS Sequoia HIG 视觉与交互设计，开箱支持 **18 种常用与国产数据库**，提供从连接管理、SQL 开发、数据编辑、结构/数据同步、ER 建模到端到端加密云同步的完整工作流。

> [!TIP]
> **零配置立即体验**：首次启动 SQLGod 时，系统会自动在本地生成两套内置 SQLite 示例电商数据库（`Shop_Prod (SQLite)` 与 `Shop_Staging (SQLite)`），无需安装任何外部数据库服务端，3 分钟即可上手 SQL 查询、表数据浏览与差异同步。[立即开始 →](./getting-started.md#5-3-分钟上手实战内置-sqlite-示例电商库)

---

## 推荐阅读路径

不同使用场景可按以下路径快速查阅对应章节：

| 使用目标 | 推荐阅读顺序 |
| :--- | :--- |
| **5 分钟初次上手** | [快速入门与安装指南](./getting-started.md) → [连接管理与 18 种引擎配置](./connections.md) |
| **日常 SQL 编写与表数据维护** | [SQL 查询、数据编辑与对象控制台](./query-and-data.md) → [快捷键、个性化与常见问题 FAQ](./shortcuts-and-faq.md) |
| **跨库比对、建模与运维工具** | [高级数据库工具指南](./advanced-tools.md) |
| **多设备协同与配置备份** | [端到端加密云同步完全指南](./cloud-sync.md) |
| **快捷键速查与故障排查** | [快捷键、个性化与常见问题 FAQ](./shortcuts-and-faq.md) · [更新日志](../CHANGELOG.md) |

---

## 手册章节目录

| 章节 | 文件 | 内容概要 |
| :--- | :--- | :--- |
| **1. 快速入门与安装** | [getting-started.md](./getting-started.md) | 系统要求与三端安装包选型、首次运行安全提示、混合式应用内自动更新、主界面六大区域导览、内置 SQLite 示例库 3 分钟实战。 |
| **2. 连接管理与 18 种引擎** | [connections.md](./connections.md) | 新建/测试/编辑/复制连接、SSL 与 SSH 隧道、9 种常用 + 9 种国产纯 JS 引擎默认端口与连接技巧、多级文件夹、连接颜色与环境标签、只读保护锁及 AES-256-GCM 本地加密。 |
| **3. 查询、数据编辑与 NoSQL** | [query-and-data.md](./query-and-data.md) | Monaco SQL 编辑器（Schema 补全、中文多级右键菜单、高危拦截）、虚拟滚动表数据编辑、可视化筛选与排序、表结构设计器、Redis 与 Elasticsearch 控制台。 |
| **4. 高级数据库工具** | [advanced-tools.md](./advanced-tools.md) | 数据同步 & 结构同步、跨库数据传输、测试数据生成、ER 模型设计器、可视化查询构建器、BI 图表、服务器监控、备份还原、自动化作业、用户权限、导入导出、数据字典与实体代码生成。 |
| **5. 端到端加密云同步** | [cloud-sync.md](./cloud-sync.md) | 本地 `scrypt` + `AES-256-GCM` 零知识加密原理、WebDAV / SSH-SFTP / Git / S3 / 同步盘目录 5 种云后端逐步配置、10 项范围三方智能合并与 5 份本地恢复点回滚。 |
| **6. 快捷键、个性化与 FAQ** | [shortcuts-and-faq.md](./shortcuts-and-faq.md) | Windows/Linux 与 macOS 全量快捷键对照表、主题/缩放/独立字体设置、轻量化渲染说明、数据存储目录与常见连接/更新排障指南。 |

---

## 相关项目文档

- **项目首页与源码开发指南**：[../README.md](../README.md) — 核心特性概览、GitHub Release 下载汇总及本地开发打包命令。
- **版本更新日志**：[../CHANGELOG.md](../CHANGELOG.md) — 查看 `v1.0.0` 至 `v1.4.3` 的完整功能迭代与修复记录。
- **获取安装包**：前往 [GitHub Releases 最新版本页面](https://github.com/wutianxiang991216/SQLGod/releases/latest) 下载对应平台安装程序。
- **问题反馈与功能建议**：遇到 Bug 或有新需求，欢迎在 [GitHub Issues](https://github.com/wutianxiang991216/SQLGod/issues) 提交反馈。

---

[← 返回项目首页](../README.md) | 下一章：[快速入门与安装指南 →](./getting-started.md)
