import { notFound } from "next/navigation";
import SyntheticReviewDemo from "./synthetic-review-demo";

export const dynamic = "force-dynamic";

export default function SyntheticReviewDemoPage() {
  if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_DEMO_MODE !== "true") notFound();
  return <SyntheticReviewDemo />;
}
