import Foundation
import XCTest
@testable import CaptureStore

/// The rules applied before disk, held to packages/schema/cases, as the reference is.
final class SharedCasesTests: XCTestCase {
    private func cases(_ name: String) throws -> [String: Any] {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../schema/cases/\(name).json").standardizedFileURL
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    }

    func testComputesSessionsAsTheCasesSay() throws {
        for c in try XCTUnwrap(cases("sessions")["cases"] as? [[String: Any]]) {
            let activity = try XCTUnwrap(c["activity"] as? [[String: Any]]).map {
                Sessions.Activity(id: $0["id"] as! String, at: $0["at"] as! String, state: $0["state"] as! String,
                                  app: $0["app"] as? String, window: $0["window"] as? String, excluded: $0["excluded"] as? Bool ?? false)
            }
            let expected = try XCTUnwrap(c["sessions"] as? [[String: Any]]).map {
                Sessions.Session(id: $0["id"] as! String, startedAt: $0["started_at"] as! String,
                                 endedAt: $0["ended_at"] as? String, captureIds: $0["capture_ids"] as! [String])
            }
            XCTAssertEqual(Sessions.of(activity, now: c["now"] as! String), expected, c["why"] as? String ?? "")
        }
    }

    func testHoldsTheSharedBuiltInLists() throws {
        let file = try cases("exclusion")
        XCTAssertEqual((file["system_apps"] as? [String: [String]])?["macos"], Exclusion.systemApps)
        XCTAssertEqual(file["self_windows"] as? [String], Exclusion.selfWindows)
    }

    func testParsesTheUsersListAsTheCasesSay() throws {
        for c in try XCTUnwrap(cases("exclusion")["parse"] as? [[String: Any]]) {
            XCTAssertEqual(Exclusion.parse(c["text"] as? String ?? ""), c["fragments"] as? [String])
        }
    }

    func testExcludesWhatTheCasesSay() throws {
        for c in try XCTUnwrap(cases("exclusion")["cases"] as? [[String: Any]]) {
            let excluded = Exclusion.isExcluded(app: c["app"] as? String ?? "", window: c["window"] as? String ?? "",
                                                fragments: c["fragments"] as? [String] ?? [])
            XCTAssertEqual(excluded, c["excluded"] as? Bool, c["why"] as? String ?? "")
        }
    }

    func testReadsNoListAsEmptyAndAnUnreadableOneAsNone() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        XCTAssertEqual(Exclusion.load(dir.appendingPathComponent("missing.txt").path), [])
        let unreadable = dir.appendingPathComponent("list.txt")
        try "Signal\n".write(to: unreadable, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: unreadable.path)
        XCTAssertNil(Exclusion.load(unreadable.path), "an unreadable list was taken for an empty one")
    }

    func testRedactsWhatTheCasesSay() throws {
        for c in try XCTUnwrap(cases("redaction")["cases"] as? [[String: Any]]) {
            let out = Redact.redact(c["input"] as? String ?? "")
            if let expected = c["output"] as? String { XCTAssertEqual(out, expected, c["name"] as? String ?? "") }
            for leak in c["must_not_contain"] as? [String] ?? [] {
                XCTAssertFalse(out.contains(leak), "leaked \(leak): \(out)")
            }
        }
    }

    func testKeepsOfAPagesAddressWhatTheCasesSay() throws {
        let file = try cases("source-url")
        for c in try XCTUnwrap(file["cases"] as? [[String: Any]]) {
            XCTAssertEqual(SourceURL.clean(c["input"] as? String), c["output"] as? String, c["name"] as? String ?? "")
        }
        XCTAssertEqual(SourceURL.maxLength, file["max_length"] as? Int)
        let long = "https://example.com/" + String(repeating: "a", count: 5000)
        XCTAssertEqual(SourceURL.clean(long)?.unicodeScalars.count, SourceURL.maxLength)
    }

    func testRedactsManyPrivateKeyStartsWithNoEndInLinearTime() {
        // A page can show thousands of them, unseen; each capture of it is redacted.
        let text = String(repeating: "-----BEGIN PRIVATE KEY-----\n", count: 8000)
        let started = Date()
        XCTAssertEqual(Redact.redact(text), "[PRIVATE_KEY]")
        XCTAssertLessThan(Date().timeIntervalSince(started), 1, "redaction runs in the capture path")
    }

    func testRedactsALongRunInLinearTime() {
        let started = Date()
        for run in [String(repeating: "x", count: 400_000), String(repeating: "7", count: 400_000), String(repeating: "a1.", count: 130_000)] {
            XCTAssertEqual(Redact.redact(run), run)
        }
        XCTAssertLessThan(Date().timeIntervalSince(started), 5, "redaction runs in the capture path")
    }

    private func playbackList(_ value: Any?) throws -> Playback.List {
        let list = try XCTUnwrap(value as? [String: [String]])
        return Playback.List(apps: list["apps"] ?? [], domains: list["domains"] ?? [], titles: list["titles"] ?? [], browsers: list["browsers"] ?? [])
    }

    private func seen(_ value: Any?) -> Playback.Seen {
        let o = value as? [String: String] ?? [:]
        return Playback.Seen(bundle: o["bundle"], title: o["title"], url: o["url"])
    }

    func testTheDefaultPlaybackListIsTheSharedOne() throws {
        XCTAssertEqual(Playback.parse(Playback.defaultList), try playbackList(cases("playback")["default_list"]))
    }

    func testParsesThePlaybackListAsTheCasesSay() throws {
        for c in try XCTUnwrap(cases("playback")["parse"] as? [[String: Any]]) {
            XCTAssertEqual(Playback.parse(c["text"] as? String ?? ""), try playbackList(c["list"]), c["text"] as? String ?? "")
        }
    }

    func testMatchesPlaybackAsTheCasesSay() throws {
        let file = try cases("playback")
        let list = try playbackList(file["default_list"])
        for c in try XCTUnwrap(file["cases"] as? [[String: Any]]) {
            let match = Playback.match(front: seen(c["front"]), windows: (c["windows"] as? [Any] ?? []).map { seen($0) }, list: list)
            let expected = (c["match"] as? [String: String]).map { Playback.Match(by: Playback.Match.By(rawValue: $0["by"]!)!, rule: $0["rule"]!) }
            XCTAssertEqual(match, expected, c["why"] as? String ?? "")
        }
    }

    func testReadsNoPlaybackListAsTheDefaultAndAnUnreadableOneAsNone() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        XCTAssertEqual(Playback.load(dir.appendingPathComponent("missing.txt").path), Playback.parse(Playback.defaultList))
        let emptied = dir.appendingPathComponent("emptied.txt")
        try "# nothing\n".write(to: emptied, atomically: true, encoding: .utf8)
        XCTAssertEqual(Playback.load(emptied.path), Playback.List(), "a list the person emptied is theirs, not the default")
        let unreadable = dir.appendingPathComponent("list.txt")
        try "app: com.apple.TV\n".write(to: unreadable, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: unreadable.path)
        XCTAssertNil(Playback.load(unreadable.path), "an unreadable list was taken for an empty one")
    }
}
