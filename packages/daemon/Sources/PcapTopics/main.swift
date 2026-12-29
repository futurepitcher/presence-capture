// pcap-topics: names the work in a stretch of time at this Mac in a few words, with Apple's
// on-device model (TopicLine). For a reader that already holds a stretch's window titles and screen
// text through its grant, such as Presence's desktop app, so what it passes on is a topic, not the
// screen.
//
// It opens no store and reaches no network, and keeps nothing it's handed. Its first line says
// whether the model is here: {"ready":true}, or {"unavailable":"<reason>"} and then it stops. Then
// it reads one stretch a line, {"id":1,"app":"…","titles":["…"],"texts":["…"]}, and writes one answer
// a line, {"id":1,"topic":"…"}, with no topic when the model had none it could give.
import CaptureCore
import Foundation
import FoundationModels

struct Stretch: Decodable {
    let id: Int
    let app: String
    let titles: [String]?
    let texts: [String]?
}

struct Answer: Encodable {
    let id: Int
    let topic: String?
}

func say(_ line: String) {
    FileHandle.standardOutput.write(Data((line + "\n").utf8))
}

@available(macOS 26, *)
func topic(for stretch: Stretch) async -> String? {
    let prompt = TopicLine.prompt(app: stretch.app, titles: stretch.titles ?? [], texts: stretch.texts ?? [])
    // A session of its own for every stretch, so nothing from one reaches the next.
    let session = LanguageModelSession(instructions: TopicLine.instructions)
    let options = GenerationOptions(sampling: .greedy, maximumResponseTokens: 24)
    guard let answer = try? await session.respond(to: prompt, options: options).content else { return nil }
    return TopicLine.clean(answer)
}

@available(macOS 26, *)
func serve() async {
    if case .unavailable(let reason) = SystemLanguageModel.default.availability {
        say(#"{"unavailable":"\#(String(describing: reason).filter { $0.isLetter })"}"#)
        return
    }
    say(#"{"ready":true}"#)
    let decoder = JSONDecoder()
    let encoder = JSONEncoder()
    while let line = readLine(strippingNewline: true) {
        guard let stretch = try? decoder.decode(Stretch.self, from: Data(line.utf8)) else { continue }
        let answer = Answer(id: stretch.id, topic: await topic(for: stretch))
        if let data = try? encoder.encode(answer), let text = String(data: data, encoding: .utf8) { say(text) }
    }
}

if #available(macOS 26, *) {
    await serve()
} else {
    say(#"{"unavailable":"macOS"}"#)
}
