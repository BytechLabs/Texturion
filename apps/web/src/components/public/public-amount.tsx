/** The one number on the page. A longer one is set smaller, so it stays on one line on a small phone. */
export function PublicAmount({ amount }: { amount: string }) {
  let size = "text-5xl";
  if (amount.length > 13) size = "text-3xl";
  else if (amount.length > 9) size = "text-4xl";
  return <p className={`mt-2 ${size} font-semibold tracking-tight tabular-nums`}>{amount}</p>;
}
