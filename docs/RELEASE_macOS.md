# macOS 发布、安装与签名

**当前状态**　用户已通过 GitHub Releases 发布过两版 Beta。当前本地版本为 `0.2.3-beta`，应用标识 `app.yworld.desktop`，最低系统版本为 macOS 15.0。Developer ID 签名和公证暂缓。本地构建使用临时签名做完整性校验，未创建新的 GitHub Release。

### 本地安装与回退

- Apple Silicon 安装包名为 `Yworld-0.2.3-beta-macOS15-arm64.dmg`。退出旧版，在访达中完整替换应用包，避免旧版自定义图标残留。使用本地备份返回旧版时也应完整替换。应用备份仅包含程序，不含用户文档和应用数据。
- 版本发布前应同步 `apps/desktop/package.json` 与 `apps/desktop/src-tauri/tauri.conf.json` 中的版本。后者的 `bundle.macOS.minimumSystemVersion` 设为 `15.0`。对最终应用包同时核对 Info.plist 的 `LSMinimumSystemVersion` 和主程序的 `LC_BUILD_VERSION`。
- 当前实测系统为 Apple Silicon 上的 macOS 15.8.4。尚未在 15.0、Intel Mac、Windows 或全新用户环境完成本轮验证。

## 预览模式第一期验收（2026-12-16）

用户已验收 `0.2.3-beta` 的 macOS 功能。最终本机应用是 Apple Silicon release 构建，应用包和主程序的最低系统版本均为 15.0。已备份旧包、完整替换、核验临时签名与文件关联。先前制作的同版本 DMG 早于大纲、默认应用和 Dock 菜单的最后改动。对外分发前须从拟发布的提交重建镜像，并核对版本、构建号和校验值。

| 项目 | 验收结果与复验方法 |
| --- | --- |
| 默认应用 | 从空白编辑器、Markdown 和 PDF 三个入口首次启动，均先询问系统关联。跳过后再进入主窗口或按格式询问打开方式。重启不重复询问系统关联。通用设置可分开查看和设置。 |
| 测试隔离 | 测试包使用独立标识，不声明文件类型。确认两个复选框默认未选，测试包禁用「设为默认」。真实更改系统关联的同意与拒绝流程只做了模拟验证，正式包仍需在隔离系统账户实测。 |
| 文档与窗口 | 大纲按标题层级折叠，点击标题跳转，窄窗口下跳转后收起。Dock「打开…」在没有文档窗口时独立居中。取消或打开文件再关闭预览后，单击图标均恢复编辑器。 |
| 最近文稿 | 系统负责显示，运行中的自定义菜单补充当前文件和操作。独立包导入 12 条合成记录，显示 10 条，重启后仍可点击标题进入预览。正式安装后首次启动期间一次采样为 0 条，正常退出后连续两次均为 10 条。未记录用户文件名。 |
| 构建 | 预览静态入口 4 个 JS 文件，共 219,182 B，gzip 69,840 B。原始与压缩上限分别为 220,000 B、70,000 B。预览和 PDF 阅读器依赖隔离检查均通过。 |

**已知限制**　PDF 预览依赖文档已有的表单外观。外观缺失或过期时可能漏显或显示旧值。密码保护的 PDF 暂不支持交接到批注。签名提示不验证有效性。Windows、Intel Mac、macOS 15.0 实机和全新用户环境均未完成本轮验收。

## 预览模式发布前核验（独立 RC）

2026-12-16，用户已确认预览模式日常试用通过。以下记录来自 `ac98fc2` 的隔离测试，早于本地版本及最低系统版本调整。

本次在 Apple M1、macOS 15.8.4 arm64 上使用生产前端和 release 构建。临时包沿用 `0.2.2-beta` 与项目文件类型声明，名称为 `Yworld RC`，标识为 `app.yworld.rc.ac98fc2`，偏好与正式版隔离。测试中没有替换正式应用或设置系统默认应用。

| 检查 | 结果 |
| --- | --- |
| 构建和安装 | Tauri 生成应用包，临时副本用本地临时签名，使用 hdiutil 单独制作内测 DMG。校验镜像、只读挂载、复制和卸载成功。安装副本的程序、plist、图标和签名资源哈希一致，严格签名校验通过。 |
| 文件关联 | 在系统「打开方式」中核对 `.md`、`.markdown`、`.docx`、`.pdf` 均能选择这个安装副本。实际在访达为 PDF 选择 Yworld RC，已运行的进程收到文件并在新窗口完成渲染。临时注册已注销，四类文件的默认应用保持不变。 |
| 首次询问与重启 | 同时打开两个 Markdown 文件只显示一条询问。选择「稍后再说」后继续预览。PDF 选择「直接批注」后完成交接。重启后两种偏好分别生效，不再询问。 |
| 多文件与交接 | 三份不同文档创建三个预览窗口。重复打开聚焦已有预览或编辑标签。Markdown 交接到已有主窗口后关闭对应预览。DOCX 走主窗口，未在本轮复验内容保真度。 |
| 关闭与激活 | 关闭一个窗口后另一个继续使用。关掉最后一个窗口后原进程驻留。无文件重新激活时创建主窗口，再关掉主窗口并打开 PDF 时只创建预览。 |
| 错误处理 | 损坏 PDF 重试仍显示错误，之后可打开正常 PDF。指定的外部应用失效时回退到预览。六份合成样本及安装包哈希保持不变。 |
| 入口隔离 | 两份依赖图和分块检查通过。预览静态入口 4 个 JS 文件，共 218,555 B，gzip 69,668 B。详见[原生性能对照](./PREVIEW_RELEASE_BASELINE.md)。 |

