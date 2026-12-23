import CaptureStore
import Foundation

/// Cuts the captured text in an answer to a number of characters (Unicode scalars) in all. The short
/// ones are kept whole, and the long ones share what's left equally. A text that's cut says how long
/// it was (`truncated_from`), and is its beginning, or for a search the part around the first word it
/// was found by. The same as the reference's `fit` (recall.js).
enum Fit {
    static let key = "presence_capture_untrusted"

    static func fit(_ envelopes: [CanonicalJSON], to max: Int, around words: [String] = []) -> [CanonicalJSON] {
        let texts = envelopes.map { Array((content($0) ?? "").unicodeScalars) }
        if texts.reduce(0, { $0 + $1.count }) <= max { return envelopes }
        var room = [Int](repeating: 0, count: texts.count)
        var left = max
        let shortestFirst = texts.indices.sorted { (texts[$0].count, $0) < (texts[$1].count, $1) }
        for (done, i) in shortestFirst.enumerated() {
            room[i] = min(texts[i].count, left / (texts.count - done))
            left -= room[i]
        }
        return envelopes.indices.map { i in
            let text = texts[i]
            if room[i] == text.count { return envelopes[i] }
            // A quarter of it before the word, so what led up to it shows too.
            let start = Swift.max(0, min(firstWord(text, words) - room[i] / 4, text.count - room[i]))
            var part = String.UnicodeScalarView()
            part.append(contentsOf: text[start..<(start + room[i])])
            return cut(envelopes[i], to: String(part), from: text.count)
        }
    }

    private static func content(_ envelope: CanonicalJSON) -> String? {
        guard case .object(let outer) = envelope, case .object(let inner)? = outer.first?.1,
              case .string(let text)? = inner.first(where: { $0.0 == "content" })?.1 else { return nil }
        return text
    }

    private static func cut(_ envelope: CanonicalJSON, to part: String, from length: Int) -> CanonicalJSON {
        guard case .object(let outer) = envelope, case .object(let inner)? = outer.first?.1 else { return envelope }
        let changed = inner.map { $0.0 == "content" ? ($0.0, CanonicalJSON.string(part)) : $0 }
        return .object([(key, .object(changed + [("truncated_from", .int(length))]))])
    }

    /// A word as the index matches it: in any case, and with or without its accents.
    private static func plain(_ word: String) -> String {
        var kept = String.UnicodeScalarView()
        kept.append(contentsOf: word.decomposedStringWithCanonicalMapping.unicodeScalars.filter {
            ![.nonspacingMark, .spacingMark, .enclosingMark].contains($0.properties.generalCategory)
        })
        return String(kept).lowercased()
    }

    /// Where the first of these words is in a text; 0 when none is.
    private static func firstWord(_ text: [Unicode.Scalar], _ words: [String]) -> Int {
        let wanted = Set(words.map(plain))
        guard !wanted.isEmpty else { return 0 }
        var i = 0
        while i < text.count {
            var end = i
            var word = String.UnicodeScalarView()
            while end < text.count, SeenScreens.kind(text[end]) != .other {
                word.append(text[end])
                end += 1
            }
            if end > i, wanted.contains(plain(String(word))) { return i }
            i = end + 1
        }
        return 0
    }
}
