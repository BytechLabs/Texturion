import type { Metadata } from "next";

import type { PaymentRequestState } from "@loonext/shared";

import { PaymentPage } from "@/components/public/payment-page";
import { PublicPageDown } from "@/components/public/public-page-down";
import { customerPageMetadata, publicPageLoader, readerLocale } from "@/lib/public-page";

interface Props {
  params: Promise<{ token: string }>;
}

const loadPayment = publicPageLoader<{
  locale?: string;
  business_name: string;
  amount: string;
  description: string;
  state: PaymentRequestState;
  pay_url: string | null;
  refunded?: string | null;
  refunded_in_full?: boolean;
  paid_on?: string | null;
}>("pay");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const payment = await loadPayment((await params).token);
  const loaded = payment === "down" ? null : payment;
  return customerPageMetadata(
    loaded?.locale ?? await readerLocale(),
    "payments.customerPageTitle",
    loaded && { title: "payments.paymentTo", business: loaded.business_name },
  );
}

export default async function Page({ params }: Props) {
  const payment = await loadPayment((await params).token);
  if (payment === "down") return <PublicPageDown locale={await readerLocale()} />;
  if (!payment) return <PaymentPage notAvailable locale={await readerLocale()} />;
  return (
    <PaymentPage
      locale={payment.locale}
      businessName={payment.business_name}
      amount={payment.amount}
      description={payment.description}
      state={payment.state}
      payUrl={payment.pay_url}
      refunded={payment.refunded}
      refundedInFull={payment.refunded_in_full}
      paidOn={payment.paid_on}
    />
  );
}
