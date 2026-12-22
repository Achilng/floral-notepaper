[简体中文](README.md) | [繁體中文](README_zh-HK.md) | **English**

<!-- markdownlint-disable -->

<div align="center">

<img src="./src-tauri/icons/icon.png" width="120" alt="Floral Notepaper Icon">

# Floral Notepaper

A lightweight, elegant, and modern sticky note app for your desktop<br>
Built with Tauri 2 + React

[Report an Issue](https://github.com/Achilng/floral-notepaper/issues) · [Changelog](https://github.com/Achilng/floral-notepaper/releases) <br>
[Quick Start](#quick-start) · [FAQ](https://github.com/Achilng/floral-notepaper/wiki) · [Building from Source](#building-from-source)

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

## Why Floral Notepaper

Most note-taking or sticky note apps out there are either bloated and steep to learn, or dated and long abandoned. Floral Notepaper was built to be different — quick to summon, light to use, and a pleasure to look at.

## Features

- **Markdown Editing & Preview** — Full GitHub Flavored Markdown support with seamless toggling between edit and preview modes

  ![Main window screenshot](Docs/images/主窗口截图.png)

- **Quick Note** — Summon a note window instantly from the system tray or via a global hotkey (default: `Ctrl+Space`)

  ![Multi-window example](Docs/images/小窗多开示例.gif)

- **Pin Mode** — Pin a note to a fixed spot on your desktop for quick reference and easy copying

  ![Pin mode example](Docs/images/AI绘画截图.png)

- **Import & Export** — Import and export notes as `.md` files

## Use Cases

- Use it as an always-visible clipboard to stash and copy text on the fly
- Jot things down while gaming or watching videos
- Capture a quick thought or burst of inspiration
- Keep a to-do list right on your desktop

## Quick Start

### Download

#### Via MirrorChyan

> [!TIP]
> If you have trouble accessing GitHub or experience slow downloads, try downloading Floral Notepaper via MirrorChyan.<br>
> Downloading via MirrorChyan also helps support the developer — see the [MirrorChyan website](https://mirrorchyan.com/) for details.

| Platform | Arch                    | Download                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows  | x64                     | [![Windows x64 Setup](https://img.shields.io/badge/Setup-x64-blue?logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MTIiIGhlaWdodD0iNTEyIiB2aWV3Qm94PSIwIDAgNTEyIDUxMiI%2BPHBhdGggZmlsbD0iI2ZmZiIgZD0iTTAgMGgyNDJ2MjQySDB6TTI3MCAwaDI0MnYyNDJIMjcwek0wIDI3MGgyNDJ2MjQySDB6TTI3MCAyNzBoMjQydjI0MkgyNzB6Ii8%2BPC9zdmc%2B)](https://mirrorchyan.com/zh/projects?rid=floral&os=windows&arch=x64&channel=stable)           |
| Windows  | AArch64                 | [![Windows AArch64 Setup](https://img.shields.io/badge/Setup-AArch64-blue?logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MTIiIGhlaWdodD0iNTEyIiB2aWV3Qm94PSIwIDAgNTEyIDUxMiI%2BPHBhdGggZmlsbD0iI2ZmZiIgZD0iTTAgMGgyNDJ2MjQySDB6TTI3MCAwaDI0MnYyNDJIMjcwek0wIDI3MGgyNDJ2MjQySDB6TTI3MCAyNzBoMjQydjI0MkgyNzB6Ii8%2BPC9zdmc%2B)](https://mirrorchyan.com/zh/projects?rid=floral&os=windows&arch=arm64&channel=stable) |
| macOS    | AArch64 (Apple Silicon) | [![macOS Apple Silicon](https://img.shields.io/badge/DMG-Apple%20Silicon-%23000000.svg?logo=apple)](https://mirrorchyan.com/zh/projects?rid=floral&os=macos&channel=stable&arch=arm64)                                                                                                                                                                                                                                                                                       |
| macOS    | x64 (Intel)             | [![macOS Intel](https://img.shields.io/badge/DMG-Intel%20X64-%2300A9E0.svg?logo=apple)](https://mirrorchyan.com/zh/projects?rid=floral&os=macos&channel=stable&arch=x64)                                                                                                                                                                                                                                                                                                     |

#### Via GitHub

Head over to the [Releases page](https://github.com/Achilng/floral-notepaper/releases/latest) to download.

##### Download Reference

| Platform | Arch                    | Type                    | Filename                                 |
| -------- | ----------------------- | ----------------------- | ---------------------------------------- |
| Windows  | x64                     | Installer (Recommended) | floral-notepaper_x.y.z_x64-setup.exe     |
| Windows  | x64                     | Portable                | floral-notepaper_x.y.z.exe               |
| Windows  | x64                     | MSIX Package            | floral-notepaper_x.y.z_x64.msix          |
| Windows  | AArch64                 | Installer (Recommended) | floral-notepaper_x.y.z_aarch64-setup.exe |
| Windows  | AArch64                 | MSIX Package            | floral-notepaper_x.y.z_aarch64.msix      |
| macOS    | AArch64 (Apple Silicon) | DMG                     | floral-notepaper_x.y.z_aarch64.dmg       |
| macOS    | x64 (Intel)             | DMG                     | floral-notepaper_x.y.z_x64.dmg           |

#### Via Microsoft Store

Download Floral Notepaper from the [Microsoft Store](https://apps.microsoft.com/detail/9NRCC0ZSG81R)

> Note: MSIX installs (from the Microsoft Store or sideloaded .msix files) do not support in-app updates. Get the latest version from the Microsoft Store or GitHub Releases.

<!-- markdownlint-disable -->

<a href="https://apps.microsoft.com/detail/9NRCC0ZSG81R?referrer=appbadge&mode=full" target="_blank"  rel="noopener noreferrer">
	<img src="https://get.microsoft.com/images/en-us%20dark.svg" width="200"/>
</a>

<!-- markdownlint-restore -->

#### macOS Installation Guidance

If you encounter installation issues, please refer to:

- Wiki: [macOS Installation Guidance](https://github.com/Achilng/floral-notepaper/wiki/macOS-%E5%AE%89%E8%A3%85%E6%8C%87%E5%BC%95-%7C-macOS-Installation-Guidance)
- Or video (Bilibili): [Mac云课堂 - Installing software on Mac means learning to wrestle with Apple](https://www.bilibili.com/video/BV1tg411t7hN)

### Building from Source

Please refer to [CONTRIBUTING.md](CONTRIBUTING.md).

## Star History

[![Star History Chart](https://star-history.dera.page/svg?repos=Achilng/floral-notepaper&type=Date&legend=top-left)](https://star-history.dera.page/#Achilng/floral-notepaper&Date)

## 🌟 Contributors

[![contrib.rocks](https://contrib.rocks/image?repo=Achilng/floral-notepaper&max=1000)](https://contrib.rocks/image?repo=Achilng/floral-notepaper&max=1000)

## Sponsors

<!-- markdownlint-disable -->

| <img src="https://signpath.org/assets/favicon.png" alt="SignPath Logo" width=50> | Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org/) |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |

<!-- markdownlint-restore -->

## License

[MIT](LICENSE)
