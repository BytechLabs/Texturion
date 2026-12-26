import SwiftUI

private let registrationAnchor = "us-registration"

/// The registration while carriers have yet to approve it. One line while only their answer is missing.
@MainActor
struct RegistrationCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let registration: RegistrationDetailPair
    let onChanged: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if isInReview(scope, company, registration) {
            RowsCard(AnyView(RegistrationLine(line: inReviewLine(registration, locale: appLocale))))
        } else {
            SettingsCard(
                title: AppStrings.translate(appLocale, "settingsMore.regSectionTitle"),
                anchor: registrationAnchor,
                description: showsRegistrationIntro(scope, company, registration)
                    ? AppStrings.translate(appLocale, "settingsMore.textingRegistrationDesc") : nil
            ) {
                RegistrationSteps(scope: scope, company: company, registration: registration, onChanged: onChanged)
            }
        }
    }
}

/// The registration once there is nothing left to do about it: one line (D211).
@MainActor
struct ApprovedRegistrationRow: View {
    let registration: RegistrationDetailPair

    @Environment(\.appLocale) private var appLocale

    private var line: String {
        guard let approvedAt = parseWireTimestamp(registration.campaign?.approved_at) else {
            return AppStrings.translate(appLocale, "settingsMore.regLive")
        }
        return AppStrings.translate(
            appLocale,
            "settingsMore.regApprovedOn",
            ["date": TimestampFormat.shortDate(approvedAt, includeYear: true, locale: appLocale)]
        )
    }

    var body: some View {
        RegistrationLine(line: line)
    }
}

private struct RegistrationLine: View {
    let line: String

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingsRowAnchor(anchor: registrationAnchor) {
            ItemRow(
                title: AppStrings.translate(appLocale, "settingsMore.regSectionTitle"),
                detail: TimedText(visible: line, spoken: line)
            )
        }
    }
}

/// Whether a sole proprietor still has to enter the code carriers texted them. It is all the
/// registration waits for then, so it is all there is to see.
@MainActor
func isWaitingForCode(_ scope: SettingsScope, _ registration: RegistrationDetailPair) -> Bool {
    guard let brand = registration.brand, brand.sole_proprietor,
          SettingsRoleGate.canManageNumbers(scope.role) else { return false }
    return brand.status == RegistrationStatus.submitted || brand.status == RegistrationStatus.pending
}

/// Whether everything is sent and only the carriers' answer is missing. The texts stay a draft
/// until the business is approved, and then the server sends them by itself.
@MainActor
func isInReview(_ scope: SettingsScope, _ company: CompanyView, _ registration: RegistrationDetailPair) -> Bool {
    guard let brand = registration.brand, let campaign = registration.campaign,
          !isWaitingForCode(scope, registration) else { return false }
    let sent = [RegistrationStatus.submitted, RegistrationStatus.pending]
    return (sent + [RegistrationStatus.approved]).contains(brand.status)
        && (sent + [RegistrationStatus.draft]).contains(campaign.status)
        && campaign.deactivated_at == nil
        && company.registration.completion_step == nil
}

/// Why there is a registration at all, for somebody who still has something to send.
@MainActor
func showsRegistrationIntro(
    _ scope: SettingsScope, _ company: CompanyView, _ registration: RegistrationDetailPair
) -> Bool {
    !registration.isStopped && !isWaitingForCode(scope, registration) && !isInReview(scope, company, registration)
}

/// Since when, and how long carriers usually take.
private func inReviewLine(_ registration: RegistrationDetailPair, locale: String?) -> String {
    guard let sentAt = parseWireTimestamp(registration.brand?.submitted_at) else {
        return AppStrings.translate(locale, "settingsMore.regInReview")
    }
    return AppStrings.translate(
        locale, "settingsMore.regInReviewSince", ["date": TimestampFormat.shortDate(sentAt, locale: locale)]
    )
}

/// Where the registration stands, and whatever it needs from the business next.
@MainActor
struct RegistrationSteps: View {
    let scope: SettingsScope
    let company: CompanyView
    let registration: RegistrationDetailPair
    /// Shows the form straight away, instead of a button that opens it.
    var startsOpen = false
    let onChanged: @MainActor () -> Void

    @State private var submitting = false
    @State private var error: String?
    /// #352: which field the rejection notice asked the form to focus.
    @State private var focusField: String?

    @Environment(\.appLocale) private var appLocale

    private var canManage: Bool { SettingsRoleGate.canManageNumbers(scope.role) }

    private var parts: [RegistrationDetail] {
        [registration.brand, registration.campaign].compactMap { $0 }
    }

    private var wasSent: Bool {
        parts.contains { $0.status != RegistrationStatus.draft }
    }

