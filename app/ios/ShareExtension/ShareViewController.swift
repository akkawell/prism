import SwiftUI
import UIKit
import UniformTypeIdentifiers

private let appGroupId = "group.fun.photon.prism"
private let inboxFileName = "shared_inbox.json"

struct SharedBookmarkSheet: View {
  @State var sharedText: String
  @State private var tagsText = ""
  @State private var noteText = ""
  @State private var isSaving = false
  @State private var saved = false
  @State private var statusMessage: String?

  let onClose: () -> Void

  var body: some View {
    NavigationView {
      Form {
        Section(header: Text("链接 / 分享内容")) {
          TextEditor(text: $sharedText)
            .frame(minHeight: 72)
        }
        Section(header: Text("可选整理（留空由 AI 自动归类）")) {
          TextField("标签（空格或逗号分隔）", text: $tagsText)
            .autocapitalization(.none)
          TextField("个人备注", text: $noteText)
        }
        if let status = statusMessage {
          Section {
            HStack(spacing: 8) {
              Image(systemName: saved ? "checkmark.circle.fill" : "clock.fill")
                .foregroundColor(saved ? .green : .indigo)
              Text(status)
                .font(.footnote)
                .foregroundColor(saved ? .green : .secondary)
            }
          }
        }
      }
      .navigationTitle("收藏到 Prism")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("取消", action: onClose)
        }
        ToolbarItem(placement: .confirmationAction) {
          Button {
            saveBookmark()
          } label: {
            Text(isSaving ? "保存中..." : "收藏").fontWeight(.semibold)
          }
          .disabled(isSaving || sharedText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
      }
    }
  }

  private func saveBookmark() {
    isSaving = true
    let tags = tagsText
      .split { $0 == "," || $0 == "，" || $0.isWhitespace }
      .map(String.init)

    let defaults = UserDefaults(suiteName: appGroupId)
    let serverUrl = (defaults?.string(forKey: "serverUrl") ?? "")
      .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    let accessToken = defaults?.string(forKey: "accessToken") ?? ""
    let refreshToken = defaults?.string(forKey: "refreshToken") ?? ""

    guard !serverUrl.isEmpty, (!accessToken.isEmpty || !refreshToken.isEmpty) else {
      appendToOfflineInbox(input: sharedText, note: noteText, tags: tags)
      finish(message: "已暂存本地，打开 Prism 后自动同步", ok: false)
      return
    }

    postQuickSave(
      serverUrl: serverUrl,
      accessToken: accessToken,
      refreshToken: refreshToken,
      tags: tags,
      allowRefresh: true
    )
  }

  private func postQuickSave(
    serverUrl: String,
    accessToken: String,
    refreshToken: String,
    tags: [String],
    allowRefresh: Bool
  ) {
    guard let endpoint = URL(string: "\(serverUrl)/api/bookmarks/quick") else {
      appendToOfflineInbox(input: sharedText, note: noteText, tags: tags)
      finish(message: "已暂存本地同步队列", ok: false)
      return
    }

    var req = URLRequest(url: endpoint)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    if !accessToken.isEmpty {
      req.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")
    }
    req.timeoutInterval = 8

    let payload: [String: Any] = [
      "input": sharedText,
      "note": noteText,
      "tags": tags,
    ]
    req.httpBody = try? JSONSerialization.data(withJSONObject: payload)

    URLSession.shared.dataTask(with: req) { _, response, _ in
      let code = (response as? HTTPURLResponse)?.statusCode ?? 0
      if code >= 200 && code < 300 {
        DispatchQueue.main.async {
          self.finish(message: "已收藏，AI 正在自动归类", ok: true)
        }
        return
      }
      if code == 401 && allowRefresh && !refreshToken.isEmpty {
        self.refreshTokens(serverUrl: serverUrl, refreshToken: refreshToken) { newAccess, newRefresh in
          if let newAccess = newAccess {
            self.postQuickSave(
              serverUrl: serverUrl,
              accessToken: newAccess,
              refreshToken: newRefresh ?? refreshToken,
              tags: tags,
              allowRefresh: false
            )
          } else {
            DispatchQueue.main.async {
              self.appendToOfflineInbox(input: self.sharedText, note: self.noteText, tags: tags)
              self.finish(message: "登录已过期，已暂存本地", ok: false)
            }
          }
        }
        return
      }
      DispatchQueue.main.async {
        self.appendToOfflineInbox(input: self.sharedText, note: self.noteText, tags: tags)
        self.finish(message: "网络不佳，已加入本地同步队列", ok: false)
      }
    }.resume()
  }

