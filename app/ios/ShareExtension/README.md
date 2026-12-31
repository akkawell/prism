# iOS 原生 SwiftUI Share Extension 挂载说明

为了避开 iOS Share Extension ~120MB 内存上限（不在子进程冷启动 Flutter 引擎），本目录提供了一个轻量的原生 **SwiftUI 分享半屏卡片**，通过 App Groups (`group.fun.photon.prism`) 与主 App 共享登录凭证及离线队列。

## 在 Xcode 中完成一次性挂载（约 1 分钟）

1. 用 Xcode 打开 `app/ios/Runner.xcworkspace`。
2. `File -> New -> Target... -> iOS -> Share Extension`，命名为 `ShareExtension`，语言选 Swift。
3. 删除自动生成的 `MainInterface.storyboard` 与默认 `ShareViewController.swift`，将本目录下的：
   - `ShareViewController.swift`
   - `Info.plist`
   - `ShareExtension.entitlements`
   拖入 `ShareExtension` Target。
4. 在 `Runner` 与 `ShareExtension` 两个 Target 的 **Signing & Capabilities** 中：
   - 添加 **App Groups**，勾选 `group.fun.photon.prism`。
   - 在 `Runner` Target 添加 **Sign in with Apple** Capability。
5. 重新编译运行到 iPhone，在 Safari / 微信 / 小红书 / X 点系统「分享」即可看到 **「收藏到 Prism」**。
