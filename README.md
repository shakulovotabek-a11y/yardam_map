# Yardam Map — карта Туркменистана

Модуль карты Туркменистана для существующих проектов: бэкенд на **PHP Symfony** и мобильное приложение на **Flutter**. Пользователи ищут места (метки) на карте — по тексту, категории и видимой области.

## Статус

Модель согласовывается. Сейчас в репозитории — подготовленные геоданные, дальше добавляются `backend/` (Symfony API) и `app/` (Flutter-модуль карты).

## Архитектура

```
yardam_map/
├── data/                 # исходные геоданные (готово)
│   ├── regions.geojson   # границы 5 велаятов (geoBoundaries gbOpen TKM ADM1, CC BY 4.0)
│   └── cities.json       # справочник крупных городов
├── backend/              # (план) Symfony-модуль: API меток
└── app/                  # (план) Flutter feature-модуль карты
```

## Модель данных

**Place (метка)** — основная сущность, наполняется через админку/фикстуры бэкенда:

| Поле | Тип | Описание |
|---|---|---|
| id | int | |
| name / nameTk | string | название (рус / туркм) |
| category | enum | еда, медицина, гостиницы, магазины, гос. услуги, … |
| lat / lng | float | координаты |
| address, phone, description | string | контакты и описание |
| regionId | string | велаят (`ahal`, `balkan`, `dashoguz`, `lebap`, `mary`) |
| isActive | bool | видимость на карте |

## API (план)

| Endpoint | Назначение |
|---|---|
| `GET /api/map/places?q=&category=&bbox=` | поиск меток: текст, категория, видимая область |
| `GET /api/map/places/{id}` | детали места |
| `GET /api/map/categories` | категории для фильтров |
| `GET /api/map/regions` | границы велаятов (GeoJSON) |

## Flutter-модуль (план)

- `flutter_map` + тайлы OpenStreetMap (без API-ключей), границы велаятов из assets (офлайн).
- Поиск с debounce, чипы категорий, кластеризация маркеров.
- Bottom sheet места: адрес, телефон, кнопка «Маршрут» во внешний навигатор.

## Лицензии данных

- Границы велаятов: [geoBoundaries](https://www.geoboundaries.org) gbOpen, CC BY 4.0.
- Тайлы карты: © участники OpenStreetMap.
