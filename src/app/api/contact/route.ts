import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

/**
 * Formulaire de contact public : les messages sont enregistrés dans
 * ContactMessage (consultables depuis /admin), sans dépendre d'un service
 * externe. Les champs sont validés côté serveur : le navigateur ne peut pas
 * être considéré comme fiable.
 */

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const recentMessages = new Map<string, number[]>();

function isAllowed(ip: string): boolean {
  const now = Date.now();
  const hits = (recentMessages.get(ip) || []).filter((time) => now - time < WINDOW_MS);
  if (hits.length >= MAX_PER_WINDOW) {
    recentMessages.set(ip, hits);
    return false;
  }
  hits.push(now);
  recentMessages.set(ip, hits);
  // Évite une croissance sans limite en mémoire sur une longue durée de vie.
  if (recentMessages.size > 5000) {
    for (const [key, times] of recentMessages) {
      if (!times.some((time) => now - time < WINDOW_MS)) recentMessages.delete(key);
    }
  }
  return true;
}

export async function POST(request: Request) {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown';
  if (!isAllowed(ip)) {
    return NextResponse.json(
      { error: 'Trop de messages envoyés. Merci de réessayer dans quelques minutes.' },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Payload invalide' }, { status: 400 });
  }

  const data = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const text = (key: string, max: number): string =>
    typeof data[key] === 'string' ? (data[key] as string).trim().slice(0, max) : '';
  const name = text('name', 100);
  const email = text('email', 200);
  const subject = text('subject', 150);
  const message = text('message', 5000);
  const phone = text('phone', 40) || null;

  if (
    name.length < 2 ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
    subject.length < 3 ||
    message.length < 10
  ) {
    return NextResponse.json({ error: 'Champs invalides' }, { status: 400 });
  }

  await prisma.contactMessage.create({
    data: { name, email, phone, subject, message },
  });

  return NextResponse.json({ ok: true }, { status: 201 });
}
