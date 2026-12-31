import AppKit
import ApplicationServices
import CaptureCore
import CaptureStore
import CryptoKit
import ScreenCaptureKit

/// Every tick, each on-screen window of the frontmost app, kept as text: the focused one read from
/// the app's Accessibility tree where it exposes enough (exact, and no OCR), the rest with Vision:
/// excluded first (nothing of an excluded window is read), then deduplicated (a window whose image
/// hasn't changed since it was last kept is not kept again, R7), then redacted and sealed into the
/// store. No image is ever written (ADR 0005). An actor: a capture, and Vision's reading, run off
/// the main thread, one at a time.
actor ScreenCapturer {
    private let store: CaptureStore
    private let log: @Sendable (String) -> Void
    private var busy = false
    /// Paused, the screens asleep or another user's session: set by the app on the main thread and
    /// read here at once, not through this actor (which a capture under way holds, in Accessibility
    /// or OCR, for as long as they take).
    private let holding: HoldState
    /// The image hash last kept, by window, and when what it shows was: an unchanged window isn't kept
    /// again, for a while (`keptAgainAfter`).
    private var lastKept: [CGWindowID: (hash: String, at: Date)] = [:]
    /// The capture last kept of each window in this stretch, when, and a fingerprint of what it held
    /// (never the text): an image that changed without its words changing (a caret, an animation, a
    /// video) isn't kept again, for a while.
    private var lastText: [CGWindowID: (captureId: String, digest: SHA256.Digest, at: Date)] = [:]
    /// What the person is at, as activity tells one session from the next: the window in front, by
    /// title, and whether they're there.
    private struct Stretch: Equatable {
        var pid: pid_t
        var window: CGWindowID?
        var title: String?
        var holds: Int
        var idle: Bool
    }
    private var stretch: (Stretch, seen: Date)?
    /// What hasn't changed is kept again after this long, so a page read all afternoon is in each hour
    /// of it, and in the session that comes back to it.
    private static let keptAgainAfter: TimeInterval = 600
    /// Counts for the hourly log line: never what was read.
    private(set) var frames = 0
    private(set) var reads = 0
    private(set) var readMs = 0.0
    private(set) var axReads = 0

    /// How often `tick` is called, in seconds.
    private let interval: TimeInterval

    init(store: CaptureStore, holding: HoldState = HoldState(), interval: TimeInterval = 5, log: @escaping @Sendable (String) -> Void) {
        self.store = store
        self.interval = interval
        self.holding = holding
        self.log = log
    }

    func takeCounts() -> (frames: Int, reads: Int, readMs: Double, axReads: Int) {
        defer { frames = 0; reads = 0; readMs = 0; axReads = 0 }
        return (frames, reads, readMs, axReads)
    }

    /// Whether a window may be captured now: not held, and not locked (the windows behind the lock
    /// screen are still on screen to ScreenCaptureKit).
    private func mayCapture(since holds: Int) -> Bool {
        holding.admitsScreen(since: holds) && !screenLocked()
    }

    /// Still as the batch began: it may capture, it hasn't been held since (even if it was let go
    /// again: what was read across a Pause isn't kept), and the app is still in front.
    private func stillOn(_ pid: pid_t, since holds: Int) -> Bool {
        mayCapture(since: holds) && NSWorkspace.shared.frontmostApplication?.processIdentifier == pid
    }

    /// One capture, unless the last is still under way or there's no permission to see the screen.
    /// `fragments` is the user's exclusion list, already read: nil when it couldn't be, and then
    /// nothing is captured.
    func tick(fragments: [String]?, scheduledAt holds: Int) async {
        guard let fragments, !busy, mayCapture(since: holds), CGPreflightScreenCaptureAccess() else { return }
        busy = true
        defer { busy = false }
        do {
            try await capture(fragments: fragments, since: holds)
        } catch {
            log("capture.failed \(String(describing: type(of: error)))")
        }
    }

    private func capture(fragments: [String], since holds: Int) async throws {
        guard let front = NSWorkspace.shared.frontmostApplication, front.processIdentifier != getpid(),
              let app = front.localizedName else { return }
        if Exclusion.isExcluded(app: app, window: "", fragments: fragments) { return }
        guard stillOn(front.processIdentifier, since: holds) else { return }
        let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        let windows = content.windows.filter {
            $0.owningApplication?.processID == front.processIdentifier && $0.windowLayer == 0 && $0.isOnScreen
                && $0.frame.width >= FrontWindow.minWidth && $0.frame.height >= FrontWindow.minHeight
        }
        let pid = front.processIdentifier
        // Remembered while a window is on screen at all, so switching apps and back keeps nothing twice.
        let onScreen = Set(content.windows.map(\.windowID))
        lastKept = lastKept.filter { onScreen.contains($0.key) }
        lastText = lastText.filter { onScreen.contains($0.key) }
        // In a new stretch, what's shown is kept again if its image changed at all: a session holds
        // what was on screen during it. So too after a gap in the ticks (locked, asleep).
        let focusedNow = FrontWindow.of(Set(windows.map(\.windowID)), pid: pid, frontToBack: listedWindows())
        let idle = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!) >= ActivityCapturer.idleAfter
        let now = Stretch(pid: pid, window: focusedNow, title: windows.first { $0.windowID == focusedNow }?.title, holds: holds, idle: idle)
        if let (was, seen) = stretch, Date().timeIntervalSince(seen) <= max(20, 4 * interval) {
            // Retitled, the window in front is another page: the rest are as they were.
            if (was.pid, was.window, was.holds, was.idle) != (now.pid, now.window, now.holds, now.idle) { lastText = [:] }
            else if was.title != now.title, let focusedNow { lastText[focusedNow] = nil }
        } else {
            lastText = [:]
        }
        stretch = (now, Date())
        for window in windows {
            let title = window.title ?? ""
            // Exclusion before any bytes exist (R8): an excluded window is never captured at all.
            if Exclusion.isExcluded(app: app, window: title, fragments: fragments) { continue }
            guard stillOn(pid, since: holds) else { break }
            let filter = SCContentFilter(desktopIndependentWindow: window)
            let info = SCShareableContent.info(for: filter)
            let config = SCStreamConfiguration()
            config.width = Int(info.contentRect.width * CGFloat(info.pointPixelScale))
            config.height = Int(info.contentRect.height * CGFloat(info.pointPixelScale))
            config.showsCursor = false
            // When it was seen, taken before the image is, and kept through reading it: a Forget that
            // lands while it's taken or read forgets a moment that includes this, and the store
            // refuses it, rather than taking it stamped after the Forget.
            let observedAt = Date()
            guard stillOn(pid, since: holds) else { break }
            let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
            // Locked, held or another app in front while it was taken (it may show what's behind the
            // lock screen): not kept, and the rest wait for the next tick.
            guard stillOn(pid, since: holds) else { break }
            // Retitled while it was taken (another tab, perhaps one the list excludes): what it
            // shows may not be what its title says. Not kept, not even read.
            guard currentTitle(window.windowID) == title else { continue }
            let hash = OCR.hash(image)
            // Unchanged since it was last kept: dropped, not stored (R7).
            if let last = lastKept[window.windowID], last.hash == hash, observedAt.timeIntervalSince(last.at) < Self.keptAgainAfter { continue }
            guard stillOn(pid, since: holds) else { break }
            let focused = window.windowID == FrontWindow.of(Set(windows.map(\.windowID)), pid: pid, frontToBack: listedWindows())
            // The app's own text first, where it exposes it for this window: exact, and no OCR.
            // Only the focused window can be read this way, and only what's visible in it.
            var text: String?
            var extraction = "ocr"
            if focused, let read = AXReader.focusedWindow(pid: pid, title: title, deadline: Date().addingTimeInterval(0.5)),
               let visible = AXText.visibleText(read.root, window: read.frame) {
                text = visible
                extraction = "accessibility"
                axReads += 1
            }
            if text == nil {
                guard stillOn(pid, since: holds) else { break }
                let started = Date()
                text = try OCR.read(image).map(\.text).joined(separator: "\n")
                reads += 1
                readMs += Date().timeIntervalSince(started) * 1000
            }
            guard stillOn(pid, since: holds), currentTitle(window.windowID) == title, let text else { continue }
            // Nothing in it to keep: remembered as read, so an unchanged blank window isn't read again.
            guard !text.isEmpty else {
                lastKept[window.windowID] = (hash, observedAt)
                continue
            }
            // A page's address only where the browser says it (never inferred from what's on screen),
            // and only for this window: its focused window must be the one read, by title, and it
            // must still be in front with that title once the address is read. A tab switched
            // meanwhile gives no address rather than another page's.
            var url: String?
            if focused, AXIsProcessTrusted(), let page = pageAddress(pid: pid, title: title) {
                guard stillOn(pid, since: holds), currentTitle(window.windowID) == title,
                      window.windowID == FrontWindow.of(Set(windows.map(\.windowID)), pid: pid, frontToBack: listedWindows()) else { continue }
                url = page
            }
            // Held (Pause, the lock) while it was read, however briefly: not kept. Nothing below waits.
            guard stillOn(pid, since: holds) else { break }
            let redacted = Redact.redact(text)
            let digest = SHA256.hash(data: Data("\(title)\u{0}\(url ?? "")\u{0}\(redacted)".utf8))
            // The same words as the capture last kept of it, which is still there to be read (not
            // forgotten since): nothing new to keep.
            if let last = lastText[window.windowID], last.digest == digest,
               observedAt.timeIntervalSince(last.at) < Self.keptAgainAfter, try store.contentText(last.captureId) != nil {
                lastKept[window.windowID] = (hash, last.at)
                continue
            }
            let captureId: String
            do {
                // Asked again once the store is held for it: a write that waited on another writer
                // isn't made if capture was held meanwhile, even if it's been let go since.
                let holding = self.holding
                let stillPid = pid
                captureId = try store.append(NewCapture(
                    capturedAt: observedAt, captureType: "screen_text", source: "screen", sourceApp: front.bundleIdentifier ?? app,
                    sourceUrl: url, contentText: redacted, extraction: extraction)) {
                    holding.admitsScreen(since: holds) && !screenLocked() && CGPreflightScreenCaptureAccess() &&
                        NSWorkspace.shared.frontmostApplication?.processIdentifier == stillPid
                }
            } catch StoreError.revoked {
                log("append.refused_revoked kind=screen")
                continue
            } catch StoreError.notAdmitted {
                break
            }
            // Remembered only once it's kept: a window whose text was refused (its moment was
            // forgotten), or not written at all, is read again while it's on screen.
            lastKept[window.windowID] = (hash, observedAt)
            lastText[window.windowID] = (captureId, digest, observedAt)
            frames += 1
        }
    }

    /// A window's title as it is now, from the window list; nil once it's gone.
    private func currentTitle(_ id: CGWindowID) -> String? {
        let list = CGWindowListCopyWindowInfo([.optionIncludingWindow], id) as? [[String: Any]] ?? []
        guard let info = list.first else { return nil }
        return info[kCGWindowName as String] as? String ?? ""
    }

    /// The windows on screen, front to back, from the window list.
    private func listedWindows() -> [FrontWindow.Listed] {
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        return list.compactMap { info in
            guard let id = info[kCGWindowNumber as String] as? NSNumber, let pid = info[kCGWindowOwnerPID as String] as? NSNumber else { return nil }
            let bounds = (info[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0 as CFDictionary) } ?? .zero
            return FrontWindow.Listed(
                id: CGWindowID(id.uint32Value), pid: pid.int32Value, layer: (info[kCGWindowLayer as String] as? NSNumber)?.intValue ?? 0,
                width: bounds.width, height: bounds.height, alpha: (info[kCGWindowAlpha as String] as? NSNumber)?.doubleValue ?? 1)
        }
    }

    /// The address of the page in the app's focused window, when it says (AXDocument, or AXURL): a
    /// browser's. Only when that window's title is `title`, the window that was read; none
    /// otherwise, and none without Accessibility.
    private func pageAddress(pid: pid_t, title: String) -> String? {
        let app = AXUIElementCreateApplication(pid)
        var window: CFTypeRef?
        guard AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &window) == .success, let window else { return nil }
        let element = window as! AXUIElement
        var focusedTitle: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXTitleAttribute as CFString, &focusedTitle) == .success,
              focusedTitle as? String == title else { return nil }
        for attribute in [kAXDocumentAttribute, "AXURL"] {
            var value: CFTypeRef?
            guard AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success, let value else { continue }
            if let text = value as? String, !text.isEmpty { return text }
            if let url = value as? URL { return url.absoluteString }
        }
        return nil
    }
}

