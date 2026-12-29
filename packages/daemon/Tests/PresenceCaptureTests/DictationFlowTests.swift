@testable import CaptureCore
@testable import CaptureStore
import CoreGraphics
import CryptoKit
import Foundation
@testable import PresenceCapture
import XCTest

/// A dictation from key-down to typed and kept, with a fake microphone, panel and typing (R2b): and
/// cancelled at each step it can be (starting, finishing, tidying), for each reason, with nothing
/// typed or kept and the microphone off.
@MainActor
@available(macOS 26, *)
final class DictationFlowTests: XCTestCase {
    /// Holds its words until released, so a test can act while the dictation is finishing.
    final class Session: DictationHearing {
        /// nil: there was no transcriber to hear it.
        var words: String? = "send the deck on friday"
        var holding = false
        private var gate: CheckedContinuation<Void, Never>?
        private(set) var cancelled = false
        var waiting: Bool { gate != nil }

        func finish() async -> String? {
            if holding { await withCheckedContinuation { gate = $0 } }
            return words
        }

        func release() {
            gate?.resume()
            gate = nil
        }

        func cancel() { cancelled = true }
    }

    final class Listener: DictationListening {
        var session = Session()
        private(set) var listening = false
        private(set) var begun = 0
        private(set) var downloads = 0
        func prepare(download: Bool) { if download { downloads += 1 } }
        func begin(level: @escaping @Sendable (Float) -> Void) throws -> DictationHearing {
            begun += 1
            listening = true
            return session
        }
        func stop() { listening = false }
    }

    final class Panel: DictationShowing {
        var held: String?
        var draft: DictationDraft?
        var editingDraft = false
        var said: String?
        func listening(_ level: Float) {}
        func working() {}
        func hold(_ text: String) { held = text }
        func say(_ message: String) { said = message }
        func hide() { held = nil }
        func edit(_ draft: DictationDraft?) { self.draft = draft }
    }

    /// Real paste queue, synthetic clipboard. A cancelled request must never take a snapshot.
    final class Board: Clipboard {
        var changeCount = 0
        var snapshots = 0
        var writes: [String] = []
        var failWrite = false
        var restorations = 0
        func snapshot() -> [[String: Data]]? { snapshots += 1; return [] }
        func restore(_ items: [[String: Data]]) { restorations += 1; changeCount += 1 }
        func write(_ text: String) -> (success: Bool, ownedChangeCount: Int?) {
            changeCount += 1
            if !failWrite { writes.append(text) }
            return (!failWrite, changeCount)
        }
    }

    /// Holds a proposal until released.
    final class Tidy {
        var holding = false
        private var gate: CheckedContinuation<Void, Never>?
        var waiting: Bool { gate != nil }
        func propose(_ text: String) async -> String? {
            if holding { await withCheckedContinuation { gate = $0 } }
            return text.prefix(1).uppercased() + text.dropFirst() + "."
        }
        func release() {
            gate?.resume()
            gate = nil
        }
    }

    /// What dictation sees of the focus and the front window, set by the test, read off the main thread.
    final class Where: @unchecked Sendable {
        private let lock = NSLock()
        private var now = DictationSample(focus: DictationFocus(app: "com.apple.TextEdit", element: 1, security: .open),
                                          app: FrontApp(name: "TextEdit", bundle: "com.apple.TextEdit", pid: 1), window: "Notes")
        private var front: FrontApp?
        private var switchTo: FrontApp?
        private var lost = false
        private var revoke = false
        private var revoked = false
        /// The microphone or Input Monitoring is taken away while the next sample is taken.
        func revokeWhileSampling() { lock.withLock { revoke = true } }
        var permissionGone: Bool { lock.withLock { revoked } }
        var sample: DictationSample {
            get { lock.withLock { now } }
            set { lock.withLock { now = newValue } }
        }
        /// The app in front: the sample's, unless another came to the front.
        var app: FrontApp? {
            get { lock.withLock { front ?? now.app } }
            set { lock.withLock { front = newValue } }
        }
        /// Another app comes to the front as the next sample is taken (while it waits on the app).
        func switchWhileSampling(to app: FrontApp) { lock.withLock { switchTo = app } }
        private var times: [Date] = []
        /// The moments the samples were timed from, in order.
        var since: [Date] { lock.withLock { times } }
        func sampled(_ since: Date = Date()) -> DictationSample {
            lock.withLock {
                times.append(since)
                if let to = switchTo { (front, switchTo) = (to, nil) }
                if revoke { (revoked, revoke) = (true, false) }
                return now
            }
        }
        private var secureNow = false
        /// The same field turns into a password field just before typing, after the last sample.
        var secureJustBeforeTyping: Bool {
            get { lock.withLock { secureNow } }
            set { lock.withLock { secureNow = newValue } }
        }
        /// The field has lost the focus just before typing, though samples still show it.
        var focusLost: Bool {
            get { lock.withLock { lost } }
            set { lock.withLock { lost = newValue } }
        }
        private var time: TimeInterval = 1
        var uptime: TimeInterval {
            get { lock.withLock { time } }
            set { lock.withLock { time = newValue } }
        }
    }

