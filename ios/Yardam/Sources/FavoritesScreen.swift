import SwiftUI

struct FavoritesScreen: View {
    @Environment(FavoritesStore.self) private var favorites
    @State private var selected: Place?

    var body: some View {
        NavigationStack {
            List {
                ForEach(favorites.places) { place in
                    Button { selected = place } label: { PlaceRow(place: place) }
                        .buttonStyle(.plain)
                        .swipeActions {
                            Button("Удалить", role: .destructive) { favorites.toggle(place) }
                        }
                }
            }
            .overlay {
                if favorites.places.isEmpty {
                    ContentUnavailableView("Пока пусто", systemImage: "star",
                                           description: Text("Откройте место на карте и нажмите звёздочку"))
                }
            }
            .navigationTitle("Избранное")
            .sheet(item: $selected) { place in
                PlaceSheet(place: place).presentationDetents([.medium, .large])
            }
        }
    }
}
