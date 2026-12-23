import AppKit
import CaptureConnect
import CaptureStore
import UniformTypeIdentifiers

/// Connect an Agent… (R2): what `pcap connect` does, through the same CaptureConnect code. The
/// agent gets a grant of its own and `pcap-mcp` in its MCP config. The change is shown, with its
/// diff, and asked about first, with the choice of apps to hide from the agent; the config is copied
/// aside before it's written.
enum ConnectAgent {
    /// What a connection from the menu may read: standard captures of every type, for 30 days, from
    /// every app but those hidden from it.
    static let days = 30

    /// One connection at a time from the menu (read and written on the main thread).
    private static var connecting = false
    /// Entered while a connection's work is under way, so quitting waits for it to finish or roll back.
    static let underWay = DispatchGroup()
    /// The app is going: a result is logged, not shown.
    static var quitting = false

    /// `storePath` is the app's store, named in the entry by its absolute path.
    ///
    /// The work runs off the main thread: the store, another connection's turn and `claude` can each
    /// take a while, and the main thread is where locking, sleep and Pause are heard. Only the
    /// confirmation and the result are shown on it.
    static func run(_ client: Client, store: CaptureStore, storePath: String, log: @escaping @Sendable (String) -> Void) {
        NSApp.activate(ignoringOtherApps: true)
        guard !connecting else { return tell("A connection is under way", "Finish it before starting another.") }
        // Beside the app's own executable: Contents/MacOS in the bundle, the build folder in development.
        guard let server = Bundle.main.executableURL?.deletingLastPathComponent().appendingPathComponent("pcap-mcp").path,
              FileManager.default.isExecutableFile(atPath: server) else {
            return tell("Nothing was connected", "pcap-mcp, the server agents start, isn't in the app. Reinstall Presence Capture.")
        }
        let grant = NewGrant(clientId: client.rawValue, expiresAt: Date().addingTimeInterval(Double(days) * 86_400))
        let path = URL(fileURLWithPath: storePath).standardizedFileURL.path
        // pcap by its full path, for any command shown: a DMG install doesn't put it on PATH.
        let pcap = URL(fileURLWithPath: server).deletingLastPathComponent().appendingPathComponent("pcap").path
        connecting = true
        underWay.enter()
        DispatchQueue.global(qos: .userInitiated).async {
            defer { underWay.leave() }
            let result = Result {
                try connect(client, store: store, grant: grant, connector: Connector(pcap: pcap),
                            entry: { ServerEntry(pcapMCP: server, grantId: $0, store: path) })
            }
            // Kept before anything is shown: a grant left able to read is never lost to a Quit.
            let warning = warning(result, client: client)
            if let warning { Unseen.keep(warning) }
            // Whether a grant left active is one Agents Read… can withdraw: one in this store.
            let leftHere = (try? result.get()?.stillActive).flatMap { left in
                left.flatMap { left in try? store.grants().contains { $0.grantId == left.grantId && $0.isActive() } }
            } ?? false
            DispatchQueue.main.async {
                connecting = false
                show(result, client: client, leftHere: leftHere, log: log)
                if let warning, !quitting { Unseen.seen(warning) }
            }
        }
    }

    /// Connects, showing the change first. Hide Apps… there withdraws the grant just issued, asks
    /// which apps, and shows the change again with a grant that hides them. Called off the main thread.
    private static func connect(_ client: Client, store: CaptureStore, grant: NewGrant, connector: Connector,
                                entry: (String) -> ServerEntry) throws -> Connection? {
        var hiding = HiddenApps()
        while true {
            var shown: ConnectPlan?
            var wantsApps = false
            let connection = try connector.connect(client, store: store, grant: grant, keepLimits: true, hiding: hiding, entry: entry, confirm: { plan in
                shown = plan
                return DispatchQueue.main.sync { ask { confirm(plan, grant: grant, hideApps: &wantsApps) } }
            })
            guard connection == nil, wantsApps, let plan = shown else { return connection }
            let choices = HiddenApps.choices(captured: try store.appsByUse(), hidden: plan.hiddenApps, name: appName)
            guard let chosen = DispatchQueue.main.sync(execute: { chooseApps(client, choices) }) else { return nil }
            hiding.choose(chosen, from: plan.hiddenApps)
        }
    }

    /// Whether a confirmation is on screen now: Quit ends it.
    static var confirming = false

    /// Asks with `show`, unless the app is quitting: then the answer is no, and nothing is shown.
    static func ask(_ show: () -> Bool) -> Bool {
        guard !quitting else { return false }
        confirming = true
        defer { confirming = false }
        return show()
    }

