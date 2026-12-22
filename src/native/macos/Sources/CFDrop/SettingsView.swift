// "Account & Settings": sign-in, Cloudflare resources, and appearance.

import SwiftUI

struct SettingsView: View {
  @EnvironmentObject private var model: AppModel
  let config: SafeConfig

  @State private var draft = Draft()
  @State private var errors: [String: String] = [:]
  @State private var rotateSecret = false
  @State private var busy: Action?
  @State private var diagnostics: Diagnostics?

  private enum Action { case save, test, deploy }

  /// The editable copy of the resource settings.
  private struct Draft: Equatable {
    var accountId = ""
    var apiToken = ""
    var workerName = ""
    var r2BucketName = ""
    var kvNamespaceTitle = ""
    var storageMode = "auto"
    var customDomain = ""
    var siteTitle = ""

    init() {}
    init(_ config: SafeConfig) {
      accountId = config.accountId
      workerName = config.workerName
      r2BucketName = config.r2BucketName
      kvNamespaceTitle = config.kvNamespaceTitle
      storageMode = config.storageMode
      customDomain = config.customDomain ?? ""
      siteTitle = config.siteTitle
    }

    var update: SettingsUpdate {
      let token = apiToken.trimmingCharacters(in: .whitespacesAndNewlines)
      return SettingsUpdate(
        accountId: accountId, apiToken: token.isEmpty ? nil : token, workerName: workerName,
        r2BucketName: r2BucketName, kvNamespaceTitle: kvNamespaceTitle, storageMode: storageMode,
        customDomain: customDomain, siteTitle: siteTitle)
    }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      PageHeader(title: model.t("settings.title"), subtitle: model.t("settings.subtitle")) {}
      authentication
      resources
      appearance
    }
    .onAppear { draft = Draft(config) }
    .onChange(of: config) { draft = Draft($0) }
    .task(id: draft) { errors = await model.validateSettings(draft.update) }
  }

  // MARK: Authentication

  private var authentication: some View {
    Card(title: model.t("settings.authSection"), titleIcon: nil) {
      if config.authMode == "none" {
        Badge(model.t("auth.notConnected"), tone: .warning, dot: true)
      } else {
        Badge(
          config.authMode == "oauth"
            ? config.userEmail ?? model.t("auth.connectedOAuth")
            : "\(model.t("auth.connectedToken")) (\(config.maskedToken ?? ""))",
          tone: .success, dot: true)
      }
    } content: {
      VStack(alignment: .leading, spacing: 16) {
        Hint(model.t("settings.oauthSectionDesc"))
        FlowLayout {
          AppButton(
            title: model.t("auth.signInOAuth"), variant: .primary, loading: model.authBusy,
            action: model.signIn)
          AppButton(title: model.t("auth.signInDevice"), action: model.startDeviceSignIn)
            .disabled(model.authBusy)
          if config.authMode != "none" {
            AppButton(title: model.t("auth.signOut"), variant: .danger, action: model.signOut)
              .disabled(model.authBusy)
          }
        }
        if !model.accounts.isEmpty {
          Field(label: model.t("auth.accountLabel")) {
            AppSelect(
              label: model.t("auth.accountLabel"),
              options: model.accounts.map {
                SelectOption(value: $0.id, label: "\($0.name) (\($0.id.prefix(8))…)")
              },
              selection: Binding(
                get: { config.accountId },
                set: { id in
                  Task { _ = await model.saveSettings(SettingsUpdate(accountId: id)) }
                }))
          }
          .frame(maxWidth: 440)
        }
      }
    }
  }

  // MARK: Resources

  private func error(_ field: String) -> String? { errors[field].map { model.t($0) } }

  private func field(
    _ key: String, _ text: Binding<String>, placeholder: String = "", name: String = "",
    mono: Bool = true, secure: Bool = false
  ) -> some View {
    Field(label: model.t(key), error: error(name)) {
      AppTextField(
        label: model.t(key), text: text, placeholder: placeholder, mono: mono, secure: secure,
        invalid: errors[name] != nil)
    }
  }

  private var resources: some View {
    Card(title: model.t("settings.resourcesSection")) {
      HStack(alignment: .top, spacing: 16) {
        VStack(alignment: .leading, spacing: 16) {
          field("settings.accountIdLabel", $draft.accountId, name: "accountId")
          field(
            "settings.apiTokenLabel", $draft.apiToken,
            placeholder: model.t("settings.apiTokenPlaceholder"), mono: false, secure: true)
          field(
            "field.worker.label", $draft.workerName,
            placeholder: model.t("field.worker.placeholder"), name: "workerName")
          field(
            "settings.customDomainLabel", $draft.customDomain,
            placeholder: model.t("settings.customDomainPlaceholder"), name: "customDomain")
        }
        VStack(alignment: .leading, spacing: 16) {
          field("settings.r2BucketLabel", $draft.r2BucketName, name: "r2BucketName")
          field("settings.kvTitleLabel", $draft.kvNamespaceTitle)
          Field(label: model.t("settings.storageModeLabel")) {
            AppSelect(
              label: model.t("settings.storageModeLabel"),
              options: [
                SelectOption(value: "auto", label: model.t("settings.storageAuto")),
                SelectOption(value: "r2", label: model.t("settings.storageR2")),
                SelectOption(value: "kv", label: model.t("settings.storageKv")),
              ],
              selection: $draft.storageMode)
          }
          field("settings.siteTitleLabel", $draft.siteTitle, mono: false)
        }
      }

      FlowLayout(spacing: 8, rowSpacing: 12) {
        AppButton(
          title: model.t("settings.saveButton"), variant: .primary, loading: busy == .save
        ) {
          run(.save) {
            if await model.saveSettings(draft.update) {
              draft.apiToken = ""
              model.toast(model.t("settings.savedToast"), .success)
            }
          }
        }
        .disabled(!errors.isEmpty || busy != nil)
        AppButton(title: model.t("settings.testConnection"), loading: busy == .test) {
          run(.test) {
            diagnostics = nil
            diagnostics = await model.testConnection()
          }
        }
        .disabled(!config.hasCredentials || busy != nil)
        AppButton(title: model.t("settings.deployGateway"), loading: busy == .deploy) {
          run(.deploy) {
            if await model.deployWorker(name: draft.workerName, rotateSecret: rotateSecret) {
              rotateSecret = false
            }
          }
        }
        .disabled(!config.hasCredentials || busy != nil)
        Toggle(model.t("settings.rotateSecretLabel"), isOn: $rotateSecret)
          .toggleStyle(.checkbox)
          .font(.ui(12.5))
          .foregroundStyle(Palette.mutedForeground)
          .disabled(!config.hasCredentials || busy != nil)
      }

      if let diagnostics { diagnosticTiles(diagnostics) }
      if !model.deploySteps.isEmpty { ProgressSteps(steps: model.deploySteps) }
    }
  }

  private func run(_ action: Action, _ work: @escaping () async -> Void) {
    busy = action
    Task {
      await work()
      busy = nil
    }
  }

  private func diagnosticTiles(_ result: Diagnostics) -> some View {
    HStack(alignment: .top, spacing: 12) {
      tile(
        "settings.diagWorkers", ok: result.workers.ok, status: model.t("settings.diagOk"),
        detail: result.workers.ok
          ? result.workers.subdomain.map { "\($0).workers.dev" } ?? model.t("settings.diagOk")
          : result.workers.error)
      tile(
        "settings.diagKv", ok: result.kv.ok,
        status: model.t("settings.diagCount", ["count": result.kv.count ?? 0]),
        detail: result.kv.ok ? config.kvNamespaceTitle : result.kv.error)
      tile(
        "settings.diagR2", ok: result.r2.ok,
        status: model.t("settings.diagCount", ["count": result.r2.count ?? 0]),
        detail: result.r2.ok ? config.r2BucketName : result.r2.error,
        dashboardUrl: result.r2.notEnabled == true ? result.r2.dashboardUrl : nil,
        fallback: result.r2.notEnabled == true)
    }
  }

  private func tile(
    _ title: String, ok: Bool, status: String, detail: String?, dashboardUrl: String? = nil,
    fallback: Bool = false
  ) -> some View {
    let tone: Tone = ok ? .success : fallback ? .warning : .danger
    return VStack(alignment: .leading, spacing: 6) {
      HStack {
        Text(model.t(title)).font(.ui(13, .semibold))
        Spacer(minLength: 4)
        Badge(
          ok ? status : model.t(fallback ? "settings.diagFallback" : "settings.diagError"),
          tone: tone)
      }
      if let dashboardUrl {
        AppButton(
          title: model.t("settings.enableR2Link"), icon: .externalLink, iconSize: 13,
          variant: .ghost, size: .small
        ) { model.openLink(dashboardUrl) }
      } else {
        Text(detail ?? "").font(.mono(12)).foregroundStyle(Palette.mutedForeground)
          .textSelection(.enabled)
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(tone.border))
  }

  // MARK: Appearance

  private var appearance: some View {
    Card(title: model.t("settings.appearanceSection")) {
      HStack(alignment: .bottom, spacing: 16) {
        Field(label: model.t("settings.themeLabel")) {
          SegmentedControl(
            label: model.t("settings.themeLabel"),
            options: ThemePreference.allCases.map {
              SelectOption(value: $0, label: model.t($0.labelKey))
            },
            selection: $model.theme)
        }
        Spacer(minLength: 0)
        Field(label: model.t("settings.languageLabel")) {
          AppSelect(
            label: model.t("settings.languageLabel"),
            options: (model.info?.locales ?? []).map {
              SelectOption(value: $0.code, label: "\($0.name) (\($0.code))")
            },
            selection: Binding(get: { config.language }, set: model.setLanguage))
        }
        .frame(width: 240)
      }
    }
  }
}
