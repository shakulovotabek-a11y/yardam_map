import SwiftUI

struct PlaceSheet: View {
    let place: Place
    @Environment(FavoritesStore.self) private var favorites
    @Environment(\.openURL) private var openURL

    var body: some View {
        let isFavorite = favorites.contains(place)
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("\(place.category.icon) \(place.category.title)")
                            .font(.caption.weight(.semibold))
                            .padding(.horizontal, 10).padding(.vertical, 4)
                            .foregroundStyle(.white)
                            .background(place.category.color, in: Capsule())
                        Text(place.name).font(.title2.bold())
                        Text(place.city).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button { favorites.toggle(place) } label: {
                        Image(systemName: isFavorite ? "star.fill" : "star")
                            .font(.title2)
                            .foregroundStyle(isFavorite ? .yellow : .secondary)
                    }
                    .accessibilityLabel(isFavorite ? "Убрать из избранного" : "В избранное")
                }

                Text(place.details)

                VStack(alignment: .leading, spacing: 8) {
                    Label(place.address, systemImage: "mappin.and.ellipse")
                    Label(place.phone, systemImage: "phone")
                }
                .font(.subheadline)

                HStack(spacing: 10) {
                    Button {
                        if let url = place.routeURL { openURL(url) }
                    } label: {
                        Label("Маршрут", systemImage: "arrow.triangle.turn.up.right.diamond.fill")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)

                    Button {
                        if let url = place.phoneURL { openURL(url) }
                    } label: {
                        Label("Позвонить", systemImage: "phone.fill")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                }
                .controlSize(.large)

                ShareLink(item: "\(place.name), \(place.city), \(place.address), \(place.phone)") {
                    Label("Поделиться", systemImage: "square.and.arrow.up")
                }
            }
            .padding(20)
        }
    }
}