    private var rejected: RegistrationDetail? {
        parts.first { $0.status == RegistrationStatus.rejected }
    }

    private var canEdit: Bool {
        canManage && (registrationEditable(registration.brand) || registrationEditable(registration.campaign))
    }

    var body: some View {
        if isWaitingForCode(scope, registration) {
            CodeForm(
                scope: scope, phone: registration.brand?.data?["mobilePhone"]?.stringValue, onChanged: onChanged
            )
        } else if isInReview(scope, company, registration) {
            Text(inReviewLine(registration, locale: appLocale))
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
        } else {
            standing
        }
    }

    private var standing: some View {
        VStack(alignment: .leading, spacing: 0) {
            if wasSent {
                RegistrationRow(label: text("settingsMore.businessIdentity"), detail: registration.brand)
                RegistrationRow(label: text("settingsMore.messagingCampaign"), detail: registration.campaign)
            }

            if let rejected {
                Spacer().frame(height: 8)
                RejectionNotice(
                    scope: scope,
                    reason: rejected.rejection_reason,
                    submissionCount: rejected.submission_count,
                    onGoToField: { focusField = $0 }
                )
            } else if let campaign = registration.campaign, campaign.status == RegistrationStatus.suspended {
                ReadOnlyLine(text("settingsMore.regSuspendedDetail"))
                if let reason = suspendedReason(campaign.rejection_reason) {
                    ReadOnlyLine(AppStrings.translate(appLocale, "settingsMore.regSuspendedReason", ["reason": reason]))
                        .padding(.top, 6)
                }
            } else if registration.campaign?.deactivated_at != nil {
                ReadOnlyLine(text("settingsMore.regDeactivated"))
                    .padding(.top, 8)
            }

            if canEdit {
                RegistrationForm(
                    scope: scope,
                    company: company,
                    registration: registration,
                    startsOpen: startsOpen && (!wasSent || rejected != nil),
                    focusField: $focusField,
                    onSubmitted: onChanged
                )
                // The first save gives the rows their ids, and the form its saved values.
                .id([registration.brand?.id, registration.campaign?.id])
                InlineError(error)
                if let rejected, rejected.allowed_actions.allows("submit") {
                    Button(
                        text(submitting ? "settingsMore.resubmitting" : "settingsMore.resubmitNoChanges")
                    ) { resubmit() }
                        .buttonStyle(.secondary)
                        .disabled(submitting)
                        .padding(.top, 8)
                }
            }

            if !canManage {
                Spacer().frame(height: 6)
                ReadOnlyLine(text("settingsMore.onlyAdminsRegistration"))
            }
        }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    /// Why the carriers stopped it, or nil when all they sent is a code.
    private func suspendedReason(_ raw: String?) -> String? {
        let reading = readRejection(.registration, raw, locale: appLocale)
        return reading.known.isEmpty ? reading.said : reading.known.map(\.what).joined(separator: " ")
    }

    private func resubmit() {
        submitting = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.submitRegistration(scope.companyId)
                scope.showMessage(text("settingsMore.registrationResubmitted"))
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            submitting = false
        }
    }
}

private struct RegistrationRow: View {
    let label: String
    let detail: RegistrationDetail?

    @Environment(\.appLocale) private var appLocale

    private var line: TimedText {
        timedText(locale: appLocale) { time in
            func ago(_ key: String, _ iso: String?) -> String {
                iso.map { AppStrings.translate(appLocale, key, ["ago": time($0)]) } ?? ""
            }
            guard let detail else {
                return AppStrings.translate(appLocale, "settingsMore.regNotStarted")
            }
            switch detail.status {
            case RegistrationStatus.approved:
                return AppStrings.translate(appLocale, "settingsMore.regApproved")
                    + ago("settingsMore.agoSuffix", detail.approved_at)
            case RegistrationStatus.rejected:
                return AppStrings.translate(appLocale, "settingsMore.regRejected")
                    + ago("settingsMore.agoSuffix", detail.rejected_at)
            case RegistrationStatus.suspended:
                return AppStrings.translate(appLocale, "settingsMore.regSuspended")
            case RegistrationStatus.submitted, RegistrationStatus.pending:
                return AppStrings.translate(appLocale, "settingsMore.regInReview")
                    + ago("settingsMore.submittedSuffix", detail.submitted_at)
            default:
                return AppStrings.translate(appLocale, "settingsMore.regDraftLine")
            }
        }
    }

    var body: some View {
        let isStopped = detail?.status == RegistrationStatus.suspended
        ItemRow(title: label, detail: isStopped ? nil : line) {
            if isStopped {
                StatusPill(label: line.visible, tone: .warn, systemImage: "exclamationmark.triangle")
            }
        }
    }
}

