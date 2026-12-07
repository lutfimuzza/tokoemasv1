import { SalesReport } from "@/components/reports/sales-report";

export const metadata = { title: "Daftar Penjualan" };

export default function Page() {
  return <SalesReport mode="modal" />;
}
