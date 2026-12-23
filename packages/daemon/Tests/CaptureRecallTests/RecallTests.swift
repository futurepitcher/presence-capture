@testable import CaptureRecall
@testable import CaptureStore
import XCTest

final class RecallTests: XCTestCase {
    /// Search serves as many results as asked for, within the grant's cap: not a fixed shortlist.
    func testServesAsManySearchResultsAsAskedForWithinTheGrant() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = try CaptureStore(path: dir.appendingPathComponent("store.sqlite").path, masterKey: Seal.newKey())
        for i in 0..<75 {
            try store.append(NewCapture(capturedAt: Date(), captureType: "screen_text", source: "screen", contentText: "note number \(i)"))
        }
        var grant = NewGrant(clientId: "agent", expiresAt: Date().addingTimeInterval(3600))
        grant.maxRowsPerQuery = 100
        let recall = Recall(store: store, grantId: try store.issueGrant(grant))
        XCTAssertEqual((try recall.call("search", ["query": "note", "limit": 75]).json.foundation as? [Any])?.count, 75)
        XCTAssertEqual((try recall.call("search", ["query": "note"]).json.foundation as? [Any])?.count, 10, "the default limit")
    }

    /// What counts as one screen seen again: nearly the same words, whatever its clock says.
    func testAScreenIsTheSameWhenNearlyAllItsWordsAre() {
        let page = "Release checklist: sign the build, publish the notes, tell the testers, update the cask 10:42"
        let same = { (a: String, b: String) in SeenScreens.isSame(SeenScreens.words(a), SeenScreens.words(b)) }
        XCTAssertTrue(same(page, page.replacingOccurrences(of: "10:42", with: "11:07")))
        XCTAssertTrue(same(page, page + " today"))
        XCTAssertFalse(same(page, "Release party: cake at five on the roof"))
        XCTAssertFalse(same("Invoice 1042 for Acme", "Invoice 1043 for Acme"), "two invoices were taken for one")
        XCTAssertFalse(same("10:42", "10:43"), "nothing but a time says nothing about what was on screen")
        XCTAssertEqual(SeenScreens.words("caf\u{E9} 日本 v2 42 _x 9:05:30 8:a"), ["caf\u{E9}", "日本", "v2", "42", "x", "8", "a"])
    }
}
