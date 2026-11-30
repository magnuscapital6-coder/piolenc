import React from 'react';
import { buildPageMetadata, absoluteUrl } from '@/lib/seo';
import { FREQUENT_QUESTIONS } from '@/lib/constants';
import { faqJsonLd } from '@/lib/seo-program';
import { JsonLd } from '@/lib/structured-data';

// La page est un composant client : ses métadonnées SEO sont déclarées ici.
export async function generateMetadata() {
  return buildPageMetadata('/faq');
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd data={faqJsonLd(FREQUENT_QUESTIONS, absoluteUrl('/faq'))} />
      {children}
    </>
  );
}
