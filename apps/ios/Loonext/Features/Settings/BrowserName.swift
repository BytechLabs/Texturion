import Foundation

/// Order matters: most browsers also carry the names of the ones below them.
private let browsers: [(pattern: String, name: String)] = [
    (#"\bEdg(?:e|A|iOS)?/"#, "Edge"),
    (#"\bOPR/"#, "Opera"),
    (#"\bSamsungBrowser/"#, "Samsung Internet"),
    (#"\b(?:Firefox|FxiOS)/"#, "Firefox"),
    (#"\b(?:Chrome|CriOS)/"#, "Chrome"),
    (#"\bVersion/[\d.]+ .*Safari/"#, "Safari"),
]

private let systems: [(pattern: String, name: String)] = [
    (#"\biPhone\b"#, "iPhone"),
    (#"\biPad\b"#, "iPad"),
    (#"\bAndroid\b"#, "Android"),
    (#"\bCrOS\b"#, "ChromeOS"),
    (#"\bWindows\b"#, "Windows"),
    (#"\bMacintosh\b"#, "Mac"),
    (#"\bLinux\b"#, "Linux"),
]

private func firstName(in userAgent: String, from names: [(pattern: String, name: String)]) -> String? {
    names.first { userAgent.range(of: $0.pattern, options: .regularExpression) != nil }?.name
}

/// "Chrome on Windows" out of a user agent, or nil when either is unknown.
func browserOnSystem(_ userAgent: String, locale: String? = nil) -> String? {
    guard let browser = firstName(in: userAgent, from: browsers),
          let system = firstName(in: userAgent, from: systems)
    else { return nil }
    return AppStrings.translate(
        locale, "settings.deviceBrowserOn", ["browser": browser, "system": system]
    )
}
