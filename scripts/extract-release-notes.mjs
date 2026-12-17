import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function parseArgs(argv) {
  let tag = '';
  let out = 'release-notes.md';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--tag' && argv[i + 1]) {
      tag = argv[++i];
    } else if (arg.startsWith('--tag=')) {
      tag = arg.slice('--tag='.length);
    } else if (arg === '--out' && argv[i + 1]) {
      out = argv[++i];
    } else if (arg.startsWith('--out=')) {
      out = arg.slice('--out='.length);
    }
  }
  return { tag, out };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const args = parseArgs(process.argv.slice(2));
const pkgJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const rawTag = (args.tag || process.env.GITHUB_REF_NAME || `v${pkgJson.version}`).trim();
const version = rawTag.replace(/^v/i, '') || String(pkgJson.version || '1.0.0');

const changelogPath = path.join(rootDir, 'CHANGELOG.md');
const changelogText = fs.existsSync(changelogPath)
  ? fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n')
  : '';

const sectionHeaderRe = new RegExp(`^## \\[${escapeRegExp(version)}\\][^\\n]*\\n`, 'm');
const headerMatch = sectionHeaderRe.exec(changelogText);

let extractedBody = '';
if (headerMatch) {
  const bodyStart = headerMatch.index + headerMatch[0].length;
  const rest = changelogText.slice(bodyStart);
  const nextHeadingIdx = rest.search(/^## \[/m);
  extractedBody = (nextHeadingIdx === -1 ? rest : rest.slice(0, nextHeadingIdx)).trim();
}

if (!extractedBody) {
  extractedBody = `本次发布为 \`SQLGod v${version}\`，完整提交变更见下方自动生成记录。`;
}

const fullNotes = [
  `## SQLGod v${version} 更新说明`,
  '',
  extractedBody,
  '',
  '---',
  '',
  '## 📥 安装包下载说明',
  '',
  '| 平台 | 适用架构 / 发行版 | 文件名 | 说明 |',
  '| :--- | :--- | :--- | :--- |',
  `| Windows | x64 | \`SQLGod-${version}-windows-x64-setup.exe\` | 标准桌面安装版（支持自定义安装路径与桌面快捷方式） |`,
  `| Windows | x64 | \`SQLGod-${version}-windows-x64-portable.exe\` | 单文件便携免安装版（解压即用） |`,
  `| Windows | x64 | \`SQLGod-${version}-windows-x64-lite.exe\` | 轻量托盘启动器（需搭配本机 Node.js 与构建后的源码目录使用） |`,
  `| macOS | Apple Silicon (M 系列) | \`SQLGod-${version}-macos-arm64.dmg\` / \`.zip\` | 推荐 M1/M2/M3/M4 芯片 Mac 使用 |`,
  `| macOS | Intel | \`SQLGod-${version}-macos-x64.dmg\` / \`.zip\` | 适用 Intel 处理器 Mac |`,
  `| Linux | x86_64 通用 | \`SQLGod-${version}-linux-x64.AppImage\` | 免安装单文件便携镜像，赋权后直接运行 |`,
  `| Linux | Ubuntu / Debian / 统信 UOS / 银河麒麟 | \`SQLGod-${version}-linux-x64.deb\` | 使用 \`sudo apt install ./SQLGod-${version}-linux-x64.deb\` 安装 |`,
  `| Linux | Fedora / RHEL / openEuler / Rocky | \`SQLGod-${version}-linux-x64.rpm\` | 使用 \`sudo dnf install ./SQLGod-${version}-linux-x64.rpm\` 安装 |`,
  '',
  '## ⚠️ 首次运行提示',
  '',
  '- **Windows**：若 Microsoft Defender SmartScreen 提示“Windows 已保护你的电脑”，点击「更多信息」→「仍要运行」即可。如果从旧版目录覆盖后资源管理器仍显示旧图标，按 `F5` 刷新或更换目录查看即可清除系统图标缓存。',
  '- **macOS**（未配置 Apple 开发者签名证书时默认使用 ad-hoc 签名）：将 `SQLGod.app` 拖入「应用程序」后，如提示无法验证开发者或“已损坏”，请在终端执行 `xattr -cr /Applications/SQLGod.app` 后再打开，或在「系统设置 → 隐私与安全性」点击「仍要打开」。',
  '- **Linux**：推荐使用对应发行版的 `.deb` 或 `.rpm` 安装包（自动注册桌面图标与启动器菜单）；使用 `AppImage` 时需先执行 `chmod +x SQLGod-*.AppImage`，若在 Ubuntu 24.04 等限制非特权用户命名空间的发行版上遇到沙盒权限报错，请加参数 `--no-sandbox` 运行。',
  '- **国产数据库提示**：达梦 DM8 使用内置纯 JS `dmdb` 驱动开箱直连（默认端口 `5236`）；openGauss / GaussDB 若遇认证协议不兼容请检查服务器端 `md5`（`password_encryption_type = 1`）设置；OceanBase 请按 `用户名@租户名#集群名` 格式填写用户名。',
  '',
].join('\n');

const outPath = path.isAbsolute(args.out) ? args.out : path.join(rootDir, args.out);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${fullNotes.trimEnd()}\n`, 'utf8');
console.log(`Generated release notes for v${version} -> ${outPath} (${fullNotes.length} chars)`);
