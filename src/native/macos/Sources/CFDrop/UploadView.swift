// "Upload & Share": the drop area and file list on one side, the delivery options on the other.

import SwiftUI

struct UploadView: View {
  @EnvironmentObject private var model: AppModel
  @Environment(\.wideLayout) private var wide

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      PageHeader(title: model.t("upload.title"), subtitle: model.t("upload.subtitle")) {
        if model.signedIn { Badge(model.formInfo.endpointHost, mono: true, icon: .globe) }
      }
      if !model.signedIn { signInBanner }
      if model.openWithCount > 0, let first = model.stagedFiles.first { openWithBanner(first) }

      if wide {
        HStack(alignment: .top, spacing: 24) {
          files.frame(maxWidth: .infinity)
          options.frame(width: 464)
        }
      } else {
        VStack(spacing: 24) {
          files
          options
        }
      }
    }
  }

  private var signInBanner: some View {
    Banner(tone: .warning) {
      VStack(alignment: .leading, spacing: 2) {
        Text(model.t("auth.connectPromptTitle")).fontWeight(.semibold)
        Text(model.t("auth.connectPromptDesc")).font(.ui(12.5))
          .foregroundStyle(Palette.mutedForeground)
          .fixedSize(horizontal: false, vertical: true)
      }
      Spacer(minLength: 0)
      AppButton(
        title: model.t("auth.signInOAuth"), variant: .primary, size: .small,
        loading: model.authBusy, action: model.signIn
      ).fixedSize()
      AppButton(
        title: model.t("auth.signInDevice"), size: .small, action: model.startDeviceSignIn
      )
      .fixedSize()
      .disabled(model.authBusy)
    }
  }

  private func openWithBanner(_ first: StagedFile) -> some View {
    Banner(tone: .accent) {
      Badge(model.t("openWith.badge"), tone: .accent)
      Text(
        model.openWithCount == 1
          ? model.t("openWith.bannerSingle", ["fileName": first.fileName])
          : model.t("openWith.bannerMulti", ["count": model.openWithCount]))
      Spacer(minLength: 0)
      AppButton(icon: .close, variant: .ghost, size: .icon, help: model.t("common.close")) {
        model.openWithCount = 0
      }
    }
  }

  private var files: some View {
    VStack(spacing: 16) {
      Card {
        DropArea()
        if !model.stagedFiles.isEmpty { StagedFiles() }
      }
      if let error = model.uploadError {
        Banner(tone: .danger) { Text(error).textSelection(.enabled) }
      }
      if model.uploading, !model.uploadSteps.isEmpty { ProgressSteps(steps: model.uploadSteps) }
      if !model.uploadResults.isEmpty { UploadResults() }
    }
  }

  @ViewBuilder private var options: some View {
    if let form = Binding($model.form) {
      Card {
        UploadOptions(form: form)
          .disabled(model.uploading)
        VStack(spacing: 10) {
          Button(action: model.upload) {
            HStack(spacing: 10) {
              if model.uploading { Spinner() } else { IconView(.cloudUpload, size: 18) }
              Text(submitTitle)
              if !model.uploading { KeyHint(keys: "⌘↩", onPrimary: true) }
            }
          }
          .buttonStyle(AppButtonStyle(variant: .primary, size: .large))
          .keyboardShortcut(.return, modifiers: .command)
          .disabled(!model.signedIn || model.stagedFiles.isEmpty || model.uploading)
          // Say why the button is disabled.
          if !model.uploading, !model.signedIn || model.stagedFiles.isEmpty {
            Hint(model.t(model.signedIn ? "upload.noFileSelected" : "upload.signInHint"))
          }
        }
        .frame(maxWidth: .infinity)
      }
    }
  }

  private var submitTitle: String {
    if model.uploading { return model.t("upload.uploading") }
    let count = model.stagedFiles.count
    return count > 1 ? model.t("upload.submitMulti", ["count": count]) : model.t("upload.submitSingle")
  }
}

/// Lets text wrap only between its "\u{B7}" separated phrases. Otherwise Japanese and Chinese
/// break in the middle of a word.
private func keepingPhrases(_ text: String) -> String {
  text.components(separatedBy: "\u{B7} ")
    .map { phrase in
      phrase.replacingOccurrences(of: " ", with: "\u{A0}").map(String.init)
        .joined(separator: "\u{2060}")
    }
    .joined(separator: "\u{B7} ")
}

private struct DropArea: View {
  @EnvironmentObject private var model: AppModel
  @State private var hovering = false

