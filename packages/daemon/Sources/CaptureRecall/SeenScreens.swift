import CaptureStore
import Foundation

/// Which captures are one screen, seen again. A window is captured whenever its image changes, so a
/// ticking clock or a growing message makes capture after capture of what a person would call one
/// screen. The same rule as the reference's (recall.js), and in memory only, like all a reader holds.
struct SeenScreens {
    /// How much of two screens' words must be the same for them to be one screen.
    static let same = 0.9
    /// How many different screens of an app, or of a page, are remembered, to tell a new one from one of them.
    static let remembered = 4
    /// How long after its first capture a screen can still be that one.
    static let hour: TimeInterval = 3600

    /// A screen lately seen: its first capture, when that was made, and the words in it.
    private struct Seen {
        let id: String
        let at: TimeInterval
        let words: Set<String>
    }

    private var seen: [String: [Seen]] = [:]

    /// The screen a capture shows, as the id of the first capture of it: its own when it's new.
    mutating func screen(of id: String, app: String?, url: String?, at: String, text: String) -> String {
        let place = "\(app ?? "")\n\(url ?? "")"
        let words = Self.words(text)
        let time = CaptureStore.date(at)?.timeIntervalSince1970 ?? 0
        let lately = seen[place] ?? []
        if let match = lately.first(where: { abs(time - $0.at) <= Self.hour && Self.isSame($0.words, words) }) { return match.id }
        seen[place] = Array(([Seen(id: id, at: time, words: words)] + lately).prefix(Self.remembered))
        return id
    }

    /// Drops the words of captures that were revoked.
    mutating func forget(_ ids: Set<String>) {
        seen = seen.mapValues { screens in screens.filter { !ids.contains($0.id) } }
    }

    /// A screen's words (letters and digits), without the numbers of a time (10:42), so a clock that
    /// ticked doesn't make a new screen.
    static func words(_ text: String) -> Set<String> {
        let scalars = Array(text.unicodeScalars)
        var out = Set<String>()
        var i = 0
        while i < scalars.count {
            var end = i
            var numbersOnly = true
            while end < scalars.count, case let part = kind(scalars[end]), part != .other {
                if part == .letter { numbersOnly = false }
                end += 1
            }
            if end > i {
                let before = i >= 2 && scalars[i - 1] == ":" && kind(scalars[i - 2]) == .number
                let after = end + 1 < scalars.count && scalars[end] == ":" && kind(scalars[end + 1]) == .number
                if !(numbersOnly && (before || after)) {
                    var word = String.UnicodeScalarView()
                    word.append(contentsOf: scalars[i..<end])
                    out.insert(String(word))
                }
            }
            i = end + 1
        }
        return out
    }

    enum Kind { case letter, number, other }

    static func kind(_ scalar: Unicode.Scalar) -> Kind {
        if scalar.isASCII {
            switch scalar.value {
            case 0x41...0x5A, 0x61...0x7A: return .letter
            case 0x30...0x39: return .number
            default: return .other
            }
        }
        switch scalar.properties.generalCategory {
        case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter: return .letter
        case .decimalNumber, .letterNumber, .otherNumber: return .number
        default: return .other
        }
    }

    /// Whether two screens' words are nearly the same: those in both, of those in either.
    static func isSame(_ a: Set<String>, _ b: Set<String>) -> Bool {
        let (small, large) = a.count < b.count ? (a, b) : (b, a)
        guard !small.isEmpty, Double(small.count) >= same * Double(large.count) else { return false }
        let both = small.reduce(into: 0) { count, word in if large.contains(word) { count += 1 } }
        return Double(both) >= same * Double(a.count + b.count - both)
    }
}
