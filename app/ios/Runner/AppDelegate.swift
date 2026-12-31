import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let appGroupId = "group.fun.photon.prism"
  private let inboxFileName = "shared_inbox.json"

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)

    let channel = FlutterMethodChannel(
      name: "com.samwell.bookmark/share",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )

    channel.setMethodCallHandler { [weak self] call, result in
      guard let self = self else { return }
      switch call.method {
      case "getInitialSharedText":
        result(nil)

      case "consumeAppGroupInbox":
        guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: self.appGroupId) else {
          result("[]")
          return
        }
        let fileUrl = container.appendingPathComponent(self.inboxFileName)
        guard let data = try? Data(contentsOf: fileUrl),
              let content = String(data: data, encoding: .utf8) else {
          result("[]")
          return
        }
        try? "[]".write(to: fileUrl, atomically: true, encoding: .utf8)
        result(content)

      case "syncAuthToAppGroup":
        guard let args = call.arguments as? [String: Any],
              let defaults = UserDefaults(suiteName: self.appGroupId) else {
          result(nil)
          return
        }
        defaults.set(args["serverUrl"] as? String ?? "", forKey: "serverUrl")
        defaults.set(args["accessToken"] as? String ?? "", forKey: "accessToken")
        defaults.set(args["refreshToken"] as? String ?? "", forKey: "refreshToken")
        defaults.synchronize()
        result(nil)

      default:
        result(FlutterMethodNotImplemented)
      }
    }
  }
}
