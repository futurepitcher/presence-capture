import CaptureStore
import Foundation

/// Which captures are one screen, seen again. A window is captured whenever its image changes, so a
/// ticking clock or a growing message makes capture after capture of what a person would call one
/// screen. The same rule as the reference's (recall.js), and in memory only, like all a reader holds.
struct SeenScreens {
    /// How much of two screens' words must be the same for them to be one screen.
    static let same = 0.8
    /// How many different screens of an app are remembered, to tell a new one from one of them.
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
    mutating func screen(of id: String, app: String?, at: String, text: String) -> String {
        let words = Self.words(text)
        let time = CaptureStore.date(at)?.timeIntervalSince1970 ?? 0
        let lately = seen[app ?? ""] ?? []
        if let match = lately.first(where: { abs(time - $0.at) <= Self.hour && Self.isSame($0.words, words) }) { return match.id }
        seen[app ?? ""] = Array(([Seen(id: id, at: time, words: words)] + lately).prefix(Self.remembered))
        return id
    }

    /// Drops the words of captures that were revoked.
    mutating func forget(_ ids: Set<String>) {
        seen = seen.mapValues { screens in screens.filter { !ids.contains($0.id) } }
    }

    /// A screen's words (letters and digits), without those that are only digits, so a clock or a
    /// counter that ticked doesn't make a new screen.
    static func words(_ text: String) -> Set<String> {
        var out = Set<String>()
        var word = String.UnicodeScalarView()
        var hasLetter = false
        func end() {
            if hasLetter { out.insert(String(word)) }
            word = String.UnicodeScalarView()
            hasLetter = false
        }
        for scalar in text.unicodeScalars {
            switch kind(scalar) {
            case .letter:
                word.append(scalar)
                hasLetter = true
            case .number: word.append(scalar)
            case .other: if !word.isEmpty { end() }
            }
        }
        end()
        return out
    }

    private enum Kind { case letter, number, other }

    private static func kind(_ scalar: Unicode.Scalar) -> Kind {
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

    /// Whether two screens' words are mostly the same: those in both, of those in either.
    static func isSame(_ a: Set<String>, _ b: Set<String>) -> Bool {
        let (small, large) = a.count < b.count ? (a, b) : (b, a)
        guard !small.isEmpty, Double(small.count) >= same * Double(large.count) else { return false }
        let both = small.reduce(into: 0) { count, word in if large.contains(word) { count += 1 } }
        return Double(both) >= same * Double(a.count + b.count - both)
    }
}
