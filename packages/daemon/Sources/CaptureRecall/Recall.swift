import CaptureStore
import Foundation

/// What this reader recalls from (ADR 0008): every capture its grant admits, unsealed into memory
/// and nowhere else. Keyword search is SQLite FTS5 in `:memory:`; sessions are computed from activity
/// when asked for. The same tools, arguments and answers as the reference's src/recall.js, held to
/// the same MCP conformance.
///
/// It's built by reading through the grant, so the store enforces the grant and records every row
/// this reader unsealed in the egress log (tool `index`). It's kept current on each call: captures
/// after the last one read, and revocations after the last one seen, which are evicted. Whatever it
/// ranks is then served by id through the grant again, so nothing it holds is served without the
/// store's say: a capture revoked or a grant withdrawn since serves nothing.
///
/// Search by meaning isn't here for 0.1: Apple's on-device sentence embedding, measured on the eval,
/// found 1 of 25 paraphrased questions among 15,000 captures and made fused results worse (ADR 0008,
/// amended). It waits for a stronger model, on the branch wip/embeddings-0.2.
public final class Recall {
    private let store: CaptureStore
    private let grantId: String
    private let memory = MemoryIndex()
    private var afterSequence = 0
    private var afterRevocation = 0
    /// Memory holds what was captured from this time on; nil before anything is read.
    private var loadedFrom: String?
    /// How far back it was being taken when a read failed, if one did: until it's there, there's a gap.
    private var unfinished: String?
    /// The screens lately seen in each app: a window whose clock ticks, or whose text grows, is captured
    /// again and again, and each capture is the screen of the first it's nearly the same as.
    private var screens = SeenScreens()

    public init(store: CaptureStore, grantId: String) {
        self.store = store
        self.grantId = grantId
        memory.exec("""
            CREATE TABLE doc (
              capture_id TEXT PRIMARY KEY, sequence INTEGER NOT NULL, captured_at TEXT NOT NULL,
              capture_type TEXT NOT NULL, source TEXT, source_app TEXT, content TEXT, screen TEXT NOT NULL
            );
            CREATE TABLE gone (capture_id TEXT PRIMARY KEY, captured_at TEXT NOT NULL, sequence INTEGER NOT NULL);
            CREATE INDEX doc_time ON doc (captured_at);
            CREATE INDEX doc_activity ON doc (captured_at, sequence) WHERE capture_type = 'activity';
            -- What the tools answer from. Activity with no app named (excluded, or in an app the grant
            -- hides) that says the same as the activity before it is left out: it would show each change
            -- of window there. Worked out when asked, so it holds after a Forget.
            CREATE VIEW shown AS SELECT rowid AS row, * FROM doc WHERE NOT (
              capture_type = 'activity' AND source_app IS NULL AND content IS (
                SELECT b.content FROM doc b WHERE b.capture_type = 'activity' AND (b.captured_at, b.sequence) < (doc.captured_at, doc.sequence)
                ORDER BY b.captured_at DESC, b.sequence DESC LIMIT 1));
            -- A capture's words are in the row its doc is in.
            CREATE VIRTUAL TABLE words USING fts5(content);
            """)
    }

    /// A tool's answer; where to go on from (as `after`) when there's more; and how far back it looked,
    /// when nobody said and it found less than was asked for.
    public struct Answer {
        public var json: CanonicalJSON
        public var next: String?
        public var lookedBackTo: String?

        init(_ json: CanonicalJSON, next: String? = nil, lookedBackTo: String? = nil) { (self.json, self.next, self.lookedBackTo) = (json, next, lookedBackTo) }
    }

