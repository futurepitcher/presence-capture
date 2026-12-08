import Foundation

/// Protected playback: while a streaming service is on screen (Netflix, Prime Video, Disney+ and
/// the like), nothing is captured at all, screen, audio, activity or sensors, and what was heard
/// while it played is never kept. The same list, rules and answers as the reference
/// (src/playback.js); packages/schema/cases/playback.json holds both to them.
public enum Playback {
    /// The person's list, parsed.
    public struct List: Equatable, Sendable {
        public var apps: [String] = []
        public var domains: [String] = []
        public var titles: [String] = []
        public var browsers: [String] = []

        public init(apps: [String] = [], domains: [String] = [], titles: [String] = [], browsers: [String] = []) {
            (self.apps, self.domains, self.titles, self.browsers) = (apps, domains, titles, browsers)
        }
    }

    /// A window seen on screen: its app's bundle ID, its title, and, for the one in front, the
    /// address of its page where the browser says.
    public struct Seen: Equatable, Sendable {
        public var bundle: String?
        public var title: String?
        public var url: String?

        public init(bundle: String? = nil, title: String? = nil, url: String? = nil) {
            (self.bundle, self.title, self.url) = (bundle, title, url)
        }
    }

    /// The rule that matched, and how.
    public struct Match: Equatable, Sendable {
        public enum By: String, Sendable { case app, domain, title }
        public let by: By
        public let rule: String

        public init(by: By, rule: String) { (self.by, self.rule) = (by, rule) }
    }

    /// The list a person starts with, written to their file the first time they open it, and
    /// used while there's no file. Bundle IDs marked "unverified" are best guesses.
    public static let defaultList = """
        # Presence Capture pauses everything (screen, audio, activity and sensors) while one of these
        # is on screen, and keeps nothing it heard while one played. Capture resumes when it's gone.
        #
        # app: a Mac app's bundle ID, while it's in front or any of its windows is on screen.
        # domain: a site and every page under it, in the browser window in front.
        # title: words in a browser window's title (behind, or in front when its address isn't known).
        # browser: a browser whose window titles the title lines are checked against.
        # Saved changes apply within a few seconds. Lines starting with # are notes.

        app: com.apple.TV
        app: com.amazon.aiv.AIVApp
        app: com.netflix.Netflix  # unverified
        app: com.disney.disneyplus  # unverified
        app: com.wbd.stream  # unverified (HBO Max)
        app: com.hulu.plus  # unverified

        domain: netflix.com
        domain: primevideo.com
        domain: disneyplus.com
        domain: max.com
        domain: hbomax.com
        domain: hulu.com
        domain: tv.apple.com
        domain: peacocktv.com
        domain: paramountplus.com

        title: netflix
        title: prime video
        title: disney+
        title: hbo max
        title: hulu
        title: apple tv+

        browser: com.apple.Safari
        browser: com.apple.SafariTechnologyPreview
        browser: com.google.Chrome
        browser: com.google.Chrome.canary
        browser: org.mozilla.firefox
        browser: com.microsoft.edgemac
        browser: com.brave.Browser
        browser: company.thebrowser.Browser
        browser: company.thebrowser.dia
        browser: com.operasoftware.Opera
        browser: com.vivaldi.Vivaldi

        """

