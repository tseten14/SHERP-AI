// Single user, single authorized crop. No connection to the video service or its exports.
import Darwin
import Foundation
import Vision
import ImageIO

func candidate(_ text: String, _ confidence: Float) -> String? {
    guard confidence >= 0.92, (5...8).contains(text.utf8.count),
          text.utf8.allSatisfy({ (48...57).contains($0) || (65...90).contains($0) })
          else { return nil }
    return text
}

func recognize(_ data: Data) throws -> String? {
    guard data.count < 2_000_000, let src = CGImageSourceCreateWithData(data as CFData, nil),
          CGImageSourceGetCount(src) == 1,
          let meta = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [String:Any],
          let width = meta[kCGImagePropertyPixelWidth as String] as? Int,
          let height = meta[kCGImagePropertyPixelHeight as String] as? Int,
          (80...2048).contains(width), (24...1024).contains(height),
          width > height, width <= 7 * height,
          let image = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    request.minimumTextHeight = 0.3
    try VNImageRequestHandler(cgImage: image).perform([request])
    guard let lines = request.results, lines.count == 1,
          let result = lines[0].topCandidates(1).first else { return nil }
    return candidate(result.string, result.confidence)
}

func review() throws {
    let args = Array(CommandLine.arguments.dropFirst())
    if args == ["--self-test"] {
        precondition(candidate("TEST123", 0.96) != nil)
        precondition(candidate("TEST123", 0.5) == nil)
        precondition(candidate("AB?123", 1) == nil)
        precondition(candidate("test123", 1) == nil)
        // Only report whether the built-in synthetic fixture matched.
        let match = try recognize(FileHandle.standardInput.readData(ofLength: 2_000_000))
        print(match == "TEST123" ? "Synthetic crop passed" : "Synthetic crop unknown")
        return
    }
    guard args == ["--authorized-crop"], isatty(STDOUT_FILENO) == 1,
          let terminal = fopen("/dev/tty", "r") else {
        fputs("Authorized use only. Supply --authorized-crop, redirect one crop to stdin and use an interactive terminal.\n", stderr)
        exit(2)
    }
    defer { fclose(terminal) }
    let data = FileHandle.standardInput.readData(ofLength: 2_000_000)
    let guess = try recognize(data) ?? "unknown"
    print("\u{1b}[?1049h\u{1b}[2J\u{1b}[HUnverified read  \(guess)\nPress Return to clear.")
    fflush(stdout)
    _ = fgetc(terminal)
    print("\u{1b}[2J\u{1b}[H\u{1b}[?1049l", terminator: "")
}

do {
    try review()
} catch {
    fputs("OCR unavailable.\n", stderr)
    exit(1)
}
