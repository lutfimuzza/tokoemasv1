import { PurchasesReport } from "@/components/reports/purchases-report";

export const metadata = { title: "Ringkasan Pembelian" };

export default function Page() {
  return <PurchasesReport mode="accordion" />;
}
