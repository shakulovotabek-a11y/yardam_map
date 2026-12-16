import Foundation
import Observation

@Observable
final class FavoritesStore {
    private static let key = "favorites"
    private(set) var ids: Set<Int>

    init() {
        ids = Set(UserDefaults.standard.array(forKey: Self.key) as? [Int] ?? [])
    }

    func contains(_ place: Place) -> Bool { ids.contains(place.id) }

    func toggle(_ place: Place) {
        if ids.contains(place.id) { ids.remove(place.id) } else { ids.insert(place.id) }
        UserDefaults.standard.set(Array(ids).sorted(), forKey: Self.key)
    }

    var places: [Place] { PlaceData.places.filter { ids.contains($0.id) } }
}
