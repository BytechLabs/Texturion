import type { Metadata } from "next";

import { JobPhotoPage } from "@/components/public/job-photo-page";
import { PublicPageDown } from "@/components/public/public-page-down";
import { customerPageMetadata, publicPageLoader, readerLocale } from "@/lib/public-page";

interface Props {
  params: Promise<{ token: string }>;
}

const loadPhotos = publicPageLoader<{
  locale?: string;
  business_name: string;
  photos: { id: string; work_phase: "before" | "after" | null; url: string }[];
  truncated?: boolean;
}>("photos");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const photos = await loadPhotos((await params).token);
  const loaded = photos === "down" ? null : photos;
  return customerPageMetadata(
    loaded?.locale ?? await readerLocale(),
    "misc.photosPageTitle",
    loaded && { title: "misc.photosFrom", business: loaded.business_name },
  );
}

export default async function Page({ params }: Props) {
  const data = await loadPhotos((await params).token);
  if (data === "down") return <PublicPageDown locale={await readerLocale()} />;
  if (!data) return <JobPhotoPage notAvailable locale={await readerLocale()} />;
  return (
    <JobPhotoPage
      locale={data.locale}
      businessName={data.business_name}
      photos={data.photos}
      truncated={data.truncated ?? false}
    />
  );
}