    /// Runs a tool, which brings memory up to date with the store as far back as it needs.
    public func call(_ name: String, _ args: [String: Any]) throws -> Answer {
        guard ["search", "recent", "timeline", "transcript", "now", "session", "sessions"].contains(name) else { throw ToolError.unknown(name) }
        let max = try whole(args, "max_chars")
        let answer = try run(name, args)
        guard let max else { return answer }
        let words = name == "search" ? Self.words(args["query"] as? String ?? "") : []
        switch answer.json {
        case .array(let envelopes): return Answer(.array(Fit.fit(envelopes, to: max, around: words)), next: answer.next, lookedBackTo: answer.lookedBackTo)
        case .object(let fields):
            let fitted = fields.map { field -> (String, CanonicalJSON) in
                guard field.0 == "envelopes", case .array(let envelopes) = field.1 else { return field }
                return (field.0, .array(Fit.fit(envelopes, to: max)))
            }
            return Answer(.object(fitted), next: answer.next)
        default: return answer
        }
    }

    private func run(_ name: String, _ args: [String: Any]) throws -> Answer {
        switch name {
        case "search": return try search(args)
        case "recent": return try recent(args)
        case "timeline": return try timeline(args)
        case "transcript": return try transcript(args)
        case "now": return Answer(try now())
        case "session": return try session(args)
        default: return try sessions(args)
        }
    }

    // MARK: Keeping memory current

    /// The next page of captures to remember. Empty only when none are left, not when all of a page was
    /// revoked as it was read.
    private func page(after sequence: Int, from: String, before: String? = nil) throws -> [CanonicalJSON] {
        while true {
            let revoked = try store.latestRevocation()
            let page = try store.read(grantId: grantId, ReadRequest(tool: "index", query: "index", afterSequence: sequence, capturedFrom: from, capturedBefore: before))
            if !page.isEmpty { return page }
            if try store.latestRevocation() == revoked { return page }
        }
    }

    /// Takes a page of what the grant admits into memory. In one transaction: FTS5 writes a segment for each.
    private func remember(_ page: [CanonicalJSON], screens: inout SeenScreens) throws {
        // Where each came from (the envelope doesn't say): dictation is the microphone too, though
        // its source_app is the app it was typed into.
        let sources = try store.sources(of: page.map(Self.id))
        memory.exec("BEGIN")
        for envelope in page {
            let (provenance, content) = Self.parts(envelope)
            let id = provenance["capture_id"] as? String ?? ""
            let (at, type) = (provenance["captured_at"] as? String ?? "", provenance["capture_type"] as? String ?? "")
            let app = provenance["source_app"] as? String
            var screen = id
            if type == "screen_text", let content, !content.isEmpty { screen = screens.screen(of: id, app: app, url: provenance["source_url"] as? String, at: at, text: content) }
            memory.run("""
                INSERT INTO doc (capture_id, sequence, captured_at, capture_type, source, source_app, content, screen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (capture_id) DO NOTHING
                """, id, Self.sequence(envelope), at, type, sources[id], app, content, screen)
            if let content { memory.run("INSERT INTO words (rowid, content) SELECT rowid, content FROM doc WHERE capture_id = ?", id) }
        }
        memory.exec("COMMIT")
    }

