import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { AdminPage } from '@/components/AdminPage';
import { Chat } from '@/components/chat/Chat';
import { requireAdmin } from '@/lib/server-user';
import { db } from '@/server/db';
import { groupMembers } from '@/server/services/admin';

export const metadata: Metadata = { title: 'Group' };

export default async function AdminGroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).groupId);
  const group = id.success ? await db().group.findFirst({ where: { id: id.data, cycle: { clubId: null } }, select: { id: true, name: true } }) : null;
  if (!group) notFound();
  const members = await groupMembers(group.id);
  return (
    <AdminPage title={group.name}>
      <h2 className="mb-1">Readers</h2>
      <ul className="mb-4 flex flex-wrap gap-x-5">
        {members.map((m) => (
          <li key={m.id}><Link href={`/admin/members/${m.id}`} className="linkish">{m.name}</Link></li>
        ))}
      </ul>
      <Chat groupId={group.id} isAdmin className="h-[70dvh] max-w-2xl" />
    </AdminPage>
  );
}
