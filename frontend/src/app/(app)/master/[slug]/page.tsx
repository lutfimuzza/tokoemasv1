import { MasterPage } from "@/components/crud/master-page";

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <MasterPage slug={slug} />;
}
