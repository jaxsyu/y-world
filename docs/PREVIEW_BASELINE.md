# 预览模式：拆包之后的启动基线

这是阶段 1 的对照，不是阶段 0 那份数字。阶段 0 的常规、复杂、大样本和本地样本这次没有重测，所以不再留在这里。

只记录这次实测。不写目标数字。Windows 未测。磁盘冷缓存未测。

## 环境

- 机器：Apple M1，arm64
- 系统：macOS 15.8.4（24H326）
- 构建：`VITE_YWORLD_PERF=1 pnpm exec tauri build --bundles app`，Rust `release`。默认 `tauri.conf.json`，主窗口仍自动创建。没有设置 `YWORLD_PREVIEW_SPIKE`。没有替换 `/Applications/Yworld.app`。
- 打开方式：命令行把文件路径传给进程。
- 计时：Rust 从进程进入 `main` 起算毫秒。前端 `nav_ms` 是 `performance.now()`。每种样本 5 次，数字为最小 / 中位 / 最大。
- 冷：每次启动前没有本应用进程。热：上一次进程结束后马上再开一次。这不是磁盘冷缓存。
- `purge` 失败，输出为 `Unable to purge disk buffers: Operation not permitted`。
- 空窗口被移到 `(-4000, -4000)`。小 Markdown 留在屏幕上。屏幕外时 `requestAnimationFrame` 不跑，空窗口不等 `first_screen`。
- 小文件是 `fixtures/sample.md`，332 字节，行首 ATX 标题 2 个。

## 空窗口

没有 `file_read` 或 `first_screen`。超时 0。

| 阶段（Rust ms） | 冷 | 热 |
|---|---|---|
| ready | 155 / 163 / 517 | 160 / 162 / 165 |
| webview_started | 714 / 728 / 1418 | 713 / 718 / 852 |
| webview_finished | 747 / 764 / 1506 | 747 / 753 / 893 |
| RSS（KB） | 140032 / 144832 / 148912 | 140048 / 144448 / 145600 |

## 小 Markdown

窗口在屏幕上。冷启动有 1 次在 45 秒内没有 `first_screen`，另有 1 次 `first_screen` 拖到 13667 ms，所以这一列的 `n` 是 4，最大值含这次拖慢。热启动也有 1 次没有 `first_screen`，完成的 4 次里没有这种拖慢。`file_read_end` 和 RSS 仍是 5 次。

同一构建在这之前还跑过一轮，冷 2/5、热 1/5 没有 `first_screen`，其中一次热启动的 `first_screen` 是 38861 ms。表里不用那一轮。

| 阶段 | 冷 Rust ms | 冷 nav ms | 热 Rust ms | 热 nav ms |
|---|---|---|---|---|
| ready | 161 / 177 / 217 |  | 163 / 175 / 248 |  |
| webview_finished | 723 / 745 / 882 |  | 720 / 746 / 873 |  |
| script_start | 847 / 871 / 1017 | 120 / 122 / 133 | 844 / 884 / 1007 | 120 / 127 / 135 |
| react_commit | 878 / 902 / 1036 | 189 / 192 / 193 | 875 / 903 / 1043 | 178 / 192 / 213 |
| file_read_end | 910 / 934 / 1075 | 214 / 217 / 234 | 906 / 934 / 1077 | 200 / 216 / 240 |
| first_screen | 964 / 988 / 13667 | 275 / 280 / 12895 | 977 / 1030 / 1134 | 291 / 295 / 304 |
| RSS（KB） | 96272 / 146512 / 151552 |  | 82176 / 136864 / 153232 |  |
