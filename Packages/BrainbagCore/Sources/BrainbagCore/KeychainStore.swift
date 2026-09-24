import Foundation

/// Persists the app configuration (endpoint + credential).
///
/// Conformers must keep the credential out of UserDefaults, logs, and crash
/// reports — the whole point of this protocol is that the secret behind the
/// `Authorization` header lives in protected storage.
public protocol KeychainStore: Sendable {
    func save(_ configuration: AppConfiguration) throws
    func load() -> AppConfiguration?
    func clear() throws
}

/// In-memory seam for tests and SwiftUI previews: same contract as the real
/// store, no protected storage involved. The lock guards `stored`, hence the
/// unchecked Sendable.
public final class InMemoryKeychainStore: KeychainStore, @unchecked Sendable {
    private var stored: Data?
    private let lock = NSLock()

    public init() {}

    public func save(_ configuration: AppConfiguration) throws {
        lock.lock()
        defer { lock.unlock() }
        stored = try JSONEncoder().encode(configuration)
    }

    public func load() -> AppConfiguration? {
        lock.lock()
        defer { lock.unlock() }
        guard let data = stored else { return nil }
        return try? JSONDecoder().decode(AppConfiguration.self, from: data)
    }

    public func clear() throws {
        lock.lock()
        defer { lock.unlock() }
        stored = nil
    }
}

#if canImport(Security)
import Security

/// Keychain-backed store — the production conformer. The whole configuration
/// (endpoint + credential) lives in one generic-password item so the secret
/// never appears in UserDefaults or anywhere loggable.
public struct SecretKeychainStore: KeychainStore {
    private let service: String
    private let account: String

    public init(service: String = "ai.brainbag.app", account: String = "basic-memory.config") {
        self.service = service
        self.account = account
    }

    private var baseQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    public func save(_ configuration: AppConfiguration) throws {
        let data = try JSONEncoder().encode(configuration)

        var add = baseQuery
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock

        // Replace-or-add: deleting first keeps rotation simple and avoids
        // errSecDuplicateItem handling on every path.
        let deleteStatus = SecItemDelete(baseQuery as CFDictionary)
        guard deleteStatus == errSecSuccess || deleteStatus == errSecItemNotFound else {
            throw KeychainStoreError.unhandled(status: deleteStatus)
        }

        let addStatus = SecItemAdd(add as CFDictionary, nil)
        guard addStatus == errSecSuccess else {
            throw KeychainStoreError.unhandled(status: addStatus)
        }
    }

    public func load() -> AppConfiguration? {
        var query = baseQuery
        query[kSecReturnData as String] = kCFBooleanTrue
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return try? JSONDecoder().decode(AppConfiguration.self, from: data)
    }

    public func clear() throws {
        let status = SecItemDelete(baseQuery as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw KeychainStoreError.unhandled(status: status)
        }
    }
}

public enum KeychainStoreError: Error, Equatable {
    case unhandled(status: Int32)
}
#endif
