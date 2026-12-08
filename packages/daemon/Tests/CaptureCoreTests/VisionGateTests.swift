import Foundation
@testable import CaptureCore
import XCTest

/// When a window is described by the on-device model, and how often.
final class VisionGateTests: XCTestCase {
    func testThinTextInALargeWindowIsDescribed() {
        // A 1440 x 900 window: about 130 units of 10,000 square points.
        XCTAssertTrue(VisionGate.wants(textLength: 40, width: 1440, height: 900), "a video player's few words")
        XCTAssertTrue(VisionGate.wants(textLength: 600, width: 1440, height: 900), "a design tool's panels")
        XCTAssertFalse(VisionGate.wants(textLength: 3000, width: 1440, height: 900), "a page of prose says enough")
    }

    func testSmallWindowsAreNeverDescribed() {
        XCTAssertFalse(VisionGate.wants(textLength: 0, width: 300, height: 200))
        XCTAssertFalse(VisionGate.wants(textLength: 5, width: 399, height: 300))
    }

    func testOneAWindowAMinute() {
        var gate = VisionGate()
        let t = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertTrue(gate.take(window: 1, at: t))
        XCTAssertFalse(gate.take(window: 1, at: t.addingTimeInterval(30)))
        XCTAssertTrue(gate.take(window: 2, at: t.addingTimeInterval(30)), "another window isn't held back")
        XCTAssertTrue(gate.take(window: 1, at: t.addingTimeInterval(61)))
    }

    func testAnHourlyCapAcrossWindows() {
        var gate = VisionGate()
        let t = Date(timeIntervalSince1970: 2_000_000)
        for i in 0..<VisionGate.perHour {
            XCTAssertTrue(gate.take(window: UInt32(i), at: t.addingTimeInterval(Double(i))))
        }
        XCTAssertFalse(gate.take(window: 999, at: t.addingTimeInterval(120)), "past the hourly cap")
        XCTAssertTrue(gate.take(window: 999, at: t.addingTimeInterval(3601)), "the hour has passed")
    }

    func testCleanKeepsOneShortLine() throws {
        XCTAssertNil(VisionGate.clean(nil))
        XCTAssertNil(VisionGate.clean("  \n\t "))
        XCTAssertEqual(VisionGate.clean("Editing a slide\n  with a bar chart. "), "Editing a slide with a bar chart.")
        let long = String(repeating: "word ", count: 100)
        let kept = try XCTUnwrap(VisionGate.clean(long))
        XCTAssertLessThanOrEqual(kept.count, VisionGate.maxLength)
        XCTAssertFalse(kept.hasSuffix(" "))
    }
}
