import { Suspense } from "react";
import { PosPage } from "@/components/pos/pos-page";

export const metadata = { title: "POS" };

export default function Page() {
  return (
    <Suspense>
      <PosPage />
    </Suspense>
  );
}