  var body: some View {
    Button(action: model.pickFiles) {
      VStack(spacing: 0) {
        IconView(.cloudUpload, size: 26).foregroundStyle(Palette.brand)
          .frame(width: 52, height: 52)
          .background(Palette.surface, in: Circle())
          .overlay(Circle().strokeBorder(hovering ? Palette.brandBorder : Palette.border))
          .padding(.bottom, 16)
        Text(model.t("upload.dropTitle")).font(.ui(17, .bold)).tracking(-0.3)
        Text(keepingPhrases(model.t("upload.dropHint"))).font(.ui(13.5))
          .foregroundStyle(Palette.mutedForeground)
          .fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: 420)
          .accessibilityLabel(model.t("upload.dropHint"))
          .padding(.top, 6)
        HStack(spacing: 8) {
          Text(model.t("upload.pickFiles")).font(.ui(13, .semibold))
          KeyHint(keys: "⌘O")
        }
        .padding(.horizontal, 12)
        .frame(height: 32)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.input))
        .padding(.top, 20)
      }
      .multilineTextAlignment(.center)
      .padding(.horizontal, 24)
      .padding(.top, 44)
      .padding(.bottom, 36)
      .frame(maxWidth: .infinity)
      .background {
        RoundedRectangle(cornerRadius: 16).fill(hovering ? Palette.brandSoft : Palette.muted)
      }
      .overlay(
        RoundedRectangle(cornerRadius: 16).strokeBorder(
          hovering ? Palette.brand : Palette.borderStrong,
          style: StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
      )
      .contentShape(RoundedRectangle(cornerRadius: 16))
      .animation(.easeOut(duration: 0.12), value: hovering)
    }
    .buttonStyle(.plain)
    .disabled(model.uploading)
    .onHover { hovering = $0 && !model.uploading }
  }
}

private struct StagedFiles: View {
  @EnvironmentObject private var model: AppModel

  var body: some View {
    VStack(spacing: 8) {
      HStack(spacing: 8) {
        FieldLabel(model.t("upload.stagedCount", ["count": model.stagedFiles.count]))
        Badge(totalSize, mono: true)
        Spacer()
        AppButton(
          title: model.t("upload.clearQueue"), variant: .ghost, size: .small,
          action: model.clearFiles)
      }
      ForEach(model.stagedFiles) { file in
        HStack(spacing: 12) {
          FileIcon(category: file.category, path: file.path)
          VStack(alignment: .leading, spacing: 3) {
            Text(file.fileName).font(.ui(13.5, .semibold)).lineLimit(1).truncationMode(.middle)
              .help(file.path)
            FlowLayout(spacing: 6, rowSpacing: 4) {
              Text("\(file.sizeLabel)  ·").font(.ui(12)).foregroundStyle(Palette.mutedForeground)
              Badge(file.typeLabel, mono: true)
              if file.openedFromOs { Badge(model.t("openWith.badge"), tone: .accent) }
              if file.isEmpty { Badge(model.t("upload.emptyFile"), tone: .warning) }
            }
          }
          Spacer(minLength: 0)
          AppButton(
            icon: .trash, variant: .ghost, size: .icon,
            help: "\(model.t("upload.removeFile")): \(file.fileName)"
          ) { model.removeFile(file) }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.border))
      }
    }
    .disabled(model.uploading)
  }

  private var totalSize: String {
    // One file: exactly the size its row shows.
    if model.stagedFiles.count == 1 { return model.stagedFiles[0].sizeLabel }
    return formatSize(model.stagedFiles.reduce(0) { $0 + $1.size })
  }
}

/// Same format as `formatFileSize` in src/shared/upload-helpers.ts.
private func formatSize(_ bytes: Int) -> String {
  if bytes < 1024 { return "\(bytes) B" }
  var value = Double(bytes) / 1024
  var unit = 0
  let units = ["KB", "MB", "GB", "TB"]
  while value >= 1024, unit < units.count - 1 {
    value /= 1024
    unit += 1
  }
  return String(format: value >= 100 ? "%.0f %@" : "%.1f %@", value, units[unit])
}

private struct UploadResults: View {
  @EnvironmentObject private var model: AppModel

