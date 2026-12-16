import SwiftUI
import WebKit

/// Офлайн-плеер: игра открывается из локальной папки, кнопка «выход» в игре
/// вызывает window.YardamHost.postMessage('exit').
struct GamePlayerView: UIViewRepresentable {
    let url: URL
    let directory: URL
    let onExit: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onExit: onExit) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let bridge = """
        window.YardamHost = { postMessage: function (m) { window.webkit.messageHandlers.YardamHost.postMessage(String(m)); } };
        """
        config.userContentController.addUserScript(
            WKUserScript(source: bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(WeakHandler(context.coordinator), name: "YardamHost")

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.loadFileURL(url, allowingReadAccessTo: directory)
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "YardamHost")
        webView.stopLoading()
    }

    final class Coordinator: NSObject, WKScriptMessageHandler {
        let onExit: () -> Void
        init(onExit: @escaping () -> Void) { self.onExit = onExit }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            if (message.body as? String) == "exit" {
                DispatchQueue.main.async { self.onExit() }
            }
        }
    }

    /// Не даёт WKUserContentController удерживать координатор.
    private final class WeakHandler: NSObject, WKScriptMessageHandler {
        weak var target: WKScriptMessageHandler?
        init(_ target: WKScriptMessageHandler) { self.target = target }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            target?.userContentController(controller, didReceive: message)
        }
    }
}