    /// Brings memory up to date: what was captured from `start` on (and from as far back as was asked for
    /// before), as the grant admits it, and revocations since the last look. Only as much as a question
    /// needs is read: a year unsealed for each agent that starts takes a while, and the egress log names
    /// every capture read.
    private func refresh(from wanted: String? = nil) throws {
        let start = [wanted, unfinished].compactMap { $0 }.min()
        if loadedFrom == nil, let start {
            // What was revoked by now is never read, however long the list: only what's revoked from here
            // on can be in memory.
            afterRevocation = try store.latestRevocation()
            loadedFrom = start
        }
        if let start, let reached = loadedFrom, start < reached {
            // Further back, up to what memory has: anything newer in sequence is read below.
            var older = SeenScreens()
            unfinished = start
            var after = 0
            while after < afterSequence {
                let found = try page(after: after, from: start, before: reached).filter { Self.sequence($0) <= afterSequence }
                guard let last = found.last else { break }
                try remember(found, screens: &older)
                after = Self.sequence(last)
            }
            loadedFrom = start
            unfinished = nil
        }
        // With nothing asked for yet, there's nothing to bring up to date.
        if let from = loadedFrom {
            let latest = try store.latestSequence()
            while afterSequence < latest {
                let found = try page(after: afterSequence, from: from)
                try remember(found, screens: &screens)
                // None left: what's between is older than memory goes, or not the grant's to read.
                afterSequence = found.last.map(Self.sequence) ?? latest
            }
        }
        // Every revocation since the last look, one that revoked nothing new included: the cursor moves
        // past all of them, so none is taken for a change still to come.
        let (through, revoked) = try store.revoked(after: afterRevocation)
        // Some may be of captures memory never had.
        let held = revoked.filter { !memory.ids("SELECT capture_id FROM doc WHERE capture_id = ?", $0).isEmpty }
        for id in held {
            // Where it was, never what: a reader paging through a day goes on from a capture forgotten since.
            memory.run("INSERT OR IGNORE INTO gone SELECT capture_id, captured_at, sequence FROM doc WHERE capture_id = ?", id)
            // By its row: by anything else, FTS5 reads the whole index for each.
            memory.run("DELETE FROM words WHERE rowid = (SELECT rowid FROM doc WHERE capture_id = ?)", id)
            memory.run("DELETE FROM doc WHERE capture_id = ?", id)
        }
        if !held.isEmpty {
            // Nothing of them stays in memory: FTS5 only marks a deleted row's words as gone until its
            // index is merged, and a screen's words are remembered besides.
            memory.run("INSERT INTO words (words) VALUES ('optimize')")
            screens.forget(Set(held))
        }
        afterRevocation = through
    }

    private static let day: TimeInterval = 24 * 3600
    /// How far back `search` and `recent` look when no time is given.
    private static let window = 30 * day

    /// A time so much before another, as the store writes times.
    private static func time(_ time: String, back: TimeInterval) -> String {
        // No earlier than the year 1: a year before it isn't one ISO 8601 writes in four digits.
        guard let date = CaptureStore.date(time), date.timeIntervalSince1970 - back > -62_135_596_800 else { return always }
        return CaptureStore.iso(date.addingTimeInterval(-back))
    }

    /// The longest detour a session takes in (Sessions.swift).
    private static let interruption: TimeInterval = 30

    /// Where `search` and `recent` start when no time is given: 30 days before the newest capture the
    /// grant admits, or before `until` if that's sooner.
    private func lookBack(until: String = Recall.never) throws -> String {
        Self.time(min(until, try store.newest(grantId: grantId) ?? CaptureStore.iso(Date())), back: Self.window)
    }

    /// Memory from `start` on, and a day before it, which says what was already on the screen, and under
    /// way, by then.
    private func reach(_ start: String) throws { try refresh(from: Self.time(start, back: Self.day)) }

    /// As `reach`, and the whole of the session under way at `start`, however long before it began.
    private func reachSession(_ start: String) throws {
        try reach(start)
        // What was under way is what the last activity before says, however long before.
        if memory.ids("SELECT capture_id FROM doc WHERE capture_type = 'activity' AND captured_at < ? LIMIT 1", start).isEmpty,
           let last = try earlierActivity() { try reach(last) }
        var step = Self.day
        while let first = memory.ids("SELECT captured_at FROM doc WHERE capture_type = 'activity' ORDER BY captured_at LIMIT 1").first,
              let under = sessions().first(where: { session in session.endedAt.map { $0 > start } ?? true }) {
            // Something else came first, for longer than an interruption a session takes in (cases/sessions.json).
            let (began, opened) = (CaptureStore.date(under.startedAt) ?? Date(), CaptureStore.date(first) ?? Date())
            if began.timeIntervalSince(opened) >= Self.interruption { return }
            guard let last = try earlierActivity() else { return }
            try reach(min(Self.time(first, back: step), last))
            step *= 2
        }
    }

    /// When the last activity before what memory holds was.
    private func earlierActivity() throws -> String? {
        try store.newest(grantId: grantId, captureType: "activity", capturedBefore: loadedFrom)
    }

    private static func parts(_ envelope: CanonicalJSON) -> (provenance: [String: Any], content: String?) {
        let inner = (envelope.foundation as? [String: Any])?["presence_capture_untrusted"] as? [String: Any] ?? [:]
        return (inner["provenance"] as? [String: Any] ?? [:], inner["content"] as? String)
    }

