import Foundation

/// Codex's config is TOML, which holds more than this needs to understand: only the table that
/// names our server is found, and replaced, as lines of text. Everything else stays as it was, byte
/// for byte, comments included. A config that says it in a way this can't be sure of is refused.
struct CodexConfig {
    /// The entry there now; nil when there's none.
    let entry: (command: String?, args: [String])?
    private let rest: [String]

    struct Unclear: Error { let why: String }

    private static let table = "mcp_servers"
    private static let headers = ["[\(table).\(serverName)]", "[\(table).\"\(serverName)\"]", "[\(table).'\(serverName)']"]

    init(_ text: String) throws {
        // Lines are split at \n below, and \r\n is one character to Swift.
        guard !text.utf8.contains(13) else { throw Unclear(why: "its lines end the Windows way") }
        var rest: [String] = []
        var ours: [String] = []
        var found = 0
        var inOurs = false
        var string: String?
        var atRoot = true
        for line in text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init) {
            // Inside a string of several lines, nothing is a header.
            if string == nil, let header = Self.header(line) {
                atRoot = false
                // A comment above the next table is about that table, so it stays.
                if inOurs {
                    let end = (ours.lastIndex { !Self.isComment($0) && !Self.isBlank($0) } ?? 0) + 1
                    if let comment = ours[end...].firstIndex(where: Self.isComment) {
                        rest += ours[comment...]
                        ours.removeSubrange(comment...)
                    }
                }
                inOurs = Self.headers.contains(header)
                if inOurs { found += 1 }
                if !inOurs, Self.headers.contains(where: { header.hasPrefix(String($0.dropLast()) + ".") }) {
                    throw Unclear(why: "its \(serverName) entry has settings of its own (\(header))")
                }
            } else if string == nil {
                let key = line.prefix { $0 != "=" }.filter { !$0.isWhitespace && $0 != "\"" && $0 != "'" }
                let table = Self.table
                let inTable = !atRoot && !inOurs && rest.last(where: { Self.header($0) != nil }).flatMap(Self.header) == "[\(table)]"
                if line.contains("="), (atRoot && (key == table || key.hasPrefix(table + "."))) || (inTable && (key == serverName || key.hasPrefix(serverName + "."))) {
                    throw Unclear(why: "its servers aren't each in a table of their own")
                }
            }
            string = Self.openString(after: line, in: string)
            if inOurs { ours.append(line) } else { rest.append(line) }
        }
        guard string == nil else { throw Unclear(why: "a string in it never ends") }
        guard found <= 1 else { throw Unclear(why: "it has more than one \(serverName) entry") }
        self.rest = rest
        entry = found == 0 ? nil : try Self.read(ours.dropFirst())
    }

    /// The config with this entry in place of the one there, at its end.
    func text(with entry: ServerEntry) -> String {
        var kept = rest
        while let last = kept.last, Self.isBlank(last) { kept.removeLast() }
        let block = """
            [\(Self.table).\(serverName)]
            command = \(Self.string(entry.command))
            args = [\(entry.args.map(Self.string).joined(separator: ", "))]

            """
        return (kept.isEmpty ? "" : kept.joined(separator: "\n") + "\n\n") + block
    }

    private static func isBlank(_ line: String) -> Bool { line.allSatisfy(\.isWhitespace) }
    private static func isComment(_ line: String) -> Bool { line.first { !$0.isWhitespace } == "#" }

    /// A TOML basic string is a JSON one, for the characters a path can hold.
    private static func string(_ text: String) -> String { PrettyJSON.scalar(text) }

    /// A line that opens a table, as written but without space or a comment; nil for any other.
    private static func header(_ line: String) -> String? {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard trimmed.hasPrefix("["), let close = trimmed.lastIndex(of: "]") else { return nil }
        let after = trimmed[trimmed.index(after: close)...].trimmingCharacters(in: .whitespaces)
        guard after.isEmpty || after.hasPrefix("#"), !trimmed[..<close].contains(",") else { return nil }
        return trimmed[...close].filter { !$0.isWhitespace }
    }

    /// The string of several lines still open after this one, by the quotes that will close it.
    private static func openString(after line: String, in open: String?) -> String? {
        var open = open
        var left = Substring(line)
        while !left.isEmpty {
            if let quotes = open {
                guard let end = left.range(of: quotes) else { return open }
                left = left[end.upperBound...]
                open = nil
            } else if left.hasPrefix("\"\"\"") || left.hasPrefix("'''") {
                open = String(left.prefix(3))
                left = left.dropFirst(3)
            } else if let quote = left.first, quote == "\"" || quote == "'" {
                // A string of one line: past its end, minding what's escaped.
                left = left.dropFirst()
                while let character = left.first, character != quote {
                    left = left.dropFirst(character == "\\" && quote == "\"" ? 2 : 1)
                }
                left = left.dropFirst()
            } else if left.first == "#" {
                return nil
            } else {
                left = left.dropFirst()
            }
        }
        return open
    }

    /// The command and arguments in our table's lines: which grant it reads through, and where.
    private static func read(_ lines: ArraySlice<String>) throws -> (command: String?, args: [String]) {
        var command: String?
        var args: [String] = []
        var pending: (key: String, value: String)?
        for line in lines {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if let open = pending {
                pending = (open.key, open.value + "\n" + trimmed)
            } else {
                if trimmed.isEmpty || trimmed.hasPrefix("#") { continue }
                guard let equals = trimmed.firstIndex(of: "=") else { throw Unclear(why: "its \(serverName) entry can't be read") }
                pending = (trimmed[..<equals].trimmingCharacters(in: .whitespaces), trimmed[trimmed.index(after: equals)...].trimmingCharacters(in: .whitespaces))
            }
            guard let (key, value) = pending else { continue }
            switch key {
            case "command", "args":
                // An array over several lines ends with its bracket.
                if key == "args", !value.hasSuffix("]") { continue }
                let json = value.replacingOccurrences(of: ",\\s*\\]$", with: "]", options: .regularExpression)
                let parsed = try? JSONSerialization.jsonObject(with: Data(json.utf8), options: [.fragmentsAllowed])
                if key == "command", let text = parsed as? String { command = text }
                else if key == "args", let list = parsed as? [String] { args = list }
                else { throw Unclear(why: "its \(serverName) entry's \(key) can't be read") }
            case "env": throw Unclear(why: "its \(serverName) entry has an environment of its own")
            default: break
            }
            pending = nil
        }
        guard pending == nil else { throw Unclear(why: "its \(serverName) entry can't be read") }
        return (command, args)
    }
}
