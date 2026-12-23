/// An app that can be hidden from an agent: its bundle id, as captures name it, and its name.
public struct AppChoice: Equatable, Sendable {
    public let id: String
    public let name: String
    public var isHidden: Bool
}

/// What the person changed about the apps hidden from an agent: the ones they hid, and the ones
/// they showed again. It's kept as changes, not as the whole list, so an app hidden by something
/// else meanwhile stays hidden: only an app the person unticked is ever shown again.
public struct HiddenApps: Equatable, Sendable {
    public private(set) var hide: [String] = []
    public private(set) var show: [String] = []

    public init() {}

    /// Notes `choices`, as the person left them, from a list that showed `hidden` as hidden. Every app
    /// left ticked is one to hide, whatever is hidden by the time it's applied; one left unticked is
    /// only shown again if it was ticked.
    public mutating func choose(_ choices: [AppChoice], from hidden: [String]) {
        for app in choices where app.isHidden || Self.contains(hidden, app.id) {
            hide.removeAll { Self.same($0, app.id) }
            show.removeAll { Self.same($0, app.id) }
            if app.isHidden { hide.append(app.id) } else { show.append(app.id) }
        }
    }

    /// The apps to hide, for a grant that would otherwise hide `hidden`.
    public func applied(to hidden: [String]) -> [String] {
        let kept = hidden.filter { !Self.contains(show, $0) }
        return kept + hide.filter { !Self.contains(kept, $0) }
    }

    /// The apps to choose from: the hidden ones first, then those with captures, in the order given.
    /// Two apps with one name are told apart by their ids.
    public static func choices(captured: [String], hidden: [String], name: (String) -> String) -> [AppChoice] {
        var apps: [AppChoice] = []
        for id in hidden + captured where !apps.contains(where: { same($0.id, id) }) {
            apps.append(AppChoice(id: id, name: name(id), isHidden: contains(hidden, id)))
        }
        return apps.map { app in
            let shared = apps.filter { $0.name == app.name }.count > 1
            return shared && app.name != app.id ? AppChoice(id: app.id, name: "\(app.name) (\(app.id))", isHidden: app.isHidden) : app
        }
    }

    /// Ticks one app, adding it first when it isn't there: one nothing has been captured in yet.
    public static func tick(_ id: String, name: String, in choices: inout [AppChoice]) {
        if let index = choices.firstIndex(where: { same($0.id, id) }) {
            choices[index].isHidden = true
        } else {
            choices.insert(AppChoice(id: id, name: name, isHidden: true), at: 0)
        }
    }

    static func contains(_ ids: [String], _ id: String) -> Bool { ids.contains { same($0, id) } }

    /// Whether a grant takes two ids for one app: SQLite's NOCASE, which folds ASCII letters only.
    static func same(_ a: String, _ b: String) -> Bool { folded(a) == folded(b) }

    private static func folded(_ id: String) -> [UInt8] {
        id.utf8.map { $0 >= 65 && $0 <= 90 ? $0 + 32 : $0 }
    }
}
