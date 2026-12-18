import OrderStatusView from '@/components/order-status';

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderStatusView id={id} />;
}
