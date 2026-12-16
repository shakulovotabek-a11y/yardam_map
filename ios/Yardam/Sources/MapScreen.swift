import SwiftUI
import MapKit

struct MapScreen: View {
    @AppStorage("lang") private var lang = "ru"
    @State private var position: MapCameraPosition = .region(MapScreen.country)
    @State private var query = ""
    @State private var categories: Set<PlaceCategory> = []
    @State private var selectedPlace: Place?
    @State private var selectedRegion: Region?
    @State private var showList = false

    static let country = MKCoordinateRegion(
        center: CLLocationCoordinate2D(latitude: 38.95, longitude: 59.3),
        span: MKCoordinateSpan(latitudeDelta: 7.2, longitudeDelta: 12.5))

    private var filtered: [Place] {
        PlaceData.places.filter { p in
            (categories.isEmpty || categories.contains(p.category)) &&
            (query.isEmpty
             || p.name.localizedCaseInsensitiveContains(query)
             || p.city.localizedCaseInsensitiveContains(query)
             || p.address.localizedCaseInsensitiveContains(query))
        }
    }

    var body: some View {
        MapReader { proxy in
            Map(position: $position) {
                ForEach(MapData.regions) { region in
                    ForEach(Array(region.rings.enumerated()), id: \.offset) { item in
                        MapPolygon(coordinates: item.element)
                            .foregroundStyle((selectedRegion?.id == region.id ? Palette.regionSelected : Palette.regionFill).opacity(0.55))
                            .stroke(Palette.regionStroke, lineWidth: selectedRegion?.id == region.id ? 3 : 1.5)
                    }
                }
                ForEach(MapData.cities) { city in
                    Annotation(city.name(lang), coordinate: city.coordinate, anchor: .center) {
                        Circle()
                            .fill(city.is_capital ? Palette.capital : Palette.city)
                            .frame(width: city.is_capital ? 10 : 6, height: city.is_capital ? 10 : 6)
                            .overlay(Circle().stroke(.white, lineWidth: 1.5))
                    }
                    .annotationTitles(city.is_capital ? .visible : .hidden)
                }
                ForEach(filtered) { place in
                    Annotation(place.name, coordinate: place.coordinate, anchor: .bottom) {
                        PlacePin(place: place, selected: selectedPlace?.id == place.id)
                            .onTapGesture { select(place) }
                    }
                    .annotationTitles(.hidden)
                }
            }
            .mapStyle(.standard(pointsOfInterest: .excludingAll))
            .mapControls {
                MapCompass()
                MapScaleView()
            }
            .onTapGesture { point in
                guard let coordinate = proxy.convert(point, from: .local) else { return }
                withAnimation { selectedRegion = MapData.region(at: coordinate) }
            }
        }
        .safeAreaInset(edge: .top) { searchBar }
        .overlay(alignment: .bottom) { bottomBar }
        .sheet(item: $selectedPlace) { place in
            PlaceSheet(place: place)
                .presentationDetents([.medium, .large])
        }
        .sheet(isPresented: $showList) {
            PlaceListSheet(places: filtered) { place in
                showList = false
                select(place)
            }
            .presentationDetents([.medium, .large])
        }
    }

    private var searchBar: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField("Поиск мест и городов", text: $query)
                    .textInputAutocapitalization(.never)
                    .submitLabel(.search)
                    .onSubmit { if let first = filtered.first { select(first) } }
                if !query.isEmpty {
                    Button { query = "" } label: {
                        Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                    }
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(PlaceCategory.allCases) { cat in
                        let on = categories.contains(cat)
                        Button {
                            if on { categories.remove(cat) } else { categories.insert(cat) }
                        } label: {
                            Text("\(cat.icon) \(cat.title)")
                                .font(.subheadline.weight(.medium))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 7)
                                .foregroundStyle(on ? .white : .primary)
                                .background(on ? AnyShapeStyle(cat.color) : AnyShapeStyle(.regularMaterial), in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 4)
    }

    private var bottomBar: some View {
        VStack(spacing: 8) {
            if let region = selectedRegion {
                let cities = MapData.cities.filter { $0.region_id == region.id }
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(region.name(lang)).font(.headline)
                        Text("Центр: \(region.center) · городов: \(cities.count)")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button("Приблизить") { zoom(to: region) }
                        .buttonStyle(.bordered)
                    Button { withAnimation { selectedRegion = nil } } label: {
                        Image(systemName: "xmark")
                    }
                    .buttonStyle(.borderless)
                }
                .padding(12)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            HStack {
                Button {
                    withAnimation { position = .region(MapScreen.country); selectedRegion = nil }
                } label: {
                    Label("Вся страна", systemImage: "scope")
                }
                Spacer()
                Button { showList = true } label: {
                    Label("Список (\(filtered.count))", systemImage: "list.bullet")
                }
            }
            .font(.subheadline.weight(.semibold))
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(.regularMaterial, in: Capsule())
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
    }

    private func select(_ place: Place) {
        selectedPlace = place
        withAnimation {
            position = .region(MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: place.lat - 0.012, longitude: place.lng),
                span: MKCoordinateSpan(latitudeDelta: 0.06, longitudeDelta: 0.06)))
        }
    }

    private func zoom(to region: Region) {
        let points = region.rings.flatMap { $0 }
        guard let minLat = points.map(\.latitude).min(), let maxLat = points.map(\.latitude).max(),
              let minLng = points.map(\.longitude).min(), let maxLng = points.map(\.longitude).max() else { return }
        withAnimation {
            position = .region(MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: (minLat + maxLat) / 2, longitude: (minLng + maxLng) / 2),
                span: MKCoordinateSpan(latitudeDelta: (maxLat - minLat) * 1.2, longitudeDelta: (maxLng - minLng) * 1.2)))
        }
    }
}

struct PlacePin: View {
    let place: Place
    var selected = false

    var body: some View {
        VStack(spacing: 0) {
            Text(place.category.icon)
                .font(.system(size: selected ? 22 : 16))
                .frame(width: selected ? 40 : 32, height: selected ? 40 : 32)
                .background(place.category.color, in: Circle())
                .overlay(Circle().stroke(.white, lineWidth: 2))
            Image(systemName: "triangle.fill")
                .font(.system(size: 9))
                .rotationEffect(.degrees(180))
                .foregroundStyle(place.category.color)
                .offset(y: -3)
        }
        .shadow(color: .black.opacity(0.25), radius: 3, y: 2)
        .animation(.spring(duration: 0.25), value: selected)
    }
}

struct PlaceListSheet: View {
    let places: [Place]
    let onSelect: (Place) -> Void

    var body: some View {
        NavigationStack {
            List(places) { place in
                Button { onSelect(place) } label: { PlaceRow(place: place) }
                    .buttonStyle(.plain)
            }
            .overlay {
                if places.isEmpty {
                    ContentUnavailableView("Ничего не найдено", systemImage: "magnifyingglass",
                                           description: Text("Измените запрос или фильтры"))
                }
            }
            .navigationTitle("Места")
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}

struct PlaceRow: View {
    let place: Place

    var body: some View {
        HStack(spacing: 12) {
            Text(place.category.icon)
                .frame(width: 36, height: 36)
                .background(place.category.color.opacity(0.18), in: Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(place.name).font(.body.weight(.semibold))
                Text("\(place.city) · \(place.address)").font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
        .contentShape(Rectangle())
    }
}
