import SwiftUI

@main
struct YardamApp: App {
    @State private var favorites = FavoritesStore()
    @State private var games = GameStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(favorites)
                .environment(games)
                .tint(Palette.accent)
        }
    }
}

struct RootView: View {
    @State private var tab = 0

    var body: some View {
        TabView(selection: $tab) {
            MapScreen()
                .tabItem { Label("Карта", systemImage: "map") }
                .tag(0)
            GamesScreen()
                .tabItem { Label("Игры", systemImage: "gamecontroller") }
                .badge("новое")
                .tag(1)
            FavoritesScreen()
                .tabItem { Label("Избранное", systemImage: "star") }
                .tag(2)
            SettingsScreen()
                .tabItem { Label("Настройки", systemImage: "gearshape") }
                .tag(3)
        }
    }
}
