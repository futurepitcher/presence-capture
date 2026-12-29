import Foundation

/// The clipboard, as the paster needs it: NSPasteboard in the app, a fake in tests.
public protocol Clipboard: AnyObject {
    /// Goes up with every write, by anyone.
    var changeCount: Int { get }
    /// Every item, every type, as it is now; nil when any type it offers can't be read, so it
    /// couldn't be put back whole.
    func snapshot() -> [[String: Data]]?
    /// Puts items back as they were.
    func restore(_ items: [[String: Data]])
    /// Replaces what's there with `text`. A failed write can still own a cleared clipboard.
    func write(_ text: String) -> (success: Bool, ownedChangeCount: Int?)
}

/// Typing text in by pasting, without losing the person's clipboard (R2b). One paste at a time: the
/// clipboard is saved, the text written and pasted, and `restoreAfter` later the saved items go back,
/// but only if the clipboard still holds the dictation's own write. If anything else copied
/// meanwhile, it's left as it is. A second paste waits until the first has restored (or left) the
/// clipboard, so what it saves is always the person's own, never a dictation's.
///
/// Used from one thread (the app's main thread); `schedule` runs its work later on that thread.
public final class ClipboardPaster {
    public static let restoreAfter: TimeInterval = 0.75

    private let pasteboard: Clipboard
    private let paste: () -> Bool
    private let schedule: (TimeInterval, @escaping () -> Void) -> Void
    private struct Request {
        let generation = UUID()
        let id: UUID?
        let text: String
        let check: (@escaping (Bool) -> Void) -> Void
        let done: (Bool?) -> Void
    }
    private var queue: [Request] = []
    private var checking: Request?
    /// The restore waiting for its time, to run at once when asked (quitting).
    private var restoreNow: (() -> Void)?
    /// Quitting: nothing more is pasted, whatever a check still to answer says.
    private var stopped = false
    private var busy = false
    private var waiting = false
    /// While this says yes, pastes wait their turn: saving the clipboard can wait on the app that
    /// copied, and holds this thread, which a dictation being heard needs for its release and cancels.
    public var waitWhile: () -> Bool = { false }
    static let waitStep: TimeInterval = 0.1

    /// `paste` reports whether ⌘V was posted. `schedule` runs a closure after a delay.
    public init(pasteboard: Clipboard, paste: @escaping () -> Bool,
                schedule: @escaping (TimeInterval, @escaping () -> Void) -> Void) {
        self.pasteboard = pasteboard
        self.paste = paste
        self.schedule = schedule
    }

    /// Pastes `text` once its turn comes, if `check` still says yes then (the focus is where it was,
    /// the dictation wasn't cancelled): a paste that waited behind another is checked when it's made,
    /// not when it was asked for. The person's clipboard is saved first (reading it can wait on the app
    /// that copied), then `check` is asked, and the text is written and pasted as it answers, with
    /// nothing in between that can wait. A clipboard that can't be saved whole, or that changes from
    /// before it's saved until `check` answers, isn't touched. `check` answers through its callback,
    /// on this thread, so it can ask elsewhere (Accessibility, off the main thread) without holding
    /// this one. `done` hears nil when it wasn't made (`check` said no, or the clipboard couldn't be
    /// saved, or changed), else whether the person's clipboard was put back (false when something
    /// else copied meanwhile, and it was left as it is).
    public func paste(_ text: String, id: UUID? = nil, check: @escaping (@escaping (Bool) -> Void) -> Void = { $0(true) },
                      done: @escaping (Bool?) -> Void = { _ in }) {
        guard !stopped else { return done(nil) }
        queue.append(Request(id: id, text: text, check: check, done: done))
        next()
    }

    /// Release an unposted request (Delete), or all of them (Pause). A queued request never
    /// reaches the clipboard and a late check can no longer authorize the write. A paste already
    /// posted still owns its normal restoration window.
    public func cancelWaiting(id: UUID? = nil) {
        var dropped = queue.filter { id == nil || $0.id == id }
        queue.removeAll { id == nil || $0.id == id }
        if let active = checking, id == nil || active.id == id {
            checking = nil
            busy = false
            dropped.append(active)
        }
        for request in dropped { request.done(nil) }
        next()
    }

