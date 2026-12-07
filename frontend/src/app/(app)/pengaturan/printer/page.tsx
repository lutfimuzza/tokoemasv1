import { getStore } from "@/lib/api";
import { PrinterSettingsPage } from "@/components/settings/printer-settings";

export const metadata = { title: "Printer & Nota" };

export default async function Page() {
  const store = await getStore();
  return <PrinterSettingsPage store={store} />;
}
