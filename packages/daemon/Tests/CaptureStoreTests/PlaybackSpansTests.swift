@testable import CaptureStore
import Foundation
import XCTest

/// What's heard while protected playback is on screen is never kept, from the last moment it was
/// seen clear (it may have begun any time since) to the first moment it's seen gone.
final class PlaybackSpansTests: XCTestCase {
    func testWhatWasHeardWhilePlaybackMayHaveBeenOnScreenIsNeverKept() {
        let t0 = Date()
        let at = { (s: TimeInterval) in t0.addingTimeInterval(s) }
        let spans = PlaybackSpans()
        spans.observe(false, at: at(0))
        XCTAssertTrue(spans.admits(at(1)))
        spans.observe(true, at: at(5))
        XCTAssertTrue(spans.playing)
        XCTAssertFalse(spans.admits(at(2)), "between the last clear tick and the one that saw it, it may already have played")
        XCTAssertFalse(spans.admits(at(30)), "while it plays")
        XCTAssertTrue(spans.admits(at(-10)), "before the last clear tick")
        spans.observe(true, at: at(10))
        XCTAssertFalse(spans.admits(at(2)), "seen again doesn't move the start")
        spans.observe(false, at: at(60))
        XCTAssertFalse(spans.playing)
        XCTAssertFalse(spans.admits(at(30)), "said while it played, delivered after")
        XCTAssertTrue(spans.admits(at(61)))
        XCTAssertFalse(spans.admits(at(-5), seconds: 10), "an utterance that runs into it")
        XCTAssertFalse(spans.admits(at(-20), seconds: 200), "an utterance that spans all of it")
    }

    func testPlaybackSeenFirstMayHaveBeenOnFromAnyTime() {
        let t0 = Date()
        let spans = PlaybackSpans()
        spans.observe(true, at: t0)
        XCTAssertFalse(spans.admits(t0.addingTimeInterval(-600)))
    }

    func testAnEndedStretchIsForgottenAfterAnHour() {
        let t0 = Date()
        let spans = PlaybackSpans()
        spans.observe(false, at: t0)
        spans.observe(true, at: t0.addingTimeInterval(5))
        spans.observe(false, at: t0.addingTimeInterval(10))
        XCTAssertFalse(spans.admits(t0.addingTimeInterval(7)))
        spans.observe(false, at: t0.addingTimeInterval(10 + PlaybackSpans.kept + 1))
        XCTAssertTrue(spans.admits(t0.addingTimeInterval(7)), "kept no longer than any transcript takes to arrive")
    }
}
