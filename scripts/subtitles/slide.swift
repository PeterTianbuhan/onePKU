import Foundation
import Vision

let image = FileHandle.standardInput.readDataToEndOfFile()
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "en-US"]
request.usesLanguageCorrection = false
request.minimumTextHeight = 0.022
request.regionOfInterest = CGRect(x: 0, y: 0.08, width: 1, height: 0.92)
let handler = VNImageRequestHandler(data: image)
try handler.perform([request])
for result in request.results ?? [] {
    if let text = result.topCandidates(1).first, text.confidence >= 0.5 {
        print(text.string)
    }
}
