import AppKit
import FoundationModels
import SwiftUI

/// Only the unsent text and the original field checks. No session audio or history reference.
final class DictationDraft: ObservableObject {
    enum State: Equatable {
        case paused, ready, checking(UUID), retry
    }

    let origin: DictationSample
    let released: DictationSample
    let target: DictationSample
    @Published var text: String
    @Published var state: State = .paused
    var paste: () -> Void = {}
    var delete: () -> Void = {}

    var canPaste: Bool { !text.isEmpty && (state == .ready || state == .retry) }
    var checking: Bool {
        if case .checking = state { return true }
        return false
    }

    init(text: String, origin: DictationSample, released: DictationSample, target: DictationSample) {
        self.text = text
        (self.origin, self.released, self.target) = (origin, released, target)
    }

    func clear() {
        state = .paused
        text = ""
        paste = {}
        delete = {}
    }
}

/// A click in the editor can give it keyboard focus. Merely showing it does not.
private final class DraftPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var undoManager: UndoManager? { nil }
}

/// The editor needs keyboard focus when clicked. Paste needs it to stay in the destination.
private struct DraftPasteButton: NSViewRepresentable {
    let enabled: Bool
    let paste: () -> Void

    final class Control: NSButton {
        var pasteDraft: () -> Void = {}
        override var needsPanelToBecomeKey: Bool { false }
        override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
        @objc func performPaste() { pasteDraft() }
    }

    func makeNSView(context: Context) -> Control {
        let button = Control(title: "Paste", target: nil, action: #selector(Control.performPaste))
        button.target = button
        return button
    }

    func updateNSView(_ button: Control, context: Context) {
        button.isEnabled = enabled
        button.pasteDraft = paste
    }
}

@available(macOS 15, *)
private struct DraftEditor: View {
    @ObservedObject var draft: DictationDraft

    private var hint: String {
        switch draft.state {
        case .paused: return "Resume capture to paste into the original field."
        case .ready: return "Select the original field, then click Paste."
        case .checking: return "Checking the original field…"
        case .retry: return "Couldn’t paste. Select the original field and try again."
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Dictation draft").font(.headline)
            TextEditor(text: $draft.text)
                .accessibilityLabel("Dictation draft")
                .autocorrectionDisabled()
                .writingToolsBehavior(.disabled)
                .font(.body)
                .frame(height: 70)
                .disabled(draft.checking)
            Text(hint).font(.callout).foregroundStyle(.secondary).lineLimit(2, reservesSpace: true)
            HStack {
                Button("Delete", role: .destructive, action: draft.delete)
                Spacer()
                DraftPasteButton(enabled: draft.canPaste, paste: draft.paste).fixedSize()
            }
        }
        .padding(14)
        .frame(width: 400)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
    }
}

/// The small panel at the bottom of the screen while dictating (R2b). It never takes focus, so
/// typing goes where it was going.
final class DictationPanel: DictationShowing {
    final class Model: ObservableObject {
        enum State: Equatable {
            case listening(Float)
            case working
            /// Not typed (the focus moved): the words, to copy if the person chooses.
            case held(String)
            /// Something to say, with nothing held.
            case said(String)
        }
        @Published var state = State.working
    }

