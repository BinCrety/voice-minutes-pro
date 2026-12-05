/**
 * Milestone 5.1: Obsidian 本地知识库同步引擎 (ObsidianVaultBridge)
 * 对应技术方案 Stage 5：
 * 1. 将 10 大标准模块纪要、共识/分歧 Callouts、Mermaid 跟进路线图、Obsidian Tasks 待办真实写入 Mac 本地 Obsidian Vault 目录
 * 2. 生成标准 `obsidian://open?vault=...&file=...` 协议链接，并支持在 macOS 上通过 `open` 命令直接唤醒 Obsidian 客户端
 * 3. 当用户在 App 内勾选待办任务或重命名发言人时，同步增量覆写本地 `.md` 文件
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { generateObsidianMarkdown } from '../src/mockData.js';

const execFileAsync = promisify(execFile);

export class ObsidianVaultBridge {
  constructor(config = {}) {
    this.config = config;
  }

  /**
   * 将会话纪要写入指定的本地 Obsidian Vault 目录
   */
  writeSessionToVault(session, overrideOptions = {}) {
    const vaultPath =
      overrideOptions.vaultPath ||
      this.config.obsidianVaultPath ||
      path.resolve(process.cwd(), 'data', 'obsidian-vault');
    const vaultFolder =
      overrideOptions.vaultFolder ||
      this.config.obsidianFolder ||
      '01-Meetings';
    const useWikiLinks =
      overrideOptions.useWikiLinks !== undefined
        ? overrideOptions.useWikiLinks
        : this.config.obsidianUseWikiLinks !== false;

    const generated = generateObsidianMarkdown(session, {
      useWikiLinks,
      vaultFolder
    });

    // 优先使用 generateObsidianMarkdown 输出兼容 Obsidian 双链 [[发言人]]、Callouts 与 Obsidian Tasks (- [x]) 的增强笔记；
    // 若会话包含经过 Google Gemini / 投研精修的正文，则将其作为精修全文附录一并嵌入，做到目标管理与投研阅读兼得！
    let finalMarkdown = generated.markdown;
    if (session.refinedReportMarkdown && session.refinedReportMarkdown.length > 150) {
      finalMarkdown = `${generated.markdown}\n---\n\n## 附：投研级可回听会议纪要精修全文\n\n${session.refinedReportMarkdown}\n`;
    }

    const safeFileName = `${session.date}-${session.title.replace(/[\\/:*?"<>|]/g, '_')}.md`;
    const targetDir = path.join(vaultPath, vaultFolder);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    const absoluteFilePath = path.join(targetDir, safeFileName);
    fs.writeFileSync(absoluteFilePath, finalMarkdown, 'utf-8');

    const vaultName = path.basename(vaultPath);
    const relativeNotePath = path.posix.join(
      vaultFolder.replace(/\\/g, '/'),
      safeFileName.replace(/\.md$/, '')
    );
    const obsidianUri = `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(relativeNotePath)}`;

    return {
      vaultPath,
      vaultName,
      vaultFolder,
      absoluteFilePath,
      relativePath: `${vaultFolder}/${safeFileName}`,
      obsidianUri,
      markdown: finalMarkdown,
      syncedAt: new Date().toISOString()
    };
  }

  /**
   * 跨平台唤起本地 Obsidian 客户端打开该笔记
   */
  async openInObsidianApp(obsidianUri, options = {}) {
    if (!obsidianUri || !/^obsidian:\/\//i.test(String(obsidianUri))) {
      return { launched: false, uri: obsidianUri, error: 'Invalid obsidian:// URI' };
    }
    if (options.dryRun) {
      return { launched: false, uri: obsidianUri, dryRun: true };
    }
    try {
      if (process.platform === 'win32') {
        await execFileAsync(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-WindowStyle',
            'Hidden',
            '-Command',
            'Start-Process -FilePath $env:OBSIDIAN_URI'
          ],
          {
            env: { ...process.env, OBSIDIAN_URI: String(obsidianUri) },
            windowsHide: true
          }
        );
      } else if (process.platform === 'darwin') {
        await execFileAsync('open', [obsidianUri]);
      } else {
        await execFileAsync('xdg-open', [obsidianUri]);
      }
      return { launched: true, uri: obsidianUri };
    } catch (err) {
      return { launched: false, uri: obsidianUri, error: err.message };
    }
  }
}
