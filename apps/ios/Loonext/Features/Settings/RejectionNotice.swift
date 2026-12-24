import SwiftUI

/// #352 — what a rejected customer reads, and the one thing they do next.
///
/// Mirror of `apps/web/src/components/settings/rejection-notice.tsx` and the
/// Android `RejectionNotice`. `docs/DESIGN.md` G7 has always required
/// *"rejection reason in plain language + 'Fix and resubmit' form"*; the form
/// shipped and the plain language did not, so a customer saw the carrier's own
/// token — `BRAND_LEGAL_NAME_MISMATCH` — followed by a sixteen-field form.
///
/// Each part answers a specific failure, and they are the same on every client:
///
/// - **Two sentences, G10's shape** (*"what happened + what to do"*). The old
///   copy had only the first half, in the carrier's vocabulary.
/// - **A jump to the field**, which matters more on a phone than on the web: the
///   fix form is collapsed behind an "Edit your details" button, so the thing
///   that was wrong was two taps and a scroll away.
/// - **The carrier's own words stay on screen**, demoted, never hidden. When the
///   catalogue does not recognise a reason, that text is all the customer has.
/// - **The wait is stated**, because a second wait of unknown length is where
///   people give up.
/// - **The second rejection offers a person**, alongside the form rather than
///   instead of it.
struct RejectionNotice: View {
    let domain: RejectionDomain
    let reason: String?
    let submissionCount: Int?
    let onGoToField: (String) -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var guidance: RejectionGuidance? { explainRejection(domain, reason, locale: appLocale) }

    /// The word that drops into `{subject}`. Two keys rather than one sentence
    /// per domain, because that is the shape Android's `rejectionUnknownWhat`
    /// already has and the two have to agree token for token.
    private var subject: String {
        t(domain == .port ? "settingsMore.subjectTransfer" : "settingsMore.subjectRegistration")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(
                guidance?.what
                    ?? t("settingsMore.rejectionUnknownWhat", ["subject": subject])
            )
            .font(.golos(14))

            Text(
                guidance?.fix
                    ?? t("settingsMore.rejectionUnknownFix")
            )
            .font(.golos(13))

            if let reason, !reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                // Carrier-authored, unbounded, and frequently one long token.
                // Kept visible so a support conversation can quote the same
                // string the customer is looking at.
                Text(t("settingsMore.carrierSaid", ["reason": reason]))
                    .font(.golos(11))
                    .foregroundStyle(.secondary)
            }

            Text(resubmissionWait(domain, locale: appLocale))
                .font(.golos(11))
                .foregroundStyle(.secondary)

            if guidance?.field != nil || needsHumanHelp(submissionCount) {
                HStack(spacing: 8) {
                    if let field = guidance?.field {
                        Button(t("settingsMore.takeMeToIt")) { onGoToField(field) }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                    }
                    if needsHumanHelp(submissionCount) {
                        // A whole sentence per domain rather than the `{subject}`
                        // word dropped into one: web words the port subject as
                        // "My number transfer…", and a support inbox sorted on
                        // that line should read the same from all three clients.
                        let mailSubject = t(
                            domain == .port
                                ? "settingsMore.rejectionMailSubjectPort"
                                : "settingsMore.rejectionMailSubjectRegistration"
                        )
                        let encoded =
                            mailSubject
                            .addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed)
                            ?? "Rejected"
                        if let url = URL(
                            string: "mailto:support@loonext.com?subject=\(encoded)"
                        ) {
                            Link(t("settingsMore.getHelp"), destination: url)
                                .buttonStyle(.secondary)
                                .controlSize(.small)
                        }
                    }
                }
                .padding(.top, 2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(Color.red.opacity(0.10), in: RoundedRectangle(cornerRadius: 12))
    }
}
