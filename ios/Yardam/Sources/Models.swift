import SwiftUI
import CoreLocation

enum Palette {
    static let accent = Color(hex: 0x1F5E3A)
    static let regionFill = Color(hex: 0xF3ECD8)
    static let regionSelected = Color(hex: 0xEDE4C4)
    static let regionStroke = Color(hex: 0xA9B58C)
    static let capital = Color(hex: 0x33301F)
    static let city = Color(hex: 0x6B6350)
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(.sRGB,
                  red: Double((hex >> 16) & 0xFF) / 255,
                  green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255,
                  opacity: opacity)
    }
}

enum PlaceCategory: String, CaseIterable, Identifiable {
    case medical, food, hotel, shop, gov

    var id: String { rawValue }

    var title: String {
        switch self {
        case .medical: "Медицина"
        case .food: "Еда"
        case .hotel: "Гостиницы"
        case .shop: "Магазины"
        case .gov: "Госуслуги"
        }
    }

    var color: Color {
        switch self {
        case .medical: Color(hex: 0xC4453C)
        case .food: Color(hex: 0xC97B2D)
        case .hotel: Color(hex: 0x5B6ABF)
        case .shop: Color(hex: 0x2E8B8B)
        case .gov: Color(hex: 0x8A5A3B)
        }
    }

    var icon: String {
        switch self {
        case .medical: "💊"
        case .food: "🍽️"
        case .hotel: "🏨"
        case .shop: "🛍️"
        case .gov: "🏛️"
        }
    }
}

struct Place: Identifiable, Hashable {
    let id: Int
    let name: String
    let category: PlaceCategory
    let city: String
    let lat: Double
    let lng: Double
    let address: String
    let phone: String
    let details: String

    var coordinate: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: lat, longitude: lng) }

    var phoneURL: URL? {
        let digits = phone.filter { $0 == "+" || $0.isNumber }
        return URL(string: "tel:\(digits)")
    }

    var routeURL: URL? {
        URL(string: "https://maps.apple.com/?daddr=\(lat),\(lng)&dirflg=d")
    }
}

enum PlaceData {
    static let places: [Place] = [
        Place(id: 1, name: "Аптека «Saglyk»", category: .medical, city: "Ашхабад", lat: 37.9540, lng: 58.3480, address: "пр. Битарап Туркменистан, 74", phone: "+993 12 45-67-89", details: "Круглосуточная аптека, есть доставка по городу."),
        Place(id: 2, name: "Госпиталь «Ене мяхри»", category: .medical, city: "Ашхабад", lat: 37.9705, lng: 58.3050, address: "ул. Гёроглы, 80", phone: "+993 12 36-92-11", details: "Многопрофильный медицинский центр."),
        Place(id: 3, name: "ТРЦ «Беркарар»", category: .shop, city: "Ашхабад", lat: 37.9385, lng: 58.3610, address: "пр. Атамурата Ниязова, 174", phone: "+993 12 46-88-00", details: "Торговый центр: магазины, фуд-корт, кинотеатр."),
        Place(id: 4, name: "Отель «Йылдыз»", category: .hotel, city: "Ашхабад", lat: 37.9860, lng: 58.3320, address: "ул. Бекреве, 17", phone: "+993 12 39-00-00", details: "Пятизвёздочный отель с панорамным рестораном."),
        Place(id: 5, name: "Кафе «Мердем»", category: .food, city: "Ашхабад", lat: 37.9490, lng: 58.3900, address: "ул. Огузхана, 13", phone: "+993 65 55-14-32", details: "Национальная кухня: дограма, плов, чорек из тамдыра."),
        Place(id: 6, name: "Дом связи (госуслуги)", category: .gov, city: "Ашхабад", lat: 37.9420, lng: 58.3830, address: "пр. Махтумкули, 41", phone: "+993 12 44-30-30", details: "Почта, оплата услуг, приём документов."),
        Place(id: 7, name: "Гостиница «Джейхун»", category: .hotel, city: "Туркменабат", lat: 39.0830, lng: 63.5690, address: "ул. Пушкина, 12", phone: "+993 422 6-24-80", details: "Гостиница в центре города, рядом набережная Амударьи."),
        Place(id: 8, name: "Рынок «Гарашсызлык»", category: .shop, city: "Туркменабат", lat: 39.0620, lng: 63.5920, address: "ул. Битарап, 3", phone: "+993 422 3-11-45", details: "Центральный рынок: продукты, специи, ткани."),
        Place(id: 9, name: "Поликлиника №1", category: .medical, city: "Дашогуз", lat: 41.8300, lng: 59.9750, address: "ул. Ал-Хорезми, 28", phone: "+993 322 5-60-17", details: "Городская поликлиника, приём по записи."),
        Place(id: 10, name: "Чайхана «Достлук»", category: .food, city: "Дашогуз", lat: 41.8450, lng: 59.9520, address: "пр. Туркменбаши, 9", phone: "+993 322 2-40-88", details: "Чай, самса, шурпа — рядом с автовокзалом."),
        Place(id: 11, name: "Отель «Мары»", category: .hotel, city: "Мары", lat: 37.6050, lng: 61.8230, address: "ул. Молланепеса, 50", phone: "+993 522 6-07-70", details: "Гостиница рядом с историческим музеем."),
        Place(id: 12, name: "Кафе «Мерв»", category: .food, city: "Байрамали", lat: 37.6200, lng: 62.1600, address: "ул. Древнего Мерва, 2", phone: "+993 564 4-21-33", details: "Кафе у дороги к руинам древнего Мерва."),
        Place(id: 13, name: "ЦУМ Балканабата", category: .shop, city: "Балканабат", lat: 39.5140, lng: 54.3600, address: "кв. 198, дом 7", phone: "+993 222 7-55-90", details: "Универмаг: одежда, электроника, товары для дома."),
        Place(id: 14, name: "Курорт «Аваза»", category: .hotel, city: "Туркменбаши", lat: 40.0450, lng: 52.8880, address: "Национальная турзона «Аваза»", phone: "+993 243 5-70-00", details: "Отели и набережная на берегу Каспия."),
        Place(id: 15, name: "Медпункт порта", category: .medical, city: "Туркменбаши", lat: 40.0160, lng: 52.9750, address: "Международный морской порт", phone: "+993 243 2-14-06", details: "Пункт первой помощи на территории порта."),
        Place(id: 16, name: "Хякимлик (админуслуги)", category: .gov, city: "Мары", lat: 37.5960, lng: 61.8360, address: "ул. Героглы, 21", phone: "+993 522 4-02-55", details: "Приём граждан, справки и регистрация.")
    ]
}
