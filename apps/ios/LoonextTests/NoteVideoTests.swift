import AVFoundation
import UniformTypeIdentifiers
import XCTest

@testable import Loonext

/// D343: a video goes in a note small enough to send, and one every phone plays.
final class NoteVideoTests: XCTestCase {
    func testALongerVideoStartsAtASmallerSize() {
        XCTAssertEqual(noteVideoSizes(seconds: 20).first, AVAssetExportPreset1280x720)
        XCTAssertEqual(noteVideoSizes(seconds: 60).first, AVAssetExportPreset960x540)
        XCTAssertEqual(noteVideoSizes(seconds: 120), [AVAssetExportPreset640x480])
        XCTAssertEqual(noteVideoSizes(seconds: 600), [])
    }

    func testALivePhotoIsAPhoto() {
        XCTAssertTrue(isVideoPick([.quickTimeMovie]))
        XCTAssertFalse(isVideoPick([.heic, .quickTimeMovie]))
        XCTAssertFalse(isVideoPick([.jpeg]))
    }

    func testAVideoBecomesAnMP4ThatSaysNoPlace() async throws {
        let film = try await filmWithAPlace()
        let result = await stageNoteVideo(film, locale: "en")
        guard case .ready(let file) = result else { return XCTFail("\(result)") }
        defer { discardStagedFile(file) }

        XCTAssertEqual(file.name, "video.mp4")
        XCTAssertEqual(file.contentType, "video/mp4")
        XCTAssertGreaterThan(file.sizeBytes, 0)
        XCTAssertFalse(FileManager.default.fileExists(atPath: film.path), "what the camera left is deleted")

        // The staged copy has no ending, and a player goes by that.
        let named = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).mp4")
        try FileManager.default.copyItem(at: file.localURL, to: named)
        defer { try? FileManager.default.removeItem(at: named) }
        let asset = AVURLAsset(url: named)
        let length = try await asset.load(.duration).seconds
        XCTAssertEqual(length, 1, accuracy: 0.3)
        let bytes = try Data(contentsOf: named)
        XCTAssertNil(bytes.range(of: Data("+43.6532-079.3832".utf8)))

        // The note box shows it, though the copy has no ending.
        let still = await videoStill(file.localURL, contentType: file.contentType, edge: 320)
        XCTAssertNotNil(still)
    }

    @MainActor
    func testAStoppedVideoLeavesThePhotosPickedWithIt() async {
        var staged: [String] = []
        var videosDone = false
        let work = stageNoteItems(
            ["clip", "photo"],
            isVideo: { $0 == "clip" },
            prepare: { item in
                if item == "clip" { try? await Task.sleep(for: .seconds(5)) }
                return .rejected(item)
            },
            onResults: { results in
                for case .rejected(let item) in results { staged.append(item) }
            },
            onVideosDone: { videosDone = true }
        )
        while staged.isEmpty { await Task.yield() }
        work?.cancel()
        await work?.value
        XCTAssertEqual(staged, ["photo"])
        XCTAssertFalse(videosDone)
    }

    func testBytesThatAreNoVideoHaveNoStill() async {
        let still = await AttachmentPreview.still(contentType: "video/mp4", bytes: Data(repeating: 0x41, count: 4096))
        XCTAssertNil(still)
    }

    func testAFileThatIsNoVideoIsRefused() async throws {
        let words = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).mov")
        try Data("not a video".utf8).write(to: words)
        let result = await stageNoteVideo(words, locale: "en")
        guard case .rejected(let reason) = result else { return XCTFail("\(result)") }
        XCTAssertEqual(reason, "Couldn't read that video. Try attaching it again.")
    }

    /// One second of a changing colour, filmed "in Toronto".
    private func filmWithAPlace() async throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).mov")
        let writer = try AVAssetWriter(outputURL: url, fileType: .mov)
        let place = AVMutableMetadataItem()
        place.identifier = .quickTimeMetadataLocationISO6709
        place.dataType = kCMMetadataDataType_QuickTimeMetadataLocation_ISO6709 as String
        place.value = "+43.6532-079.3832/" as NSString
        writer.metadata = [place]
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: 320,
            AVVideoHeightKey: 240,
        ])
        let frames = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: 320,
            kCVPixelBufferHeightKey as String: 240,
        ])
        writer.add(input)
        XCTAssertTrue(writer.startWriting())
        writer.startSession(atSourceTime: .zero)
        for frame in 0 ..< 30 {
            while !input.isReadyForMoreMediaData { try await Task.sleep(for: .milliseconds(5)) }
            var buffer: CVPixelBuffer?
            CVPixelBufferCreate(nil, 320, 240, kCVPixelFormatType_32BGRA, nil, &buffer)
            let picture = try XCTUnwrap(buffer)
            CVPixelBufferLockBaseAddress(picture, [])
            memset(try XCTUnwrap(CVPixelBufferGetBaseAddress(picture)), Int32(frame * 8), CVPixelBufferGetDataSize(picture))
            CVPixelBufferUnlockBaseAddress(picture, [])
            XCTAssertTrue(frames.append(picture, withPresentationTime: CMTime(value: Int64(frame), timescale: 30)))
        }
        input.markAsFinished()
        await writer.finishWriting()
        XCTAssertEqual(writer.status, .completed)
        return url
    }
}
