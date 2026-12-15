# Скилы Claude Code для игр Yardam

Установлены из открытых репозиториев. Ниже указан коммит, из которого взята каждая копия.
Обновлять вручную: скопировать папку заново из того же источника.

| Папка | Источник (коммит) | Лицензия | Для чего |
|---|---|---|---|
| game-engine | github/awesome-copilot `skills/game-engine` (ecb0226) | MIT | 2D/3D веб-игры: Canvas, WebGL, Phaser, Three.js |
| phaser-core | gamedev-skills/awesome-gamedev-agent-skills `skills/web-engines/phaser-core` (5e8c07b) | Apache-2.0 | Phaser 3.90/4: сцены, загрузчик, переходы |
| web-game-agent | tolitius/salvador `.claude/skills/game` (92c96ce), переименован из `game` | не указана | KAPLAY (2D) / Three.js (3D) + плейтест |
| flutter-flame-games | mauriciog87/flutter-agent-skill (2a82faa) | не указана | 2D-игры на Flutter + Flame |
| flame-game-dev | miles990/claude-software-skills `domain-applications/game-development/flame` (73632f2) | MIT | Flame: core / systems / templates |
| 2d-games, 3d-games, web-games, mobile-games, game-design, engine-selection | sickn33/agentic-awesome-skills `skills/game-development` (0a7264cf) | MIT | принципы геймдизайна и выбора движка |
| dart-*, flutter-* (25 шт.) | flutter/agent-plugins `skills` (0ffe369), официальные от Flutter | BSD-3-Clause | Dart/Flutter: тесты, роутинг, layout, http, локализация |
| flutter-webview, flutter-persistence | thiennc-tesoglobal/flutter-skills `skills/` (a696db8) | BSD-3-Clause | WebView для игр: мост JS↔Flutter, офлайн, жизненный цикл; кеш, офлайн-синхронизация, миграции |
| flutter-caching-data, flutter-working-with-databases | flutter/skills (4306877), официальные; в апреле 2026 удалены Flutter из репозитория, взята последняя версия | BSD-3-Clause | хранение скачанных игр и прогресса: файлы, shared_preferences, SQLite |

Не устанавливались: `game-jam` (contentful) — демо, нужна сборка их SDK;
`bufatechno-webgamedev` — помечен сканером как риск; `tetris` (bergside) — только визуальный стиль.

**Осторожно с `web-game-agent/scripts/setup.sh`:** он создаёт `package.json`, `index.html`,
`src/` в текущей папке и ставит puppeteer + vite. Запускать только внутри папки новой игры
(`games/<id>/`), не в корне репозитория.

## iOS / Swift

Из dpearson2699/swift-ios-skills `skills/` (коммит 0f7263c), лицензия PolyForm Perimeter 1.0.0
(можно использовать и распространять с уведомлением, нельзя делать конкурирующий продукт) —
полный текст в `LICENSE-swift-ios-skills.md`. Required Notice: Copyright (c) 2025 dpearson2699.
Папки `evals/` (тестовые наборы автора) не копировались.

| Папка | Для чего в Yardam |
|---|---|
| swiftui-webkit | экран игры: WebView/WKWebView, локальный HTML (`loadFileURL`), мост JS → Swift для `exit` |
| ios-networking | скачивание пакетов игр и каталога `/api/games` через URLSession |
| background-processing | докачка игр в фоне (BGTaskScheduler) |
| cryptokit | проверка sha256 скачанного zip |
| swiftdata | установленные игры, рекорды, прогресс |
| spritekit | нативные 2D-игры (тетрис, гёль, нарды) |
| scenekit, realitykit | нативное 3D (SceneKit — только поддержка, новое 3D — RealityKit) |
| gamekit | Game Center: таблицы рекордов, достижения |
| swiftui-navigation, swiftui-patterns, swiftui-gestures, swiftui-performance | экраны, бургер-меню, жесты, производительность |
| swift-concurrency, swift-testing | async/await без гонок данных, тесты |
| mapkit | карта Туркменистана на iOS |
| ios-simulator | запуск и проверка в симуляторе (`xcrun simctl`, нужен Mac с Xcode) |

## Боты (ИИ соперника, работает офлайн на устройстве)

| Папка | Источник (коммит) | Лицензия | Для чего в Yardam |
|---|---|---|---|
| game-ai | gamedev-skills/awesome-gamedev-agent-skills `skills/disciplines/game-ai` (5e8c07b) | Apache-2.0 | выбор подхода (FSM, behavior tree, utility), восприятие, steering, A* — боты в гонках и экшен-играх |
| ai-behavior-trees-utility-ai | то же, `skills/disciplines/ai-behavior-trees-utility-ai` | Apache-2.0 | код behavior tree и utility AI, чтобы бот не «дёргался» между решениями |
| puzzle | то же, `skills/genres/puzzle` | Apache-2.0 | тетрис/три в ряд: каскады, отмена хода, проверка решаемости уровней |
| autonomous-agent-gaming | qodex-ai/ai-agent-skills `skills/autonomous-agent-gaming` (6ea9f00) | не указана | minimax с альфа-бета, MCTS — боты для нард и настольных игр; примеры на Python (только алгоритмы, без сети) |
| boardgame-ai-architect, boardgame-ai-trainer | Ender-Wiggin2019/boardgame-ai-skills `skills/` (6615ced) | MIT | выбор и обучение ИИ для настольных игр (нарды), дистилляция в лёгкую модель для телефона |

## Найдено поиском по GitHub (декабрь 2026)

| Папка | Источник (коммит) | Лицензия | Для чего в Yardam |
|---|---|---|---|
| swiftui-pro | twostraws/SwiftUI-Agent-Skill (f2920b6), 6.8k★, Paul Hudson | MIT | ревью и написание SwiftUI-кода для iOS-версии |
| single-file-game | mollyneko/single-file-game (88db9ee) | MIT | офлайн-игра одним HTML-файлом без внешних ресурсов + проверка `check_single_file.py` — наш формат пакетов |
| threejs-game-director, threejs-gameplay-systems, threejs-aaa-graphics-builder, threejs-aaa-vfx-builder, threejs-game-ui-designer, threejs-debug-profiler, threejs-qa-release | majidmanzarpour/threejs-game-skills `skills/` (def2d5b), 3.8k★ | MIT | 3D-игры на Three.js: геймплей, процедурная графика и эффекты, HUD, отладка, бот-плейтесты |

Не взяты из threejs-game-skills: `threejs-3d-generator`, `threejs-audio-generator`, `threejs-image-generator` —
им нужны платные онлайн-API (Tripo, ElevenLabs, Gemini) и ключи; для офлайн-игр не подходят.
Не взяты: Donchitos/Claude-Code-Game-Studios (целый фреймворк с хуками и settings.json, имена
скилов конфликтуют со встроенными), mintdotgg/mint-threejs-skills (завязан на онлайн-сервис Mint и cdn.mint.gg),
superagents-lab/xcode27-skills (официальные скилы Apple без лицензии на распространение — они уже есть в Xcode 27 на Mac).
На GitLab подходящих игровых скилов не нашлось.
