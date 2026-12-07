import { SalesReport } from "@/components/reports/sales-report";

export const metadata = { title: "Ringkasan Penjualan" };

export default function Page() {
  return <SalesReport mode="accordion" />;
}