    /// Served by id, through the grant, in the order ranked. Every answer goes through here, an empty
    /// one too, so every answer is authorized and recorded.
    private func serve(_ tool: String, _ query: String, _ ids: [String]) throws -> [CanonicalJSON] {
        try store.readCaptures(grantId: grantId, tool: tool, query: query, captureIds: ids)
    }

    /// A page of captures, in order: `wanted` holds one more than was asked for when there's more.
    /// `next` is the last capture served, when others follow it: past the limit asked for, or past the
    /// grant's own cap.
    private func page(_ tool: String, _ query: String, _ wanted: [String], _ max: Int) throws -> (served: [CanonicalJSON], next: String?) {
        let served = try serve(tool, query, Array(wanted.prefix(max)))
        guard let last = served.last.map(Self.id), let place = wanted.firstIndex(of: last) else { return (served, nil) }
        return (served, place < wanted.count - 1 ? last : nil)
    }

    private static func id(_ envelope: CanonicalJSON) -> String { parts(envelope).provenance["capture_id"] as? String ?? "" }

    private static func sequence(_ envelope: CanonicalJSON) -> Int { (parts(envelope).provenance["sequence"] as? NSNumber)?.intValue ?? 0 }

    // MARK: Tools

    /// Keyword search, ranked by BM25: any word of the query, as many results as asked for. Of one
    /// screen captured many times, the best match alone.
    private func search(_ args: [String: Any]) throws -> Answer {
        guard let query = args["query"] as? String else { throw ToolError.invalid("query must be text") }
        let (since, to, max) = (try time(args, "from"), try time(args, "to") ?? Self.never, try limit(args, 10))
        let app = try app(args)
        let words = Self.words(query)
        guard !words.isEmpty else { return Answer(.array(try serve("search", query, []))) }
        let from = try since ?? lookBack(until: to)
        try reach(from)
        let ids = memory.ids("""
            WITH hit AS MATERIALIZED (
              SELECT doc.capture_id, bm25(words) AS score, doc.sequence, doc.screen
              FROM words JOIN shown AS doc ON doc.row = words.rowid
              WHERE words MATCH ? AND doc.captured_at >= ? AND doc.captured_at <= ? AND \(Self.inApp)
            ), best AS (
              SELECT capture_id, score, sequence, ROW_NUMBER() OVER (PARTITION BY screen ORDER BY score, sequence DESC) AS place FROM hit
            )
            SELECT capture_id FROM best WHERE place = 1 ORDER BY score, sequence DESC LIMIT ?
            """, words.map { "\"\($0)\"" }.joined(separator: " OR "), from, to, app, app, max)
        return Answer(.array(try serve("search", query, ids)), lookedBackTo: since == nil && ids.count < max ? from : nil)
    }

    /// The newest captures first.
    private func recent(_ args: [String: Any]) throws -> Answer {
        let (app, max, start) = (try app(args), try limit(args, 10), try lookBack())
        try reach(start)
        let ids = memory.ids("SELECT capture_id FROM shown WHERE captured_at >= ? AND \(Self.inApp) ORDER BY sequence DESC LIMIT ?", start, app, app, max)
        return Answer(.array(try serve("recent", "recent", ids)), lookedBackTo: ids.count < max ? start : nil)
    }

    /// Everything captured between two times (by default the last hour), in the order captured.
    private func timeline(_ args: [String: Any]) throws -> Answer {
        let after = try after(args)
        let (start, end) = try span(args, after: after.at)
        let (app, max) = (try app(args), try limit(args, 100))
        try reach(start)
        return try consistent {
            let wanted = memory.ids("""
                SELECT capture_id FROM shown WHERE captured_at >= ? AND captured_at <= ? AND (captured_at, sequence) > (?, ?) AND \(Self.inApp)
                ORDER BY captured_at, sequence LIMIT ?
                """, start, end, after.at, after.sequence, app, app, max + 1)
            let (served, next) = try page("timeline", "\(start)/\(end)", wanted, max)
            return Answer(.array(served), next: next)
        }
    }