    /// Puts back now a clipboard waiting for its time, and drops pastes not yet made (quitting).
    public func finishNow() {
        stopped = true
        cancelWaiting()
        restoreNow?()
    }

    private func next() {
        guard !busy, !waiting, !queue.isEmpty else { return }
        if waitWhile() {
            waiting = true
            return schedule(Self.waitStep) { [self] in
                waiting = false
                next()
            }
        }
        busy = true
        let request = queue.removeFirst()
        checking = request
        let savedAt = pasteboard.changeCount
        let snapshot = pasteboard.snapshot()
        guard checking?.generation == request.generation else { return }
        guard let saved = snapshot, pasteboard.changeCount == savedAt else {
            // Not saved whole, or something copied while it was read: the clipboard isn't touched.
            checking = nil
            busy = false
            request.done(nil)
            return next()
        }
        request.check { [self, generation = request.generation] allowed in
            guard let active = checking, active.generation == generation else { return }
            checking = nil
            let done = active.done
            // Something copied while it was asked: what was saved isn't the clipboard now.
            guard allowed, !stopped, pasteboard.changeCount == savedAt else {
                busy = false
                done(nil)
                return next()
            }
            let write = pasteboard.write(active.text)
            guard write.success, let ours = write.ownedChangeCount, pasteboard.changeCount == ours, paste() else {
                if let ours = write.ownedChangeCount, pasteboard.changeCount == ours { pasteboard.restore(saved) }
                busy = false
                done(nil)
                return next()
            }
            var finished = false
            let restore = { [self] in
                guard !finished else { return }
                finished = true
                restoreNow = nil
                let restored = pasteboard.changeCount == ours
                if restored { pasteboard.restore(saved) }
                busy = false
                done(restored)
                next()
            }
            restoreNow = restore
            schedule(Self.restoreAfter, restore)
        }
    }
}

/// Where typing is going: the front app, its focused element, and whether it's a password field.
/// Compared at key-down, at release and just before typing; if it moved, nothing is typed.
public struct DictationFocus: Equatable {
    /// Whether the field is secure. Unknown (Accessibility didn't say) counts as secure: nothing is
    /// typed, kept or shown.
    public enum Security: Equatable {
        case open
        case secure
        case unknown
    }

    public let app: String
    /// The focused element, as something comparable (an AXUIElement in the app, by CFEqual); nil
    /// when it couldn't be read, or wasn't consistent with the front window while it was being read.
    public let element: AnyHashable?
    public let security: Security

    public init(app: String, element: AnyHashable?, security: Security) {
        (self.app, self.element, self.security) = (app, element, security)
    }

    /// Secure, or not known not to be.
    public var secure: Bool { security != .open }
}

/// Whether to type a dictation in, and whether to keep it (R2b).
public enum DictationOutcome {
    public enum Typing: Equatable {
        case type
        /// The front app or focused element changed: nothing is typed, and nothing is written to the
        /// clipboard. The panel keeps the text, with a Copy button.
        case focusMoved
        /// A secure field: nothing is typed, and the panel holds no text.
        case secure
    }

    /// The focus at key-down, at release, and now (just before typing): typed only if all three are
    /// the same known element, each known not to be secure. A field that couldn't be identified, or
    /// whose security couldn't be told, is never typed into: secure if any is (or might be), else
    /// moved.
    public static func typing(began: DictationFocus, released: DictationFocus, now: DictationFocus) -> Typing {
        if began.secure || released.secure || now.secure { return .secure }
        guard began.element != nil, began == released, released == now else { return .focusMoved }
        return .type
    }

    public enum Skip: String, Equatable {
        case rememberOff = "remember_off"
        case excluded
        case secure
        case cancelled
        case paused
    }

    /// Why a dictation isn't kept, or nil when it is. A dictation not typed because focus moved is
    /// still kept: it was said.
    public static func skip(remember: Bool, excluded: Bool, secure: Bool, cancelled: Bool, paused: Bool) -> Skip? {
        if cancelled { return .cancelled }
        if paused { return .paused }
        if secure { return .secure }
        if excluded { return .excluded }
        return remember ? nil : .rememberOff
    }
}