**复验注意事项**　此次直接注册 `/tmp` 下的副本时，系统没有列出候选项。同一份包移至项目构建目录下的临时安装位置后正常。复验时应比对系统列出的实际路径，仅注销本轮副本。用 `open -a` 指定应用可验证分流，无法单独证明访达候选项正确。

此前独立 RC 沿用默认打包配置，应用包标记 10.13，arm64 主程序标记 11.0。自 `0.2.3-beta` 起统一为 15.0。

## 1. Apple Developer Program（暂缓）

1. 注册 [Apple Developer Program](https://developer.apple.com/programs/)（约 $99/年）。
2. 在 **Certificates, Identifiers & Profiles** 创建 **Developer ID Application** 证书并安装到 Keychain。
3. 确认 Bundle ID：`app.yworld.desktop`（与 [`tauri.conf.json`](../apps/desktop/src-tauri/tauri.conf.json) 一致）。

## 2. Developer ID 签名（暂缓）

本机构建时设置环境变量（示例）：

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)"
pnpm --filter @yworld/desktop build
```

CI 中应将证书与私钥存入受保护 Secret，勿提交仓库。

## 3. 公证（暂缓）

1. 在 Apple ID 账户创建 **App-specific password** 或使用 App Store Connect API Key。
2. 对 `.app` 或 `.dmg` 使用 `notarytool submit`，成功后 `stapler staple`。

Tauri 文档：[macOS Code Signing](https://v2.tauri.app/distribute/sign/macos/)。

## 4. 自动更新（Tauri Updater）

- 产品要求更新包签名；在证书就绪前 **不启用** 对外自动更新。
- 预留配置项（接入 `tauri-plugin-updater` 时）：
  - `TAURI_UPDATER_PUBKEY` — 构建时生成的公钥
  - `TAURI_UPDATER_ENDPOINT` — 指向 GitHub Releases `latest.json` 或自建服务
- 私钥仅存放在 CI Secret，勿进入 Git。

## 5. 正式构建与分发

1. 在**仓库根目录**执行 `pnpm --filter @yworld/desktop build`，产出：
   - `target/release/bundle/macos/Yworld.app`
   - `target/release/bundle/dmg/` 下 DMG  
   （Cargo workspace 的 `target/` 在根目录，不在 `apps/desktop/src-tauri/target/`。）
2. 核对版本号、正式标识、架构、系统要求及文件关联。记录 DMG 的 SHA-256 和实际签名、公证状态。暂缓期间在发布说明中明确说明未使用 Developer ID、未经公证。
3. 在干净的 macOS 用户环境或独立测试机上安装正式候选包。用合成文档验证访达「打开方式」、设为默认后的双击、重启、升级替换及卸载。仅在隔离环境中变更默认关联。检查首次启动、系统安全提示及自动更新（若启用）。记录实际系统版本与架构。
4. 复核同版本源代码、许可证、第三方声明、安全报告渠道和已知限制。更新 [M2 发布项](./M2_SIGNOFF.md)，取得发布授权后再上传正式产物。

若 DMG 打包遇到 `Resource busy`，先关闭正在访问本次镜像的窗口，使用 `hdiutil info` 核实设备和挂载点，仅卸载本次打包创建的镜像再重试。可先用 `pnpm tauri build --bundles app` 单独验证应用包。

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

2026-12-09 在 Ventura 13 验收时，退出后固定在 Dock 的图标曾显示方角。自最低系统版本改为 15.0 起，受支持系统均不会执行下述 Ventura 兼容分支。旧版仅在 macOS 13 保留一次兼容处理。识别到可写的标准应用包、无 `Contents/_CodeSignature` 且无 Finder 自定义图标文件（`Icon` 后接回车符）时，才尝试用 NSWorkspace 写入。已有自定义图标、只读包、签名包或无法确认路径的情况均跳过。失败不会在本进程恢复时重试。

**从旧版升级时请完整替换应用包。** 将新版目录合并拷入旧包可能保留早期版本写入的 Finder 自定义图标，导致退出后仍然显示旧大小。程序会保留已有自定义图标。最近文件和偏好保存在用户的 Application Support 目录中，独立于应用包。

验收时对比「终端」等相邻应用，检查首次打开、切回、退出固定和重新打开的轮廓、留白与大小。Launchpad 外观不能代替退出固定状态。另检查只读及签名副本启动前后的包内容和签名。如果未来重新支持 Ventura 13，需要在该版本单独复验兼容路径。

## 7. 后续核对事项

Developer ID 和公证相关事项按当前决定暂缓。

- [ ] Apple Developer 账号
- [ ] Developer ID Application 证书
- [ ] 公证用 API Key 或 App-specific password
- [ ] CI Secret 名称与保管人
- [x] 核对最低系统版本 15.0 与应用包、主程序的构建标记
- [ ] 在 macOS 15.0 实机验证最低版本兼容性
- [ ] 正式候选包的签名、公证和独立环境安装结果
- [ ] 同版本源代码、第三方许可声明及安全报告渠道
- [ ] Microsoft Word for Mac（DOCX 回归，见 [DOCX_REGRESSION.md](./DOCX_REGRESSION.md)）
