import Foundation
import Observation
import CryptoKit
import ZIPFoundation

struct GameEntry: Decodable, Identifiable, Hashable {
    struct Package: Decodable, Hashable {
        let url: String
        let size: Int
        let sha256: String
    }

    let id: String
    let title: String
    let genre: String
    let description: String
    let tags: [String]
    let status: String
    let version: String?
    let entry: String?
    let orientation: String?
    let package: Package?

    var isAvailable: Bool { status == "available" && package != nil }
}

private struct Catalog: Decodable {
    let games: [GameEntry]
}

enum InstallState: Equatable {
    case notInstalled
    case installing
    case installed(version: String)
    case failed(String)
}

@MainActor
@Observable
final class GameStore {
    nonisolated static let serverKey = "gamesServer"

    private(set) var games: [GameEntry] = []
    private(set) var states: [String: InstallState] = [:]
    private(set) var catalogError: String?

    private let root: URL

    init() {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        root = support.appendingPathComponent("Games", isDirectory: true)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        games = Self.loadCatalog(from: Self.cachedCatalogURL(root)) ?? Self.loadBundledCatalog()
        refreshStates()
    }

    var installedCount: Int {
        states.values.filter { if case .installed = $0 { return true } else { return false } }.count
    }

    func state(_ game: GameEntry) -> InstallState { states[game.id] ?? .notInstalled }

    func needsUpdate(_ game: GameEntry) -> Bool {
        if case .installed(let v) = state(game), let latest = game.version { return v != latest }
        return false
    }

    func entryURL(_ game: GameEntry) -> URL {
        root.appendingPathComponent(game.id, isDirectory: true)
            .appendingPathComponent(game.entry ?? "index.html")
    }

    func gameDirectory(_ game: GameEntry) -> URL {
        root.appendingPathComponent(game.id, isDirectory: true)
    }

    // MARK: Установка

    func install(_ game: GameEntry) async {
        guard let package = game.package, let version = game.version else { return }
        states[game.id] = .installing
        do {
            let zip = try await obtainPackage(game: game, package: package, version: version)
            let dest = gameDirectory(game)
            try await Task.detached(priority: .userInitiated) {
                try GameInstaller.install(zip: zip, sha256: package.sha256, version: version, to: dest)
            }.value
            states[game.id] = .installed(version: version)
        } catch {
            states[game.id] = .failed(error.localizedDescription)
        }
    }

    func remove(_ game: GameEntry) {
        try? FileManager.default.removeItem(at: gameDirectory(game))
        states[game.id] = .notInstalled
    }

    func removeAll() {
        for game in games { remove(game) }
    }

    /// Пакет берётся из приложения (офлайн), если версия совпадает, иначе скачивается с сервера.
    private func obtainPackage(game: GameEntry, package: GameEntry.Package, version: String) async throws -> URL {
        if let bundled = Bundle.main.url(forResource: "\(game.id)-\(version)", withExtension: "zip",
                                         subdirectory: "GamePackages") {
            return bundled
        }
        guard let url = Self.resolve(package.url, server: serverURL) else {
            throw GameError.noServer
        }
        let (tmp, response) = try await URLSession.shared.download(from: url)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw GameError.download }
        let local = FileManager.default.temporaryDirectory.appendingPathComponent("\(game.id)-\(version).zip")
        try? FileManager.default.removeItem(at: local)
        try FileManager.default.moveItem(at: tmp, to: local)
        return local
    }

    // MARK: Каталог

    private var serverURL: URL? {
        let raw = (UserDefaults.standard.string(forKey: Self.serverKey) ?? "").trimmingCharacters(in: .whitespaces)
        return raw.isEmpty ? nil : URL(string: raw)
    }

    func refreshCatalog() async {
        guard let server = serverURL, let url = Self.resolve("/games/catalog.json", server: server) else { return }
        do {
            let (data, response) = try await URLSession.shared.data(from: url)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw GameError.download }
            let catalog = try JSONDecoder().decode(Catalog.self, from: data)
            games = catalog.games
            try? data.write(to: Self.cachedCatalogURL(root))
            catalogError = nil
        } catch {
            catalogError = "Не удалось обновить каталог: \(error.localizedDescription)"
        }
    }

    private func refreshStates() {
        var result: [String: InstallState] = [:]
        for game in games {
            let marker = gameDirectory(game).appendingPathComponent(GameInstaller.versionFile)
            if let v = try? String(contentsOf: marker, encoding: .utf8) {
                result[game.id] = .installed(version: v.trimmingCharacters(in: .whitespacesAndNewlines))
            }
        }
        states = result
    }

    private static func cachedCatalogURL(_ root: URL) -> URL {
        root.appendingPathComponent("catalog.json")
    }

    private static func loadCatalog(from url: URL) -> [GameEntry]? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(Catalog.self, from: data).games
    }

    private static func loadBundledCatalog() -> [GameEntry] {
        guard let url = Bundle.main.url(forResource: "catalog", withExtension: "json") else { return [] }
        return loadCatalog(from: url) ?? []
    }

    private static func resolve(_ path: String, server: URL?) -> URL? {
        if let absolute = URL(string: path), absolute.scheme != nil { return absolute }
        guard let server else { return nil }
        return URL(string: path, relativeTo: server)?.absoluteURL
    }
}

enum GameError: LocalizedError {
    case noServer, download, checksum, missingEntry

    var errorDescription: String? {
        switch self {
        case .noServer: "Укажите сервер игр в настройках"
        case .download: "Не удалось скачать игру"
        case .checksum: "Файл игры повреждён (контрольная сумма не совпала)"
        case .missingEntry: "В пакете игры нет index.html"
        }
    }
}

/// Работа с файлами вне главного потока.
enum GameInstaller {
    static let versionFile = ".installed-version"

    static func install(zip: URL, sha256: String, version: String, to dest: URL) throws {
        let data = try Data(contentsOf: zip, options: .mappedIfSafe)
        let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        guard digest == sha256.lowercased() else { throw GameError.checksum }

        let fm = FileManager.default
        let staging = fm.temporaryDirectory.appendingPathComponent("game-\(UUID().uuidString)", isDirectory: true)
        try fm.createDirectory(at: staging, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: staging) }
        try fm.unzipItem(at: zip, to: staging)
        guard fm.fileExists(atPath: staging.appendingPathComponent("index.html").path) else {
            throw GameError.missingEntry
        }
        try version.write(to: staging.appendingPathComponent(versionFile), atomically: true, encoding: .utf8)

        if fm.fileExists(atPath: dest.path) { try fm.removeItem(at: dest) }
        try fm.createDirectory(at: dest.deletingLastPathComponent(), withIntermediateDirectories: true)
        try fm.moveItem(at: staging, to: dest)
    }
}
