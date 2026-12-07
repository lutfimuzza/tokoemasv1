import { Suspense } from "react";
import { getStore } from "@/lib/api";
import { MemberCards } from "@/components/crm/member-cards";

export const metadata = { title: "Kartu Member" };

export default async function Page() {
  const store = await getStore();
  return (
    <Suspense>
      <MemberCards store={store} />
    </Suspense>
  );
}
