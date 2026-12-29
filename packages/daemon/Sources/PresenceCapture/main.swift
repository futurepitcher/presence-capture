import AppKit
import ApplicationServices
import AVFoundation
import CaptureConnect
import CaptureCore
import CaptureStore

enum SessionHold: String, CaseIterable {
    case quitting = "Quitting"
    case asleep = "Waiting (screens asleep)"
    case away = "Waiting (another user)"
    case locked = "Waiting (locked)"
}

/// Main thread only. A notification may precede the corresponding system state by a tick.
/// An unlock cannot release sleep or a user switch, and a wake cannot release a lock.
final class CaptureSession {
    private var announced = Set<SessionHold>()
    private enum Mode { case active, paused, interrupted }
    private var mode: Mode = .active

    func note(_ reason: SessionHold, going: Bool) {
        if going { announced.insert(reason) } else { announced.remove(reason) }
    }

    func effective(_ observed: SessionHold?) -> SessionHold? {
        SessionHold.allCases.first { $0 == observed || announced.contains($0) }
    }

    /// Polling and notifications use the same transitions, including loss of the session
    /// while paused. Repeated lock ticks must not restart dictation or reset the lock marker.
    func apply(_ reason: SessionHold?, paused: Bool, screen: HoldState, activity: ActivityCapturer?, dictation: Dictating?) {
        let next: Mode = reason != nil ? .interrupted : paused ? .paused : .active
        screen.set(next != .active, manualPause: next == .paused)
        guard mode != next else { return }
        mode = next
        if next == .active {
            dictation?.resume()
        } else {
            activity?.reset()
            dictation?.cancel(next == .paused ? .paused : .locked)
        }
    }
}

/// Presence Capture: a menu-bar app that reads the screen, hears this Mac and notes what's in front,
/// into a store whose content is sealed and whose revocation erases (packages/daemon/CONTRACT.md).
/// It writes and never serves: an agent reads the store through pcap-mcp, a separate process.
///
/// The store lives in ~/Library/Application Support/Presence Capture (PRESENCE_CAPTURE_HOME to move
/// it); its master key in the Keychain. Settings are the app's defaults: `interval` (seconds),
/// `retentionDays` (a year unless the person chooses; `keepIndefinitely` keeps everything), `paused`,
/// `hearMicrophone` (off until the person turns it on: whether a room is heard is theirs to choose),
/// `hearSystemAudio`.
final class AppDelegate: NSObject, NSApplicationDelegate {
    private let home = CaptureStore.home
    private let defaults = UserDefaults.standard
    private var statusItem: NSStatusItem!
    private var stateItem: NSMenuItem!
    private var pauseItem: NSMenuItem!
    private var accessibilityItem: NSMenuItem!
    private var audioItem: NSMenuItem!
    private var microphoneItem: NSMenuItem!
    private var hearMicrophoneItem: NSMenuItem!
    private var hearSystemAudioItem: NSMenuItem!
    private var approveSensorsItem: NSMenuItem!
    private var excludeWhatsAppItem: NSMenuItem!
    private var whatsAppItem: NSMenuItem!
    private var forgetWhatsAppChatItem: NSMenuItem!
    private var retentionMenu: NSMenu!
    /// Dictation (R2b, macOS 26): its spans are shared with ambient audio, which drops what was dictated.
    private let dictationSpans = DictationSpans()
    private var dictation: Dictating?
    private var dictationItem: NSMenuItem!
    private var dictateItem: NSMenuItem!
    private var dictationKeyItems: [NSMenuItem] = []
    private var rememberDictationItem: NSMenuItem!
    private var tidyDictationItem: NSMenuItem!
    private let windows = Windows()
    /// Store administration (retention, finishing an erasure, Forget, grants) runs here, never on the
    /// main thread: a store waiting on SQLite's lock (up to five seconds) must not hold up the main
    /// thread, where locking, sleep and Pause are heard.
    private let admin = DispatchQueue(label: "presence.capture.admin")
    /// A Keep Captures For change under way: until it's done, another isn't started, so a slow one
    /// can't finish after a later choice and undo it.
    private var retentionChanging = false
    /// Quitting: no new work is started, and what was confirmed is finished before the app goes.
    private var quitting = false
    private var audio: Listener?
    private var store: CaptureStore?
    private var capturer: ScreenCapturer?
    private var activity: ActivityCapturer?
    private var log: Logger!
    private var sensors: SensorPlugins?
    /// WhatsApp, built in (docs/sources/whatsapp.md): off until the person turns it on.
    private var whatsApp: WhatsAppCapturer?
    /// Whether capture is held, for sensor plugins, whose output arrives off the main thread.
    private let heldNow = Flag()
    /// Held, as screen capture reads it: set here at once, so a capture under way sees a Pause.
    private let screenHold = HoldState()
    /// Since when the exclusion list has been readable: what's heard is kept only if said since (R8).
    private let exclusionsReadable = ReadableSince()
    private var timers: [Timer] = []
    private var problem: String?

    private var exclusionPath: String { home + "/excluded-windows.txt" }
    /// The WhatsApp chats never read, by the app or the sensor plugin (packages/plugins/whatsapp).
    private var whatsAppExclusionPath: String { home + "/whatsapp-exclude.txt" }
    private var sensorsPath: String { home + "/sensors.json" }
    private var interval: TimeInterval { TimeInterval(defaults.integer(forKey: "interval").nonZero ?? 5) }
    private var retentionDays: Int { Self.retentionDays(defaults) }
    private var hearMicrophone: Bool { defaults.object(forKey: "hearMicrophone") as? Bool ?? false }
    private var hearSystemAudio: Bool { defaults.object(forKey: "hearSystemAudio") as? Bool ?? true }

    /// Starts as saved (or as `-paused` says at launch), then is the menu's: the launch argument's
    /// domain can't be written, so reading the default back would undo Pause or Resume.
    private lazy var paused: Bool = defaults.bool(forKey: "paused") {
        didSet {
            if paused { screenHold.set(true, manualPause: true) }
            holdCapture()
            defaults.set(paused, forKey: "paused")
        }
    }

    /// Why capture is held now, if it is, read afresh each time: paused, the screens asleep,
    /// another user's session in front, or locked.
    private var heldFor: String? {
        sessionHold?.rawValue ?? (paused ? "Paused" : nil)
    }

    private let session = CaptureSession()

    /// Session loss must still be detected during a manual Pause.
    private var sessionHold: SessionHold? { session.effective(observedSession) }