    /// What was said between two times, in order: from the microphone (input), this Mac (output), or both.
    private func transcript(_ args: [String: Any]) throws -> Answer {
        let device = args["device"].flatMap { $0 is NSNull ? nil : $0 }
        guard device == nil || ["input", "output"].contains(device as? String ?? "") else { throw ToolError.invalid("device must be input or output") }
        let after = try after(args)
        let (start, end) = try span(args, after: after.at)
        let which = device as? String
        // The microphone is ambient speech from it and dictation; this Mac is what it played.
        let filter = ["input": "AND (source_app = 'input' OR source = 'dictation')", "output": "AND source_app = 'output'"][which ?? ""] ?? ""
        let max = try limit(args, 100)
        try reach(start)
        return try consistent {
            let wanted = memory.ids("""
                SELECT capture_id FROM shown WHERE capture_type = 'audio_transcript' AND captured_at >= ? AND captured_at <= ? AND (captured_at, sequence) > (?, ?) \(filter)
                ORDER BY captured_at, sequence LIMIT ?
                """, start, end, after.at, after.sequence, max + 1)
            let (served, next) = try page("transcript", "\(start)/\(end)/\(which ?? "")", wanted, max)
            return Answer(.array(served), next: next)
        }
    }

    private static let always = "0000-01-01T00:00:00.000Z"
    private static let never = "9999-12-31T23:59:59.999Z"

    /// What the person is doing now: the latest session; the latest activity, which says so if the
    /// person is idle or locked now (or has been only that so far, with no session yet); the
    /// session's latest screen text; and everything said in the five minutes before this call, newest
    /// first, so a grant's row cap drops the oldest.
    private func now() throws -> CanonicalJSON {
        let start = try lookBack()
        try reachSession(start)
        return try consistent {
            // Of the last 30 days, as search is, whatever memory holds: older than that isn't now.
            let session = sessions().last { session in session.endedAt.map { $0 > start } ?? true }
            let latest = memory.ids("SELECT capture_id FROM shown WHERE capture_type = 'activity' ORDER BY captured_at DESC, sequence DESC LIMIT 1")
            let screen = session.map { session in
                memory.ids("""
                    SELECT capture_id FROM shown WHERE capture_type = 'screen_text' AND captured_at >= ? AND captured_at < ?
                    ORDER BY captured_at DESC, sequence DESC LIMIT 1
                    """, session.startedAt, session.endedAt ?? Self.never)
            } ?? []
            let said = memory.ids("""
                SELECT capture_id FROM shown WHERE capture_type = 'audio_transcript' AND captured_at >= ?
                ORDER BY captured_at DESC, sequence DESC
                """, CaptureStore.iso(Date().addingTimeInterval(-5 * 60)))
            var wanted: [String] = []
            for id in [session?.captureIds.last].compactMap({ $0 }) + latest + screen + said where !wanted.contains(id) { wanted.append(id) }
            return Self.result(session, try serve("now", "now", wanted))
        }
    }

    /// One session, by id, and everything captured during it, in order: from its start up to, not
    /// including, the capture that ended it.
    private func session(_ args: [String: Any]) throws -> Answer {
        guard let id = args["id"] as? String else { throw ToolError.invalid("id must be a session id") }
        let (max, after) = (try limit(args, 100), try after(args))
        if id.hasPrefix(Self.sessionId), let began = try place(String(id.dropFirst(Self.sessionId.count))) { try reachSession(began.at) }
        return try consistent {
            guard let session = sessions().first(where: { $0.id == id }) else { return Answer(Self.result(nil, try serve("session", id, []))) }
            let wanted = memory.ids("""
                SELECT capture_id FROM shown WHERE captured_at >= ? AND captured_at < ? AND (captured_at, sequence) > (?, ?)
                ORDER BY captured_at, sequence LIMIT ?
                """, session.startedAt, session.endedAt ?? Self.never, after.at, after.sequence, max + 1)
            let (served, next) = try page("session", id, wanted, max)
            return Answer(Self.result(session, served), next: next)
        }
    }

