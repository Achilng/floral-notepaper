<!-- markdownlint-disable -->

**简体中文** | [繁體中文](README_zh-HK.md) | [English](README_en-US.md)

<div align="center">

<img src="./src-tauri/icons/icon.png" width="120" alt="花笺图标">

# 花笺 Floral Notepaper

轻量、优雅、现代化的本地便签工具<br>
基于 Tauri 2 + React 构建

[反馈问题](https://github.com/Achilng/floral-notepaper/issues) · [更新日志](https://github.com/Achilng/floral-notepaper/releases) <br>
[快速开始](#快速开始) · [FAQ](https://github.com/Achilng/floral-notepaper/wiki) · [构建指南](#从源码构建)

[![SLSA Level 2](https://img.shields.io/badge/SLSA%20Build-Level%202-freen?style=flat&logo=data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0iMS4wIj8+CjxzdmcgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIiB3aWR0aD0iMTAxIiBoZWlnaHQ9IjI4IiB2aWV3Qm94PSIwIDAgMjggMjgiIGZpbGw9Im5vbmUiPgo8ZyBjbGlwLXBhdGg9InVybCgjY2xpcDBfMTIzXzExMjcpIj4KPHBhdGggZmlsbC1ydWxlPSJldmVub2RkIiBjbGlwLXJ1bGU9ImV2ZW5vZGQiIGQ9Ik0yNi4xMDUyIDMuMDYzNjhlLTA1TDI2LjE4MjIgLTAuMDg3MDU1N0wyNC42ODM2IC0xLjQxMTVMMjQuMDIxNCAtMC42NjIxOTFDMjMuODIzNyAtMC40Mzg1MDYgMjMuNjIzMiAtMC4yMTc3NTIgMjMuNDE5OSAzLjA2MzY4ZS0wNUgyLjg2MTAyZS0wNlYxLjU1ODQxTC0xLjM3NTk4IDIuNDA2NDZMLTAuODUxMjk3IDMuMjU3NzZDLTAuNTc2NjAyIDMuNzAzNDYgLTAuMjkyNzI3IDQuMTQxNjggMi44NjEwMmUtMDYgNC41NzIyNFYyMy4yNTY0Qy0wLjAwNjc4MTgyIDIzLjI1NjYgLTAuMDEzNTY2OSAyMy4yNTY3IC0wLjAyMDM1MjEgMjMuMjU2OUwtMS4wMjAxNCAyMy4yNzcyTC0wLjk3OTQzNSAyNS4yNzY4TDIuODYxMDJlLTA2IDI1LjI1NjlWMjhIMjhWMTAuMjYzMkMyOC4yODgxIDkuODQ4NTUgMjguNTY3OSA5LjQyNjYyIDI4LjgzOTIgOC45OTc1OUMyOS4yOTQ5IDguMzExNzMgMjkuNjMzMyA3LjcyNTMyIDI5Ljg1OTggNy4zMDZDMjkuOTczNyA3LjA5NTIxIDMwLjA1OTUgNi45MjYyOSAzMC4xMTc4IDYuODA3NzZDMzAuMTQ3IDYuNzQ4NDkgMzAuMTY5MyA2LjcwMTc4IDMwLjE4NDkgNi42Njg3TDMwLjIwMzIgNi42Mjk0MkwzMC4yMDg2IDYuNjE3NjlMMzAuMjEwNCA2LjYxMzg0TDMwLjIxMSA2LjYxMjQzTDMwLjIxMTMgNi42MTE4NUwzMC4yMTE0IDYuNjExNTlDMzAuMjExNCA2LjYxMTQ4IDMwLjIxMTUgNi42MTEzNiAyOS4zNTU3IDYuMjI1MTVMMzAuMjExNSA2LjYxMTM2TDMwLjYyMjggNS42OTk4N0wyOC43OTk4IDQuODc3MjJMMjguMzg5IDUuNzg3NThMMjguMzg4OSA1Ljc4Nzc5TDI4LjM4ODggNS43ODc5N0wyOC4zODg3IDUuNzg4M0wyOC4zODg2IDUuNzg4NDlMMjguMzg4NSA1Ljc4ODdMMjguMzg2OSA1Ljc5MjE5TDI4LjM3NTYgNS44MTY1MUMyOC4zNjQ3IDUuODM5NSAyOC4zNDc0IDUuODc1ODMgMjguMzIzNCA1LjkyNDQ4QzI4LjI3NTUgNi4wMjE4IDI4LjIwMTMgNi4xNjgyNCAyOC4xMDAyIDYuMzU1NDhDMjguMDY5MyA2LjQxMjY3IDI4LjAzNTkgNi40NzM2MiAyOCA2LjUzODExVjMuMDYzNjhlLTA1SDI2LjEwNTJaTTI2LjEwNTIgMy4wNjM2OGUtMDVIMjMuNDE5OUMxOS4wMTA2IDQuNzIzNyAxMy4zMDE1IDguMDQ5MjcgNy4wMjE1MyA5LjU1NThDNC42NDY1NyA3LjQ0NzY3IDIuNTYwNTYgNC45ODE2OSAwLjg1MTMwMyAyLjIwODRMMC4zMjY2MjMgMS4zNTcxTDIuODYxMDJlLTA2IDEuNTU4NDFWNC41NzIyNEMxLjc0MTUzIDcuMTMzNzMgMy43OTY0OCA5LjQyNCA2LjA5NjQ3IDExLjQwMzVDOS40MDI0NCAxNC4yNDg3IDEzLjIxNDcgMTYuNDUxOCAxNy4zMzA0IDE3Ljg5NTZDMTMuODQ1NyAyMC4xNzMxIDkuOTM3OTUgMjEuNzg1MyA1LjgwODAxIDIyLjYxNjZDMy45MTI1MiAyMi45OTgxIDEuOTcwMDggMjMuMjE1MSAyLjg2MTAyZS0wNiAyMy4yNTY0VjI1LjI1NjlMMC4wMjAzNTc4IDI1LjI1NjRDMi4xMTcxNyAyNS4yMTM4IDQuMTg0ODkgMjQuOTgzNCA2LjIwMjY0IDI0LjU3NzJDMTEuMjgzMiAyMy41NTQ2IDE2LjA0NjEgMjEuNDE4MSAyMC4xNTk3IDE4LjM1OTNDMjMuMTYxOCAxNi4xMjcxIDI1LjgxODMgMTMuNDAzNSAyOCAxMC4yNjMyVjYuNTM4MTFDMjcuODAwNyA2Ljg5NjI2IDI3LjUyNDEgNy4zNjM1MSAyNy4xNjc0IDcuODk5NzFMMjcuMTYwOSA3LjkwOTUyTDI3LjE1NDYgNy45MTk0OEMyNS4wNTIyIDExLjI0NzMgMjIuNDAyOCAxNC4xMjI2IDE5LjM2MjEgMTYuNDU1NEMxNS41ODU5IDE1LjMxMzYgMTIuMDUxMyAxMy41MDM4IDguOTI2MjggMTEuMTIzQzE1LjMyMjcgOS4yOTcxOSAyMS4wOTE1IDUuNjczMDkgMjUuNTIgMC42NjIyNTJMMjYuMTA1MiAzLjA2MzY4ZS0wNVoiIGZpbGw9IiNGRjY3NDAiLz4KPC9nPgo8ZGVmcz4KPGNsaXBQYXRoIGlkPSJjbGlwMF8xMjNfMTEyNyI+CjxwYXRoIGQ9Ik0wIDUuNkMwIDIuNTA3MjEgMi41MDcyMSAwIDUuNiAwSDIyLjRDMjUuNDkyOCAwIDI4IDIuNTA3MjEgMjggNS42VjIyLjRDMjggMjUuNDkyOCAyNS40OTI4IDI4IDIyLjQgMjhINS42QzIuNTA3MjEgMjggMCAyNS40OTI4IDAgMjIuNFY1LjZaIiBmaWxsPSJ3aGl0ZSIvPgo8L2NsaXBQYXRoPgo8L2RlZnM+Cjwvc3ZnPgo=)](https://slsa.dev/spec/v1.2/build-track-basics#build-l2)<br/>
[![Version](https://img.shields.io/github/v/release/Achilng/floral-notepaper)](https://github.com/Achilng/floral-notepaper/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Stars](https://img.shields.io/github/stars/Achilng/floral-notepaper?color=ffcb47&labelColor=black)</br>
![React 19](https://img.shields.io/badge/React-19-blue?logo=react)
![Tauri v2](https://img.shields.io/badge/Tauri-v2-%2324C8D8?logo=tauri)
![Rust Edition 2021](https://img.shields.io/badge/Rust-2021-%23000000?logo=rust)<br>
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/Achilng/floral-notepaper)

</div>

<!-- markdownlint-restore -->

---

## 为什么选择花笺

市面上现有的笔记或便签软件，要么功能繁重、上手门槛高，要么界面陈旧、久未更新。花笺因此而生，其特点是轻便、随呼随用，同时提供现代化的界面与舒适的编辑体验。

## 功能特点

- **Markdown 编辑与预览** — 支持 GitHub Flavored Markdown 语法，实时切换编辑和预览模式

  ![主窗口截图](Docs/images/主窗口截图.png)

- **快捷便签** — 通过托盘或全局快捷键（默认 `Ctrl+Space`）随时唤出便签窗口

  ![小窗多开示例](Docs/images/小窗多开示例.gif)

- **磁贴模式** — 将笔记固定在桌面某处，以便快速查阅和复制

  ![磁贴示例](Docs/images/AI绘画截图.png)

- **导入导出** — 支持 `.md` 文件的导入和导出

## 应用场景

- 当作随时可见的剪贴板，快速暂存和复制文本
- 游戏、看视频时随手记点东西
- 临时记录思路或灵感
- 桌面待办清单

## 快速开始

### 下载安装

#### 通过Mirror酱下载

> [!TIP]
> 如您的网络不便访问 GitHub，或下载速度过慢，您可以尝试通过Mirror酱下载花笺<br>
> 此外，您也可以通过使用Mirror酱下载花笺来赞助花笺的开发者，详见[Mirror酱官网](https://mirrorchyan.com/)

| 系统    | 架构                    | 下载链接                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows | x64                     | [![Windows x64 Setup](https://img.shields.io/badge/Setup-x64-blue?logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MTIiIGhlaWdodD0iNTEyIiB2aWV3Qm94PSIwIDAgNTEyIDUxMiI%2BPHBhdGggZmlsbD0iI2ZmZiIgZD0iTTAgMGgyNDJ2MjQySDB6TTI3MCAwaDI0MnYyNDJIMjcwek0wIDI3MGgyNDJ2MjQySDB6TTI3MCAyNzBoMjQydjI0MkgyNzB6Ii8%2BPC9zdmc%2B)](https://mirrorchyan.com/zh/projects?rid=floral&os=windows&arch=x64&channel=stable)           |
| Windows | AArch64                 | [![Windows AArch64 Setup](https://img.shields.io/badge/Setup-AArch64-blue?logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MTIiIGhlaWdodD0iNTEyIiB2aWV3Qm94PSIwIDAgNTEyIDUxMiI%2BPHBhdGggZmlsbD0iI2ZmZiIgZD0iTTAgMGgyNDJ2MjQySDB6TTI3MCAwaDI0MnYyNDJIMjcwek0wIDI3MGgyNDJ2MjQySDB6TTI3MCAyNzBoMjQydjI0MkgyNzB6Ii8%2BPC9zdmc%2B)](https://mirrorchyan.com/zh/projects?rid=floral&os=windows&arch=arm64&channel=stable) |
| macOS   | AArch64 (Apple Silicon) | [![macOS Apple Silicon](https://img.shields.io/badge/DMG-Apple%20Silicon-%23000000.svg?logo=apple)](https://mirrorchyan.com/zh/projects?rid=floral&os=macos&channel=stable&arch=arm64)                                                                                                                                                                                                                                                                                       |
| macOS   | x64 (Intel)             | [![macOS Apple Silicon](https://img.shields.io/badge/DMG-Intel%20X64-%2300A9E0.svg?logo=apple)](https://mirrorchyan.com/zh/projects?rid=floral&os=macos&channel=stable&arch=x64)                                                                                                                                                                                                                                                                                             |

#### 通过 GitHub 下载

请前往 [Release 页](https://github.com/Achilng/floral-notepaper/releases/latest) 下载花笺

##### 下载参考

| 系统    | 架构                    | 类型             | 文件名                                      |
| ------- | ----------------------- | ---------------- | ------------------------------------------- |
| Windows | x64                     | 安装程序（推荐） | floral-notepaper\_版本号\_x64-setup.exe     |
| Windows | x64                     | 便携版           | floral-notepaper\_版本号.exe                |
| Windows | x64                     | 安装包           | floral-notepaper\_版本号\_x64.msix          |
| Windows | AArch64                 | 安装程序（推荐） | floral-notepaper\_版本号\_aarch64-setup.exe |
| Windows | AArch64                 | 安装包           | floral-notepaper\_版本号\_aarch64.msix      |
| macOS   | AArch64 (Apple Silicon) | DMG              | floral-notepaper\_版本号\_aarch64.dmg       |
| macOS   | x64 (Intel)             | DMG              | floral-notepaper\_版本号\_x64.dmg           |

#### 通过 Microsoft Store 下载

前往 [Microsoft Store](https://apps.microsoft.com/detail/9NRCC0ZSG81R) 下载花笺

> 注意：MSIX 安装（无论来自 Microsoft Store 还是侧载的 .msix 文件）暂不支持应用内更新，请通过 Microsoft Store 或 GitHub Releases 获取最新版本。

<!-- markdownlint-disable -->

<a href="https://apps.microsoft.com/detail/9NRCC0ZSG81R?referrer=appbadge&mode=full" target="_blank"  rel="noopener noreferrer">
	<img src="https://get.microsoft.com/images/en-us%20dark.svg" width="200"/>
</a>

<!-- markdownlint-restore -->

#### macOS 版安装指引

如遇安装问题，请参考：

- Wiki 中的 [macOS 安装指引](https://github.com/Achilng/floral-notepaper/wiki/macOS-%E5%AE%89%E8%A3%85%E6%8C%87%E5%BC%95-%7C-macOS-Installation-Guidance)
- 或视频（Bilibili）：[Mac云课堂 - 在 Mac 上装软件，要学会和苹果斗智斗勇](https://www.bilibili.com/video/BV1tg411t7hN)

### 从源码构建

请参考 [CONTRIBUTING.md](CONTRIBUTING.md)

## Star History

[![Star History Chart](https://star-history.dera.page/svg?repos=Achilng/floral-notepaper&type=Date&legend=top-left)](https://star-history.dera.page/#Achilng/floral-notepaper&Date)

## 🌟 贡献者

[![contrib.rocks](https://contrib.rocks/image?repo=Achilng/floral-notepaper&max=1000)](https://contrib.rocks/image?repo=Achilng/floral-notepaper&max=1000)

## Sponsors

<!-- markdownlint-disable -->

| <img src="https://signpath.org/assets/favicon.png" alt="SignPath Logo" width=50> | Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org/) |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |

<!-- markdownlint-restore -->

## 许可证

[MIT](LICENSE)
