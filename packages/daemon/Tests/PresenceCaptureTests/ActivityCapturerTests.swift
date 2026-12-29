@testable import CaptureStore
import CryptoKit
import Foundation
@testable import PresenceCapture
import XCTest

final class ActivityCapturerTests: XCTestCase {
    private final class Lines: @unchecked Sendable {
        private let lock = NSLock()
        private var all: [String] = []
        var lines: [String] { lock.withLock { all } }
        func write(_ line: String) { lock.withLock { all.append(line) } }
    }

    /// While the app and window are being read, the person forgets the last minute from another
    /// process. What was read is stamped when it was seen, inside the minute forgotten, so the store
    /// refuses it; stamped when it's written, it would land after the Forget and be kept.
    func testWhatsReadWhileItsForgottenIsRefused() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let path = dir.appendingPathComponent("store.sqlite").path
        let key = SymmetricKey(size: .bits256)
        let store = try CaptureStore(path: path, masterKey: key)
        let forgetter = try CaptureStore(path: path, masterKey: key)
        let log = Lines()
        var forgetWhileReading = true
        let capturer = ActivityCapturer(store: store, log: { log.write($0) }) {
            if forgetWhileReading {
                let now = Date()
                do { try forgetter.revoke(scopeKind: "time_range", scopeValue: "\(CaptureStore.iso(now.addingTimeInterval(-60)))/\(CaptureStore.iso(now))") } catch { XCTFail("forget failed: \(error)") }
                // Reading takes a moment more after the Forget lands.
                Thread.sleep(forTimeInterval: 0.02)
            }
            return .init(locked: false, idle: 0, app: ("Notes", "com.apple.Notes"), window: "Plans")
        }

        capturer.tick(fragments: [], seesScreen: true)
        capturer.flush()
        XCTAssertEqual(try store.rows("SELECT COUNT(*) FROM capture_event").first?.int(0), 0, "activity read during a Forget was kept")
        XCTAssertEqual(log.lines, ["append.refused_revoked kind=activity"])