/// The code that proves the mobile number is theirs.
private struct CodeForm: View {
    let scope: SettingsScope
    let phone: String?
    let onChanged: @MainActor () -> Void

    @State private var code = ""
    @State private var verifying = false
    @State private var resending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var lead: String {
        guard let phone, !phone.isEmpty else { return t("settingsMore.regOtpCodeInvalid") }
        return AppStrings.translate(appLocale, "settingsMore.regOtpLead", ["phone": formatPhone(phone).replacingOccurrences(of: " ", with: "\u{00a0}")])
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(lead)
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
            HStack(spacing: 8) {
                TextField(lead, text: $code, prompt: Text(verbatim: ""))
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .disabled(verifying || resending)
                    .onChange(of: code) { _, next in
                        let digits = String(next.filter(\.isNumber).prefix(6))
                        if digits != next { code = digits }
                    }
                Button(t(verifying ? "settingsMore.checking" : "settingsMore.verify")) { verify() }
                    .buttonStyle(.filled)
                    .disabled(verifying || resending || code.count != 6)
            }
            .padding(.top, 8)
            InlineError(error)
            Button(t(resending ? "settingsMore.sending" : "settingsMore.regOtpResend")) { resend() }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(verifying || resending)
                .padding(.top, 10)
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func verify() {
        verifying = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.verifyRegistrationOtp(scope.companyId, code: code)
                scope.showMessage(t("settingsMore.otpVerified"))
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            verifying = false
        }
    }

    private func resend() {
        resending = true
        error = nil
        Task {
            do {
                try await scope.repo.resendRegistrationOtp(scope.companyId)
                scope.showMessage(t("settingsMore.regOtpResent"))
            } catch {
                self.error = error.userMessage
            }
            resending = false
        }
    }
}


/// A Canadian workspace turning US texting on: a one-time carrier
/// registration, owner only. Everyone else gets the honest read-only line.
///
/// THE FEE IS NOT $29 HERE. This card renders only while `country == "CA"` and
/// US texting is off, and #328 bills every CA workspace in CAD — so all three
/// sentences below used to quote a US price to a reader whose card is charged
/// CA$39, on the screen that takes their consent to that exact charge. The
/// figure now comes from the price book through the workspace's own currency,
/// and the sentences live in `enableUsTextingCopy` so a test can read them
/// without rendering SwiftUI.
///
/// # The pause is disclosed here and never enforced here (#525)
///
/// `POST /v1/registration/enable-us` charges the fee and submits the
/// registration without looking at `paused_at`, deliberately: nothing in the
/// registration path — submission, the carrier review, campaign creation,
/// number assignment — is blocked by a pause, so the money buys a thing that
/// really happens, and the weeks-long carrier wait is cheapest during a quiet
/// winter. What the pause DOES block is sending, so approval alone changes
/// nothing until they resume. This card says that and keeps the button.
///
/// A CONTROL THAT CHARGES IS USUALLY OFFERED ONLY ON A READ THAT SAID "NOT
/// PAUSED" — `mayBuyAddOns` is that rule, and it fails closed. It is the wrong
/// rule here and is deliberately not used: the module toggles it guards are
/// refused by their own route while paused, so offering them would be offering
/// a purchase that fails, whereas this one succeeds. Failing closed here would
/// invent a refusal the API does not make.
@MainActor
struct EnableUsCard: View {
    let scope: SettingsScope
    /// What this workspace's card is charged in. No default, deliberately —
    /// see `enableUsTextingCopy`.
    let currency: BillingCurrency
    let onChanged: @MainActor () -> Void

    @State private var confirming = false
    @State private var pending = false
    @State private var error: String?
    /// #525 — what the REQUEST for the pause has done so far.
    ///
    /// `PauseFetch` and not `PauseRead`: the fourth case, `unaskable`, is a fact
    /// about the READER that only `pauseReadFor` may produce. Stored here it
    /// would let this card claim it cannot ask while an ordinary first-frame
    /// request is still in flight — the hole `PauseFetch` exists to close on the
    /// billing screen, one file over.
    @State private var pauseFetch: PauseFetch = .loading

    @Environment(\.appLocale) private var appLocale

    /// The one reader this card has a button for.
    private var canEnable: Bool { SettingsRoleGate.canEnableUsTexting(scope.role) }

    /// What this card KNOWS about the pause.
    ///
    /// The role passed to `pauseReadFor` is owner rather than `billing.manage`,
    /// and it is narrower on purpose. An owner holds both capabilities, so the
    /// request never 403s; a bookkeeper holds `billing.manage` and has no button
    /// on this card, so an answer fetched for them would be a round trip to
    /// Stripe that nothing renders.
    private var pauseKnown: PauseRead {
        pauseReadFor(canManageBilling: canEnable, fetch: pauseFetch)
    }