  var body: some View {
    Card(title: model.t("upload.successTitle"), titleIcon: .check) {
      AppButton(
        title: model.t("upload.uploadAnother"), variant: .ghost, size: .small,
        action: model.resetUpload)
    } content: {
      VStack(spacing: 12) {
        ForEach(model.uploadResults) { result in
          VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
              FileIcon(category: result.category)
              VStack(alignment: .leading, spacing: 3) {
                Text(result.fileName).font(.ui(13.5, .semibold)).lineLimit(1)
                  .truncationMode(.middle)
                HStack(spacing: 6) {
                  Text("\(result.sizeLabel)  ·").font(.ui(12))
                    .foregroundStyle(Palette.mutedForeground)
                  Badge(result.storageLabel, mono: true)
                }
              }
              Spacer(minLength: 0)
              if result.passwordProtected {
                Badge(model.t("history.protectedBadge"), tone: .warning, icon: .lock)
              }
              if result.trackingEnabled { Badge(model.t("history.trackedBadge"), tone: .success) }
            }
            Text(result.publicUrl).font(.mono(12)).lineLimit(1).truncationMode(.middle)
              .textSelection(.enabled)
              .foregroundStyle(Palette.mutedForeground)
              .padding(.horizontal, 14)
              .frame(maxWidth: .infinity, minHeight: 34, alignment: .leading)
              .background(Palette.muted, in: Capsule())
              .overlay(Capsule().strokeBorder(Palette.border))
            FlowLayout {
              CopyButton(text: result.publicUrl, label: model.t("upload.copyUrl"))
              CopyButton(
                text: result.markdown, label: model.t("upload.copyMarkdown"), variant: .secondary)
              AppButton(title: model.t("upload.openUrl"), icon: .externalLink, size: .small) {
                model.openLink(result.publicUrl)
              }
            }
            if result.r2FallbackUsed {
              Banner(tone: .warning, compact: true) { Text(model.t("upload.fallbackNotice")) }
            }
          }
          .padding(16)
          .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.border))
        }
      }
    }
  }
}

private struct UploadOptions: View {
  @EnvironmentObject private var model: AppModel
  @Binding var form: UploadForm
  @State private var showPassword = false

  private var info: UploadDescription { model.formInfo }

  var body: some View {
    VStack(alignment: .leading, spacing: 20) {
      section("section.destination") {
        worker
        slug
      }
      Hairline()
      section("section.lifecycle") {
        cache
        expiration
      }
      Hairline()
      section("section.security") {
        password
        SwitchRow(
          title: model.t("field.tracker.label"), description: model.t("field.tracker.desc"),
          isOn: $form.trackingEnabled)
      }
    }
  }

