import Foundation

/// Codex's config is TOML, which holds more than this needs to understand: only the table that
/// names our server is found, and replaced, as lines of text. Everything else stays as it was,
/// comments included, and so does any setting of our own table that Connect doesn't write. A config
/// that says it in a way this can't be sure of is refused.
struct CodexConfig {
    /// The entry there now; nil when there's none.
    let entry: (command: String?, args: [String])?
    private let rest: [String]
    /// What else our table holds (`enabled`, `enabled_tools`, comments), kept.
    private let extra: [String]

    struct Unclear: Error { let why: String }

    private static let table = "mcp_servers"

    init(_ text: String) throws {
        // Lines are split at \n below, and \r\n is one character to Swift.
        guard !text.utf8.contains(13) else { throw Unclear(why: "its lines end the Windows way") }
        var rest: [String] = []
        var ours: [String] = []
        var found = 0
        /// The table the lines are in: none at the top.
        var path: [String] = []
        var state = State()
        for line in text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init) {
            // Inside a string or an array of several lines, nothing is a header or a key.
            if state.isClosed, let header = Self.header(line) {
                if path == [Self.table, serverName] { Self.giveBack(&ours, to: &rest) }
                path = header.path
                // Escaped, a name could be ours without looking it.
                guard !path.contains(where: { $0.contains("\\") }) else { throw Unclear(why: "a table's name in it is written with escapes") }
                if path.starts(with: [Self.table, serverName]) {
                    guard path.count == 2, !header.array else { throw Unclear(why: "its \(serverName) entry has tables of its own") }
                    found += 1
                    // The header itself is written anew.
                    state = State()
                    continue
                }
            } else if state.isClosed, path.count < 2, let key = Self.key(line) {
                // [mcp_servers] with presence-capture = …, or mcp_servers = … with no table at all.
                if (path.isEmpty && key.first == Self.table) || (path + key).starts(with: [Self.table, serverName]) {
                    throw Unclear(why: "its servers aren't each in a table of their own")
                }
            }
            state.read(line)
            if path == [Self.table, serverName] { ours.append(line) } else { rest.append(line) }
        }
        guard state.isClosed else { throw Unclear(why: "a string or a list in it never ends") }
        guard found <= 1 else { throw Unclear(why: "it has more than one \(serverName) entry") }
        if found == 0 {
            entry = nil
            extra = []
        } else {
            Self.giveBack(&ours, to: &rest)
            let read = try Self.read(ours)
            entry = (command: read.command, args: read.args)
            extra = read.extra
        }
        self.rest = rest
    }

    /// The config with this entry in place of the one there, at its end.
    func text(with entry: ServerEntry) -> String {
        var kept = rest
        while let last = kept.last, Self.isBlank(last) { kept.removeLast() }
        let block = ["[\(Self.table).\(serverName)]", "command = \(Self.string(entry.command))",
                     "args = [\(entry.args.map(Self.string).joined(separator: ", "))]"] + extra
        return (kept.isEmpty ? "" : kept.joined(separator: "\n") + "\n\n") + block.joined(separator: "\n") + "\n"
    }

    /// A TOML basic string is a JSON one, for the characters a path can hold.
    private static func string(_ text: String) -> String { PrettyJSON.scalar(text) }

    private static func isBlank(_ line: String) -> Bool { line.allSatisfy(\.isWhitespace) }
    private static func isComment(_ line: String) -> Bool { line.first { !$0.isWhitespace } == "#" }

    /// A comment after our table's last setting is about what follows, so it stays there.
    private static func giveBack(_ ours: inout [String], to rest: inout [String]) {
        // Past the last line of a setting, however many lines each runs on for.
        var (end, state) = (0, State())
        for (i, line) in ours.enumerated() {
            let begins = state.isClosed
            state.read(line)
            if !begins || !(isComment(line) || isBlank(line)) { end = i + 1 }
        }
        if let comment = ours[end...].firstIndex(where: isComment) { rest += ours[comment...] }
        ours.removeSubrange(end...)
    }

    // MARK: Reading lines

    /// What's still open after the lines so far: a string of several lines, by the quotes that will
    /// close it, and how many brackets.
    private struct State {
        var string: String?
        var depth = 0
        var isClosed: Bool { string == nil && depth == 0 }

        mutating func read(_ line: String) {
            var left = Substring(line)
            while !left.isEmpty {
                if let quotes = string {
                    // A backslash escapes in "…", and not in '…'.
                    if quotes == "\"\"\"", left.first == "\\" { left = left.dropFirst(2); continue }
                    guard left.hasPrefix(quotes) else { left = left.dropFirst(); continue }
                    left = left.dropFirst(3)
                    string = nil
                    // Up to two quotes more are the end of what it holds.
                    for _ in 0..<2 where left.first == quotes.first { left = left.dropFirst() }
                } else if left.hasPrefix("\"\"\"") || left.hasPrefix("'''") {
                    string = String(left.prefix(3))
                    left = left.dropFirst(3)
                } else if left.first == "\"" || left.first == "'" {
                    left = CodexConfig.quoted(left)?.after ?? ""
                } else if left.first == "#" {
                    return
                } else {
                    if left.first == "[" || left.first == "{" { depth += 1 }
                    if left.first == "]" || left.first == "}" { depth -= 1 }
                    left = left.dropFirst()
                }
            }
        }
    }

    /// The string of one line that `text` begins with, and what's after it; nil when it never ends.
    private static func quoted(_ text: Substring) -> (value: String, after: Substring)? {
        guard let quote = text.first else { return nil }
        var (left, value) = (text.dropFirst(), "")
        while let character = left.first {
            left = left.dropFirst()
            if character == quote { return (value, left) }
            if character == "\\", quote == "\"", let escaped = left.first {
                value += "\\"
                value.append(escaped)
                left = left.dropFirst()
            } else {
                value.append(character)
            }
        }
        return nil
    }

    /// The key that `text` begins with (`a.b`, `"a".b`), a part at a time, and what's after it.
    private static func keyPath(_ text: Substring) -> (path: [String], after: Substring)? {
        var (left, path) = (text, [String]())
        while true {
            left = left.drop(while: \.isWhitespace)
            if left.first == "\"" || left.first == "'" {
                guard let part = quoted(left) else { return nil }
                path.append(part.value)
                left = part.after
            } else {
                let bare = left.prefix { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }
                guard !bare.isEmpty else { return nil }
                path.append(String(bare))
                left = left.dropFirst(bare.count)
            }
            left = left.drop(while: \.isWhitespace)
            guard left.first == "." else { return (path, left) }
            left = left.dropFirst()
        }
    }

    /// The table a line opens; nil for any other line.
    private static func header(_ line: String) -> (path: [String], array: Bool)? {
        var left = line.drop(while: \.isWhitespace)
        guard left.first == "[" else { return nil }
        let array = left.hasPrefix("[[")
        guard let key = keyPath(left.dropFirst(array ? 2 : 1)), key.after.hasPrefix(array ? "]]" : "]") else { return nil }
        left = key.after.dropFirst(array ? 2 : 1).drop(while: \.isWhitespace)
        return left.isEmpty || left.first == "#" ? (key.path, array) : nil
    }

    /// The key a line sets; nil for any other line.
    private static func key(_ line: String) -> [String]? {
        guard let key = keyPath(Substring(line)), key.after.first == "=" else { return nil }
        return key.path
    }

    /// Our table's settings: the command and arguments, which say what grant it reads through and
    /// where, and every other line as it is.
    private static func read(_ lines: [String]) throws -> (command: String?, args: [String], extra: [String]) {
        var (command, args, extra) = (String?.none, [String](), [String]())
        var i = 0
        while i < lines.count {
            // A setting runs on until what it opened is closed.
            var state = State()
            var setting: [String] = []
            repeat {
                state.read(lines[i])
                setting.append(lines[i])
                i += 1
            } while !state.isClosed && i < lines.count
            guard !isBlank(setting[0]), !isComment(setting[0]) else { extra += setting; continue }
            guard let key = Self.key(setting[0]), let name = key.first else { throw Unclear(why: "its \(serverName) entry can't be read") }
            guard name != "env" else { throw Unclear(why: "its \(serverName) entry has an environment of its own") }
            guard name == "command" || name == "args" else { extra += setting; continue }
            let text = setting.joined(separator: "\n")
            let value = text[text.index(after: text.firstIndex(of: "=") ?? text.startIndex)...]
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .replacingOccurrences(of: ",\\s*\\]$", with: "]", options: .regularExpression)
            let parsed = try? JSONSerialization.jsonObject(with: Data(value.utf8), options: [.fragmentsAllowed])
            if key == ["command"], let text = parsed as? String { command = text }
            else if key == ["args"], let list = parsed as? [String] { args = list }
            else { throw Unclear(why: "its \(serverName) entry's \(name) can't be read") }
        }
        while let last = extra.last, isBlank(last) { extra.removeLast() }
        return (command, args, extra)
    }
}
