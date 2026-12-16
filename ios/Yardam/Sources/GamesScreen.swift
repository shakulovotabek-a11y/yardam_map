import SwiftUI

struct GamesScreen: View {
    @Environment(GameStore.self) private var store
    @State private var playing: GameEntry?

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 14) {
                    Text("Игры скачиваются один раз и работают без интернета.")
                        .font(.subheadline).foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if let error = store.catalogError {
                        Text(error).font(.footnote).foregroundStyle(.red)
                    }
                    ForEach(store.games) { game in
                        GameCard(game: game) { playing = game }
                    }
                }
                .padding(16)
            }
            .refreshable { await store.refreshCatalog() }
            .navigationTitle("Игры")
            .fullScreenCover(item: $playing) { game in
                GamePlayerView(url: store.entryURL(game), directory: store.gameDirectory(game)) {
                    playing = nil
                }
                .ignoresSafeArea()
                .statusBarHidden()
            }
        }
    }
}

struct GameCard: View {
    let game: GameEntry
    let onPlay: () -> Void
    @Environment(GameStore.self) private var store

    var body: some View {
        let state = store.state(game)
        VStack(alignment: .leading, spacing: 0) {
            ZStack(alignment: .bottomLeading) {
                GameCover.gradient(for: game.id)
                    .frame(height: 110)
                VStack(alignment: .leading, spacing: 2) {
                    Text(game.genre.uppercased()).font(.caption2.weight(.bold)).opacity(0.85)
                    Text(game.title).font(.title2.bold())
                }
                .foregroundStyle(.white)
                .shadow(radius: 4)
                .padding(14)
            }
            VStack(alignment: .leading, spacing: 10) {
                Text(game.description).font(.subheadline)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(game.tags, id: \.self) { tag in
                            Text(tag).font(.caption)
                                .padding(.horizontal, 8).padding(.vertical, 4)
                                .background(Color.secondary.opacity(0.12), in: Capsule())
                        }
                    }
                }
                HStack {
                    actionButton(state)
                    Spacer()
                    if case .installed = state {
                        Menu {
                            Button("Удалить игру", role: .destructive) { store.remove(game) }
                        } label: {
                            Image(systemName: "ellipsis.circle").font(.title3)
                        }
                    }
                }
                if case .failed(let message) = state {
                    Text(message).font(.footnote).foregroundStyle(.red)
                }
            }
            .padding(14)
        }
        .background(Color(uiColor: .secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 18))
        .shadow(color: .black.opacity(0.08), radius: 8, y: 3)
    }

    @ViewBuilder
    private func actionButton(_ state: InstallState) -> some View {
        if !game.isAvailable {
            Label("Скоро", systemImage: "clock").foregroundStyle(.secondary)
        } else {
            switch state {
            case .installing:
                ProgressView().padding(.horizontal, 8)
                Text("Установка…").foregroundStyle(.secondary)
            case .installed where store.needsUpdate(game):
                Button("Обновить") { Task { await store.install(game) } }
                    .buttonStyle(.bordered)
            case .installed:
                Button { onPlay() } label: { Label("Играть", systemImage: "play.fill") }
                    .buttonStyle(.borderedProminent)
            case .notInstalled, .failed:
                Button {
                    Task { await store.install(game) }
                } label: {
                    Label(sizeLabel, systemImage: "arrow.down.circle.fill")
                }
                .buttonStyle(.borderedProminent)
            }
        }
    }

    private var sizeLabel: String {
        guard let size = game.package?.size else { return "Скачать" }
        return "Скачать · " + ByteCountFormatter.string(fromByteCount: Int64(size), countStyle: .file)
    }
}

enum GameCover {
    static func gradient(for id: String) -> LinearGradient {
        let colors: [UInt32]
        switch id {
        case "race3d": colors = [0xF4A766, 0xC9944D, 0x3B4F8C]
        case "velayat": colors = [0x7FB58F, 0x2E6B4C]
        case "gol": colors = [0xC4453C, 0x7A2A3A]
        case "nardy": colors = [0x8A5A3B, 0x3E2A1C]
        case "halycy": colors = [0xC2412D, 0x8E3A7A, 0x2C4E8F]
        case "kerwen": colors = [0xE3B93E, 0xC27A2D, 0x6B3A1E]
        case "ahalteke": colors = [0xF0C75E, 0x3FA36A, 0x1F5E3A]
        default: colors = [0x7FB58F, 0x1F5E3A]
        }
        return LinearGradient(colors: colors.map { Color(hex: $0) }, startPoint: .topLeading, endPoint: .bottomTrailing)
    }
}
