import Foundation
import CoreLocation

struct Region: Identifiable {
    let id: String
    let nameRu: String
    let nameTk: String
    let center: String
    let rings: [[CLLocationCoordinate2D]]

    func name(_ lang: String) -> String { lang == "tk" ? nameTk : nameRu }

    func contains(_ c: CLLocationCoordinate2D) -> Bool {
        rings.contains { MapData.ring($0, contains: c) }
    }
}

struct City: Identifiable, Decodable {
    let id: String
    let name_ru: String
    let name_tk: String
    let lat: Double
    let lng: Double
    let is_capital: Bool
    let region_id: String

    var coordinate: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: lat, longitude: lng) }
    func name(_ lang: String) -> String { lang == "tk" ? name_tk : name_ru }
}

enum MapData {
    static let regions: [Region] = loadRegions()
    static let cities: [City] = loadCities()

    private static func loadCities() -> [City] {
        guard let url = Bundle.main.url(forResource: "cities", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let list = try? JSONDecoder().decode([City].self, from: data) else { return [] }
        return list
    }

    private static func loadRegions() -> [Region] {
        guard let url = Bundle.main.url(forResource: "regions", withExtension: "geojson"),
              let data = try? Data(contentsOf: url),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let features = root["features"] as? [[String: Any]] else { return [] }

        return features.compactMap { feature -> Region? in
            guard let props = feature["properties"] as? [String: Any],
                  let geometry = feature["geometry"] as? [String: Any],
                  let type = geometry["type"] as? String else { return nil }
            var rings: [[CLLocationCoordinate2D]] = []
            if type == "Polygon", let polygon = geometry["coordinates"] as? [Any], let outer = polygon.first {
                rings.append(parseRing(outer))
            } else if type == "MultiPolygon", let multi = geometry["coordinates"] as? [[Any]] {
                for polygon in multi {
                    if let outer = polygon.first { rings.append(parseRing(outer)) }
                }
            }
            return Region(id: props["id"] as? String ?? UUID().uuidString,
                          nameRu: props["name_ru"] as? String ?? "",
                          nameTk: props["name_tk"] as? String ?? "",
                          center: props["center"] as? String ?? "",
                          rings: rings.filter { $0.count > 2 })
        }
    }

    private static func parseRing(_ value: Any) -> [CLLocationCoordinate2D] {
        guard let points = value as? [[Double]] else { return [] }
        return points.compactMap { p in
            p.count >= 2 ? CLLocationCoordinate2D(latitude: p[1], longitude: p[0]) : nil
        }
    }

    /// Ray casting: точка внутри многоугольника.
    static func ring(_ ring: [CLLocationCoordinate2D], contains c: CLLocationCoordinate2D) -> Bool {
        var inside = false
        var j = ring.count - 1
        for i in 0..<ring.count {
            let a = ring[i], b = ring[j]
            if (a.latitude > c.latitude) != (b.latitude > c.latitude) {
                let x = (b.longitude - a.longitude) * (c.latitude - a.latitude) / (b.latitude - a.latitude) + a.longitude
                if c.longitude < x { inside.toggle() }
            }
            j = i
        }
        return inside
    }

    static func region(at c: CLLocationCoordinate2D) -> Region? {
        regions.first { $0.contains(c) }
    }
}