/// Locked, the windows behind the lock screen are still on screen to ScreenCaptureKit: nothing is
/// captured then (no window, no audio, no activity but the lock itself).
func screenLocked() -> Bool {
    let session = CGSessionCopyCurrentDictionary() as? [String: Any]
    return session?["CGSSessionScreenIsLocked"] as? Bool ?? false
}

/// Whether capture is held, and how many times it has been: set by the app on the main thread as it
/// holds or lets go, and read by a capture under way between and after its reads, so a Pause is
/// seen at once, and work begun before a hold is never kept after it, even once it's let go.
final class HoldState: @unchecked Sendable {
    private let lock = NSLock()
    private var held = false
    private var holds = 0

    /// Only a manual Pause can drain prior activity. A session interruption invalidates it
    /// even if the screen was already paused when the interruption arrived.
    private var interrupted = false
    private var interruptions = 0

    func set(_ held: Bool, manualPause: Bool = false) {
        lock.withLock {
            if held && !self.held { holds += 1 }
            let interrupt = held && !manualPause
            if interrupt && !interrupted { interruptions += 1 }
            interrupted = interrupt
            self.held = held
        }
    }

    func admitsScreen(since start: Int) -> Bool {
        lock.withLock { !held && holds == start }
    }

    var now: (held: Bool, holds: Int, interruptions: Int) {
        lock.withLock { (held, holds, interruptions) }
    }
}
