import SwiftUI

/// Finds the customer a task is for.
struct TaskCustomerSheet: View {
    /// Nil when the search didn't go through.
    let search: @MainActor (String) async -> [Contact]?
    let onPick: @MainActor (Contact) -> Void

    @State private var query = ""
    @State private var found: [Contact] = []
    @State private var loading = true
    @State private var failed = false

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SearchablePickerSheet(
            options: found.map { option($0) },
            selected: nil,
            title: text("contactsTasks.addCustomer"),
            searchPrompt: text("contactsTasks.searchCustomers"),
            onPick: pick,
            onDismiss: { dismiss() },
            search: $query,
            loading: loading,
            loadError: failed ? text("contactsTasks.couldntLoad") : nil,
            emptyMessage: text("contactsTasks.noCustomerFound")
        )
        .task(id: query) { await load() }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    /// Two customers can share a name; their numbers tell them apart.
    private func option(_ contact: Contact) -> PickerOption<String> {
        let phone = formatPhone(contact.phone_e164)
        guard let name = contact.name, !name.isBlank else { return PickerOption(contact.id, title: phone) }
        let isShared = found.filter { $0.name == name }.count > 1
        return PickerOption(contact.id, title: name, detail: isShared ? phone : nil)
    }

    private func pick(_ id: String) {
        guard let contact = found.first(where: { $0.id == id }) else { return }
        onPick(contact)
        dismiss()
    }

    private func load() async {
        if !query.isEmpty { try? await Task.sleep(for: .milliseconds(250)) }
        guard !Task.isCancelled else { return }
        let contacts = await search(query)
        guard !Task.isCancelled else { return }
        found = contacts ?? []
        failed = contacts == nil
        loading = false
    }
}
