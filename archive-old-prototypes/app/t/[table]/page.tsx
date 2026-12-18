import CafeApp from '@/components/cafe-app';

export default async function TablePage({ params }: { params: Promise<{ table: string }> }) {
  const { table } = await params;
  const parsed = /^\d+$/.test(table) ? Number(table) : Number.NaN;
  return <CafeApp tableNumber={Number.isSafeInteger(parsed) ? parsed : -1} />;
}