    /// A grant left able to read, said in words with the command that revokes it: never only logged.
    static func warning(_ result: Result<Connection?, Error>, client: Client) -> String? {
        switch result {
        case .success(let connection?):
            guard let left = connection.stillActive else { return nil }
            return "Connecting \(client.name) left the grant of the connection it replaced, \(left.grantId), able to read (\(left.why)). Revoke it in Terminal:\n\(left.revoke)"
        case .failure(let error as ConnectError):
            guard case .grantLeft = error else { return nil }
            return "Connecting \(client.name) failed, and left a grant able to read. \(error)"
        default:
            return nil
        }
    }

    private static func show(_ result: Result<Connection?, Error>, client: Client, leftHere: Bool, log: (String) -> Void) {
        if quitting {
            log((try? result.get()).map { $0 == nil ? "connect.declined client=\(client.rawValue)" : "connect.done client=\(client.rawValue)" }
                ?? "connect.failed client=\(client.rawValue)")
            // Not shown now, as the app is going: a warning was kept, to be shown at the next launch.
            if warning(result, client: client) != nil { log("connect.warning_kept client=\(client.rawValue)") }
            return
        }
        NSApp.activate(ignoringOtherApps: true)
        switch result {
        case .success(nil):
            log("connect.declined client=\(client.rawValue)")
        case .success(let connection?):
            log("connect.done client=\(client.rawValue) replaced=\(connection.revoked != nil)")
            var said = ["\(client.name) reads Presence Capture through a grant of its own until \(date(connection.expiresAt)). Withdraw it any time in Agents Read….",
                        client.afterward]
            if let backup = connection.backup { said.append("Its config as it was is copied to \(backup.path).") }
            if connection.revoked != nil { said.append("The grant of the connection it replaced is withdrawn.") }
            if let left = connection.stillActive {
                log("connect.replaced_grant_left client=\(client.rawValue)")
                said.append("The grant of the connection it replaced couldn't be withdrawn (\(left.why)), and can still read. "
                    + (leftHere ? "Withdraw it in Agents Read…, or with:\n\(left.revoke)" : "It isn't in this store, so Agents Read… can't withdraw it. In Terminal:\n\(left.revoke)"))
            }
            tell("\(client.name) is connected", said.joined(separator: "\n\n"))
        case .failure(ConnectError.claudeNotFound):
            log("connect.failed client=\(client.rawValue) why=no_claude")
            tell("Claude Code's command wasn't found", "Nothing was connected. Install Claude Code, then choose Connect an Agent → Claude Code again.")
        case .failure(let error):
            log("connect.failed client=\(client.rawValue)")
            tell("Nothing was connected", "\(error)")
        }
    }

