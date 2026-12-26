import Foundation

extension FileManager {
    /// Make sure a folder for somebody's work exists and stays on this phone:
    /// iCloud and computer backups skip it and everything inside it.
    func createPrivateDirectory(at url: URL) throws {
        try createDirectory(at: url, withIntermediateDirectories: true)
        var directory = url
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
    }
}
