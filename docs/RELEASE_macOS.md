# macOS 发布与签名（M2 脚手架）

M2 在**无 Apple Developer 证书**阶段仍可本地构建未签名 `.app` / `.dmg` 供内测。对外 Beta 需完成下列步骤。

## 1. Apple Developer Program

1. 注册 [Apple Developer Program](https://developer.apple.com/programs/)（约 $99/年）。
2. 在 **Certificates, Identifiers & Profiles** 创建 **Developer ID Application** 证书并安装到 Keychain。
3. 确认 Bundle ID：`app.yworld.desktop`（与 [`tauri.conf.json`](../apps/desktop/src-tauri/tauri.conf.json) 一致）。

## 2. 代码签名（Code Signing）

本机构建时设置环境变量（示例）：

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)"
pnpm --filter @yworld/desktop build
```

CI 中应将证书与私钥存入受保护 Secret，勿提交仓库。

## 3. 公证（Notarization）

1. 在 Apple ID 账户创建 **App-specific password** 或使用 App Store Connect API Key。
2. 对 `.app` 或 `.dmg` 使用 `notarytool submit`，成功后 `stapler staple`。

Tauri 文档：[macOS Code Signing](https://v2.tauri.app/distribute/sign/macos/)。

## 4. 自动更新（Tauri Updater）

- 产品要求更新包签名；在证书就绪前 **不启用** 对外自动更新。
- 预留配置项（接入 `tauri-plugin-updater` 时）：
  - `TAURI_UPDATER_PUBKEY` — 构建时生成的公钥
  - `TAURI_UPDATER_ENDPOINT` — 指向 GitHub Releases `latest.json` 或自建服务
- 私钥仅存放在 CI Secret，勿进入 Git。

## 5. GitHub Releases（未签名内测）

1. 在**仓库根目录**执行 `pnpm --filter @yworld/desktop build`，产出：
   - `target/release/bundle/macos/Yworld.app`
   - `target/release/bundle/dmg/` 下 DMG  
   （Cargo workspace 的 `target/` 在根目录，不在 `apps/desktop/src-tauri/target/`。）
2. 上传 DMG 到 GitHub Releases，在 Release Notes 标明 **未签名 / 需右键打开**。
3. 签名完成后更新 `M2_SIGNOFF.md` 发布项并复测「安装 → 打开 → 自动更新（若启用）」。

若 DMG 打包报 `hdiutil: couldn't unmount "disk…" Resource busy`：关掉访达里挂载的安装映像，`hdiutil detach /Volumes/dmg.* -force`，删除 `target/release/bundle/macos/rw.*.dmg` 后重试；或先 `pnpm tauri build --bundles app` 只打 `.app`。

**访达文件关联：** macOS 记住的是磁盘上的 `.app` 副本。开发时用 `pnpm tauri dev` 总是最新前端；桌面右键「打开方式 → Yworld」走已安装的 bundle。UI 或引擎有变更后，请覆盖安装并刷新注册：

```bash
cp -R target/release/bundle/macos/Yworld.app /Applications/
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f -R -trusted /Applications/Yworld.app
```

Release 包设置「关于」会显示版本号与 git 构建号，便于确认是否已替换旧 bundle。

## 6. 应用图标（macOS Dock，Ventura 13 已验）

Tauri 正式包与 `pnpm dev` 在 Dock 上图标路径不同；**仅 release 需要**下列流程。开发模式 Dock 可为方角，可忽略。

### 6.1 资源与脚本（仓库内）

| 文件 | 用途 |
|------|------|
| `apps/desktop/src-tauri/logo-fullbleed-square.png` | 主图备份（1024×1024 满画布，不透明） |
| `apps/desktop/src-tauri/icons/dock-icon.png` | **源图**：squircle 外透明圆角（`apply-macos-icon-mask.py --no-opaque`） |
| `apps/desktop/src-tauri/scripts/refresh-mac-icons.sh` | 从 `logo-fullbleed-square.png` 生成 `dock-icon.png` 并 `pnpm tauri icon` |
| `apps/desktop/src-tauri/src/macos_dock_icon.rs` | **仅 release 编译**：运行中设置 Dock；启动时将圆角图标写入 `.app` |

换图后：

```bash
cd apps/desktop
./src-tauri/scripts/refresh-mac-icons.sh
pnpm tauri build --bundles app
cp -R ../../target/release/bundle/macos/Yworld.app /Applications/
```

**必须打开应用至少一次**（写入 `/Applications/Yworld.app` 自定义图标），再 Cmd+Q。若 Dock 仍显示旧图：从 Dock 移除图标，从「应用程序」重新拖入，`killall Dock`。

### 6.2 关键点（为何曾出现「Launchpad 圆、Dock 方」）

1. **`icon.icns` 单独不够**：Launchpad/访达会对 bundle 图标套系统圆角；**未运行**时 Dock 在 macOS 13 上对扁平 `icns` 往往仍显示方形容器，透明角还可能变黑底。
2. **运行中 Dock**：Tauri release 默认不设置 Dock；`setApplicationIconImage` **不会**自动套圆角，需使用带 **透明 squircle 外轮廓** 的 PNG（`dock-icon.png`）。
3. **退出后 Dock**：读的是 `.app` 包上的图标；除 `icon.icns` 外，release 启动时调用 `NSWorkspace.setIcon` 把同一张 `dock-icon.png` 写到当前运行的 `.app` 路径（需对安装目录有写权限）。
4. **源图格式**：扩展名 `.png` 但内容为 JPEG 会导致 `tauri icon` 失败；用 `sips -s format png` 转为真 PNG。
5. **`tauri icon` 路径**：在 `apps/desktop` 下执行 `pnpm tauri icon src-tauri/icons/dock-icon.png`（不是无 `src-tauri/` 前缀的 `logo.png`）。
6. **用户数据**：最近文件等在 `~/Library/Application Support/app.yworld.desktop/`，**不会**打进 DMG，勿将此类目录提交 Git。

`pnpm dev` 与正式包共用 `identifier`，故本机最近列表一致；与其他用户无关。

## 7. 待你准备的清单

- [ ] Apple Developer 账号
- [ ] Developer ID Application 证书
- [ ] 公证用 API Key 或 App-specific password
- [ ] CI Secret 名称与保管人
- [ ] Microsoft Word for Mac（DOCX 回归，见 [DOCX_REGRESSION.md](./DOCX_REGRESSION.md)）