import Foundation
import CoreGraphics
import Security

// One non-synchronizing Keychain record per local desktop identity.
enum GrantStore {
    private static func query(_ owner: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "dsh-desktop-link.permanent.v1",
         kSecAttrAccount as String: owner,
         kSecAttrSynchronizable as String: false]
    }
    static func owner(_ params: [String: Any]) throws -> String {
        guard let key = params["owner"] as? String, key.utf8.count == 64,
              key.allSatisfy({ "0123456789ABCDEF".contains($0) }) else {
            throw NativeFailure.invalid("Invalid local identity")
        }
        return key
    }
    static func save(_ grant: ReconnectGrant) throws {
        guard let key = grant.options.owner, !grant.options.resume else { throw NativeFailure.invalid("Missing grant") }
        let b = grant.bounds
        let record: [String: Any] = ["options": grant.options.fields, "bounds": [Double(b.minX),Double(b.minY),Double(b.width),Double(b.height)]]
        var item = query(key)
        item[kSecValueData as String] = try JSONSerialization.data(withJSONObject: record)
        guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else {
            throw NativeFailure(code: "storage_failed", message: "Unable to save the grant in Keychain")
        }
    }
    static func read(_ key: String) throws -> ReconnectGrant? {
        var item = query(key)
        item[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(item as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data, data.count < 65536,
              let saved = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let fields = saved["options"] as? [String: Any],
              let b = saved["bounds"] as? [Double], b.count == 4 else {
            throw NativeFailure(code: "storage_failed", message: "Cannot read Keychain grant")
        }
        let options = try StartOptions(fields)
        guard !options.resume, options.owner == key else { throw NativeFailure.invalid("Invalid grant") }
        return ReconnectGrant(options: options, bounds: CGRect(x:b[0],y:b[1],width:b[2],height:b[3]), expires: .distantFuture)
    }
    static func forget(_ key: String) throws {
        let status = SecItemDelete(query(key) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw NativeFailure(code: "storage_failed", message: "Unable to revoke Keychain grant")
        }
    }
}