    /// Holds the read of the focus just before typing, until the test lets it answer.
    final class FocusRead: @unchecked Sendable {
        let entered = DispatchSemaphore(value: 0)
        let go = DispatchSemaphore(value: 0)
        private let lock = NSLock()
        private var on = false
        var holding: Bool {
            get { lock.withLock { on } }
            set { lock.withLock { on = newValue } }
        }
        func pass() {
            guard holding else { return }
            entered.signal()
            go.wait()
        }
    }

    static let safari = FrontApp(name: "Safari", bundle: "com.apple.Safari", pid: 3)

    private var dir: URL!
    private var store: CaptureStore!
    private var listener = Listener()
    private var panel = Panel()
    private var tidy = Tidy()
    private var typed: [String] = []
    /// A paste waiting its turn, when the test holds it.
    private var waitingPaste: (text: String, check: (@escaping (Bool) -> Void) -> Void, done: (String?) -> Void)?
    private var waitingDraft: (text: String, check: DictationParts.Check, done: (Bool?) -> Void)?
    /// The microphone and Input Monitoring, as the test has them.
    private var allowed = true
    private var canType = true
    private var sessionAvailable = true
    private var secureInput = false
    private var holdPastes = false
    /// Typing asks `proceed` off the main thread, as Accessibility does.
    private var proceedOffMain = false
    private var focusRead = FocusRead()
    private var spans = DictationSpans()
    private var place = Where()
    /// What dictation says holds pastes back (a dictation being heard).
    private var pastesWait: (() -> Bool)?
    private var fragments: [String]? = []
    private var isHeld = false
    private var defaults: UserDefaults!
    private let fn = CGEventFlags.maskSecondaryFn.rawValue