        // The same activity, seen after the Forget, is kept: it was the moment that was refused, not the activity.
        forgetWhileReading = false
        capturer.tick(fragments: [], seesScreen: true)
        capturer.flush()
        XCTAssertEqual(try store.rows("SELECT COUNT(*) FROM capture_event").first?.int(0), 1)
    }

    func testManualPauseDrainsOnlyAlreadyObservedActivity() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = try CaptureStore(path: dir.appendingPathComponent("store.sqlite").path, masterKey: SymmetricKey(size: .bits256))
        let holding = HoldState()
        var reads = 0
        let capturer = ActivityCapturer(store: store, holding: holding, log: { XCTFail($0) }) {
            reads += 1
            return .init(locked: false, idle: 0, app: ("Notes", "com.apple.Notes"), window: "Plans for test@example.org")
        }
        func count() throws -> Int? { try store.rows("SELECT COUNT(*) FROM capture_event").first?.int(0) }

        for resumeEarly in [false, true] {
            let before = holding.now.holds
            XCTAssertTrue(holding.admitsScreen(since: before))
            store.lock.withLock {
                capturer.tick(fragments: [], seesScreen: true)
                holding.set(true, manualPause: true)
                capturer.reset()
                capturer.tick(fragments: [], seesScreen: true)
                if resumeEarly { holding.set(false) }
            }
            capturer.flush()
            XCTAssertFalse(holding.admitsScreen(since: before), "pending screen work was not invalidated")
            XCTAssertEqual(reads, before + 1, "sampled a window while paused")
            XCTAssertEqual(try count(), before + 1)
            holding.set(false)
        }
    }

    func testPauseDuringAnObservationDiscardsItEvenAfterResume() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = try CaptureStore(path: dir.appendingPathComponent("store.sqlite").path, masterKey: SymmetricKey(size: .bits256))
        let holding = HoldState()
        let capturer = ActivityCapturer(store: store, holding: holding, log: { XCTFail($0) }) {
            holding.set(true, manualPause: true)
            holding.set(false)
            return .init(locked: false, idle: 0, app: ("Notes", "com.apple.Notes"), window: "Incomplete")
        }
        capturer.tick(fragments: [], seesScreen: true)
        capturer.flush()
        XCTAssertEqual(try store.rows("SELECT COUNT(*) FROM capture_event").first?.int(0), 0)
    }

    func testManualPauseCannotDrainAnObservationAfterPermissionLoss() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = try CaptureStore(path: dir.appendingPathComponent("store.sqlite").path, masterKey: SymmetricKey(size: .bits256))
        let holding = HoldState(), permitted = Flag()
        permitted.value = true
        let capturer = ActivityCapturer(store: store, holding: holding, stillPermitted: { _ in permitted.value },
                                        log: { XCTFail($0) }) {
            .init(locked: false, idle: 0, app: ("Notes", "com.apple.Notes"), window: "Plans")
        }
        store.lock.withLock {
            capturer.tick(fragments: [], seesScreen: true)
            holding.set(true, manualPause: true)
            permitted.value = false
        }
        capturer.flush()
        XCTAssertEqual(try store.rows("SELECT COUNT(*) FROM capture_event").first?.int(0), 0)
    }

    func testSessionHoldAndResumeWhileTheStoreIsBusyDiscardTheOldActivity() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = try CaptureStore(path: dir.appendingPathComponent("store.sqlite").path, masterKey: SymmetricKey(size: .bits256))
        let holding = HoldState()
        let log = Lines()
        var reads = 0
        let capturer = ActivityCapturer(store: store, holding: holding, log: { log.write($0) }) {
            reads += 1
            return .init(locked: false, idle: 0, app: ("Notes", "com.apple.Notes"), window: "Plans for test@example.org")
        }
        func count() throws -> Int? { try store.rows("SELECT COUNT(*) FROM capture_event").first?.int(0) }

        store.lock.withLock {
            capturer.tick(fragments: [], seesScreen: true)
            holding.set(true, manualPause: true)
            holding.set(true) // session interruption during Pause
            capturer.reset()
            holding.set(false)
        }
        capturer.flush()
        XCTAssertEqual(try count(), 0)
        XCTAssertTrue(log.lines.isEmpty)

        // A fresh observation of the same window is eligible once again.
        capturer.tick(fragments: [], seesScreen: true)
        capturer.flush()
        XCTAssertEqual(try count(), 1)
        holding.set(true)
        capturer.reset()
        capturer.tick(fragments: [], seesScreen: true)
        capturer.flush()
        XCTAssertEqual(try count(), 1)

        // A lock marker never includes the app or its window.
        capturer.tick(fragments: [], seesScreen: false, locked: true)
        XCTAssertEqual(reads, 2, "read foreground details while held")
        capturer.flush()
        XCTAssertEqual(try count(), 2)
        let records = try store.rows("SELECT capture_id, source_app FROM capture_event ORDER BY sequence")
        XCTAssertEqual(records.first?.optionalText(1), "com.apple.Notes")
        XCTAssertNil(records.last?.optionalText(1))
        let before = try store.contentText(XCTUnwrap(records.first?.optionalText(0)))
        XCTAssertTrue(before?.contains("Plans for [EMAIL]") == true)
        let marker = try store.contentText(XCTUnwrap(records.last?.optionalText(0)))
        XCTAssertEqual(marker, #"{"excluded":true,"state":"locked"}"#)
    }

    /// Quitting with a write waiting on a busy store: the main thread isn't held; the app goes once
    /// the write is done.
    func testQuittingNeverWaitsOnTheMainThreadForABusyStore() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = try CaptureStore(path: dir.appendingPathComponent("store.sqlite").path, masterKey: SymmetricKey(size: .bits256))
        let capturer = ActivityCapturer(store: store, log: { _ in }) { .init(locked: false, idle: 0, app: ("Notes", "com.apple.Notes"), window: "Plans") }
        let held = DispatchSemaphore(value: 0)
        DispatchQueue.global().async {
            store.lock.withLock {
                held.signal()
                Thread.sleep(forTimeInterval: 1)
            }
        }
        held.wait()
        capturer.tick(fragments: [], seesScreen: true)
        let gone = expectation(description: "the app goes")
        let started = Date()
        AppDelegate.finishWriting(activity: capturer, audio: nil, admin: DispatchQueue(label: "admin"), connecting: DispatchGroup()) { gone.fulfill() }
        XCTAssertLessThan(Date().timeIntervalSince(started), 0.1, "quitting waited on the main thread")
        wait(for: [gone], timeout: 5)
        XCTAssertEqual(try store.rows("SELECT COUNT(*) FROM capture_event").first?.int(0), 1, "the app went before what was noted was written")
    }

    /// Work confirmed before Quit (a Forget queued for the store, a connection under way) is
    /// finished before the app goes.
    func testQuittingWaitsForConfirmedWork() {
        let admin = DispatchQueue(label: "admin"), connecting = DispatchGroup()
        let finished = Flag(), connected = Flag()
        admin.async {
            Thread.sleep(forTimeInterval: 0.4)
            finished.value = true
        }
        connecting.enter()
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.3) {
            connected.value = true
            connecting.leave()
        }
        let gone = expectation(description: "the app goes")
        AppDelegate.finishWriting(activity: nil, audio: nil, admin: admin, connecting: connecting) {
            XCTAssertTrue(finished.value, "the app went before a confirmed Forget was done")
            XCTAssertTrue(connected.value, "the app went during a connection")
            gone.fulfill()
        }
        wait(for: [gone], timeout: 5)
    }

    func testQuittingWaitsUntilTheSensorsAreGone() {
        let sensors = DispatchGroup()
        let stopped = Flag()
        sensors.enter()
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.3) {
            stopped.value = true
            sensors.leave()
        }
        let gone = expectation(description: "the app goes")
        AppDelegate.finishWriting(activity: nil, audio: nil, admin: DispatchQueue(label: "admin"), connecting: DispatchGroup(), sensors: sensors) {
            XCTAssertTrue(stopped.value, "the app went before its sensors, and what they started, were stopped")
            gone.fulfill()
        }
        wait(for: [gone], timeout: 5)
    }

    /// The store held for seconds (another writer, or a revocation waiting on SQLite) never holds
    /// up the tick: it runs on the main thread, where locking, sleep and Pause are heard.
    func testATickNeverWaitsForABusyStore() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = try CaptureStore(path: dir.appendingPathComponent("store.sqlite").path, masterKey: SymmetricKey(size: .bits256))
        let capturer = ActivityCapturer(store: store, log: { _ in }) { .init(locked: false, idle: 0, app: ("Notes", "com.apple.Notes"), window: "Plans") }
        let held = DispatchSemaphore(value: 0)
        DispatchQueue.global().async {
            store.lock.withLock {
                held.signal()
                Thread.sleep(forTimeInterval: 1.5)
            }
        }
        held.wait()
        let started = Date()
        capturer.tick(fragments: [], seesScreen: true)
        capturer.reset()
        XCTAssertLessThan(Date().timeIntervalSince(started), 0.2, "the tick waited for the store")
        capturer.flush()
        XCTAssertEqual(try store.rows("SELECT COUNT(*) FROM capture_event").first?.int(0), 1, "the activity wasn't written once the store was free")
    }
}
