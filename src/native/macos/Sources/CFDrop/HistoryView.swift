// "History & Hosted Files": recent uploads from this device and the files hosted on Cloudflare.

import SwiftUI

struct HistoryView: View {
  @EnvironmentObject private var model: AppModel

  private var remote: Bool { model.historySource == "remote" }
  private var filtered: Bool { !model.historyQuery.isEmpty || model.historyFilter != "all" }

  var body: some View {
    let page = model.history
    VStack(alignment: .leading, spacing: 16) {
      PageHeader(title: model.t("history.title"), subtitle: model.t("history.subtitle")) {
        HStack(spacing: 8) {
          SegmentedControl(
            label: model.t("history.title"),
            options: [
              SelectOption(
                value: "recent", label: "\(model.t("history.tabRecent")) (\(page.recentCount))"),
              SelectOption(value: "remote", label: model.t("history.tabRemote")),
            ],
            selection: $model.historySource
          )
          .fixedSize()
          if remote {
            AppButton(
              title: model.t("history.refresh"), icon: .refresh, size: .small,
              loading: model.historyLoading
            ) { model.reloadHistory(refresh: true) }
            .fixedSize()
            .disabled(!model.signedIn)
          } else if page.recentCount > 0 {
            AppButton(title: model.t("history.clearLocal"), variant: .ghost, size: .small) {
              model.dialog = .clearHistory
            }
            .fixedSize()
          }
        }
      }

      if page.total > 0 {
        HStack(spacing: 12) {
          metric("history.metricFiles", "\(page.metrics.files)")
          metric("history.metricVolume", page.metrics.volumeLabel)
          metric("history.metricProtected", "\(page.metrics.protected)")
          metric("history.metricTracked", "\(page.metrics.tracked)")
        }
      }

      HStack(spacing: 12) {
        AppTextField(
          label: model.t("history.searchLabel"), text: $model.historyQuery,
          placeholder: model.t("history.searchPlaceholder"), leadingIcon: .search
        )
        .overlay(alignment: .trailing) {
          if !model.historyQuery.isEmpty {
            AppButton(
              icon: .close, iconSize: 13, variant: .ghost, size: .icon,
              help: model.t("common.close")
            ) { model.historyQuery = "" }
            .padding(.trailing, 4)
          }
        }
        SegmentedControl(
          label: model.t("history.filterLabel"),
          options: [
            SelectOption(value: "all", label: model.t("history.filterAll")),
            SelectOption(value: "protected", label: model.t("history.protectedBadge")),
            SelectOption(value: "tracked", label: model.t("history.trackedBadge")),
          ],
          selection: $model.historyFilter
        )
        .fixedSize()
      }

      if model.historyLoading {
        Card { LoadingState(label: model.t("common.loading")) }
      } else if page.items.isEmpty {
        Card { empty(page) }
      } else {
        LazyVStack(spacing: 10) {
          ForEach(page.items) { HistoryRow(item: $0) }
        }
      }
    }
  }

  private func metric(_ key: String, _ value: String) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      SectionTitle(model.t(key)).lineLimit(1)
      Text(value).font(.ui(24, .heavy)).tracking(-0.7).monospacedDigit()
    }
    .padding(.horizontal, 18)
    .padding(.vertical, 16)
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.border))
    .accessibilityElement(children: .combine)
  }

  @ViewBuilder private func empty(_ page: HistoryPage) -> some View {
    if remote, !model.signedIn {
      EmptyState(icon: .history, message: model.t("history.remoteSignedOut")) {
        AppButton(title: model.t("history.goToSettings"), variant: .primary, size: .small) {
          model.tab = .settings
        }
      }
    } else if page.total > 0, filtered {
      EmptyState(icon: .history, message: model.t("history.noMatches")) {
        AppButton(title: model.t("history.clearFilters"), size: .small) {
          model.historyQuery = ""
          model.historyFilter = "all"
        }
      }
    } else {
      EmptyState(
        icon: .history, message: model.t(remote ? "history.emptyRemote" : "history.emptyRecent")
      ) {
        AppButton(
          title: model.t("history.goToUpload"), icon: .cloudUpload, variant: .primary, size: .small
        ) { model.tab = .upload }
      }
    }
  }
}

private struct HistoryRow: View {
  @EnvironmentObject private var model: AppModel
  let item: HistoryItem
  @State private var hovering = false

  var body: some View {
    HStack(spacing: 14) {
      HStack(alignment: .top, spacing: 12) {
        FileIcon(category: item.category)
        VStack(alignment: .leading, spacing: 4) {
          FlowLayout(spacing: 8, rowSpacing: 4) {
            Text(item.fileName).font(.ui(13.5, .semibold)).lineLimit(1).truncationMode(.middle)
            if let worker = item.workerName { Badge(worker, mono: true) }
            if let storage = item.storageLabel { Badge(storage, mono: true) }
            if item.passwordProtected {
              Badge(model.t("history.protectedBadge"), tone: .warning, icon: .lock)
            }
            if item.trackingEnabled { Badge(model.t("history.trackedBadge"), tone: .success) }
            if item.expired { Badge(model.t("history.expiredBadge"), tone: .danger) }
          }
          Text(item.publicUrl).font(.mono(12)).lineLimit(1).truncationMode(.middle)
            .foregroundStyle(Palette.mutedForeground)
            .help(item.publicUrl)
          Text(
            [item.sizeLabel, item.dateLabel, item.expiresLabel].compactMap { $0 }
              .joined(separator: "  ·  ")
          )
          .font(.ui(12)).foregroundStyle(Palette.mutedForeground)
        }
      }
      Spacer(minLength: 0)
      HStack(spacing: 8) {
        CopyButton(
          text: item.publicUrl, label: model.t("upload.copyUrl"),
          help: "\(model.t("upload.copyUrl")): \(item.fileName)")
        if item.canOpenUrl {
          AppButton(
            icon: .externalLink, size: .icon, help: "\(model.t("upload.openUrl")): \(item.fileName)"
          ) { model.openLink(item.publicUrl) }
        }
        if item.trackingEnabled, model.signedIn {
          AppButton(title: model.t("history.stats"), icon: .barChart, size: .small) {
            model.dialog = .stats(slug: item.slug)
          }
        }
        if model.signedIn {
          AppButton(
            icon: .trash, variant: .danger, size: .icon,
            help: "\(model.t("history.delete")): \(item.fileName)"
          ) { model.dialog = .delete(slug: item.slug, fileName: item.fileName) }
        }
      }
      .fixedSize()
    }
    .padding(.horizontal, 18)
    .padding(.vertical, 16)
    .overlay(
      RoundedRectangle(cornerRadius: 12).strokeBorder(hovering ? Palette.input : Palette.border)
    )
    .onHover { hovering = $0 }
  }
}
