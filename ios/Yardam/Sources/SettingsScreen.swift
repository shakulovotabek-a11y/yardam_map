import SwiftUI

struct SettingsScreen: View {
    @AppStorage("lang") private var lang = "ru"
    @AppStorage(GameStore.serverKey) private var server = ""
    @Environment(GameStore.self) private var games
    @State private var confirmClear = false

    private var version: String {
        let v = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        let b = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1"
        return "\(v) (\(b))"
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Язык названий на карте") {
                    Picker("Язык", selection: $lang) {
                        Text("Русский").tag("ru")
                        Text("Türkmençe").tag("tk")
                    }
                    .pickerStyle(.segmented)
                }

                Section {
                    TextField("https://api.yardam.tm", text: $server)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button("Обновить каталог игр") { Task { await games.refreshCatalog() } }
                        .disabled(server.isEmpty)
                } header: {
                    Text("Сервер игр")
                } footer: {
                    Text("Встроенные игры работают без сервера. С сервера приходят новые игры и обновления.")
                }

                Section("Хранилище") {
                    LabeledContent("Установлено игр", value: "\(games.installedCount)")
                    Button("Удалить все игры", role: .destructive) { confirmClear = true }
                        .disabled(games.installedCount == 0)
                }

                Section("О приложении") {
                    LabeledContent("Версия", value: version)
                    Text("Границы велаятов: geoBoundaries (CC BY 4.0).")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Настройки")
            .confirmationDialog("Удалить все установленные игры?", isPresented: $confirmClear, titleVisibility: .visible) {
                Button("Удалить", role: .destructive) { games.removeAll() }
            }
        }
    }
}
