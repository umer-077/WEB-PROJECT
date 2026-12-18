import ReservationForm from '@/components/reservation-form';

export default async function ReservePage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  return <ReservationForm bookingCode={code ?? ''}/>;
}