    private let model = Model()
    private lazy var panel: NSPanel = {
        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 360, height: 64), styleMask: [.nonactivatingPanel, .borderless],
                            backing: .buffered, defer: true)
        panel.isFloatingPanel = true
        panel.level = .statusBar
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.backgroundColor = .clear
        panel.isOpaque = false
        panel.hasShadow = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        panel.contentView = NSHostingView(rootView: DictationPanelView(model: model, close: { [weak self] in self?.hide() }))
        return panel
    }()
    private var hideLater: DispatchWorkItem?
    private var editor: DraftPanel?
    var editingDraft: Bool { editor?.isKeyWindow == true }

    func edit(_ draft: DictationDraft?) {
        editor?.orderOut(nil)
        editor?.contentView = nil
        editor = nil
        guard #available(macOS 15, *), let draft else { return }
        let view = NSHostingView(rootView: DraftEditor(draft: draft))
        let size = view.fittingSize
        let panel = DraftPanel(contentRect: NSRect(origin: .zero, size: size), styleMask: [.nonactivatingPanel, .borderless],
                               backing: .buffered, defer: true)
        panel.level = .floating
        panel.isRestorable = false
        panel.isMovableByWindowBackground = true
        panel.collectionBehavior = [.fullScreenAuxiliary]
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.contentView = view
        if let screen = NSScreen.main?.visibleFrame {
            panel.setFrameOrigin(NSPoint(x: screen.midX - size.width / 2, y: screen.midY - size.height / 2))
        }
        editor = panel
        panel.orderFrontRegardless()
    }

    func listening(_ level: Float) { show(.listening(level)) }
    func working() { show(.working) }
    func hold(_ text: String) { show(.held(text)) }

    /// Said, then gone after a few seconds.
    func say(_ message: String) {
        show(.said(message))
        let later = DispatchWorkItem { [weak self] in self?.hide() }
        hideLater = later
        DispatchQueue.main.asyncAfter(deadline: .now() + 4, execute: later)
    }

    func hide() {
        hideLater?.cancel()
        panel.orderOut(nil)
        // Nothing said is kept on the panel once it's gone.
        model.state = .working
    }

    private func show(_ state: Model.State) {
        hideLater?.cancel()
        model.state = state
        let size = panel.contentView?.fittingSize ?? NSSize(width: 360, height: 64)
        if let screen = NSScreen.main?.visibleFrame {
            panel.setFrame(NSRect(x: screen.midX - size.width / 2, y: screen.minY + 80, width: size.width, height: size.height), display: true)
        }
        panel.orderFrontRegardless()
    }
}

struct DictationPanelView: View {
    @ObservedObject var model: DictationPanel.Model
    let close: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            switch model.state {
            case .listening(let level):
                Image(systemName: "mic.fill").foregroundStyle(.red)
                Capsule().fill(.secondary.opacity(0.25)).frame(width: 160, height: 6)
                    .overlay(alignment: .leading) { Capsule().fill(.primary).frame(width: 160 * CGFloat(max(0.03, level)), height: 6) }
                Text("Release to type").font(.callout).foregroundStyle(.secondary)
            case .working:
                ProgressView().controlSize(.small)
                Text("Typing…").font(.callout)
            case .held(let text):
                VStack(alignment: .leading, spacing: 6) {
                    Text("The window changed, so this wasn't typed:").font(.caption).foregroundStyle(.secondary)
                    Text(text).lineLimit(4).textSelection(.enabled)
                    HStack {
                        Button("Copy") {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(text, forType: .string)
                            close()
                        }
                        Button("Close", action: close)
                    }
                }
            case .said(let message):
                Text(message).font(.callout)
                Button("Close", action: close)
            }
        }
        .padding(14)
        .frame(minWidth: 320, maxWidth: 480, alignment: .leading)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
    }
}

/// "Tidy what I say" (R2b): the on-device model proposes a tidier text, briefly; the proposal is
/// taken only if DictationText.tidyKeepsMeaning says it changes nothing but by deletion. Unavailable
/// (no Apple Intelligence), or too slow, it's skipped.
@available(macOS 26, *)
enum Tidier {
    /// How long typing waits for a proposal (release-to-text has a 1 s budget in all).
    static let budget: TimeInterval = 0.6

    static let instructions = """
        You tidy dictated text. Remove filler words (um, uh, er, erm, ah) and false starts (a word or phrase said twice in a row), \
        and fix punctuation and capital letters. Change nothing else: never add, remove, replace or reorder any other word. \
        Reply with the tidied text only.
        """

    static var available: Bool {
        if case .available = SystemLanguageModel.default.availability { return true }
        return false
    }

    static func propose(_ text: String) async -> String? {
        guard available else { return nil }
        return await withTaskGroup(of: String?.self) { group in
            group.addTask { try? await LanguageModelSession(instructions: instructions).respond(to: text).content }
            group.addTask {
                try? await Task.sleep(nanoseconds: UInt64(budget * 1_000_000_000))
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }
}
