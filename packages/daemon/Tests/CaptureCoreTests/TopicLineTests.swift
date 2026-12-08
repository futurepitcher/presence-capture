import XCTest

@testable import CaptureCore

final class TopicLineTests: XCTestCase {
    func testKeepsAPlainTopic() {
        XCTAssertEqual(TopicLine.clean("Arcadia sponsor deck"), "Arcadia sponsor deck")
        XCTAssertEqual(TopicLine.clean("\"Arcadia sponsor deck.\""), "Arcadia sponsor deck")
        XCTAssertEqual(TopicLine.clean("Topic: Presence Capture vision RFC\nIt was about…"), "Presence Capture vision RFC")
    }

    func testDropsWhatMustNeverTravel() {
        XCTAssertEqual(TopicLine.clean("Email jo@example.com about invoice 4411"), "Email about invoice")
        XCTAssertEqual(TopicLine.clean("Q3 budget model on www.example.com"), "budget model on")
        XCTAssertEqual(TopicLine.clean("Deploy key sk_live_abcdefghijklmnop rotation"), "Deploy key rotation")
        XCTAssertEqual(TopicLine.clean("#launch notes in ~/work/notes"), "notes in")
    }

    func testRefusalsAndNothingAreNoAnswer() {
        XCTAssertNil(TopicLine.clean("unclear"))
        XCTAssertNil(TopicLine.clean("Unclear."))
        XCTAssertNil(TopicLine.clean("Sorry, I can't help with that."))
        XCTAssertNil(TopicLine.clean("4411 2026"))
        XCTAssertNil(TopicLine.clean("   \n  "))
    }

    func testIsShort() {
        let topic = TopicLine.clean("Planning the extremely comprehensive international partnership sponsorship programme")
        XCTAssertNotNil(topic)
        XCTAssertLessThanOrEqual(topic!.split(separator: " ").count, TopicLine.maxWords)
        XCTAssertLessThanOrEqual(topic!.count, TopicLine.maxCharacters)
    }

    func testPromptIsBoundedAndKeepsTheLatestText() {
        let old = (0..<400).map { "old line \($0) about something else" }.joined(separator: "\n")
        let prompt = TopicLine.prompt(app: "Claude", titles: ["Arcadia sponsor deck"], texts: [old, "the newest line on screen"])
        XCTAssertLessThanOrEqual(prompt.count, TopicLine.maxPromptCharacters)
        XCTAssertTrue(prompt.hasPrefix("App: Claude\nWindow titles:\n- Arcadia sponsor deck\nScreen text:\n"))
        XCTAssertTrue(prompt.hasSuffix("the newest line on screen"))
        XCTAssertFalse(prompt.contains("old line 0 about"))
    }

    func testPromptIsPlainLinesWithoutRepeats() {
        let prompt = TopicLine.prompt(app: "Notes\u{2028}App", titles: ["A\u{202E}B"], texts: ["same\nsame", "same\nother"])
        XCTAssertTrue(prompt.hasPrefix("App: Notes App\n"))
        XCTAssertTrue(prompt.contains("- A B\n"))
        XCTAssertTrue(prompt.hasSuffix("Screen text:\nsame\nother"))
    }
}
