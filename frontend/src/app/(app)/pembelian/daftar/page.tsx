import { PurchasesReport } from "@/components/reports/purchases-report";

export const metadata = { title: "Daftar Pembelian" };

export default function Page() {
  return <PurchasesReport mode="modal" />;
}