    /// A screen may not state a fact it has not read.
    ///
    /// `PauseRead.answer` is nil for `loading`, `failed` and `unaskable` alike,
    /// and `pauseIsActive(nil)` is false — so an unfinished or failed read gets
    /// the copy that has always shipped rather than a paragraph about a pause
    /// nobody has confirmed. That direction is the safe one here BECAUSE the
    /// button is not gated: the worst an unread pause costs is a disclosure the
    /// customer does not see on this screen, and the approval mail and push both
    /// branch on the same fact server-side, where it is always known.
    private var cardCopy: EnableUsTextingCopy {
        // ONE line, deliberately: RegistrationPauseTests filters this file for
        // the single line reading `pauseIsActive(` and requires it to be the
        // line that builds the copy. Wrapping the arguments splits them onto
        // two lines and the guard reads a pause being asked somewhere else.
        enableUsTextingCopy(currency, paused: pauseIsActive(pauseKnown.answer), locale: appLocale)
    }

    var body: some View {
        SettingsCard(
            title: AppStrings.translate(appLocale, "settingsMore.usTexting"),
            anchor: "us-texting",
            description: AppStrings.translate(appLocale, "settingsMore.usTextingDesc")
        ) {
            // ABOVE the button, because it is the answer to the question a
            // paused owner has before pressing anything — "is this even open to
            // me right now" — and an answer that arrives after the press is an
            // answer they never got.
            if let pausedNote = cardCopy.pausedNote {
                PausedStartNote(note: pausedNote)
            }
            if canEnable {
                Button(cardCopy.buttonLabel) { confirming = true }
                    .buttonStyle(.filled)
            } else {
                ReadOnlyLine(cardCopy.readOnlyLine)
            }
        }
        .sheet(isPresented: $confirming) {
            ConfirmSheet(
                title: AppStrings.translate(appLocale, "settingsMore.enableUsConfirmTitle"),
                message: cardCopy.confirmMessage,
                confirmLabel: AppStrings.translate(
                    appLocale,
                    pending ? "settingsMore.starting" : "settingsMore.enableUs"
                ),
                pending: pending,
                error: error,
                confirmEnabled: !pending,
                dismissLabel: AppStrings.translate(appLocale, "settingsMore.notNow"),
                onConfirm: { enable() },
                onDismiss: {
                    guard !pending else { return }
                    confirming = false
                    error = nil
                },
                // The extra terms a paused buyer agrees to, in the sheet where
                // the agreement happens rather than on the card they scrolled
                // past. Empty for everybody else, so this draws nothing.
                extra: {
                    ForEach(cardCopy.pausedTerms, id: \.self) { term in
                        PausedTermRow(text: term)
                    }
                }
            )
        }
        .task(id: scope.companyId) {
            guard canEnable else { return }
            // THE FAILURE IS RECORDED RATHER THAN SWALLOWED, the same way the
            // plan card records it: `GET /v1/billing/pause` throws instead of
            // degrading to a null, and a `try?` on this line would turn "we
            // could not check" into "not paused" — which is exactly the
            // sentence that must not be invented.
            do {
                let fresh = try await scope.repo.pauseOffer(scope.companyId)
                pauseFetch = .ready(fresh)
            } catch {
                // A cancelled task is not a failed read: `.task(id:)` cancels
                // the outgoing request when the workspace changes or the screen
                // goes away, and a fresher answer is already on its way.
                guard !Task.isCancelled else { return }
                pauseFetch = .failed
            }
        }
    }

    private func enable() {
        pending = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.enableUsTexting(scope.companyId)
                confirming = false
                // The receipt branches on the same read the consent sentence did,
                // so the last thing they see cannot contradict what they agreed
                // to a second earlier.
                scope.showMessage(cardCopy.startedMessage)
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            pending = false
        }
    }
}

/// #525 — the paused workspace's invitation, above the button.
///
/// Its own view rather than a `ReachNote`, because that primitive is one muted
/// line and this is a heading with a paragraph under it. The heading carries the
/// answer ("yes, you can start this now"); somebody who reads nothing else on
/// the card has still been told the thing that decides whether they press.
private struct PausedStartNote: View {
    let note: UsRegistrationPausedNote

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(note.heading)
                .font(.golos(13, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            Text(note.detail)
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted600)
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(
            BrandColor.inset,
            in: RoundedRectangle(cornerRadius: 10, style: .continuous)
        )
        .padding(.bottom, 12)
    }
}

/// One of the three things a paused buyer is agreeing to.
///
/// The bullet hangs outside the text rather than being glued to the front of it,
/// so a line that wraps stays a single readable block instead of running back
/// under its own marker.
private struct PausedTermRow: View {
    let text: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("•")
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted600)
            Text(text)
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted600)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 8)
    }
}