  private func refreshTokens(
    serverUrl: String,
    refreshToken: String,
    completion: @escaping (String?, String?) -> Void
  ) {
    guard let url = URL(string: "\(serverUrl)/api/auth/refresh") else {
      completion(nil, nil)
      return
    }
    var req = URLRequest(url: url)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.timeoutInterval = 6
    req.httpBody = try? JSONSerialization.data(withJSONObject: ["refreshToken": refreshToken])

    URLSession.shared.dataTask(with: req) { data, response, _ in
      guard let code = (response as? HTTPURLResponse)?.statusCode,
            code >= 200 && code < 300,
            let data = data,
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let newAccess = json["accessToken"] as? String else {
        completion(nil, nil)
        return
      }
      let newRefresh = json["refreshToken"] as? String
      if let defaults = UserDefaults(suiteName: appGroupId) {
        defaults.set(newAccess, forKey: "accessToken")
        if let newRefresh = newRefresh {
          defaults.set(newRefresh, forKey: "refreshToken")
        }
        defaults.synchronize()
      }
      completion(newAccess, newRefresh)
    }.resume()
  }

  private func finish(message: String, ok: Bool) {
    saved = ok
    statusMessage = message
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.55, execute: onClose)
  }

  private func appendToOfflineInbox(input: String, note: String, tags: [String]) {
    guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroupId) else {
      return
    }
    let fileUrl = container.appendingPathComponent(inboxFileName)
    var items: [[String: Any]] = []
    if let data = try? Data(contentsOf: fileUrl),
       let existing = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
      items = existing
    }
    items.append([
      "input": input,
      "note": note,
      "tags": tags,
    ])
    if let out = try? JSONSerialization.data(withJSONObject: items) {
      try? out.write(to: fileUrl, options: .atomic)
    }
  }
}

@objc(ShareViewController)
final class ShareViewController: UIViewController {
  override func viewDidLoad() {
    super.viewDidLoad()
    extractIncomingText { [weak self] text in
      guard let self = self else { return }
      let sheet = SharedBookmarkSheet(sharedText: text) { [weak self] in
        self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
      }
      let host = UIHostingController(rootView: sheet)
      self.addChild(host)
      host.view.frame = self.view.bounds
      host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      self.view.addSubview(host.view)
      host.didMove(toParent: self)
    }
  }

  private func extractIncomingText(completion: @escaping (String) -> Void) {
    guard let items = extensionContext?.inputItems as? [NSExtensionItem] else {
      completion("")
      return
    }

    var fallbackText = ""
    let group = DispatchGroup()
    var foundUrl: String?

    for item in items {
      guard let providers = item.attachments else { continue }
      for provider in providers {
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
          group.enter()
          provider.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { data, _ in
            defer { group.leave() }
            if let url = data as? URL {
              foundUrl = url.absoluteString
            } else if let str = data as? String, !str.isEmpty {
              foundUrl = str
            }
          }
        } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
          group.enter()
          provider.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { data, _ in
            defer { group.leave() }
            if let str = data as? String, fallbackText.isEmpty {
              fallbackText = str
            }
          }
        }
      }
    }

    group.notify(queue: .main) {
      completion(foundUrl ?? fallbackText)
    }
  }
}
