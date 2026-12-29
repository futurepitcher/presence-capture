import CaptureCore
import Foundation
@testable import PresenceCapture
import XCTest

/// A Pause is seen by a screen capture under way at once, and what it read across one isn't kept.
final class HoldStateTests: XCTestCase {
    func testAHoldIsCountedSoWorkBegunBeforeItIsntKeptAfterIt() {
        let holding = HoldState()
        let began = holding.now.holds
        XCTAssertFalse(holding.now.held)
        holding.set(true)
        XCTAssertTrue(holding.now.held, "a Pause wasn't seen at once")
        holding.set(true)
        holding.set(false)
        // Let go again before the capture under way finished: it still began before the hold.
        XCTAssertFalse(holding.now.held)
        XCTAssertEqual(holding.now.holds, began + 1, "a capture begun before a Pause would be kept after it")
        holding.set(false)
        XCTAssertEqual(holding.now.holds, began + 1, "letting go counted as a hold")
    }

    func testItsReadFromAnyThread() {
        let holding = HoldState()
        DispatchQueue.concurrentPerform(iterations: 1000) { i in holding.set(i % 2 == 0) }
        holding.set(false)
        XCTAssertFalse(holding.now.held)
        XCTAssertGreaterThan(holding.now.holds, 0)
    }
}

private final class PendingDictation: Dictating {
    var pending = true
    var cancels: [DictationCancel] = []
    var resumes = 0
    func apply() {}
    func check() {}
    func stop() {}
    func drained() async {}
    func resume() { resumes += 1 }
    func cancel(_ why: DictationCancel) {
        pending = false
        cancels.append(why)
    }
}

extension HoldStateTests {
    func testNotificationsOutlastStalePollsUntilMatchingReturns() {
        let session = CaptureSession(), screen = HoldState(), words = PendingDictation()
        func tick(_ observed: SessionHold? = nil) {
            session.apply(session.effective(observed), paused: false, screen: screen, activity: nil, dictation: words)
        }
        session.note(.locked, going: true)
        tick()
        tick()
        XCTAssertTrue(screen.now.held)
        XCTAssertEqual(words.cancels, [.locked])
        session.note(.asleep, going: true)
        session.note(.locked, going: false)
        tick()
        XCTAssertTrue(screen.now.held)
        session.note(.asleep, going: false)
        tick(.away)
        XCTAssertTrue(screen.now.held)
        XCTAssertEqual(words.resumes, 0)
        tick()
        XCTAssertFalse(screen.now.held)
        XCTAssertEqual(words.resumes, 1)
    }

    func testPolledSessionLossCancelsDictationAndOverridesManualPause() {
        for reason in [SessionHold.asleep, .away, .locked] {
            for paused in [false, true] {
                let session = CaptureSession(), screen = HoldState(), words = PendingDictation()
                session.apply(nil, paused: paused, screen: screen, activity: nil, dictation: words)
                session.apply(session.effective(reason), paused: paused, screen: screen, activity: nil, dictation: words)
                XCTAssertFalse(words.pending)
                XCTAssertEqual(words.cancels, paused ? [.paused, .locked] : [.locked])
                XCTAssertEqual(screen.now.interruptions, 1)
                session.apply(nil, paused: paused, screen: screen, activity: nil, dictation: words)
                XCTAssertEqual(screen.now.held, paused)
                XCTAssertEqual(words.resumes, paused ? 0 : 1)
            }
        }
    }
}