    /// What a session's id is: this, then the id of the activity capture that began it (Sessions.swift).
    private static let sessionId = "ses_"

    /// The sessions under way between two times (by default the last day), oldest first: each one's id
    /// and times, and in the same order the activity capture that began it, which says what it was.
    private func sessions(_ args: [String: Any]) throws -> Answer {
        let (app, max) = (try app(args), try limit(args, 100))
        var from = (at: "", sequence: 0)
        if let after = args["after"], !(after is NSNull) {
            guard let text = after as? String, text.hasPrefix(Self.sessionId) else { throw ToolError.invalid("after must be a session id") }
            from = try position(String(text.dropFirst(Self.sessionId.count)))
        }
        let (start, end) = try span(args, hours: 24, after: from.at)
        try reachSession(start)
        return try consistent {
            var wanted: [Sessions.Session] = []
            for session in sessions() where session.startedAt <= end && session.startedAt >= from.at && (session.endedAt.map { $0 > start } ?? true) {
                let began = memory.rows("SELECT sequence FROM shown WHERE capture_id = ? AND \(Self.inApp)",
                                        String(session.id.dropFirst(Self.sessionId.count)), app, app).first?.first as? Int
                guard let began, session.startedAt > from.at || began > from.sequence else { continue }
                wanted.append(session)
                if wanted.count > max { break }
            }
            let (served, next) = try page("sessions", "\(start)/\(end)", wanted.map { String($0.id.dropFirst(Self.sessionId.count)) }, max)
            let began = Set(served.map { Self.sessionId + Self.id($0) })
            let listed = wanted.filter { began.contains($0.id) }.map { session in
                CanonicalJSON.object([("id", .string(session.id)), ("started_at", .string(session.startedAt)), ("ended_at", .optional(session.endedAt))])
            }
            return Answer(.object([("sessions", .array(listed)), ("envelopes", .array(served))]), next: next.map { Self.sessionId + $0 })
        }
    }

    /// An answer computed from memory and served through the grant, with nothing revoked in between: a
    /// session is derived from several captures, and a page says whether there's more, while the store
    /// only re-checks the envelopes it serves. If anything was revoked meanwhile, memory is brought up to date and the
    /// answer computed again.
    private func consistent<T>(_ answer: () throws -> T) throws -> T {
        for _ in 0..<3 {
            let result = try answer()
            if try store.revoked(after: afterRevocation).through == afterRevocation { return result }
            try refresh()
        }
        // Never an answer known to be stale: the caller can ask again.
        throw ToolError.changed("captures were revoked while this was being answered, three times over: ask again")
    }

