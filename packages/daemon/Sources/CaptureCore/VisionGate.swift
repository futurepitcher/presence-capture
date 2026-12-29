import Foundation

/// When a window's frame is worth describing with the on-device model (the `screen-vision`
/// projection, RFC draft `rfcs/0035-screen-vision.md`): only where the text kept for it says little
/// about what's on screen (a design canvas, a chart, a photo, a video), and never more often than the
/// budget allows, so the model runs seldom. Pure, so it's tested without a screen.
public struct VisionGate: Sendable {
    /// Below this many characters of kept text per 10,000 square points of window, the text says
    /// little about the window: a page of prose is around 20, a design tool's panels around 5, a
    /// video player under 1. A first guess, to be tuned by the model test on a real Mac.
    public static let thinDensity = 6.0
    /// Windows smaller than this (in points) aren't described: a palette, a dialog.
    public static let minArea = 400.0 * 300.0
    /// At most one description of a window a minute.
    public static let perWindow: TimeInterval = 60
    /// And at most this many an hour in all.
    public static let perHour = 12
    /// A description is kept to one line of at most this many characters.
    public static let maxLength = 280

    private var lastByWindow: [UInt32: Date] = [:]
    private var recent: [Date] = []

    public init() {}

    /// Whether text of this length, kept for a window this size, says too little about it.
    public static func wants(textLength: Int, width: Double, height: Double) -> Bool {
        let area = width * height
        guard area >= minArea, textLength >= 0 else { return false }
        return Double(textLength) / (area / 10_000) < thinDensity
    }

    /// Whether one more description may run now for this window. If so, it's counted.
    public mutating func take(window: UInt32, at now: Date) -> Bool {
        recent.removeAll { now.timeIntervalSince($0) >= 3600 }
        lastByWindow = lastByWindow.filter { now.timeIntervalSince($0.value) < Self.perWindow }
        if lastByWindow[window] != nil { return false }
        guard recent.count < Self.perHour else { return false }
        lastByWindow[window] = now
        recent.append(now)
        return true
    }

    /// The description as kept: whitespace collapsed to one line, cut to `maxLength` on a word
    /// where it can be, nil when nothing is left.
    public static func clean(_ text: String?) -> String? {
        guard let text else { return nil }
        let line = text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        guard !line.isEmpty else { return nil }
        guard line.count > maxLength else { return line }
        let cut = String(line.prefix(maxLength))
        if let space = cut.lastIndex(of: " "), cut.distance(from: cut.startIndex, to: space) > maxLength / 2 {
            return String(cut[..<space])
        }
        return cut
    }
}
