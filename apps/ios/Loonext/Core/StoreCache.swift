import CryptoKit
import Foundation
import Security

private let readCacheCapacity = 5 * 1024 * 1024
/// What nobody looked at for this long goes, also when a customer was deleted meanwhile.
private let keptFor: TimeInterval = 14 * 24 * 60 * 60
private let plannerFiles = "planner-"
private let contactFiles = "contact-"
private let keychainService = "com.loonext.ios.offline-reads"
private let cachedRecordId = "[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}"
private let detailRoutePattern = "^/v1/(conversations/\(cachedRecordId)(/messages|/events)?|tasks/\(cachedRecordId)(/activity)?|contacts/\(cachedRecordId))$"

actor StoreCache {
    /// How often everything was forgotten, the Planner may have changed, and all customers were dropped.
    struct Forgotten: Equatable, Sendable {
        var all = 0
        var planner = 0
        var contacts = 0
    }

    private(set) var forgotten = Forgotten()
    private var changes: [String: Int] = [:]

    /// Taken before asking the server. When it is another one by the time of the answer, that answer is too old to keep.
    func mark(_ key: String) -> [Int] {
        let kind = Self.kind(of: key)
        return [
            forgotten.all,
            kind == plannerFiles ? forgotten.planner : 0,
            kind == contactFiles ? forgotten.contacts : 0,
            changes[key] ?? 0,
        ]
    }

    /// `NSCache` can't be asked what it holds.
    private var inMemory: [String: Set<String>] = [:]
    private let directory: URL
    private let diskKey: SymmetricKey?
    private let memory = NSCache<NSString, NSData>()

    init(
        directory: URL = URL.applicationSupportDirectory.appendingPathComponent("OfflineReads", isDirectory: true),
        diskKey: SymmetricKey? = nil
    ) {
        self.directory = directory
        self.diskKey = diskKey
        memory.totalCostLimit = readCacheCapacity
    }

    func read(_ key: String, onDisk: Bool = true) -> Data? {
        if let data = memory.object(forKey: key as NSString) {
            if onDisk {
                try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: fileURL(key).path)
            }
            return data as Data
        }
        guard onDisk else { return nil }
        let url = fileURL(key)
        guard let encryptionKey = encryptionKey(create: false),
              let values = try? url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey]),
              let size = values.fileSize, (1...readCacheCapacity).contains(size),
              !Self.isOld(values.contentModificationDate ?? .distantPast),
              let bytes = try? Data(contentsOf: url),
              let sealed = try? AES.GCM.SealedBox(combined: bytes),
              let data = try? AES.GCM.open(sealed, using: encryptionKey, authenticating: Data(key.utf8))
        else { return nil }
        remember(data, for: key)
        try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: url.path)
        return data
    }

    func write(
        _ data: Data, for key: String, onDisk: Bool = true, asked: [Int]? = nil, whileSignedIn: @Sendable () -> Bool
    ) {
        guard data.count < readCacheCapacity, whileSignedIn(), asked == nil || asked == mark(key) else { return }
        remember(data, for: key)
        guard onDisk, let encryptionKey = encryptionKey(create: true),
              let sealed = try? AES.GCM.seal(data, using: encryptionKey, authenticating: Data(key.utf8)),
              let bytes = sealed.combined, bytes.count <= readCacheCapacity else { return }
        do {
            try FileManager.default.createPrivateDirectory(at: directory)
            try bytes.write(to: fileURL(key), options: [.atomic, .completeFileProtection])
            prune()
        } catch {
            return
        }
    }

    func remove(_ key: String) {
        memory.removeObject(forKey: key as NSString)
        try? FileManager.default.removeItem(at: fileURL(key))
    }

    /// After somebody changed the Planner: an old week would show a visit as never booked.
    func forgetPlanner() {
        forgotten.planner += 1
        forget(plannerFiles)
    }

    /// A change whose answer got lost. The weeks stay: with no signal they are all there is.
    func doubtPlanner() { forgotten.planner += 1 }

    /// After several customers changed or were deleted at once, without saying who.
    func forgetContacts() {
        forgotten.contacts += 1
        forget(contactFiles)
    }

    /// Customers nobody needed since `time`, but `needed`. One that was deleted while the app was closed goes with them.
    func forgetContacts(before time: Date, except needed: [String]) {
        let files = Set(needed.map { fileURL($0).lastPathComponent })
        forget(contactFiles) { !files.contains($0.lastPathComponent) && (used($0) ?? .distantPast) < time }
    }

    func has(_ key: String) -> Bool { used(fileURL(key)).map { !Self.isOld($0) } ?? false }

    /// It is there, and the phone was not unlocked yet since it started.
    func isLocked(_ key: String) -> Bool {
        guard let used = used(fileURL(key)), !Self.isOld(used) else { return false }
        return read(key) == nil
    }

    /// When `key` was last used, or nil when it isn't kept. An answer on its way is too old to keep from here on.
    func doubt(_ key: String) -> Date? {
        changes[key, default: 0] += 1
        return used(fileURL(key))
    }

    /// Reading something again because it changed is no reason to keep it longer.
    func setUsed(_ key: String, _ time: Date) {
        try? FileManager.default.setAttributes([.modificationDate: time], ofItemAtPath: fileURL(key).path)
    }

    private func used(_ file: URL) -> Date? {
        (try? FileManager.default.attributesOfItem(atPath: file.path))?[.modificationDate] as? Date
    }

    private func forget(_ kind: String, where isOut: (URL) -> Bool = { _ in true }) {
        // Left in memory it would be shown from there. What stays on the disk is read again from it.
        for key in inMemory.removeValue(forKey: kind) ?? [] { memory.removeObject(forKey: key as NSString) }
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        for file in files where file.lastPathComponent.hasPrefix(kind) && isOut(file) {
            try? FileManager.default.removeItem(at: file)
        }
    }

    private func remember(_ data: Data, for key: String) {
        memory.setObject(data as NSData, forKey: key as NSString, cost: data.count)
        let kind = Self.kind(of: key)
        if !kind.isEmpty { inMemory[kind, default: []].insert(key) }
    }

    func clear() {
        forgotten.all += 1
        inMemory.removeAll()
        memory.removeAllObjects()
        try? FileManager.default.removeItem(at: directory)
    }

    static func discardDiskKey() {
        SecItemDelete(keychainQuery as CFDictionary)
    }

    private func fileURL(_ key: String) -> URL {
        let hash = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        return directory.appendingPathComponent(Self.kind(of: key) + hash + ".read")
    }

    /// The key is a JSON list, which may write a slash as `\/`.
    private static func kind(of key: String) -> String {
        let plain = key.replacingOccurrences(of: "\\/", with: "/")
        if plain.contains("\"/v1/planner\"") { return plannerFiles }
        return plain.contains("\"/v1/contacts/") ? contactFiles : ""
    }

    private static func isOld(_ used: Date) -> Bool { Date().timeIntervalSince(used) > keptFor }

    private func prune() {
        let keys: Set<URLResourceKey> = [.fileSizeKey, .contentModificationDateKey]
        guard let files = try? FileManager.default.contentsOfDirectory(
            at: directory, includingPropertiesForKeys: Array(keys), options: [.skipsHiddenFiles]
        ) else { return }
        let entries = files.compactMap { file -> (URL, Int, Date)? in
            guard file.pathExtension == "read",
                  let values = try? file.resourceValues(forKeys: keys),
                  let size = values.fileSize else { return nil }
            if Self.isOld(values.contentModificationDate ?? .distantPast) {
                try? FileManager.default.removeItem(at: file)
                return nil
            }
            return (file, size, values.contentModificationDate ?? .distantPast)
        }
        var total = entries.reduce(0) { $0 + $1.1 }
        for (url, size, _) in entries.sorted(by: { $0.2 < $1.2 }) {
            if total <= readCacheCapacity { break }
            do {
                try FileManager.default.removeItem(at: url)
                total -= size
            } catch {
                continue
            }
        }
    }

    private static var keychainQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: "read-cache-key",
        ]
    }

    private func encryptionKey(create: Bool) -> SymmetricKey? {
        if let diskKey { return diskKey }
        var query = Self.keychainQuery
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecSuccess, let bytes = result as? Data {
            return SymmetricKey(data: bytes)
        }
        guard status == errSecItemNotFound, create else { return nil }
        let key = SymmetricKey(size: .bits256)
        var insert = Self.keychainQuery
        insert[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        insert[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
        let added = SecItemAdd(insert as CFDictionary, nil)
        if added == errSecDuplicateItem { return encryptionKey(create: false) }
        return added == errSecSuccess ? key : nil
    }
}

func isOfflineRead(path: String, query: [String: String?], userId: String) -> Bool {
    let supplied = query.compactMapValues { $0 }
    switch path {
    case "/v1/for-you":
        return supplied.isEmpty
    case "/v1/conversations":
        return Set(supplied.keys).isSubset(of: ["limit", "status", "pinned", "phone_number_id"]) &&
            [nil, "open"].contains(supplied["status"]) &&
            [nil, "only", "exclude"].contains(supplied["pinned"])
    case "/v1/tasks":
        return Set(supplied.keys).isSubset(of: ["limit", "status", "assigned_user_id"]) &&
            [nil, "all", "me", userId].contains(supplied["assigned_user_id"])
    case "/v1/members":
        return supplied.isEmpty
    case "/v1/planner":
        return Set(supplied.keys).isSubset(of: ["day", "days"])
    default:
        return supplied.keys.allSatisfy { $0 == "limit" } &&
            path.range(of: detailRoutePattern, options: [.regularExpression, .caseInsensitive]) != nil
    }
}

extension ApiError {
    var invalidatesOfflineReads: Bool { [401, 403, 404, 410].contains(httpStatus) }
}