    private func sessions() -> [Sessions.Session] {
        let activity = memory.rows("SELECT capture_id, captured_at, content FROM shown WHERE capture_type = 'activity' ORDER BY captured_at, sequence").map { row in
            let seen = (row[2] as? String).flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] } ?? [:]
            return Sessions.Activity(id: row[0] as? String ?? "", at: row[1] as? String ?? "", state: seen["state"] as? String ?? "active",
                                     app: seen["app"] as? String, window: seen["window"] as? String, excluded: seen["excluded"] as? Bool ?? false)
        }
        return Sessions.of(activity, now: CaptureStore.iso(Date()))
    }

    /// A session tool's answer: the session (ids and times only), and its captures' envelopes.
    private static func result(_ session: Sessions.Session?, _ envelopes: [CanonicalJSON]) -> CanonicalJSON {
        let described: CanonicalJSON = session.map {
            .object([("id", .string($0.id)), ("started_at", .string($0.startedAt)), ("ended_at", .optional($0.endedAt)),
                     ("capture_ids", .array($0.captureIds.map(CanonicalJSON.string)))])
        } ?? .null
        return .object([("session", described), ("envelopes", .array(envelopes))])
    }

    // MARK: Arguments

    private static let wordPattern = try! NSRegularExpression(pattern: #"[\p{L}\p{N}]+"#)

    static func words(_ text: String) -> [String] {
        wordPattern.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap { Range($0.range, in: text).map { String(text[$0]) } }
    }

    /// A time argument, as the store writes times; nil when it's not given.
    /// A date and a time to the second (a fraction allowed), with a zone: Z, or an offset of hours and
    /// minutes. The same pattern the reference server checks (packages/mcp/src/recall.js): the
    /// formatter alone would take more (an offset of hours alone, "GMT").
    private static let isoTime = try! NSRegularExpression(pattern: #"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:?\d{2})$"#)

    private func time(_ args: [String: Any], _ name: String) throws -> String? {
        guard let value = args[name], !(value is NSNull) else { return nil }
        guard let text = value as? String,
              Self.isoTime.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil,
              let date = CaptureStore.date(text) else { throw ToolError.invalid("\(name) must be an ISO 8601 time") }
        return CaptureStore.iso(date)
    }

    /// `from` and `to`, by default the hour (or as many as are given) up to now. A page that goes on
    /// from the last starts where that ended (`after`, empty for none): an hour before now has moved on
    /// since, and would skip some.
    private func span(_ args: [String: Any], hours: Double = 1, after: String) throws -> (String, String) {
        let end = try time(args, "to") ?? CaptureStore.iso(Date())
        return (try time(args, "from") ?? (after.isEmpty ? Self.time(end, back: 3600 * hours) : after), end)
    }

    /// Only an app whose name holds the letters given, in any case, when any are: bound twice. The app
    /// is a bundle ID, so "safari" finds com.apple.Safari.
    private static let inApp = "(? IS NULL OR instr(lower(COALESCE(source_app, '')), lower(?)) > 0)"

    /// Part of an app's name to look for; nil for every app.
    private func app(_ args: [String: Any]) throws -> String? {
        guard let value = args["app"], !(value is NSNull) else { return nil }
        guard let text = value as? String, !text.isEmpty else { throw ToolError.invalid("app must be text") }
        return text
    }

    /// Where a page starts: just after the capture the last page ended with, or at the beginning.
    private func after(_ args: [String: Any]) throws -> (at: String, sequence: Int) {
        guard let value = args["after"], !(value is NSNull) else { return ("", 0) }
        return try position(value as? String)
    }

    /// Where a capture this reader has read is, or was before it was revoked.
    private func position(_ captureId: String?) throws -> (at: String, sequence: Int) {
        guard let captureId, let place = try place(captureId) else { throw ToolError.invalid("after must be the id of a capture this server has read") }
        return place
    }

    /// Where a capture is: its time and sequence. One not in memory (from further back, or read by this
    /// server before it was last started) is looked up through the grant; nil for one the grant doesn't give.
    private func place(_ captureId: String) throws -> (at: String, sequence: Int)? {
        if let row = memory.rows("""
            SELECT captured_at, sequence FROM doc WHERE capture_id = ? UNION ALL SELECT captured_at, sequence FROM gone WHERE capture_id = ?
            """, captureId, captureId).first, let at = row[0] as? String, let sequence = row[1] as? Int { return (at, sequence) }
        guard let envelope = try serve("index", "index", [captureId]).first, let at = Self.parts(envelope).provenance["captured_at"] as? String else { return nil }
        return (at, Self.sequence(envelope))
    }

    private func limit(_ args: [String: Any], _ fallback: Int) throws -> Int {
        try whole(args, "limit") ?? fallback
    }

    /// A whole number, 1 or more; nil when it's not given. At most a billion, more than any store
    /// holds: one more than a limit is asked for, and mustn't overflow.
    private func whole(_ args: [String: Any], _ name: String) throws -> Int? {
        guard let value = args[name], !(value is NSNull) else { return nil }
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              number.doubleValue.isFinite, number.doubleValue >= 1, number.doubleValue == number.doubleValue.rounded() else {
            throw ToolError.invalid("\(name) must be a whole number, 1 or more")
        }
        return Int(min(number.doubleValue, 1_000_000_000))
    }
}

public enum ToolError: Error {
    case unknown(String)
    /// A malformed argument: the caller's error, answered as invalid params, and nothing is served.
    case invalid(String)
    /// What an answer was computed from kept changing while it was served: the caller can ask again.
    case changed(String)
}
