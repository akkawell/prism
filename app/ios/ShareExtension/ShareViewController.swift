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
  @State private var statusMessage: String?

  let onClose: () -> Void

  var body: some View {
    NavigationView {
      Form {
        Section(header: Text("链接 / 分享内容")) {
          TextEditor(text: $sharedText)
            .frame(minHeight: 72)
        }
        Section(header: Text("可选整理")) {
          TextField("标签（空格或逗号分隔）", text: $tagsText)
          TextField("个人备注", text: $noteText)
        }
        if let status = statusMessage {
          Section {
            Text(status)
              .font(.footnote)
              .foregroundColor(.green)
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
          Button(isSaving ? "保存中..." : "收藏") {
            saveBookmark()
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
    let serverUrl = (defaults?.string(forKey: "serverUrl") ?? "").trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    let accessToken = defaults?.string(forKey: "accessToken") ?? ""

    guard !serverUrl.isEmpty,
          !accessToken.isEmpty,
          let endpoint = URL(string: "\(serverUrl)/api/bookmarks/quick") else {
      appendToOfflineInbox(input: sharedText, note: noteText, tags: tags)
      statusMessage = "已暂存本地队列，打开 App 后自动同步"
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.6, execute: onClose)
      return
    }

    var req = URLRequest(url: endpoint)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")
    req.timeoutInterval = 8

    let payload: [String: Any] = [
      "input": sharedText,
      "note": noteText,
      "tags": tags,
    ]
    req.httpBody = try? JSONSerialization.data(withJSONObject: payload)

    URLSession.shared.dataTask(with: req) { _, response, _ in
      DispatchQueue.main.async {
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        if code >= 200 && code < 300 {
          statusMessage = "已秒存至云端"
        } else {
          appendToOfflineInbox(input: sharedText, note: noteText, tags: tags)
          statusMessage = "网络不佳，已加入本地同步队列"
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5, execute: onClose)
      }
    }.resume()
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

    for item in items {
      guard let providers = item.attachments else { continue }
      for provider in providers {
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
          provider.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { data, _ in
            DispatchQueue.main.async {
              if let url = data as? URL {
                completion(url.absoluteString)
              } else {
                completion("")
              }
            }
          }
          return
        }
        if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
          provider.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { data, _ in
            DispatchQueue.main.async {
              completion((data as? String) ?? "")
            }
          }
          return
        }
      }
    }
    completion("")
  }
}