  private func section(_ key: String, @ViewBuilder content: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      SectionTitle(model.t(key))
      content()
    }
  }

  private func options(_ pairs: [(String, String)]) -> [SelectOption<String>] {
    pairs.map { SelectOption(value: $0.0, label: model.t($0.1)) }
  }

  private static let customWorker = "\u{0}custom"

  private var worker: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack {
        FieldLabel(model.t("field.worker.label"))
        Spacer()
        AppButton(
          title: model.t("field.worker.refresh"), icon: .refresh, iconSize: 13, variant: .ghost,
          size: .small, loading: model.loadingWorkers, action: model.refreshWorkers
        )
        .disabled(!model.signedIn)
      }
      if info.showCustomWorkerInput {
        HStack(spacing: 8) {
          AppTextField(
            label: model.t("field.worker.label"),
            text: Binding(
              get: { form.workerName }, set: { form.workerName = $0.lowercased() }),
            placeholder: model.t("field.worker.placeholder"), mono: true,
            invalid: info.workerInvalid)
          if let first = model.discovery.workers.first {
            AppButton(title: model.t("field.worker.useExisting"), size: .small) {
              form.customWorkerMode = false
              form.workerName = first.name
            }
            .fixedSize()
          }
        }
      } else {
        AppSelect(
          label: model.t("field.worker.label"),
          options: model.discovery.workers.map {
            SelectOption(value: $0.name, label: $0.name + ($0.isConfiguredDefault == true ? " ★" : ""))
          } + [SelectOption(value: Self.customWorker, label: model.t("field.worker.customOption"))],
          selection: Binding(
            get: { form.workerName },
            set: { name in
              form.customWorkerMode = name == Self.customWorker
              form.workerName = form.customWorkerMode ? "" : name
            }),
          mono: true)
      }
      if info.workerInvalid { ErrorText(model.t("field.worker.invalid")) }
    }
  }

  private var slug: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack {
        FieldLabel(model.t("field.slug.label"))
        Spacer()
        SegmentedControl(
          label: model.t("field.slug.label"),
          options: options([("auto", "field.slug.modeAuto"), ("custom", "field.slug.modeCustom")]),
          selection: $form.slugMode)
      }
      if form.slugMode == "auto" {
        HStack(spacing: 8) {
          ReadOnlyField(text: form.autoSlugPreview)
          AppButton(
            title: model.t("field.slug.regenerate"), icon: .refresh, iconSize: 13, size: .small,
            action: model.newSlug
          )
          .fixedSize()
        }
      } else {
        AppTextField(
          label: model.t("field.slug.label"), text: $form.customSlug,
          placeholder: model.t("field.slug.placeholder"), mono: true, invalid: info.slugInvalid)
      }
      if info.slugInvalid {
        ErrorText(model.t("field.slug.invalid"))
      } else if form.slugMode == "custom", model.stagedFiles.count > 1 {
        Hint(model.t("field.slug.multiHint"))
      }
      // The host is shortened first, so the slug (the part people edit) stays visible.
      HStack(spacing: 0) {
        Text(info.previewBase).lineLimit(1).truncationMode(.tail)
        Text(info.previewSlug).lineLimit(1).fontWeight(.semibold).foregroundStyle(Palette.brand)
          .layoutPriority(1)
        Spacer(minLength: 0)
      }
      .font(.mono(12))
      .foregroundStyle(Palette.mutedForeground)
      .padding(.horizontal, 14)
      .frame(height: 34)
      .background(Palette.muted, in: Capsule())
      .overlay(Capsule().strokeBorder(Palette.border))
      .help(info.previewBase + info.previewSlug)
      .accessibilityElement(children: .combine)
    }
  }

  private var cache: some View {
    VStack(alignment: .leading, spacing: 6) {
      FieldLabel(model.t("field.cache.label"))
      SegmentedControl(
        label: model.t("field.cache.label"),
        options: options([
          ("no-store", "field.cache.presetNoStore"), ("1h", "field.cache.preset1h"),
          ("1d", "field.cache.preset1d"), ("7d", "field.cache.preset7d"),
          ("30d", "field.cache.preset30d"), ("custom", "field.cache.presetCustom"),
        ]),
        selection: $form.cachePreset
      )
      .disabled(form.passwordEnabled)
      if form.passwordEnabled {
        Hint(model.t("field.cache.passwordOverride"))
      } else if form.cachePreset == "custom" {
        AppTextField(
          label: model.t("field.cache.label"), text: $form.customCacheHeader,
          placeholder: model.t("field.cache.customPlaceholder"), mono: true)
      }
    }
  }

  private var expiration: some View {
    VStack(alignment: .leading, spacing: 6) {
      FieldLabel(model.t("field.expires.label"))
      SegmentedControl(
        label: model.t("field.expires.label"),
        options: options([
          ("never", "field.expires.never"), ("1h", "field.expires.1h"),
          ("24h", "field.expires.24h"), ("7d", "field.expires.7d"),
          ("custom", "field.expires.custom"),
        ]),
        selection: Binding(
          get: { form.expirationPreset },
          set: { preset in
            form.expirationPreset = preset
            // The date picker always shows a date, so the form needs one too.
            if preset == "custom", form.customExpiresLocal.isEmpty {
              expiryDate.wrappedValue = Date().addingTimeInterval(24 * 60 * 60)
            }
          }))
      if form.expirationPreset == "custom" {
        DateField(
          label: model.t("field.expires.label"), date: expiryDate,
          locale: Locale(identifier: model.config?.language ?? "en"))
        if info.expiresInvalid { ErrorText(model.t("field.expires.invalidFuture")) }
      }
    }
  }

  private var expiryDate: Binding<Date> {
    let format = ISO8601DateFormatter()
    return Binding(
      get: { format.date(from: form.customExpiresLocal) ?? Date().addingTimeInterval(24 * 60 * 60) },
      set: { form.customExpiresLocal = format.string(from: $0) })
  }

  private var password: some View {
    VStack(alignment: .leading, spacing: 8) {
      SwitchRow(
        title: model.t("field.password.label"), icon: .lock,
        description: model.t("field.password.desc"), isOn: $form.passwordEnabled)
      if form.passwordEnabled {
        HStack(spacing: 8) {
          AppTextField(
            label: model.t("field.password.label"), text: $form.password,
            placeholder: model.t("field.password.placeholder"), mono: true, secure: !showPassword)
          AppButton(
            title: model.t(showPassword ? "field.password.hide" : "field.password.show"),
            size: .small
          ) { showPassword.toggle() }
          .fixedSize()
          AppButton(title: model.t("field.password.generate"), size: .small) {
            model.newPassphrase()
            showPassword = true
          }
          .fixedSize()
        }
      }
    }
  }
}
