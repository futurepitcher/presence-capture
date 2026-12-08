import AppKit
import ApplicationServices
import CaptureStore

/// Whether protected playback (Netflix, Prime Video and the like) is on screen, asked on every tick
/// and whenever another app comes to the front. While it is, the app holds every kind of capture,
/// as Pause does, and what's heard then is never kept (PlaybackSpans).
///
/// What it reads, all of it already read for capture and none of it kept: the app in front and
/// the bundle ID of every app with a window on screen; the titles of on-screen windows (from the
/// window list, which needs Screen Recording); and the address of the page in front, only when the
/// app in front is a browser on the list and Accessibility is allowed. macOS has no public way to
/// ask whether DRM-protected video is playing, so this goes by what's on screen.
enum PlaybackWatch {
    /// What's on screen now: the app in front, and every other on-screen window.
    static func seen(browsers: [String]) -> (front: Playback.Seen, windows: [Playback.Seen]) {
        let front = NSWorkspace.shared.frontmostApplication
        let frontPid = front?.processIdentifier
        let frontBundle = front?.bundleIdentifier
        var frontTitle: String?
        var windows: [Playback.Seen] = []
        var bundles: [pid_t: String] = [:]
        var looked: Set<pid_t> = []
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        for info in list {
            guard let pid = (info[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value,
                  (info[kCGWindowLayer as String] as? NSNumber)?.intValue == 0,
                  (info[kCGWindowAlpha as String] as? NSNumber)?.doubleValue ?? 1 > 0 else { continue }
            let bounds = (info[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0 as CFDictionary) } ?? .zero
            guard bounds.width >= 100, bounds.height >= 60 else { continue }
            let title = info[kCGWindowName as String] as? String
            if pid == frontPid, frontTitle == nil {
                frontTitle = title ?? ""
                continue
            }
            if looked.insert(pid).inserted { bundles[pid] = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier }
            windows.append(Playback.Seen(bundle: bundles[pid], title: title))
        }
        var url: String?
        if let frontPid, let frontBundle, browsers.contains(frontBundle.lowercased()), AXIsProcessTrusted() {
            url = pageAddress(pid: frontPid)
        }
        return (Playback.Seen(bundle: frontBundle, title: frontTitle, url: url), windows)
    }

    /// The address of the page in the app's focused window, when it says (AXDocument, or AXURL).
    private static func pageAddress(pid: pid_t) -> String? {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.25)
        var window: CFTypeRef?
        guard AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &window) == .success, let window else { return nil }
        let element = window as! AXUIElement
        for attribute in [kAXDocumentAttribute, "AXURL"] {
            var value: CFTypeRef?
            guard AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success, let value else { continue }
            if let text = value as? String, !text.isEmpty { return text }
            if let url = value as? URL { return url.absoluteString }
        }
        return nil
    }
}
