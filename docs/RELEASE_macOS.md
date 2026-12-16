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

**访达文件关联：** macOS 记住的是磁盘上的 `.app` 副本。开发时用 `pnpm tauri dev` 总是最新前端；桌面右键「打开方式 → Yworld」走已安装的 bundle。UI、引擎或图标有变更时，退出旧版，在访达中将新包拖入「应用程序」并选择「替换」，避免合并时保留旧自定义图标。如需刷新文件关联，可运行以下命令。

```bash
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f -R -trusted /Applications/Yworld.app
```

Release 包设置「关于」会显示版本号与 git 构建号，便于确认是否已替换旧 bundle。

## 6. 应用图标（macOS Dock）

### 6.1 生成与检查

仓库内的 macOS 图标可以直接打包。更换主图时，提供真正的正方形 PNG 文件 `apps/desktop/src-tauri/logo-fullbleed-square.png`，建议 1024×1024。用 macOS 命令行工具、Python 3（Pillow、NumPy）和项目的 Tauri CLI 执行以下步骤。

```bash
cd apps/desktop
./src-tauri/scripts/refresh-mac-icons.sh
python3 src-tauri/scripts/check-mac-icons.py
pnpm tauri build --bundles app
```

- 脚本先生成透明圆角轮廓，再将主体居中排在 1024×1024 画布内，宽高各 824 像素，四周各留 100 像素。尺寸依据 macOS 15 的「终端」图标。勿对已留白的图标重复缩放。
- 生成器使用临时目录。通过检查后仅更新 `icons/dock-icon.png` 和 `icons/icon.icns`，其他平台的图标不受影响。单独运行检查脚本可验证 PNG、全部 10 种 ICNS 表示的可见边界与圆角，以及最大尺寸的一致性。
- 验证打包结果时，在 `apps/desktop` 下运行 `python3 src-tauri/scripts/check-mac-icons.py src-tauri/icons/dock-icon.png ../../target/release/bundle/macos/Yworld.app/Contents/Resources/icon.icns`。自定义 Cargo 输出目录时相应替换路径。

### 6.2 运行、退出与升级

运行时由 `macos_dock_icon.rs` 设置透明 PNG。release 进程的 Ready 和 Resumed 共用一次初始化。开发模式不运行此逻辑。退出后，系统从应用包读取图标，macOS 14 及以上直接使用打包资源，启动时不写入应用包。

2026-12-09 在 Ventura 13 验收时，退出后固定在 Dock 的图标曾显示方角。只在 macOS 13 保留一次兼容处理。识别到可写的标准应用包、无 `Contents/_CodeSignature` 且无 Finder 自定义图标文件（`Icon` 后接回车符）时，才尝试用 NSWorkspace 写入。已有自定义图标、只读包、签名包或无法确认路径的情况均跳过。失败不会在本进程恢复时重试。

**从旧版升级时请完整替换应用包。** 将新版目录合并拷入旧包可能保留早期版本写入的 Finder 自定义图标，导致退出后仍然显示旧大小。程序会保留已有自定义图标。最近文件和偏好保存在用户的 Application Support 目录中，独立于应用包。

验收时对比「终端」等相邻应用，检查首次打开、切回、退出固定和重新打开的轮廓、留白与大小。Launchpad 外观不能代替退出固定状态。另检查只读及签名副本启动前后的包内容和签名。Ventura 13 的兼容路径须在该版本单独复验。

## 7. 待你准备的清单

- [ ] Apple Developer 账号
- [ ] Developer ID Application 证书
- [ ] 公证用 API Key 或 App-specific password
- [ ] CI Secret 名称与保管人
- [ ] Microsoft Word for Mac（DOCX 回归，见 [DOCX_REGRESSION.md](./DOCX_REGRESSION.md)）