    private var observedSession: SessionHold? {
        if quitting { return .quitting }
        if CGDisplayIsAsleep(CGMainDisplayID()) != 0 { return .asleep }
        guard let session = CGSessionCopyCurrentDictionary() as? [String: Any],
              session[kCGSessionOnConsoleKey as String] as? Bool == true else { return .away }
        if session["CGSSessionScreenIsLocked"] as? Bool == true { return .locked }
        return nil
    }

    /// The exclusion list, read now: nil when it exists but can't be read, and then nothing is
    /// captured, what's heard included, until it can be (R8). Every read is told to hearing.
    private func loadExclusions() -> [String]? {
        let fragments = Exclusion.load(exclusionPath)
        exclusionsReadable.observe(fragments != nil)
        return fragments
    }

    private func updateHold(_ reason: SessionHold?) {
        heldNow.value = paused || reason != nil
        session.apply(reason, paused: paused, screen: screenHold, activity: activity, dictation: dictation)
    }

    private func holdCapture() {
        updateHold(sessionHold)
        audio?.tick(listening: !heldNow.value && CGPreflightScreenCaptureAccess() && loadExclusions() != nil)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let id = Bundle.main.bundleIdentifier, NSRunningApplication.runningApplications(withBundleIdentifier: id).count > 1 {
            NSApp.terminate(nil)
            return
        }
        buildMenu()
        // The app's own folders and log, the person's alone, however an earlier build left them.
        for folder in [home, home + "/logs"] { CaptureStore.makePrivate(folder, mode: 0o700) }
        CaptureStore.makePrivate(home + "/logs/capture.log", mode: 0o600)
        log = Logger(path: home + "/logs/capture.log")
        let log = self.log!
        do {
            let storeExists = FileManager.default.fileExists(atPath: home + "/store.sqlite")
            let store = try CaptureStore(path: home + "/store.sqlite", masterKey: try Keychain.masterKey(storeExists: storeExists, log: log.write))
            let capturer = ScreenCapturer(store: store, holding: screenHold, log: log.write)
            (self.store, self.capturer) = (store, capturer)
            let exclusionPath = self.exclusionPath
            activity = ActivityCapturer(store: store, holding: screenHold, stillPermitted: { original in
                CGPreflightScreenCaptureAccess() && Exclusion.load(exclusionPath) == original
            }, log: log.write)
            if #available(macOS 26, *) {
                let defaults = self.defaults
                let exclusionsReadable = self.exclusionsReadable
                audio = AudioCapturer(store: store, devices: {
                    (defaults.object(forKey: "hearMicrophone") as? Bool ?? false, defaults.object(forKey: "hearSystemAudio") as? Bool ?? true)
                }, spans: dictationSpans, mayKeep: { exclusionsReadable.admits($0) }, log: log.write)
                let exclusions = self.exclusionPath
                dictation = Dictation(store: store, spans: dictationSpans, defaults: defaults,
                                      held: { [weak self] in self?.heldFor != nil }, paused: { [weak self] in self?.paused ?? true },
                                      sessionAvailable: { [weak self] in self.map { $0.sessionHold == nil } ?? false },
                                      fragments: { Exclusion.load(exclusions) }, log: log.write)
            }
            let heldNow = self.heldNow
            sensors = SensorPlugins(configPath: sensorsPath, store: store, fragments: { Exclusion.load(exclusionPath) },
                                    held: { heldNow.value }, log: log.write)
            let whatsAppExclusionPath = self.whatsAppExclusionPath
            whatsApp = WhatsAppCapturer(store: store, defaults: defaults, held: { heldNow.value }, fragments: { Exclusion.load(exclusionPath) },
                                        chats: { Exclusion.load(whatsAppExclusionPath) }, log: log.write)
            holdCapture()
            sensors?.start()
            whatsApp?.start()
            dictation?.apply()
            schedule(capturer: capturer, store: store)
            retain(store)
            log.write("start.ready")
        } catch {
            log.write("start.failed \(String(describing: type(of: error)))")
            problem = error is Keychain.StoreWithoutKey
                ? "The store is here, but its key isn't in this Mac's Keychain. Restore the Keychain from the same backup as the store, or move the store aside to start a new one"
                : error is MasterKeyError ? "The store's key couldn't be read from or kept in the Keychain" : "The capture store couldn't be opened"
        }
        watchSleep()
        // Permissions are asked for when the person chooses to, from the menu or the first-run
        // window's buttons: never at launch.
        refresh()
        if !defaults.bool(forKey: "onboarded") { showOnboarding() }
        // Grants left able to read that weren't said before the app last went: said now.
        for warning in Unseen.all() { say(warning) }
    }

    private func schedule(capturer: ScreenCapturer, store: CaptureStore) {
        timers.append(Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
            guard let self else { return }
            let interruption = self.sessionHold
            let held = self.paused || interruption != nil
            self.updateHold(interruption)
            let seesScreen = CGPreflightScreenCaptureAccess()
            // A list that exists but can't be read: nothing is captured until it can be (R8), what's
            // heard included. Hearing stops, and what it was still transcribing isn't kept.
            let fragments = self.loadExclusions()
            self.audio?.tick(listening: !held && seesScreen && fragments != nil)
            // An erasure a reader held up is finished as soon as the reader lets go (ADR 0002).
            self.admin.async { if store.isErasurePending { _ = try? store.finishErasure() } }
            // Activity is noted while capturing, and the lock itself is noted while locked (it
            // carries no app or window). Paused, asleep or another user's: nothing at all.
            if let fragments, !self.paused, interruption == nil || interruption == .locked {
                self.activity?.tick(fragments: fragments, seesScreen: seesScreen, locked: interruption == .locked)
            }
            // A permission taken away stops dictation.
            self.dictation?.check()
            // A delayed tick must not cross a Pause, even a quick Pause and Resume.
            if !held {
                let generation = self.screenHold.now.holds
                Task { await capturer.tick(fragments: fragments, scheduledAt: generation) }
            }
            self.refresh()
        })
        timers.append(Timer.scheduledTimer(withTimeInterval: 3600, repeats: true) { [weak self] _ in
            guard let self else { return }
            self.retain(store)
            let log = self.log!
            let heard = self.audio?.takeCounts() ?? (input: 0, output: 0)
            for sensor in self.sensors?.takeCounts() ?? [] {
                log.write("sensors.hour name=\(sensor.name) appended=\(sensor.stats.appended) excluded=\(sensor.stats.excluded) redacted=\(sensor.stats.redacted) invalid=\(sensor.stats.invalid) refused=\(sensor.stats.refused) dropped=\(sensor.dropped)")
            }
            if let whatsApp = self.whatsApp, whatsApp.enabled {
                let stats = whatsApp.takeStats()
                log.write("whatsapp.hour appended=\(stats.appended) excluded=\(stats.excluded) redacted=\(stats.redacted) duplicates=\(stats.duplicates) refused=\(stats.refused)")
            }
            Task {
                let counts = await capturer.takeCounts()
                let average = counts.reads == 0 ? 0 : Int(counts.readMs / Double(counts.reads))
                log.write("capture.hour frames=\(counts.frames) ax_reads=\(counts.axReads) ocr_reads=\(counts.reads) ocr_ms_avg=\(average) audio_in=\(heard.input) audio_out=\(heard.output)")
            }
        })
    }

    /// Retention is a revocation (ADR 0003): what's older than the period is erased, with receipts.
    /// The period is read once the store is held for writing, not when the sweep is queued or starts:
    /// one waiting behind other store work never erases by a period the person has since lengthened.
    private func retain(_ store: CaptureStore) {
        let (defaults, log) = (self.defaults, self.log!)
        admin.async {
            do {
                let result = try store.retain(policy: { Self.retentionPeriod(Self.retentionDays(defaults)) })
                log.write("retention.done revoked=\(result?.revokedCaptureIds.count ?? 0)")
            } catch {
                log.write("retention.failed")
            }
        }
    }

    /// Store work on the admin queue, awaited (for the windows).
    private func onAdmin<T>(_ work: @escaping () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { continuation in
            admin.async { continuation.resume(with: Result(catching: work)) }
        }
    }

    /// Asked again at once when the screens sleep or wake, another user takes the Mac or gives it
    /// back, or it locks or unlocks.
    private func watchSleep() {
        let center = NSWorkspace.shared.notificationCenter
        for (name, reason, going) in [(NSWorkspace.screensDidSleepNotification, SessionHold.asleep, true),
                                      (NSWorkspace.screensDidWakeNotification, .asleep, false),
                                      (NSWorkspace.sessionDidResignActiveNotification, .away, true),
                                      (NSWorkspace.sessionDidBecomeActiveNotification, .away, false)] {
            center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                self?.session.note(reason, going: going)
                self?.holdCapture()
            }
        }
        let system = DistributedNotificationCenter.default()
        for (name, going) in [("com.apple.screenIsLocked", true), ("com.apple.screenIsUnlocked", false)] {
            system.addObserver(forName: Notification.Name(name), object: nil, queue: .main) { [weak self] _ in
                self?.session.note(.locked, going: going)
                self?.holdCapture()
            }
        }
    }

    private func buildMenu() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        let menu = NSMenu()
        stateItem = NSMenuItem(title: "", action: nil, keyEquivalent: "")
        stateItem.isEnabled = false
        audioItem = NSMenuItem(title: "", action: nil, keyEquivalent: "")
        audioItem.isEnabled = false
        pauseItem = NSMenuItem(title: "Pause", action: #selector(togglePause), keyEquivalent: "")
        let forgetQuarter = NSMenuItem(title: "Forget the Last 15 Minutes…", action: #selector(forgetQuarterHour), keyEquivalent: "")
        let forgetHour = NSMenuItem(title: "Forget the Last Hour…", action: #selector(forgetHour), keyEquivalent: "")
        hearMicrophoneItem = NSMenuItem(title: "Hear the Microphone", action: #selector(toggleMicrophone), keyEquivalent: "")
        hearSystemAudioItem = NSMenuItem(title: "Hear System Audio", action: #selector(toggleSystemAudio), keyEquivalent: "")
        dictationItem = NSMenuItem(title: "Dictation (Experimental)", action: nil, keyEquivalent: "")
        let dictationMenu = NSMenu()
        dictateItem = NSMenuItem(title: "Hold a Key to Dictate", action: #selector(toggleDictation), keyEquivalent: "")
        dictationMenu.addItem(dictateItem)
        dictationMenu.addItem(.separator())
        for key in DictationKey.allCases {
            let item = NSMenuItem(title: "Hold \(key.name)", action: #selector(chooseDictationKey(_:)), keyEquivalent: "")
            item.representedObject = key.rawValue
            dictationMenu.addItem(item)
            dictationKeyItems.append(item)
        }
        dictationMenu.addItem(.separator())
        rememberDictationItem = NSMenuItem(title: "Remember What I Dictate", action: #selector(toggleRememberDictation), keyEquivalent: "")
        tidyDictationItem = NSMenuItem(title: "Tidy What I Say", action: #selector(toggleTidyDictation), keyEquivalent: "")
        dictationMenu.addItem(rememberDictationItem)
        dictationMenu.addItem(tidyDictationItem)
        for item in dictationMenu.items where item.action != nil { item.target = self }
        dictationItem.submenu = dictationMenu
        let exclusions = NSMenuItem(title: "Edit Excluded Apps and Windows…", action: #selector(editExclusions), keyEquivalent: "")
        approveSensorsItem = NSMenuItem(title: "Approve Sensors…", action: #selector(approveSensors), keyEquivalent: "")
        excludeWhatsAppItem = NSMenuItem(title: "Exclude WhatsApp Chats…", action: #selector(editWhatsAppExclusions), keyEquivalent: "")
        whatsAppItem = NSMenuItem(title: "Capture WhatsApp (Experimental)", action: #selector(toggleWhatsApp), keyEquivalent: "")
        forgetWhatsAppChatItem = NSMenuItem(title: "Forget a WhatsApp Chat…", action: #selector(forgetWhatsAppChat), keyEquivalent: "")
        let screenItem = NSMenuItem(title: "Allow Screen Recording…", action: #selector(allowScreen), keyEquivalent: "")
        microphoneItem = NSMenuItem(title: "Allow Microphone…", action: #selector(allowMicrophone), keyEquivalent: "")
        accessibilityItem = NSMenuItem(title: "Allow Accessibility (page addresses)…", action: #selector(allowAccessibility), keyEquivalent: "")
        let connect = NSMenuItem(title: "Connect an Agent", action: nil, keyEquivalent: "")
        connect.submenu = NSMenu()
        for client in Client.allCases {
            let item = NSMenuItem(title: "\(client.name)…", action: #selector(connectAgent(_:)), keyEquivalent: "")
            item.representedObject = client.rawValue
            item.target = self
            connect.submenu?.addItem(item)
        }
        let agents = NSMenuItem(title: "Agents Read…", action: #selector(showAgentsRead), keyEquivalent: "")
        let retention = NSMenuItem(title: "Keep Captures For", action: nil, keyEquivalent: "")
        retentionMenu = NSMenu()
        for days in Self.retentionChoices {
            let item = NSMenuItem(title: Self.span(days).capitalized, action: #selector(setRetention(_:)), keyEquivalent: "")
            item.tag = days
            item.target = self
            retentionMenu.addItem(item)
        }
        retention.submenu = retentionMenu
        let setUp = NSMenuItem(title: "Set Up Presence Capture…", action: #selector(showOnboarding), keyEquivalent: "")
        let updates = NSMenuItem(title: "Check for Updates…", action: #selector(checkForUpdates), keyEquivalent: "")
        for item in [stateItem!, audioItem!, .separator(), pauseItem!, forgetQuarter, forgetHour, .separator(), connect, agents, .separator(),
                     hearMicrophoneItem!, hearSystemAudioItem!, dictationItem!, retention, exclusions, .separator(),
                     whatsAppItem!, excludeWhatsAppItem!, forgetWhatsAppChatItem!, approveSensorsItem!, .separator(),
                     screenItem, microphoneItem!, accessibilityItem!, setUp, updates, .separator()] {
            menu.addItem(item)
        }
        menu.addItem(NSMenuItem(title: "Quit Presence Capture", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        for item in menu.items where item.action != nil && item.action != #selector(NSApplication.terminate(_:)) { item.target = self }
        statusItem.menu = menu
    }

    /// Keep Captures For when the person hasn't chosen: a year.
    static let defaultRetentionDays = 365
    /// Keep Captures For → Indefinitely: nothing ages out. Forget and revocation still erase.
    static let keepIndefinitely = Int.max

    /// The periods the menu and the first-run window offer for Keep Captures For, in days, shortest
    /// first: Indefinitely is the longest.
    static let retentionChoices = [1, 7, 14, 30, 90, 365, keepIndefinitely]

    nonisolated static func retentionDays(_ defaults: UserDefaults) -> Int {
        defaults.integer(forKey: "retentionDays").nonZero ?? defaultRetentionDays
    }

    /// The period retention erases by, or nil when captures are kept indefinitely.
    nonisolated static func retentionPeriod(_ days: Int) -> Double? {
        days == keepIndefinitely ? nil : Double(days)
    }

    static func span(_ days: Int) -> String {
        days == keepIndefinitely ? "indefinitely" : days == 365 ? "1 year" : days == 1 ? "1 day" : "\(days) days"
    }

    /// "kept indefinitely", or "kept for 1 year".
    static func kept(_ days: Int) -> String {
        days == keepIndefinitely ? "kept indefinitely" : "kept for \(span(days))"
    }

    private func refresh() {
        let seesScreen = CGPreflightScreenCaptureAccess()
        let state = problem ?? (!seesScreen ? "Needs Screen Recording" : heldFor ?? "Capturing")
        stateItem.title = state
        pauseItem.title = paused ? "Resume" : "Pause"
        accessibilityItem.isHidden = AXIsProcessTrusted()
        audioItem.title = audio?.state ?? "Not listening (needs macOS 26)"
        microphoneItem.isHidden = audio == nil || AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
        hearMicrophoneItem.state = hearMicrophone ? .on : .off
        for item in retentionMenu.items { item.state = item.tag == retentionDays ? .on : .off }
        hearSystemAudioItem.state = hearSystemAudio ? .on : .off
        dictationItem.isHidden = dictation == nil
        dictateItem.state = DictationSettings.on(defaults) ? .on : .off
        for item in dictationKeyItems { item.state = item.representedObject as? String == DictationSettings.key(defaults).rawValue ? .on : .off }
        rememberDictationItem.state = DictationSettings.remember(defaults) ? .on : .off
        tidyDictationItem.state = DictationSettings.tidy(defaults) ? .on : .off
        let waiting = sensors?.unapproved.count ?? 0
        approveSensorsItem.isHidden = waiting == 0
        approveSensorsItem.title = waiting == 1 ? "Approve 1 Sensor…" : "Approve \(waiting) Sensors…"
        let whatsAppOn = whatsApp?.enabled ?? false
        let whatsAppPlugin = sensors?.commands.contains(where: Self.isWhatsApp) ?? false
        whatsAppItem.isHidden = whatsApp == nil || !(whatsAppOn || whatsApp?.installed == true)
        whatsAppItem.state = whatsAppOn ? .on : .off
        whatsAppItem.title = whatsAppOn && whatsApp?.status == .needsAccess ? "Capture WhatsApp (Needs Full Disk Access)"
            : whatsAppOn && whatsApp?.status == .unknownSchema ? "Capture WhatsApp (This Version Can't Be Read)" : "Capture WhatsApp (Experimental)"
        excludeWhatsAppItem.isHidden = !(whatsAppOn || whatsAppPlugin)
        forgetWhatsAppChatItem.isHidden = !whatsAppOn
        let symbol = problem != nil || !seesScreen ? "exclamationmark.circle" : paused ? "pause.circle" : "record.circle"
        statusItem.button?.image = NSImage(systemSymbolName: symbol, accessibilityDescription: "Presence Capture: \(state)")
    }

    @objc private func togglePause() {
        paused.toggle()
        refresh()
    }

    @objc private func forgetQuarterHour() { forget(minutes: 15, label: "the last 15 minutes") }
    @objc private func forgetHour() { forget(minutes: 60, label: "the last hour") }

    /// A revocation of the stretch just past (ADR 0002): everything captured in it, and everything
    /// derived from it, erased from disk, with a receipt. It can't be undone, so it's asked first.
    private func forget(minutes: Double, label: String) {
        guard let store, !quitting else { return }
        let alert = NSAlert()
        alert.messageText = "Forget \(label)?"
        alert.informativeText = "Everything captured in \(label), and everything derived from it, is erased from this Mac. This can't be undone."
        alert.addButton(withTitle: "Forget")
        alert.addButton(withTitle: "Cancel")
        NSApp.activate(ignoringOtherApps: true)
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        dictation?.cancel(.turnedOff) // Discard any pending draft before Forget.
        let now = Date()
        admin.async {
            let outcome = Result {
                try store.revoke(scopeKind: "time_range",
                                 scopeValue: "\(CaptureStore.iso(now.addingTimeInterval(-minutes * 60)))/\(CaptureStore.iso(now))",
                                 reason: "forget \(Int(minutes))m")
            }
            DispatchQueue.main.async { [weak self] in self?.forgot(outcome, minutes: minutes, label: label) }
        }
    }

    private func forgot(_ outcome: Result<Revocation, Error>, minutes: Double, label: String) {
        if quitting {
            log.write((try? outcome.get()).map { "forget.done minutes=\(Int(minutes)) revoked=\($0.revokedCaptureIds.count)" } ?? "forget.failed")
            return
        }
        let said = NSAlert()
        switch outcome {
        case .success(let result):
            activity?.reset()
            log.write("forget.done minutes=\(Int(minutes)) revoked=\(result.revokedCaptureIds.count) on_disk=\(result.erasedOnDisk)" + (result.erasureError == nil ? "" : " erasure_failed"))
            said.messageText = "Forgotten"
            said.informativeText = result.erasedOnDisk
                ? "\(result.revokedCaptureIds.count) captures from \(label) were erased."
                : "\(result.revokedCaptureIds.count) captures from \(label) were revoked and can't be read. Their last traces will be erased from disk as soon as the store can finish: an agent may be reading it."
        case .failure:
            log.write("forget.failed")
            said.messageText = "Nothing was forgotten"
            said.informativeText = "The store couldn't revoke \(label). Nothing was changed."
        }
        NSApp.activate(ignoringOtherApps: true)
        said.runModal()
    }

    @objc private func toggleMicrophone() {
        defaults.set(!hearMicrophone, forKey: "hearMicrophone")
        holdCapture()
        refresh()
    }

    @objc private func toggleSystemAudio() {
        defaults.set(!hearSystemAudio, forKey: "hearSystemAudio")
        holdCapture()
        refresh()
    }

    /// Each sensor waiting for approval, shown as exactly what will run, approved one at a time.
    /// Approving pins it as it is on disk now; a later change waits for approval again.
    @objc private func approveSensors() {
        guard let sensors else { return }
        NSApp.activate(ignoringOtherApps: true)
        for sensor in sensors.unapproved {
            let alert = NSAlert()
            let whatsApp = Self.isWhatsApp(sensor.command)
            alert.messageText = whatsApp ? "Capture your WhatsApp chats?" : "Run the sensor “\(sensor.name)”?"
            let consent = whatsApp ? [Self.whatsAppConsent(kept: Self.kept(retentionDays))] : []
            alert.informativeText = (consent + [
                sensor.command.joined(separator: " "),
                "Why it's waiting: \(sensor.reason).",
                "It runs with your permissions. What it sends is excluded, redacted and sealed like any capture, "
                    + "but a program you run can do anything you can. Approve it only if you trust it.",
            ]).joined(separator: "\n\n")
            alert.addButton(withTitle: whatsApp ? "Capture WhatsApp" : "Approve")
            alert.addButton(withTitle: "Not Now")
            guard alert.runModal() == .alertFirstButtonReturn else { continue }
            do {
                try sensors.approve(sensor.name)
            } catch {
                log.write("sensors.approve_failed name=\(sensor.name)")
            }
        }
        refresh()
    }

    /// The WhatsApp sensor (packages/plugins/whatsapp), whatever it's named.
    static func isWhatsApp(_ command: [String]) -> Bool { command.contains { $0.hasSuffix("/whatsapp/sensor.mjs") } }

    /// The consent the WhatsApp sensor is approved with: once, when it's first turned on, in words
    /// that say it's every chat and both sides.
    static func whatsAppConsent(kept: String) -> String {
        [
            "Experimental. From now on, Presence Capture keeps the text of every WhatsApp chat on this Mac, both sides and groups too: "
                + "what people write to you, not only what you write. No photos, voice notes or files.",
            "It stays on this Mac, sealed, \(kept). It never sends anything, and never talks to WhatsApp.",
            "To skip a chat, add its name to Exclude WhatsApp Chats… in the menu. Pause holds it with everything else. "
                + "Forget a WhatsApp Chat… erases what was kept from one chat.",
            "Don't connect an agent while it's experimental: any agent with a default grant could read these chats. "
                + "The people you talk to haven't agreed to this by your installing it.",
        ].joined(separator: "\n\n")
    }

    @objc private func toggleWhatsApp() {
        guard let whatsApp else { return }
        if whatsApp.enabled {
            whatsApp.turnOff()
            refresh()
        } else {
            askWhatsApp(history: nil)
        }
    }

    /// Turns WhatsApp on only once its consent is agreed to: from the menu, with past messages
    /// offered there (none by default); from the first-run window, with what was chosen there.
    private func askWhatsApp(history chosen: Int?) {
        guard let whatsApp, !whatsApp.enabled, !quitting else { return }
        let most = WhatsAppCapturer.historyDays(WhatsAppDatabase.historyMaxDays, retentionDays: retentionDays)
        let alert = NSAlert()
        alert.messageText = "Capture your WhatsApp chats?"
        var said = [Self.whatsAppConsent(kept: Self.kept(retentionDays))]
        if sensors?.commands.contains(where: Self.isWhatsApp) ?? false {
            said.append("The WhatsApp sensor plugin is set up too. Remove it from sensors.json, or every message is noted twice.")
        }
        let history = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 260, height: 26), pullsDown: false)
        if let chosen {
            if chosen > 0 { said.append("It also brings in what was sent in the last \(Self.span(chosen)), from every chat but the ones you exclude.") }
        } else {
            for days in WhatsAppCapturer.historyChoices where days <= most {
                history.addItem(withTitle: days == 0 ? "No past messages (default)" : "Also the last \(Self.span(days))")
                history.lastItem?.tag = days
            }
            alert.accessoryView = history
        }
        alert.informativeText = said.joined(separator: "\n\n")
        alert.addButton(withTitle: "Capture WhatsApp")
        alert.addButton(withTitle: "Not Now")
        NSApp.activate(ignoringOtherApps: true)
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        whatsApp.turnOn(historyDays: WhatsAppCapturer.historyDays(chosen ?? history.selectedTag(), retentionDays: retentionDays))
        refresh()
        whatsApp.afterRead { [weak self] status in
            self?.refresh()
            guard status == .needsAccess, self?.quitting == false else { return }
            let access = NSAlert()
            access.messageText = "Allow Presence Capture to read WhatsApp's files"
            access.informativeText = "macOS hasn't let it read them yet. In Privacy & Security, turn on Presence Capture under Full Disk Access. "
                + "Nothing is read until you do, and it starts by itself once you have."
            access.addButton(withTitle: "Open Privacy Settings")
            access.addButton(withTitle: "Later")
            if access.runModal() == .alertFirstButtonReturn { Self.openFullDiskAccess() }
        }
    }

    static func openFullDiskAccess() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles") { NSWorkspace.shared.open(url) }
    }

    /// One chat's captures, erased with a receipt (each chat's captures carry their own app), and,
    /// unless unticked, the chat added to the exclude list so it isn't read again.
    @objc private func forgetWhatsAppChat() {
        guard let whatsApp, let store, !quitting else { return }
        NSApp.activate(ignoringOtherApps: true)
        guard let chats = whatsApp.chatList(), !chats.isEmpty else {
            let alert = NSAlert()
            alert.messageText = "WhatsApp's chats can't be read right now"
            alert.informativeText = "pcap forget --source forgets a chat from Terminal; docs/sources/whatsapp.md says how."
            alert.runModal()
            return
        }
        let alert = NSAlert()
        alert.messageText = "Forget a WhatsApp chat?"
        alert.informativeText = "Everything kept from the chat you pick is erased from this Mac. This can't be undone."
        let picker = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 300, height: 26), pullsDown: false)
        for chat in chats {
            picker.addItem(withTitle: chat.name)
            picker.lastItem?.tag = chat.pk
        }
        let skip = NSButton(checkboxWithTitle: "And don't read it again", target: nil, action: nil)
        skip.state = .on
        let stack = NSStackView(views: [picker, skip])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.frame = NSRect(x: 0, y: 0, width: 300, height: 56)
        alert.accessoryView = stack
        alert.addButton(withTitle: "Forget")
        alert.addButton(withTitle: "Cancel")
        guard alert.runModal() == .alertFirstButtonReturn, let chat = chats.first(where: { $0.pk == picker.selectedTag() }) else { return }
        if skip.state == .on { addWhatsAppExclusion(chat) }
        admin.async {
            let outcome = Result { try store.revoke(scopeKind: "source", scopeValue: WhatsAppDatabase.chatSource(chat.pk), reason: "forget whatsapp chat") }
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                let said = NSAlert()
                switch outcome {
                case .success(let result):
                    self.log.write("whatsapp.forget revoked=\(result.revokedCaptureIds.count) on_disk=\(result.erasedOnDisk)")
                    said.messageText = "Forgotten"
                    said.informativeText = "\(result.revokedCaptureIds.count) captures from “\(chat.name)” were "
                        + (result.erasedOnDisk ? "erased." : "revoked and can't be read. Their last traces will be erased from disk as soon as the store can finish.")
                case .failure:
                    self.log.write("whatsapp.forget_failed")
                    said.messageText = "Nothing was forgotten"
                    said.informativeText = "The store couldn't be changed just now. Try again in a moment."
                }
                guard !self.quitting else { return }
                said.runModal()
            }
        }
    }

    /// Adds a chat to the WhatsApp exclude list, made with its note if it isn't there yet: by its name,
    /// or by its id when the name has a "#" (which starts a note in the list).
    private func addWhatsAppExclusion(_ chat: WhatsAppDatabase.Chat) {
        makeWhatsAppExclusions()
        guard let line = chat.name.contains("#") ? chat.id : chat.name, let handle = FileHandle(forWritingAtPath: whatsAppExclusionPath) else { return }
        defer { try? handle.close() }
        _ = try? handle.seekToEnd()
        try? handle.write(contentsOf: Data("\n\(line)\n".utf8))
    }

    /// The WhatsApp list of chats never read, opened in the person's text editor; made with a note on
    /// first use. It's read before every read of WhatsApp's files.
    @objc private func editWhatsAppExclusions() {
        makeWhatsAppExclusions()
        NSWorkspace.shared.open(URL(fileURLWithPath: whatsAppExclusionPath))
    }

    private func makeWhatsAppExclusions() {
        if !FileManager.default.fileExists(atPath: whatsAppExclusionPath) {
            try? FileManager.default.createDirectory(atPath: home, withIntermediateDirectories: true)
            let note = """
                # WhatsApp chats Presence Capture never reads, one a line: the chat's name as
                # WhatsApp shows it, or its id. A line matches a whole name, in any case.
                # Saved changes apply from the next read, within a minute. Lines starting with # are notes.
                # What was already kept from a chat stays until it's forgotten: see docs/sources/whatsapp.md.
                #
                # Family

                """
            FileManager.default.createFile(atPath: whatsAppExclusionPath, contents: Data(note.utf8), attributes: [.posixPermissions: 0o600])
        }
    }

    /// The person's own list, opened in their text editor; made with a note on first use.
    @objc private func editExclusions() {
        if !FileManager.default.fileExists(atPath: exclusionPath) {
            try? FileManager.default.createDirectory(atPath: home, withIntermediateDirectories: true)
            let note = """
                # Apps and windows Presence Capture never captures, one a line.
                # A line matches when it appears in an app's name or a window's title, in any case.
                # Saved changes apply within a few seconds. Lines starting with # are notes.
                #
                # 1Password
                # Bank

                """
            FileManager.default.createFile(atPath: exclusionPath, contents: Data(note.utf8))
        }
        NSWorkspace.shared.open(URL(fileURLWithPath: exclusionPath))
    }

    /// Asks once; after that, System Settings is where it's granted (by the person, never by this app).
    @objc private func allowScreen() {
        if !CGRequestScreenCaptureAccess(), let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") {
            NSWorkspace.shared.open(url)
        }
        refresh()
    }

    @objc private func allowMicrophone() { askForMicrophone(thenHear: false) }

    /// Asks once; after that, System Settings is where it's allowed. From the first-run window,
    /// allowing it is also choosing to be heard, so Hear the Microphone is turned on with it.
    private func askForMicrophone(thenHear: Bool) {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
                DispatchQueue.main.async {
                    if granted && thenHear { self?.defaults.set(true, forKey: "hearMicrophone") }
                    if granted { self?.holdCapture() }
                    self?.refresh()
                }
            }
        case .authorized:
            if thenHear { defaults.set(true, forKey: "hearMicrophone") }
            holdCapture()
            refresh()
        default:
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone") { NSWorkspace.shared.open(url) }
        }
    }

    // MARK: Agents, retention, set-up and updates (R2)

    /// The first-run window: each permission explained, and connecting an agent. Shown at the
    /// first launch, and from the menu. Closing it, by Done or otherwise, means it isn't shown again.
    @objc private func showOnboarding() {
        windows.show("onboarding", title: "Welcome to Presence Capture", closed: { [weak self] in self?.defaults.set(true, forKey: "onboarded") }) {
            OnboardingView(permissions: { Permissions.now }, canHear: audio != nil, hearing: { [weak self] in self?.hearMicrophone ?? false },
                           dictation: dictation == nil ? nil : DictationControls(
                               on: { [weak self] in self.map { DictationSettings.on($0.defaults) } ?? false },
                               turnOn: { [weak self] in self?.turnOnDictation() },
                               key: { [weak self] in self.map { DictationSettings.key($0.defaults) } ?? .fn },
                               setKey: { [weak self] key in self?.setDictationKey(key) },
                               remember: { [weak self] in self.map { DictationSettings.remember($0.defaults) } ?? true },
                               setRemember: { [weak self] on in self?.defaults.set(on, forKey: "rememberDictation"); self?.refresh() },
                               globeClash: DictationSettings.globeClash),
                           allowScreen: { [weak self] in self?.allowScreen() },
                           allowMicrophone: { [weak self] in self?.askForMicrophone(thenHear: true) },
                           allowAccessibility: { [weak self] in self?.allowAccessibility() },
                           whatsApp: whatsApp.map { whatsApp in
                               WhatsAppControls(status: { whatsApp.status },
                                                maxHistoryDays: { [weak self] in
                                                    WhatsAppCapturer.historyDays(WhatsAppDatabase.historyMaxDays, retentionDays: self?.retentionDays ?? Self.defaultRetentionDays)
                                                },
                                                turnOn: { [weak self] days in self?.askWhatsApp(history: days) },
                                                openAccess: { Self.openFullDiskAccess() })
                           },
                           retention: RetentionControls(days: { [weak self] in self?.retentionDays ?? Self.defaultRetentionDays },
                                                        choose: { [weak self] days in self?.chooseRetention(days) }),
                           connect: { [weak self] client in self?.connect(client) },
                           done: { [weak self] in self?.windows.close("onboarding") })
        }
    }

    @objc private func connectAgent(_ sender: NSMenuItem) {
        guard let raw = sender.representedObject as? String, let client = Client(rawValue: raw) else { return }
        connect(client)
    }

    private func connect(_ client: Client) {
        guard !quitting else { return }
        guard let store else { return storeIsClosed() }
        ConnectAgent.run(client, store: store, storePath: home + "/store.sqlite", log: log.write)
    }

    /// Every grant, and what each agent was given: counts from the egress log, never content.
    @objc private func showAgentsRead() {
        guard let store else { return storeIsClosed() }
        let log = self.log!
        windows.show("agents", title: "Agents Read") {
            AgentsReadView(load: { [weak self] in
                               guard let self else { return AgentsReadView.Snapshot() }
                               return try await self.onAdmin {
                                   AgentsReadView.Snapshot(grants: try store.grants(), egress: try store.egress(since: Date().addingTimeInterval(-7 * 86_400)))
                               }
                           },
                           revoke: { [weak self] grantId in
                               guard let self else { return }
                               let pcap = Bundle.main.executableURL?.deletingLastPathComponent().appendingPathComponent("pcap").path ?? "pcap"
                               let command = [pcap, "grant", "revoke", grantId, "--store", self.home + "/store.sqlite"].map(Connector.shellQuoted).joined(separator: " ")
                               let warning = "Grant \(grantId) couldn't be withdrawn, and can still read. Withdraw it again in Agents Read…, or in Terminal:\n\(command)"
                               do {
                                   // Kept the moment it fails, before anything is shown: the window may close, or the app quit.
                                   if try await self.onAdmin({ do { return try store.revokeGrant(grantId) } catch { Unseen.keep(warning); throw error } }) {
                                       log.write("grant.revoked")
                                   }
                               } catch {
                                   log.write("grant.revoke_failed")
                                   self.say(warning)
                                   throw error
                               }
                           })
        }
    }

    /// A shorter period erases what's older now, so it's asked first, and it's kept only once what's
    /// older is revoked: if that fails, the period stays as it was, to try again. A longer one erases
    /// nothing yet.
    @objc private func setRetention(_ sender: NSMenuItem) { chooseRetention(sender.tag) }

    /// Keep Captures For, from the menu or the first-run window.
    private func chooseRetention(_ days: Int) {
        guard !quitting else { return }
        guard !retentionChanging else {
            let busy = NSAlert()
            busy.messageText = "Keep Captures For is still being changed"
            busy.informativeText = "Older captures are being erased for the last change. Choose again once it's done."
            NSApp.activate(ignoringOtherApps: true)
            busy.runModal()
            return
        }
        guard days != retentionDays else { return }
        guard days < retentionDays else {
            defaults.set(days, forKey: "retentionDays")
            log.write("retention.set days=\(days)")
            return refresh()
        }
        guard let store else { return storeIsClosed() }
        let alert = NSAlert()
        alert.messageText = "Keep captures for \(Self.span(days))?"
        alert.informativeText = "Everything captured more than \(Self.span(days)) ago is erased from this Mac now, and from then on as it ages. This can't be undone."
        alert.addButton(withTitle: "Erase Older Captures")
        alert.addButton(withTitle: "Cancel")
        NSApp.activate(ignoringOtherApps: true)
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        retentionChanging = true
        admin.async {
            let outcome = Result { try store.retain(days: Double(days)) }
            DispatchQueue.main.async { [weak self] in self?.retained(outcome, days: days) }
        }
    }

    /// Whether a confirmed retention change stands: any success, one with nothing older to revoke
    /// (nil) included.
    static func retentionChanged(_ outcome: Result<Revocation?, Error>) -> Bool {
        if case .success = outcome { return true }
        return false
    }

    /// The period is kept only once what's older is revoked.
    private func retained(_ outcome: Result<Revocation?, Error>, days: Int) {
        retentionChanging = false
        if quitting {
            // Kept as it would be (a success with nothing to revoke included); just not said.
            if Self.retentionChanged(outcome) { defaults.set(days, forKey: "retentionDays") }
            log.write(Self.retentionChanged(outcome) ? "retention.set days=\(days)" : "retention.set_failed days=\(days)")
            return
        }
        let said = NSAlert()
        switch outcome {
        case .success(let result):
            defaults.set(days, forKey: "retentionDays")
            log.write("retention.set days=\(days) revoked=\(result?.revokedCaptureIds.count ?? 0) on_disk=\(result?.erasedOnDisk ?? true)")
            guard let result, !result.erasedOnDisk else { return refresh() }
            said.messageText = "Older captures are revoked"
            said.informativeText = result.erasureError.map { "No one can read them. Erasing them from disk failed (\($0)); it's tried again on its own." }
                ?? "No one can read them. Their last traces are erased from disk as soon as the store can finish: an agent may be reading it."
        case .failure:
            log.write("retention.set_failed days=\(days)")
            said.messageText = "Nothing was erased"
            said.informativeText = "The store couldn't revoke what's older than \(Self.span(days)), so captures are still \(Self.kept(retentionDays)). Try again in a moment."
        }
        NSApp.activate(ignoringOtherApps: true)
        said.runModal()
        refresh()
    }

    @objc private func checkForUpdates() { Updates.check() }

    // MARK: Dictation (R2b)

    @objc private func toggleDictation() {
        if DictationSettings.on(defaults) {
            defaults.set(false, forKey: "dictation")
            dictation?.apply()
            refresh()
        } else {
            turnOnDictation()
        }
    }

    /// On, by the person's choice, with its permissions asked for then, each once: the microphone,
    /// Input Monitoring (for the key alone: the tap sees modifier changes and nothing else), and
    /// Accessibility (to type in).
    private func turnOnDictation() {
        defaults.set(true, forKey: "dictation")
        askForMicrophone(thenHear: false)
        if !CGPreflightListenEventAccess(), !CGRequestListenEventAccess(),
           let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent") {
            NSWorkspace.shared.open(url)
        }
        if !AXIsProcessTrusted() { allowAccessibility() }
        dictation?.apply()
        refresh()
    }

    private func setDictationKey(_ key: DictationKey) {
        defaults.set(key.rawValue, forKey: "dictationKey")
        dictation?.apply()
        refresh()
    }

    @objc private func chooseDictationKey(_ sender: NSMenuItem) {
        guard let raw = sender.representedObject as? String, let key = DictationKey(rawValue: raw) else { return }
        setDictationKey(key)
    }

    @objc private func toggleRememberDictation() {
        defaults.set(!DictationSettings.remember(defaults), forKey: "rememberDictation")
        refresh()
    }

    @objc private func toggleTidyDictation() {
        defaults.set(!DictationSettings.tidy(defaults), forKey: "tidyDictation")
        refresh()
    }

    /// A warning the person hasn't seen, shown, then let go. While quitting it waits for the next launch.
    private func say(_ warning: String) {
        guard !quitting else { return }
        let alert = NSAlert()
        alert.messageText = "A grant is still able to read"
        alert.informativeText = warning
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
        Unseen.seen(warning)
    }

    private func storeIsClosed() {
        let alert = NSAlert()
        alert.messageText = "The store isn't open"
        alert.informativeText = problem ?? "Presence Capture couldn't open its store."
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
    }

    @objc private func allowAccessibility() {
        _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
        refresh()
    }

    /// What was heard up to now is kept before the app goes.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        // Capture stops first, at once; then what was heard and noted is written, off the main
        // thread (the store may be waiting on SQLite), and the app goes once it is.
        quitting = true
        ConnectAgent.quitting = true
        // A confirmation on screen is answered no.
        if ConnectAgent.confirming { NSApp.abortModal() }
        // Sensors are told to stop at once; quitting waits until they, and all they started, have.
        let sensorsGone = DispatchGroup()
        if let sensors {
            sensorsGone.enter()
            sensors.stop { sensorsGone.leave() }
        }
        if let whatsApp {
            whatsApp.stop()
            sensorsGone.enter()
            DispatchQueue.global().async { whatsApp.flush(); sensorsGone.leave() }
        }
        timers.forEach { $0.invalidate() }
        timers = []
        holdCapture()
        dictation?.stop()
        Self.finishWriting(activity: activity, audio: audio, dictation: dictation, admin: admin, connecting: ConnectAgent.underWay,
                           sensors: sensorsGone) {
            NSApp.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

    /// Off the main thread, everything confirmed is finished before the app goes: a connection under
    /// way (made, or rolled back), the store work queued (a Forget, a retention change, a
    /// withdrawal), what activity and dictation have queued, and listening. Then `done`, on the main
    /// thread, after any result those posted there.
    static func finishWriting(activity: ActivityCapturer?, audio: Listener?, dictation: Dictating? = nil, admin: DispatchQueue,
                              connecting: DispatchGroup, sensors: DispatchGroup = DispatchGroup(), done: @escaping () -> Void) {
        Task.detached {
            await withCheckedContinuation { done in connecting.notify(queue: .global()) { done.resume() } }
            await withCheckedContinuation { done in sensors.notify(queue: .global()) { done.resume() } }
            await withCheckedContinuation { done in admin.async { done.resume() } }
            activity?.flush()
            await dictation?.drained()
            await audio?.finish()
            await MainActor.run { done() }
        }
    }
}

/// A Bool read and written from any thread.
final class Flag: @unchecked Sendable {
    private let lock = NSLock()
    private var stored = false
    var value: Bool {
        get { lock.withLock { stored } }
        set { lock.withLock { stored = newValue } }
    }
}

/// Counts and states only, one line each, timestamped: never what was captured.
final class Logger: @unchecked Sendable {
    private let path: String
    private let lock = NSLock()

    init(path: String) {
        self.path = path
        try? FileManager.default.createDirectory(atPath: (path as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
    }

    @Sendable func write(_ message: String) {
        lock.lock()
        defer { lock.unlock() }
        let line = "\(CaptureStore.iso(Date())) \(message)\n"
        if let handle = FileHandle(forWritingAtPath: path) {
            handle.seekToEndOfFile()
            handle.write(Data(line.utf8))
            try? handle.close()
        } else {
            FileManager.default.createFile(atPath: path, contents: Data(line.utf8))
        }
    }
}

private extension Int {
    var nonZero: Int? { self == 0 ? nil : self }
}

// Everything the app makes (the store, its log, the exclusion list, sensors.json) is the person's alone.
umask(0o077)
let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
