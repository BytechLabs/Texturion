package com.loonext.android.features.settings

import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.PhoneNumberSummary

/*
 * What Settings > Numbers shows. Ports apps/web/src/components/settings/number-list.ts and
 * `isRegistrationUnfinished` in registration-section.tsx.
 */

/**
 * The numbers that get a card: every number that works or is on hold, and a bought one while it is
 * set up. One still on its way from another carrier is its transfer's to show.
 */
internal fun numbersWithCard(numbers: List<PhoneNumberSummary>): List<PhoneNumberSummary> =
    numbers.filter {
        it.status == NumberStatus.ACTIVE ||
            it.status == NumberStatus.SUSPENDED ||
            (it.status != NumberStatus.RELEASED && (it.source ?: "provisioned") == "provisioned")
    }

/**
 * Whether a transfer still has something to report. Once the number has moved and can text, its own
 * card says everything. A number on hold or released says it there too, so a finished transfer never
 * reads as good news over it.
 */
internal fun isTransferOpen(port: PortRequest, numbers: List<PhoneNumberSummary>): Boolean {
    if (port.status == PortStatus.CANCELLED || port.status == PortStatus.CANCEL_PENDING) return false
    if (port.status != PortStatus.PORTED) return true
    val textingMoved = port.messaging_port_status == "ported" ||
        port.messaging_port_status == "not_applicable"
    val canText = textingMoved && !port.assignment_blocked
    return !canText &&
        numbers.any { it.status == NumberStatus.ACTIVE && it.number_e164 == port.phone_e164 }
}

internal fun isLandlineOrderOpen(order: TextEnablementOrder): Boolean =
    order.status != TextEnablementStatus.COMPLETED && order.status != TextEnablementStatus.CANCELLED

/** Whether US texting is still being registered. False where nobody asked for it yet. */
internal fun isRegistrationUnfinished(
    company: CompanyView,
    registration: RegistrationDetailPair,
): Boolean {
    if (company.country == "CA" && !company.us_texting_enabled) return false
    val campaign = registration.campaign
    val isApproved = registration.brand?.status != RegistrationStatus.REJECTED &&
        campaign?.status == RegistrationStatus.APPROVED &&
        campaign.deactivated_at == null
    return !isApproved
}
