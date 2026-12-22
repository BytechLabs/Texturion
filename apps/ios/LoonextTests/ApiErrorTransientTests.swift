import XCTest
@testable import Loonext

/// Swift twin of Android's `isTransient` cases in ApiClientTest: what keeps a
/// session signed in and an open workspace on screen.
final class ApiErrorTransientTests: XCTestCase {
    func testAServerThatCannotAnswerIsTransient() {
        XCTAssertTrue(ApiError(code: ApiErrorCode.network, message: "offline", httpStatus: 0).isTransient)
        XCTAssertTrue(ApiError(code: ApiErrorCode.rateLimited, message: "slow down", httpStatus: 429).isTransient)
        XCTAssertTrue(ApiError(code: ApiErrorCode.internalError, message: "boom", httpStatus: 500).isTransient)
        XCTAssertTrue(ApiError(code: ApiErrorCode.serviceUnavailable, message: "paused", httpStatus: 503).isTransient)
    }

    func testARefusalIsNot() {
        XCTAssertFalse(ApiError(code: ApiErrorCode.unauthorized, message: "gone", httpStatus: 401).isTransient)
        XCTAssertFalse(ApiError(code: ApiErrorCode.forbidden, message: "no", httpStatus: 403).isTransient)
        XCTAssertFalse(ApiError(code: ApiErrorCode.mfaRequired, message: "code", httpStatus: 403).isTransient)
        XCTAssertFalse(ApiError(code: ApiErrorCode.notFound, message: "none", httpStatus: 404).isTransient)
    }
}