    /// `kind: value` a line, "#" starts a note, lower-cased; an unknown kind or an empty value is
    /// skipped. A domain loses any scheme, path, port and leading "www.".
    public static func parse(_ text: String) -> List {
        var list = List()
        for raw in text.components(separatedBy: "\n") {
            let line = (raw.range(of: "#").map { String(raw[..<$0.lowerBound]) } ?? raw).trimmingCharacters(in: .whitespacesAndNewlines)
            guard let colon = line.firstIndex(of: ":") else { continue }
            let kind = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
            var value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces).lowercased()
            if kind == "domain" { value = bareDomain(value) }
            guard !value.isEmpty else { continue }
            switch kind {
            case "app": if !list.apps.contains(value) { list.apps.append(value) }
            case "domain": if !list.domains.contains(value) { list.domains.append(value) }
            case "title": if !list.titles.contains(value) { list.titles.append(value) }
            case "browser": if !list.browsers.contains(value) { list.browsers.append(value) }
            default: continue
            }
        }
        return list
    }

    /// The person's list at `path`; the default list while there's none. One that exists but
    /// can't be read is nil, and capture is held while it is (taking it for empty would capture
    /// what it names).
    public static func load(_ path: String) -> List? {
        guard FileManager.default.fileExists(atPath: path) else { return parse(defaultList) }
        guard let text = try? String(contentsOfFile: path, encoding: .utf8) else { return nil }
        return parse(text)
    }

    /// The host of an address, lower-cased; nil when it has none.
    public static func host(_ url: String?) -> String? {
        guard let url, let host = URL(string: url)?.host?.lowercased() else { return nil }
        let trimmed = host.hasSuffix(".") ? String(host.dropLast()) : host
        return trimmed.isEmpty ? nil : trimmed
    }

    /// What's playing, by the first rule that matches, or nil: an app on screen, then the page in
    /// front, then a browser window's title (the one in front only when its address isn't known:
    /// where it is, the address decides).
    public static func match(front: Seen, windows: [Seen], list: List) -> Match? {
        let all = [front] + windows
        for seen in all {
            if let bundle = seen.bundle?.lowercased(), !bundle.isEmpty, list.apps.contains(bundle) { return Match(by: .app, rule: bundle) }
        }
        let frontHost = host(front.url)
        if let frontHost, let domain = list.domains.first(where: { frontHost == $0 || frontHost.hasSuffix("." + $0) }) {
            return Match(by: .domain, rule: domain)
        }
        for seen in frontHost == nil ? all : windows {
            guard let bundle = seen.bundle?.lowercased(), list.browsers.contains(bundle) else { continue }
            let title = (seen.title ?? "").lowercased()
            if let fragment = list.titles.first(where: { title.contains($0) }) { return Match(by: .title, rule: fragment) }
        }
        return nil
    }

    private static func bareDomain(_ value: String) -> String {
        var domain = value
        if let scheme = domain.range(of: #"^[a-z][a-z0-9+.-]*://"#, options: .regularExpression) { domain.removeSubrange(scheme) }
        if let cut = domain.firstIndex(where: { "/?#".contains($0) }) { domain = String(domain[..<cut]) }
        if let port = domain.range(of: #":\d+$"#, options: .regularExpression) { domain.removeSubrange(port) }
        if domain.hasPrefix("www.") { domain.removeFirst(4) }
        if domain.hasSuffix(".") { domain.removeLast() }
        return domain
    }
}

/// When protected playback was on screen, so what's heard then is never kept, however late its
/// transcript arrives. A stretch starts at the last moment nothing was playing (playback may have
/// begun any time since) and ends when it's first seen gone. Stretches are kept an hour.
public final class PlaybackSpans: @unchecked Sendable {
    /// How long a stretch that has ended is remembered: longer than any transcript takes to arrive.
    public static let kept: TimeInterval = 3600

    private let lock = NSLock()
    private var spans: [(from: Date, to: Date?)] = []
    private var lastClear: Date?

    public init() {}

    /// Whether playback is on screen at `now`, as one tick saw it.
    public func observe(_ playing: Bool, at now: Date = Date()) {
        lock.withLock {
            let open = spans.last.map { $0.to == nil } ?? false
            if playing {
                // Before anything was seen clear, it may have played from any time at all.
                if !open { spans.append((from: lastClear ?? .distantPast, to: nil)) }
            } else {
                if open { spans[spans.count - 1].to = now }
                lastClear = now
            }
            spans.removeAll { $0.to.map { now.timeIntervalSince($0) > Self.kept } ?? false }
        }
    }

    /// Whether something heard from `from`, for `seconds`, may be kept: not if any of it was heard
    /// while playback was on screen, or may have been.
    public func admits(_ from: Date, seconds: TimeInterval = 0) -> Bool {
        let to = from.addingTimeInterval(max(0, seconds))
        return lock.withLock {
            !spans.contains { span in from <= (span.to ?? .distantFuture) && to >= span.from }
        }
    }

    /// Whether playback is on screen, as the last tick saw it.
    public var playing: Bool { lock.withLock { spans.last.map { $0.to == nil } ?? false } }
}