    override func setUp() async throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        store = try CaptureStore(path: dir.appendingPathComponent("store.sqlite").path, masterKey: SymmetricKey(size: .bits256))
        defaults = UserDefaults(suiteName: "dictation-flow-\(UUID().uuidString)")
        defaults.register(defaults: ["dictation": true])
        (waitingDraft, canType, sessionAvailable, secureInput) = (nil, true, true, false)
        (listener, panel, tidy, typed, place, fragments, isHeld, holdPastes, waitingPaste, allowed) = (Listener(), Panel(), Tidy(), [], Where(), [], false, false, nil, true)
        (proceedOffMain, focusRead, spans) = (false, FocusRead(), DictationSpans())
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: dir)
    }

    private func dictation(paster: ClipboardPaster? = nil, duringSecurityRead: @escaping @Sendable () -> Void = {},
                           queued: @escaping () -> Void = {}) throws -> Dictation {
        let (tidy, place, focusRead) = (self.tidy, self.place, self.focusRead)
        var parts = DictationParts(listener: listener, panel: panel, front: { place.app }, sample: { _, since in place.sampled(since) },
                                   tidy: { await tidy.propose($0) },
                                   type: { [unowned self] text, _, check, proceed, enqueue, done in
                                       check { allowed in
                                           guard allowed else { return done(nil) }
                                           if self.holdPastes {
                                               guard let endWait = enqueue() else { return done(nil) }
                                               self.waitingPaste = (text, { answer in
                                                   check { allowed in endWait(); answer(allowed) }
                                               }, done)
                                               return
                                           }
                                           if self.proceedOffMain {
                                               // Only touched again on the main actor.
                                               nonisolated(unsafe) let test = self
                                               return DispatchQueue.global().async {
                                                   let go = proceed()
                                                   Task { @MainActor in
                                                       guard go else { return done(nil) }
                                                       test.typed.append(text)
                                                       done("test")
                                                   }
                                               }
                                           }
                                           guard proceed() else { return done(nil) }
                                           self.typed.append(text)
                                           done("test")
                                       }
                                   },
                                   paste: { [unowned self] in waitingDraft = ($0, $2, $3) }, cancelWaiting: { _ in },
                                   canType: { [unowned self] in canType }, allowed: { [unowned self] in allowed && !place.permissionGone },
                                   secureInput: { [unowned self] in secureInput },
                                   stillFocused: { focus, _ in
                                       focusRead.pass()
                                       return !place.focusLost && place.sample.focus == focus
                                   },
                                   stillOpen: { _ in
                                       duringSecurityRead()
                                       return place.sample.focus.security == .open && !place.secureJustBeforeTyping
                                   },
                                   finishTyping: {}, pasteWaitWhile: { [unowned self] in pastesWait = $0 }, keyDown: { _ in true },
                                   // The key is pressed at test times (0, then 2): polls while it's held are at 1.
                                   uptime: { place.uptime })
        if let paster {
            let inserter = Inserter(paster: paster)
            parts.type = { text, _, check, proceed, enqueue, done in
                inserter.type(text, into: nil, check: check, proceed: proceed, enqueue: {
                    queued()
                    return enqueue()
                }) { done($0?.rawValue) }
            }
            parts.paste = paster.paste
            parts.cancelWaiting = paster.cancelWaiting
        }
        return Dictation(store: store, spans: spans, defaults: defaults, held: { [unowned self] in isHeld },
                         paused: { [unowned self] in isHeld }, sessionAvailable: { [unowned self] in sessionAvailable },
                         fragments: { [unowned self] in fragments }, log: { _ in }, parts: parts)
    }

    /// Reach the queue before interrupting. A dictation that never got this far proves nothing.
    private func queuePaste(_ dictation: Dictation, at start: TimeInterval = 0) async throws {
        holdPastes = true
        dictation.press(keyCode: 63, flags: fn, at: start)
        dictation.press(keyCode: 63, flags: 0, at: start + 2)
        await until { waitingPaste != nil }
        _ = try XCTUnwrap(waitingPaste, "the paste never reached the queue")
    }

    /// The paste held back, made now: its check is asked as its turn comes.
    private func takeTurn() async {
        guard let paste = waitingPaste else { return XCTFail("no paste was waiting") }
        waitingPaste = nil
        var answer: Bool?
        paste.check { answer = $0 }
        await until { answer != nil }
        guard let answer else { return XCTFail("the paste check never answered") }
        if answer {
            typed.append(paste.text)
            paste.done("test")
        } else {
            paste.done(nil)
        }
    }

    private func pauseWithDraft(_ dictation: Dictation) async throws -> DictationDraft {
        try await queuePaste(dictation)
        isHeld = true
        dictation.cancel(.paused)
        await takeTurn()
        return try XCTUnwrap(panel.draft)
    }

    /// The user-initiated paste is a new request, independent of the cancelled one.
    private func takeDraftTurn(clipboardChanged: Bool = false) async throws {
        let paste = try XCTUnwrap(waitingDraft)
        waitingDraft = nil
        var answered = false
        paste.check { allowed in
            answered = true
            if allowed && !clipboardChanged {
                self.typed.append(paste.text)
            } else {
                paste.done(nil)
            }
        }
        await until { answered }
        XCTAssertTrue(answered)
    }

    private func kept() throws -> Int {
        try store.rows("SELECT COUNT(*) FROM capture_event WHERE source = 'dictation'").first?.int(0) ?? -1
    }

    /// Lets anything the dictation started run its course.
    private func settle() async {
        for _ in 0..<20 { await Task.yield(); try? await Task.sleep(nanoseconds: 5_000_000) }
    }

    /// Lets the dictation's finishing run until `done` holds.
    private func until(_ done: () -> Bool) async {
        for _ in 0..<200 where !done() { await Task.yield(); try? await Task.sleep(nanoseconds: 5_000_000) }
    }

    func testHeldSpokenAndReleasedItsTypedAndKept() async throws {
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        XCTAssertTrue(listener.listening)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        XCTAssertFalse(listener.listening, "the microphone stayed on after release")
        await until { !typed.isEmpty }
        XCTAssertEqual(typed, ["Send the deck on friday."])
        dictation.flush()
        XCTAssertEqual(try kept(), 1)
    }

    func testAHoldPastAPollIsStillADictation() async throws {
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        // Long enough for the poll that reads the key while it's held to run.
        try await Task.sleep(nanoseconds: 400_000_000)
        XCTAssertTrue(listener.listening, "a held key was cancelled by its poll")
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { !typed.isEmpty }
        XCTAssertEqual(typed, ["Send the deck on friday."])
    }

    func testWordsLeftInThePanelGoWhenItsPausedOrLocked() async throws {
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        await settle()
        place.sample.focus = DictationFocus(app: "com.apple.Safari", element: 2, security: .open)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { panel.held != nil }
        dictation.cancel(.locked)
        XCTAssertNil(panel.held, "the panel kept showing what was said after the screen locked")
    }

    func testAFocusThatMovedTypesNothingButKeepsWhatWasSaid() async throws {
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        await settle()
        place.sample.focus = DictationFocus(app: "com.apple.Safari", element: 2, security: .open)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { panel.held != nil }
        XCTAssertEqual(typed, [])
        XCTAssertEqual(panel.held, "Send the deck on friday.")
        dictation.flush()
        XCTAssertEqual(try kept(), 1, "what was said wasn't kept")
    }

    private let reasons: [DictationCancel] = [.locked, .paused, .turnedOff, .permissionLost]

    func testCancelledWhileStartingNothingIsTypedOrKept() async throws {
        for why in reasons {
            try await setUp()
            let dictation = try dictation()
            dictation.press(keyCode: 63, flags: fn, at: 0)
            dictation.cancel(why)
            XCTAssertFalse(listener.listening, "\(why): the microphone stayed on")
            XCTAssertTrue(listener.session.cancelled, "\(why)")
            XCTAssertNil(panel.draft)
            dictation.press(keyCode: 63, flags: 0, at: 2)
            await settle()
            dictation.flush()
            XCTAssertEqual(typed, [], "\(why)")
            XCTAssertEqual(try kept(), 0, "\(why)")
        }
    }

    func testCancelledWhileFinishingNothingIsTypedOrKept() async throws {
        for why in reasons {
            try await setUp()
            let dictation = try dictation()
            listener.session.holding = true
            dictation.press(keyCode: 63, flags: fn, at: 0)
            dictation.press(keyCode: 63, flags: 0, at: 2)
            await until { listener.session.waiting }
            dictation.cancel(why)
            listener.session.release()
            await settle()
            XCTAssertNil(panel.draft)
            dictation.flush()
            XCTAssertEqual(typed, [], "\(why): typed after it was cancelled")
            XCTAssertEqual(try kept(), 0, "\(why): kept after it was cancelled")
        }
    }

    func testCancelledWhileTidyingNothingIsTypedOrKept() async throws {
        for why in reasons {
            try await setUp()
            let dictation = try dictation()
            tidy.holding = true
            dictation.press(keyCode: 63, flags: fn, at: 0)
            dictation.press(keyCode: 63, flags: 0, at: 2)
            await until { tidy.waiting }
            dictation.cancel(why)
            tidy.release()
            await settle()
            XCTAssertNil(panel.draft)
            dictation.flush()
            XCTAssertEqual(typed, [], "\(why): typed after it was cancelled")
            XCTAssertEqual(try kept(), 0, "\(why): kept after it was cancelled")
        }
    }

    func testSaidInAnExcludedWindowIsNeverKeptWhereverItsReleased() async throws {
        fragments = ["bank"]
        place.sample.window = "My Bank"
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        await settle()
        // Moved to an ordinary window before release: the text isn't typed, and still not kept.
        place.sample = DictationSample(focus: DictationFocus(app: "com.apple.TextEdit", element: 9, security: .open),
                                       app: FrontApp(name: "TextEdit", bundle: "com.apple.TextEdit", pid: 1), window: "Notes")
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { panel.held != nil }
        dictation.flush()
        XCTAssertEqual(try kept(), 0, "what was said in an excluded window was kept")
    }

    func testAWindowTitleThatCantBeReadKeepsNothingWhenThereIsAListToMatch() async throws {
        fragments = ["bank"]
        place.sample.window = nil
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { !typed.isEmpty }
        dictation.flush()
        XCTAssertEqual(try kept(), 0)
    }

    func testReleasedInAPasswordFieldNothingIsTypedEvenIfTheFocusComesBack() async throws {
        let dictation = try dictation()
        listener.session.holding = true
        dictation.press(keyCode: 63, flags: fn, at: 0)
        await settle()
        let field = place.sample.focus
        place.sample.focus = DictationFocus(app: "com.apple.TextEdit", element: 7, security: .secure)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await settle()
        place.sample.focus = field
        listener.session.release()
        await settle()
        dictation.flush()
        XCTAssertEqual(typed, [], "a dictation released in a password field was typed")
        XCTAssertEqual(try kept(), 0)
    }

    func testAFieldThatCantBeIdentifiedIsNeverPastedInto() async throws {
        place.sample.focus = DictationFocus(app: "com.apple.TextEdit", element: nil, security: .open)
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { panel.held != nil }
        XCTAssertEqual(typed, [])
    }

    func testAPasteWaitingItsTurnIsCancelledByPause() async throws {
        let dictation = try dictation()
        try await queuePaste(dictation)
        isHeld = true
        dictation.cancel(.paused)
        await takeTurn()
        await settle()
        dictation.flush()
        XCTAssertEqual(typed, [], "a paste was made after Pause")
        XCTAssertEqual(panel.draft?.text, "Send the deck on friday.", "the completed phrase disappeared on manual Pause")
        XCTAssertEqual(try kept(), 0)
    }

    func testResumingDoesNotReviveAPasteQueuedBeforePause() async throws {
        let dictation = try dictation()
        try await queuePaste(dictation)
        isHeld = true
        dictation.cancel(.paused)
        isHeld = false
        dictation.resume()

        // The field and permissions are unchanged. Only the cancelled token rules out this paste.
        await takeTurn()
        dictation.flush()
        XCTAssertEqual(typed, [])
        XCTAssertNil(panel.held)
        XCTAssertEqual(panel.draft?.text, "Send the deck on friday.")
        XCTAssertNil(waitingDraft, "Resume queued an automatic paste")
        XCTAssertEqual(try kept(), 0)

        // A fresh dictation in the same field can still pass the same check.
        listener.session = Session()
        listener.session.words = "review the new draft"
        try await queuePaste(dictation, at: 3)
        await takeTurn()
        dictation.flush()
        XCTAssertEqual(typed, ["Review the new draft."])
        XCTAssertEqual(panel.draft?.text, "Send the deck on friday.")
        XCTAssertEqual(try kept(), 1)
    }

    func testQuittingDiscardsAQueuedPaste() async throws {
        let dictation = try dictation()
        try await queuePaste(dictation)
        dictation.stop()
        await takeTurn()
        dictation.flush()
        XCTAssertTrue(listener.session.cancelled)
        XCTAssertNil(panel.draft)
        XCTAssertEqual(typed, [])
        XCTAssertNil(panel.held)
        XCTAssertEqual(try kept(), 0)
    }

    func testDeleteRemovesTheDraftAndLateCallbacksCannotBringItBack() async throws {
        let dictation = try dictation()
        try await queuePaste(dictation)
        let samples = place.since
        isHeld = true
        dictation.cancel(.paused)
        let draft = try XCTUnwrap(panel.draft)
        let staleAction = draft.paste
        draft.text = "Edited while paused"
        draft.paste()
        XCTAssertNil(waitingDraft)
        XCTAssertEqual(place.since, samples, "Pause sampled another field")
        draft.delete()
        XCTAssertNil(panel.draft)
        XCTAssertEqual(draft.text, "")
        isHeld = false
        dictation.resume()
        staleAction()
        await takeTurn()
        dictation.flush()
        XCTAssertNil(waitingDraft)
        XCTAssertNil(panel.draft)
        XCTAssertEqual(typed, [])
        XCTAssertEqual(try kept(), 0)
    }

    func testOnlyAnExplicitPasteAfterResumeSendsEditedTextOnceAndNeverSavesIt() async throws {
        let dictation = try dictation()
        let draft = try await pauseWithDraft(dictation)
        XCTAssertEqual(draft.state, .paused)
        draft.text = "Move the meeting to Monday."
        dictation.cancel(.paused)
        XCTAssertTrue(panel.draft === draft)
        isHeld = false
        dictation.resume()
        XCTAssertEqual(draft.state, .ready)
        XCTAssertNil(waitingDraft)
        let paste = draft.paste
        paste()
        try await takeDraftTurn()
        paste()
        XCTAssertNil(waitingDraft)
        XCTAssertNil(panel.draft)
        XCTAssertEqual(typed, ["Move the meeting to Monday."])
        XCTAssertEqual(listener.begun, 1)
        XCTAssertFalse(listener.listening)
        dictation.flush()
        XCTAssertEqual(try kept(), 0)
    }

    func testRepausingOrDeletingWhileTheEditedPasteWaitsInvalidatesIt() async throws {
        let dictation = try dictation()
        let draft = try await pauseWithDraft(dictation)
        isHeld = false
        dictation.resume()
        draft.paste()
        isHeld = true
        dictation.cancel(.paused)
        isHeld = false
        dictation.resume()
        try await takeDraftTurn()
        XCTAssertEqual(draft.state, .ready)
        draft.paste()
        draft.delete()
        try await takeDraftTurn()
        XCTAssertNil(panel.draft)
        XCTAssertEqual(typed, [])
        dictation.flush()
        XCTAssertEqual(try kept(), 0)
    }

    func testDraftRechecksOriginalFieldAndClipboardBeforeEachAttempt() async throws {
        let dictation = try dictation()
        let draft = try await pauseWithDraft(dictation)
        isHeld = false
        dictation.resume()
        let original = place.sample
        draft.paste()
        place.sample.focus = DictationFocus(app: original.focus.app, element: 9, security: .open)
        try await takeDraftTurn()
        XCTAssertEqual(draft.state, .retry)
        place.sample = original
        draft.paste()
        place.sample.window = "Different window"
        try await takeDraftTurn()
        XCTAssertEqual(draft.state, .retry)
        place.sample = original
        draft.paste()
        place.switchWhileSampling(to: Self.safari)
        try await takeDraftTurn()
        XCTAssertEqual(draft.state, .retry)
        place.app = original.app
        draft.paste()
        try await takeDraftTurn(clipboardChanged: true)
        XCTAssertEqual(draft.state, .retry)
        XCTAssertEqual(typed, [])
        draft.paste()
        try await takeDraftTurn()
        XCTAssertEqual(typed, ["Send the deck on friday."])
        XCTAssertNil(panel.draft)
    }

    func testDraftRefusesFocusThatMovedWhileReadingSecurityOrTookTooLongToCheck() async throws {
        let place = self.place
        for moved in [true, false] {
            let dictation = try dictation(duringSecurityRead: {
                if moved { place.focusLost = true }
                else { place.uptime += Focus.consistentWithin + 0.01 }
            })
            let draft = try await pauseWithDraft(dictation)
            isHeld = false
            dictation.resume()
            draft.paste()
            try await takeDraftTurn()
            XCTAssertEqual(typed, [], moved ? "focus moved during the security read" : "the final focus check was stale")
            place.focusLost = false
            typed.removeAll()
        }
    }

    func testDraftDeadlineIncludesTheLastSystemFocusRead() async throws {
        let dictation = try dictation()
        let draft = try await pauseWithDraft(dictation)
        isHeld = false
        dictation.resume()
        draft.paste()
        let pending = try XCTUnwrap(waitingDraft)
        focusRead.holding = true
        var allowed: Bool?
        pending.check { allowed = $0 }
        await until { focusRead.entered.wait(timeout: .now()) == .success }
        place.uptime += Focus.consistentWithin + 0.01
        focusRead.go.signal()
        await until { allowed != nil }
        XCTAssertEqual(allowed, false)
    }

    func testDraftIsClearedIfPermissionOrFieldSafetyChangesDuringPaste() async throws {
        enum Refusal: CaseIterable { case unknown, secure, changedToSecure, focusLost, revoked }
        for refusal in Refusal.allCases {
            let dictation = try dictation()
            let draft = try await pauseWithDraft(dictation)
            isHeld = false
            dictation.resume()
            draft.paste()
            let original = place.sample
            switch refusal {
            case .unknown, .secure:
                place.sample.focus = DictationFocus(app: original.focus.app, element: 1, security: refusal == .secure ? .secure : .unknown)
            case .changedToSecure: place.secureJustBeforeTyping = true
            case .focusLost: place.focusLost = true
            case .revoked: place.revokeWhileSampling()
            }
            try await takeDraftTurn()
            place.sample = original
            place.secureJustBeforeTyping = false
            place.focusLost = false
            XCTAssertNil(panel.draft, "\(refusal)")
            XCTAssertEqual(draft.text, "")
            XCTAssertEqual(typed, [])
            dictation.flush()
            XCTAssertEqual(try kept(), 0)
        }
    }

    func testNoDraftForAnExcludedSourceOrAnUnavailableSessionAtPause() async throws {
        for reason in ["excluded", "unreadable", "session", "secure", "accessibility", "permission"] {
            let dictation = try dictation()
            if reason == "excluded" { fragments = ["notes"] }
            try await queuePaste(dictation)
            fragments = reason == "unreadable" ? nil : []
            sessionAvailable = reason != "session"
            secureInput = reason == "secure"
            canType = reason != "accessibility"
            allowed = reason != "permission"
            isHeld = true
            dictation.cancel(.paused)
            await takeTurn()
            XCTAssertNil(panel.draft, reason)
            XCTAssertEqual(typed, [], reason)
            dictation.flush()
            XCTAssertEqual(try kept(), 0, reason)
            (fragments, sessionAvailable, secureInput, canType, allowed, isHeld) = ([], true, false, true, true, false)
        }
    }

    func testInterruptionsClearAnExistingDraftEvenWhileAlreadyPaused() async throws {
        for why in [DictationCancel.locked, .permissionLost, .turnedOff, .tapDisabled] {
            let dictation = try dictation()
            let draft = try await pauseWithDraft(dictation)
            dictation.cancel(why)
            isHeld = false
            dictation.resume()
            XCTAssertNil(panel.draft, "\(why)")
            XCTAssertEqual(draft.text, "", "\(why)")
        }
        let dictation = try dictation()
        let draft = try await pauseWithDraft(dictation)
        dictation.stop()
        XCTAssertNil(panel.draft)
        XCTAssertEqual(draft.text, "")
    }

    func testNewExclusionClearsAnExistingDraftOnResume() async throws {
        let dictation = try dictation()
        let draft = try await pauseWithDraft(dictation)
        fragments = Exclusion.parse("Notes")
        isHeld = false
        dictation.resume()
        XCTAssertNil(panel.draft)
        XCTAssertEqual(draft.text, "")
    }

    func testEditingADraftCannotStartTheMicrophoneOrPasteIntoCapture() async throws {
        let dictation = try dictation()
        let draft = try await pauseWithDraft(dictation)
        isHeld = false
        dictation.resume()
        panel.editingDraft = true
        dictation.press(keyCode: 63, flags: fn, at: 3)
        XCTAssertFalse(listener.listening)
        draft.paste()
        XCTAssertNil(waitingDraft)
        XCTAssertEqual(typed, [])
        panel.editingDraft = false
        place.app = FrontApp(name: "Capture", bundle: "ai.presenceos.capture", pid: ProcessInfo.processInfo.processIdentifier)
        dictation.press(keyCode: 63, flags: fn, at: 5)
        XCTAssertEqual(listener.begun, 1)
    }

    func testPauseOffersOnlyUnpostedPhrasesAndDeleteRemovesTheQueuedRequestBeforeClipboardRead() async throws {
        var restore: (() -> Void)?
        var count = 0
        let board = Board()
        let paster = ClipboardPaster(pasteboard: board, paste: { true }, schedule: { _, work in restore = work })
        let dictation = try dictation(paster: paster, queued: { count += 1 })
        for (index, words) in ["already sent", "delete this", "keep this"].enumerated() {
            listener.session = Session()
            listener.session.words = words
            dictation.press(keyCode: 63, flags: fn, at: Double(index * 3))
            dictation.press(keyCode: 63, flags: 0, at: Double(index * 3 + 2))
            await until { count == index + 1 && restore != nil }
            XCTAssertEqual(count, index + 1)
        }
        XCTAssertEqual(board.writes, ["Already sent."])
        isHeld = true
        dictation.cancel(.paused)
        XCTAssertEqual(panel.draft?.text, "Delete this.")
        isHeld = false
        dictation.resume()
        panel.draft?.paste()
        XCTAssertEqual(panel.draft?.checking, true)
        panel.draft?.delete()
        XCTAssertEqual(panel.draft?.text, "Keep this.")
        try XCTUnwrap(restore)()
        XCTAssertEqual(board.snapshots, 1, "a cancelled paste read the clipboard")
        panel.draft?.paste()
        await until { board.writes.count == 2 }
        XCTAssertNil(panel.draft)
        XCTAssertEqual(board.writes, ["Already sent.", "Keep this."])
        try XCTUnwrap(restore)()
        dictation.flush()
        XCTAssertEqual(try kept(), 0)
    }

    func testFailedClipboardWriteOrEventSetupKeepsTheEditedDraftForRetry() async throws {
        let board = Board()
        var delayed: (() -> Void)?
        var posts = 0
        let paster = ClipboardPaster(pasteboard: board, paste: {
            posts += 1
            return posts > 1
        }, schedule: { _, work in delayed = work })
        paster.waitWhile = { true }
        let dictation = try dictation(paster: paster)
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { delayed != nil }
        isHeld = true
        dictation.cancel(.paused)
        let draft = try XCTUnwrap(panel.draft)
        draft.text = "Edited draft"
        isHeld = false
        dictation.resume()
        paster.waitWhile = { false }
        try XCTUnwrap(delayed)()
        for failWrite in [true, false] {
            board.failWrite = failWrite
            draft.paste()
            await until { !draft.checking }
            XCTAssertTrue(panel.draft === draft)
            XCTAssertEqual(draft.text, "Edited draft")
            XCTAssertEqual(draft.state, .retry)
            XCTAssertEqual(posts, failWrite ? 0 : 1)
            XCTAssertEqual(board.restorations, failWrite ? 1 : 2)
        }
        draft.paste()
        await until { panel.draft == nil }
        XCTAssertEqual(posts, 2)
        XCTAssertEqual(board.writes.last, "Edited draft")
        XCTAssertNil(panel.draft)
        try XCTUnwrap(delayed)()
        XCTAssertEqual(board.restorations, 3)
        dictation.flush()
        XCTAssertEqual(try kept(), 0)
    }

    func testLateClipboardCheckCannotAuthorizeAReplacementRequest() throws {
        let board = Board()
        let paster = ClipboardPaster(pasteboard: board, paste: { true }, schedule: { _, _ in })
        let id = UUID()
        var stale, fresh: ((Bool) -> Void)?
        var results: [Bool?] = []
        paster.paste("stale", id: id, check: { stale = $0 }, done: { results.append($0) })
        paster.cancelWaiting(id: id)
        paster.paste("fresh", id: id, check: { fresh = $0 }, done: { results.append($0) })
        try XCTUnwrap(stale)(true)
        XCTAssertEqual(board.writes, [])
        XCTAssertEqual(results, [nil])
        try XCTUnwrap(fresh)(true)
        paster.finishNow()
        XCTAssertEqual(board.writes, ["fresh"])
        XCTAssertEqual(results, [nil, true])
    }

    func testRefusedFallbackAfterCancellationDoesNotReadClipboard() {
        let board = Board()
        let paster = ClipboardPaster(pasteboard: board, paste: { true }, schedule: { _, _ in })
        let inserter = Inserter(paster: paster)
        var finished = false
        inserter.type("cancelled", into: nil, check: { $0(true) }, proceed: { true }, enqueue: { nil }) { result in
            XCTAssertNil(result)
            finished = true
        }
        XCTAssertTrue(finished)
        XCTAssertEqual(board.snapshots, 0)
        XCTAssertEqual(board.writes, [])
    }

    func testAPermissionTakenAwayWhileFinishingStopsItWithoutACancel() async throws {
        let dictation = try dictation()
        listener.session.holding = true
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { listener.session.waiting }
        allowed = false
        listener.session.release()
        await settle()
        dictation.flush()
        XCTAssertEqual(typed, [], "typed after the microphone or Input Monitoring was taken away")
        XCTAssertEqual(try kept(), 0)
    }

    func testAFieldWhoseSecurityIsUnknownIsNeitherTypedNorKept() async throws {
        place.sample.focus = DictationFocus(app: "com.apple.TextEdit", element: 1, security: .unknown)
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await settle()
        dictation.flush()
        XCTAssertEqual(typed, [])
        XCTAssertNil(panel.held, "the words were shown for a field that might be a password field")
        XCTAssertEqual(try kept(), 0, "a dictation into a field that might be a password field was kept")
    }

    func testThisAppsOwnWindowIsNeverKeptEvenWithAnEmptyList() async throws {
        place.sample = DictationSample(focus: DictationFocus(app: "ai.presenceos.capture", element: 4, security: .open),
                                       app: FrontApp(name: "Presence Capture", bundle: "ai.presenceos.capture", pid: 2), window: "Welcome to Presence Capture")
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { !typed.isEmpty }
        dictation.flush()
        XCTAssertEqual(try kept(), 0, "a dictation into this app's own window was kept")
    }

    func testAShortPressIsNotADictation() async throws {
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 0.1)
        XCTAssertFalse(listener.listening)
        await settle()
        XCTAssertEqual(typed, [])
        XCTAssertEqual(spans.verdict(at: Date().addingTimeInterval(-0.3), seconds: 0.3, now: Date()), .keep,
                       "speech around a tap of the key was dropped as dictated")
    }

    func testTheFieldsAtKeyDownAndReleaseAreTimedFromTheKeyEventsNotFromWhenTheyreRead() async throws {
        let dictation = try dictation()
        let beforeDown = Date()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        let afterDown = Date()
        try await Task.sleep(nanoseconds: 50_000_000)
        let beforeUp = Date()
        dictation.press(keyCode: 63, flags: 0, at: 2)
        let afterUp = Date()
        await until { !typed.isEmpty }
        let since = place.since
        XCTAssertGreaterThanOrEqual(since.count, 2)
        XCTAssertTrue((beforeDown...afterDown).contains(since[0]), "the key-down sample wasn't timed from key-down")
        XCTAssertTrue((beforeUp...afterUp).contains(since[1]), "the release sample wasn't timed from the release")
    }

    func testPastesWaitWhileADictationIsBeingHeard() async throws {
        let dictation = try dictation()
        XCTAssertEqual(pastesWait?(), false)
        dictation.press(keyCode: 63, flags: fn, at: 0)
        XCTAssertEqual(pastesWait?(), true, "a paste could save the clipboard while the microphone is on")
        dictation.press(keyCode: 63, flags: 0, at: 2)
        XCTAssertEqual(pastesWait?(), false)
        await until { !typed.isEmpty }
    }

    func testAnotherAppComingToTheFrontWhileTheFieldIsCheckedTypesNothing() async throws {
        // The app that was in front keeps its own focus on the field: only the app in front tells.
        for during in [false, true] {
            try await setUp()
            holdPastes = true
            let dictation = try dictation()
            dictation.press(keyCode: 63, flags: fn, at: 0)
            dictation.press(keyCode: 63, flags: 0, at: 2)
            await until { waitingPaste != nil }
            if during { place.switchWhileSampling(to: Self.safari) } else { place.app = Self.safari }
            await takeTurn()
            await settle()
            dictation.flush()
            XCTAssertEqual(typed, [], "typed into the app behind (switched \(during ? "while sampling" : "before"))")
            XCTAssertEqual(panel.held, "Send the deck on friday.", "an ordinary move holds the words")
            XCTAssertEqual(try kept(), 1)
        }
    }

    func testAPermissionTakenAwayWhileThePastesFieldIsReadPastesNothing() async throws {
        holdPastes = true
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { waitingPaste != nil }
        place.revokeWhileSampling()
        await takeTurn()
        await settle()
        dictation.flush()
        XCTAssertEqual(typed, [], "pasted after the microphone or Input Monitoring was taken away")
        XCTAssertEqual(try kept(), 0)
    }

    func testACancelWhileTheFocusIsReadLeavesTheFieldAlone() async throws {
        proceedOffMain = true
        focusRead.holding = true
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { focusRead.entered.wait(timeout: .now()) == .success }
        // Paused while Accessibility waits on the app, which then answers that the field has the focus.
        isHeld = true
        dictation.cancel(.paused)
        focusRead.go.signal()
        await settle()
        dictation.flush()
        XCTAssertEqual(typed, [], "the field was changed after the dictation was cancelled")
        XCTAssertEqual(try kept(), 0)
    }

    func testMovedToAPasswordFieldWhileAPasteWaitedNothingIsShownOrKept() async throws {
        for security in [DictationFocus.Security.secure, .unknown] {
            try await setUp()
            holdPastes = true
            let dictation = try dictation()
            dictation.press(keyCode: 63, flags: fn, at: 0)
            dictation.press(keyCode: 63, flags: 0, at: 2)
            await until { waitingPaste != nil }
            place.sample.focus = DictationFocus(app: "com.apple.TextEdit", element: 7, security: security)
            await takeTurn()
            await settle()
            dictation.flush()
            XCTAssertEqual(typed, [], "\(security)")
            XCTAssertNil(panel.held, "\(security): the words were shown")
            XCTAssertEqual(panel.said, "Nothing is typed into a password field.", "\(security)")
            XCTAssertEqual(try kept(), 0, "\(security): kept")
        }
    }

    func testAFieldThatBecomesAPasswordFieldJustBeforeTypingGetsNothing() async throws {
        place.secureJustBeforeTyping = true
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { panel.said != nil }
        dictation.flush()
        XCTAssertEqual(typed, [], "typed into a field that had just become a password field")
        XCTAssertNil(panel.held)
        XCTAssertEqual(try kept(), 0)
    }

    func testAFocusThatCantBeConfirmedJustBeforeTypingIsTakenAsAPasswordField() async throws {
        place.focusLost = true
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { panel.said != nil }
        dictation.flush()
        XCTAssertEqual(typed, [])
        XCTAssertNil(panel.held)
        XCTAssertEqual(try kept(), 0)
    }

    func testNoTranscriberSaysSoAndFetchesTheModel() async throws {
        listener.session.words = nil
        let dictation = try dictation()
        dictation.press(keyCode: 63, flags: fn, at: 0)
        dictation.press(keyCode: 63, flags: 0, at: 2)
        await until { panel.said != nil }
        dictation.flush()
        XCTAssertTrue(panel.said?.contains("speech model") == true)
        XCTAssertEqual(listener.downloads, 1, "the model wasn't asked for")
        XCTAssertEqual(typed, [])
        XCTAssertEqual(try kept(), 0)
    }
}