    /// The change, as `pcap connect` shows it: what the agent may read, the file, and the diff.
    /// `hideApps` is set when the person asked to choose apps first.
    private static func confirm(_ plan: ConnectPlan, grant: NewGrant, hideApps: inout Bool) -> Bool {
        let alert = NSAlert()
        alert.messageText = "Connect \(plan.client.name) to Presence Capture?"
        var said = ["\(plan.client.name) gets a grant of its own: what you capture at the standard level, of every kind, until \(date(grant.expiresAt)).",
                    "This changes \(plan.file.path)\(plan.client == .claudeCode ? ", through Claude Code's own `claude mcp` command" : "")."]
        if FileManager.default.fileExists(atPath: plan.file.path) { said.append("It's copied aside first, beside itself.") }
        if plan.replacing != nil { said.append("It replaces the connection already there, and withdraws that one's grant.") }
        if !plan.hiddenApps.isEmpty {
            said.append("Hidden from it: \(plan.hiddenApps.map(appName).joined(separator: ", ")). It can still tell you were in an app it isn't shown, but not which.")
        }
        if !plan.shownAgain.isEmpty { said.append("No longer hidden from it: \(plan.shownAgain.map(appName).joined(separator: ", ")).") }
        said += plan.notes
        alert.informativeText = said.joined(separator: "\n\n")
        alert.accessoryView = diffView(plan.diff)
        alert.addButton(withTitle: "Connect")
        alert.addButton(withTitle: "Cancel")
        alert.addButton(withTitle: "Hide Apps…")
        NSApp.activate(ignoringOtherApps: true)
        let answer = alert.runModal()
        hideApps = answer == .alertThirdButtonReturn
        return answer == .alertFirstButtonReturn
    }

    /// Asks which apps to hide from `client`: `choices` as the person leaves them, as they were on
    /// Cancel, nil when the app is quitting. Nothing is changed here.
    private static func chooseApps(_ client: Client, _ choices: [AppChoice]) -> [AppChoice]? {
        var now = choices
        while true {
            var another = false
            let done = ask { showApps(client, &now, another: &another) }
            if quitting { return nil }
            if done { return now }
            guard another else { return choices }
            var apps: [URL] = []
            _ = ask {
                apps = openApps()
                return true
            }
            for app in apps {
                let name = FileManager.default.displayName(atPath: app.path)
                guard let id = Bundle(url: app)?.bundleIdentifier else {
                    _ = ask {
                        tell("\(name) can't be hidden", "It has no bundle identifier, which is how a grant names an app.")
                        return true
                    }
                    continue
                }
                HiddenApps.tick(id, name: appName(id), in: &now)
            }
        }
    }

    /// The list, ticked where an app is hidden. True for Done; `another` is set for Another App….
    private static func showApps(_ client: Client, _ choices: inout [AppChoice], another: inout Bool) -> Bool {
        let alert = NSAlert()
        alert.messageText = "Which apps should \(client.name) not see?"
        var said = ["Nothing captured in an app you tick is given to \(client.name). It can still tell you were in an app it isn't shown, but not which. Speech from the microphone or the Mac's sound isn't tied to an app, so it isn't hidden.",
                    "Capture goes on as before, and other agents aren't changed. You're shown the change again before it's made."]
        if choices.isEmpty { said.append("Nothing has been captured in an app yet. Another App… picks one from this Mac.") }
        alert.informativeText = said.joined(separator: "\n\n")
        let boxes = choices.map { app -> NSButton in
            let box = NSButton(checkboxWithTitle: app.name, target: nil, action: nil)
            box.state = app.isHidden ? .on : .off
            box.toolTip = app.id
            return box
        }
        if !boxes.isEmpty { alert.accessoryView = listView(boxes) }
        alert.addButton(withTitle: "Done")
        alert.addButton(withTitle: "Cancel")
        alert.addButton(withTitle: "Another App…")
        NSApp.activate(ignoringOtherApps: true)
        let answer = alert.runModal()
        for (index, box) in boxes.enumerated() { choices[index].isHidden = box.state == .on }
        another = answer == .alertThirdButtonReturn
        return answer == .alertFirstButtonReturn
    }

    /// Checkboxes a row each, scrolled to the first.
    private static func listView(_ boxes: [NSButton]) -> NSView {
        let row: CGFloat = 22
        let height = CGFloat(boxes.count) * row + 12
        let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 420, height: min(height + 4, 220)))
        scroll.borderType = .bezelBorder
        scroll.hasVerticalScroller = true
        let list = NSView(frame: NSRect(x: 0, y: 0, width: 400, height: height))
        for (index, box) in boxes.enumerated() {
            // From the top: a view's y runs up from its bottom.
            box.frame = NSRect(x: 8, y: height - 6 - CGFloat(index + 1) * row, width: 380, height: row)
            list.addSubview(box)
        }
        scroll.documentView = list
        list.scroll(NSPoint(x: 0, y: max(0, height - scroll.frame.height)))
        return scroll
    }

    /// Apps picked from the disk, for one nothing has been captured in yet.
    private static func openApps() -> [URL] {
        let panel = NSOpenPanel()
        panel.directoryURL = URL(fileURLWithPath: "/Applications", isDirectory: true)
        panel.allowedContentTypes = [.applicationBundle]
        panel.allowsMultipleSelection = true
        panel.prompt = "Hide"
        return panel.runModal() == .OK ? panel.urls : []
    }

    /// An app's name as the Finder shows it, from its bundle id; the id itself when it isn't on this Mac.
    static func appName(_ id: String) -> String {
        guard let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) else { return id }
        let name = FileManager.default.displayName(atPath: app.path)
        return name.hasSuffix(".app") ? String(name.dropLast(4)) : name
    }

    private static func diffView(_ diff: String) -> NSView {
        let scroll = NSTextView.scrollableTextView()
        scroll.frame = NSRect(x: 0, y: 0, width: 520, height: 220)
        scroll.borderType = .bezelBorder
        let text = scroll.documentView as! NSTextView
        text.isEditable = false
        text.font = .monospacedSystemFont(ofSize: NSFont.smallSystemFontSize, weight: .regular)
        let styled = NSMutableAttributedString()
        for line in diff.split(separator: "\n", omittingEmptySubsequences: false) {
            let color: NSColor = line.hasPrefix("+") ? .systemGreen : line.hasPrefix("-") ? .systemRed : .secondaryLabelColor
            styled.append(NSAttributedString(string: line + "\n", attributes: [.foregroundColor: color, .font: text.font!]))
        }
        text.textStorage?.setAttributedString(styled)
        return scroll
    }

    private static func tell(_ title: String, _ text: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = text
        alert.runModal()
    }

    static func date(_ date: Date) -> String {
        date.formatted(date: .abbreviated, time: .omitted)
    }
}
