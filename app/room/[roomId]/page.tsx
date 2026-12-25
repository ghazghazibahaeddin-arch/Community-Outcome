import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ensureDatabaseHydrated } from '@/lib/db/store';
import { getPublicRoomView } from '@/lib/services/growthEngineService';
import { RoomPublicClient } from './RoomPublicClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ roomId: string }> }): Promise<Metadata> {
  await ensureDatabaseHydrated();
  const { roomId } = await params;
  const room = getPublicRoomView(roomId, { trackView: false });
  if (!room) return { title: 'Open Room Not Found — Community Outcome' };
  return {
    title: `${room.title} — Open Room · Community Outcome`,
    description: room.question.slice(0, 160),
    openGraph: {
      title: room.title,
      description: room.question.slice(0, 160),
      type: 'website'
    }
  };
}

export default async function OpenRoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  await ensureDatabaseHydrated();
  const { roomId } = await params;
  const room = getPublicRoomView(roomId);
  if (!room) notFound();
  return <RoomPublicClient initialRoom={room} />;
}
