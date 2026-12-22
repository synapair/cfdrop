// The small "Share with CF Drop" window: upload progress and links of a quick share.

import SwiftUI

struct ShareView: View {
  @EnvironmentObject private var model: AppModel
  let openApp: () -> Void
  let close: () -> Void

  private var done: [ShareJob] { model.shareJobs.filter { $0.status == "done" } }
  private var failed: [ShareJob] { model.shareJobs.filter { $0.status == "failed" } }
  private var active: Int { model.shareJobs.count - done.count - failed.count }

  private var summary: String {
    if active > 0 { return model.t("share.summaryUploading", ["count": active]) }
    if !failed.isEmpty { return model.t("share.summaryFailed", ["count": failed.count]) }
    if done.count > 1 { return model.t("share.summaryDoneMulti", ["count": done.count]) }
    return model.t(done.isEmpty ? "common.loading" : "share.summaryDone")
  }

  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: 8) {
        if active > 0 { Spinner() }
        Text(summary).font(.ui(14, .semibold))
        Spacer()
      }
      .padding(.horizontal, 16)
      .frame(height: 44)
      Hairline()
      ScrollView {
        VStack(spacing: 0) {
          ForEach(model.shareJobs) { job in
            row(job)
            Hairline()
          }
        }
      }
      Hairline()
      HStack(spacing: 8) {
        AppButton(
          title: model.t("share.openApp"),
          variant: failed.contains { $0.errorCode == "notSignedIn" } ? .primary : .secondary,
          size: .small, action: openApp)
        Spacer()
        if done.count > 1 {
          CopyButton(
            text: done.compactMap(\.publicUrl).joined(separator: "\n"),
            label: model.t("share.copyAll"), variant: .ghost, silent: true)
        }
        AppButton(title: model.t("common.close"), variant: .ghost, size: .small, action: close)
          .keyboardShortcut(.cancelAction)
      }
      .padding(.horizontal, 16)
      .frame(height: 56)
      .background(Palette.muted)
    }
    .frame(minWidth: 380, minHeight: 240)
    .background(Palette.background)
    .foregroundStyle(Palette.foreground)
  }

  private func row(_ job: ShareJob) -> some View {
    HStack(spacing: 12) {
      FileIcon(category: job.category)
      VStack(alignment: .leading, spacing: 2) {
        Text(job.fileName).font(.ui(14, .medium)).lineLimit(1).truncationMode(.middle)
        Text(detail(job))
          .font(job.status == "done" ? .mono(12) : .ui(12))
          .foregroundStyle(
            job.status == "done"
              ? Palette.brand : job.status == "failed" ? Palette.danger : Palette.mutedForeground
          )
          .lineLimit(job.status == "failed" ? 3 : 1)
          .truncationMode(job.status == "failed" ? .tail : .middle)
          .fixedSize(horizontal: false, vertical: true)
          .help(detail(job))
      }
      Spacer(minLength: 0)
      status(job)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 12)
  }

  private func detail(_ job: ShareJob) -> String {
    switch job.status {
    case "done": return job.publicUrl ?? ""
    case "failed":
      return job.errorCode == "notSignedIn"
        ? model.t("share.notSignedIn") : job.error ?? model.t("share.statusFailed")
    case "uploading": return model.t("share.statusUploading")
    default: return "\(job.sizeLabel) · \(model.t("share.statusQueued"))"
    }
  }

  @ViewBuilder private func status(_ job: ShareJob) -> some View {
    switch job.status {
    case "done":
      CopyButton(
        text: job.publicUrl ?? "", label: model.t("share.copyLink"), variant: .ghost, silent: true)
    case "uploading": Spinner()
    case "failed":
      IconView(.close, size: 11).foregroundStyle(.white).frame(width: 20, height: 20)
        .background(Palette.danger, in: Circle())
    default: Circle().strokeBorder(Palette.borderStrong, lineWidth: 2).frame(width: 20, height: 20)
    }
  }
}
