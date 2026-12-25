import Foundation

/// An address on the API, written as a string literal:
/// `"/v1/conversations/\(id)/read"`.
///
/// Every value dropped into the literal is encoded as ONE piece of the path, so
/// an id can only ever name a record. There is no way to make one from a plain
/// `String`, which is what keeps that true for a new call site.
struct ApiPath: ExpressibleByStringInterpolation, CustomStringConvertible, Equatable, Sendable {
    /// Letters, digits and marks that mean nothing in a path or a query.
    /// Carrier ids look like `v3:abc`, so the colon stays readable.
    private static let unreserved = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:"
    )

    /// The encoded address, query included.
    let description: String

    init(stringLiteral value: String) {
        description = value
    }

    init(stringInterpolation: StringInterpolation) {
        description = stringInterpolation.text
    }

    struct StringInterpolation: StringInterpolationProtocol {
        fileprivate var text = ""

        init(literalCapacity: Int, interpolationCount: Int) {
            text.reserveCapacity(literalCapacity + interpolationCount * 36)
        }

        mutating func appendLiteral(_ literal: String) {
            text += literal
        }

        mutating func appendInterpolation(_ value: some CustomStringConvertible) {
            text += value.description
                .addingPercentEncoding(withAllowedCharacters: ApiPath.unreserved) ?? ""
        }
    }

    /// Nil when a value left a piece empty, or as `.` or `..`. Encoding cannot
    /// make those safe: servers read them as "this folder" and "one folder up".
    func url(on base: URL) -> URL? {
        let parts = description.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
        let path = String(parts[0])
        let pieces = path.split(separator: "/", omittingEmptySubsequences: false)
        guard pieces.count > 1, pieces[0].isEmpty,
              pieces.dropFirst().allSatisfy({ !["", ".", ".."].contains($0) }),
              var components = URLComponents(url: base, resolvingAgainstBaseURL: false)
        else { return nil }
        var root = components.percentEncodedPath
        if root.hasSuffix("/") { root.removeLast() }
        components.percentEncodedPath = root + path
        if parts.count > 1 { components.percentEncodedQuery = String(parts[1]) }
        return components.url
    }
}

extension ApiError {
    /// An address that names no record, answered here without asking the server.
    static let noSuchAddress = ApiError(
        code: ApiErrorCode.notFound,
        message: AppStrings.translate(MessageLocale.en, "apiErrors.not_found"),
        httpStatus: 404,
        messageKey: "apiErrors.not_found"
    )
}
