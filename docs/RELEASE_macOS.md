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

1. `pnpm --filter @yworld/desktop build` 产出 `src-tauri/target/release/bundle/dmg/`。
2. 上传 DMG 到 GitHub Releases，在 Release Notes 标明 **未签名 / 需右键打开**。
3. 签名完成后更新 `M2_SIGNOFF.md` 发布项并复测「安装 → 打开 → 自动更新（若启用）」。

## 6. 待你准备的清单

- [ ] Apple Developer 账号
- [ ] Developer ID Application 证书
- [ ] 公证用 API Key 或 App-specific password
- [ ] CI Secret 名称与保管人
- [ ] Microsoft Word for Mac（DOCX 回归，见 [DOCX_REGRESSION.md](./DOCX_REGRESSION.md)）